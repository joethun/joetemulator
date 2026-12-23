import { CORES_REQUIRING_JSPI, CORES_REQUIRING_THREADS, CORES_REQUIRING_WEBGL2 } from '@/lib/ra/cores';
import { PCSX2_ASSETS } from '@/lib/ra/pcsx2';
import type { CoreInfo, CoreVariant, ModuleFactory, ResolvedCore } from '@/lib/ra/types';
import { once } from '@/lib/utils';

interface SevenZipFS {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string, opts: { encoding: 'binary' }): Uint8Array;
    readdir(path: string): string[];
    stat(path: string): { mode: number };
    isFile(mode: number): boolean;
}
interface SevenZipModule { FS: SevenZipFS; callMain(args: string[]): void }
type SevenZipFactory = (opts: object) => Promise<SevenZipModule>;

declare global {
    interface Window {
        EJS_Runtime?: ModuleFactory;
        PCSX2?: ModuleFactory;
        SevenZip?: SevenZipFactory;
    }
}

const SCRIPT_MARK = 'data-ra-core-script';

// Blob URLs handed out for the core's JS + wasm. Revoked together on dispose so
// pthread workers (which capture `_scriptName` = the JS blob URL) keep working
// for the lifetime of the session.
const liveBlobUrls = new Set<string>();

// CoreInfo by libretroName, populated as cores are extracted. Read by the
// LicensePanel so it doesn't need to refetch and re-decompress the archive
// just to surface a repo URL.
const coreInfoByName = new Map<string, CoreInfo>();
export const getCachedCoreInfo = (libretroName: string): CoreInfo | undefined =>
    coreInfoByName.get(libretroName);

const VARIANT_SUFFIX: Record<CoreVariant, string> = {
    'default':        '',
    'legacy':         '-legacy',
    'thread':         '-thread',
    'thread-legacy': '-thread-legacy',
};

const hasWebGL2 = (): boolean => {
    if (typeof document === 'undefined') return false;
    try { return !!document.createElement('canvas').getContext('webgl2'); }
    catch { return false; }
};

const hasThreads = (): boolean =>
    typeof window !== 'undefined'
    && typeof SharedArrayBuffer === 'function'
    && (window as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;

function pickVariant(libretroName: string): CoreVariant {
    const threads = hasThreads();
    const webgl2 = hasWebGL2();
    if (CORES_REQUIRING_THREADS.has(libretroName) && !threads) {
        throw new Error(
            `Core "${libretroName}" requires threads, but SharedArrayBuffer is unavailable. ` +
            `Verify COOP/COEP headers are present.`,
        );
    }
    if (CORES_REQUIRING_WEBGL2.has(libretroName) && !webgl2) {
        throw new Error(`Core "${libretroName}" requires WebGL2.`);
    }
    if (CORES_REQUIRING_JSPI.has(libretroName) && !('Suspending' in WebAssembly)) {
        throw new Error('This system needs a newer browser, such as an up-to-date Chrome or Edge.');
    }
    if (threads && webgl2) return 'thread';
    if (threads)           return 'thread-legacy';
    if (webgl2)            return 'default';
    return 'legacy';
}

// The 7z decoder is loaded once via a side-loaded UMD script (the npm package
// has Node-only branches that confuse the bundler). The wasm binary is fetched
// alongside it and reused per extraction so each archive gets a fresh FS but
// pays the wasm cost only once.
const load7z = once(() => Promise.all([
    loadGlobalScript('/lib/7zz.js', 'SevenZip'),
    fetchBytes('/lib/7zz.wasm'),
]));

async function fetchBytes(url: string): Promise<ArrayBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.arrayBuffer();
}

/** Side-load a classic script (once per page) and resolve with the global it defines. */
export function loadGlobalScript<K extends keyof Window>(src: string, name: K): Promise<NonNullable<Window[K]>> {
    return new Promise((resolve, reject) => {
        if (window[name]) { resolve(window[name]); return; }
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => window[name]
            ? resolve(window[name])
            : reject(new Error(`${src} loaded but did not expose ${String(name)}`));
        script.onerror = () => reject(new Error(`Failed to load ${src}`));
        document.head.appendChild(script);
    });
}

/** Extract a 7z (or any format 7zz reads) archive's top-level files in memory. */
export async function extractArchive(archive: Uint8Array): Promise<Map<string, Uint8Array>> {
    const [factory, wasmBinary] = await load7z();
    const sevenZip = await factory({
        wasmBinary,
        print:    () => {},
        printErr: () => {},
    });

    const archiveName = 'in.7z';
    sevenZip.FS.writeFile(archiveName, archive);
    sevenZip.callMain(['x', archiveName, '-y']);

    const out = new Map<string, Uint8Array>();
    for (const name of sevenZip.FS.readdir('/')) {
        if (name === '.' || name === '..' || name === archiveName) continue;
        try {
            const stat = sevenZip.FS.stat(name);
            if (!sevenZip.FS.isFile(stat.mode)) continue;
            out.set(name, sevenZip.FS.readFile(name, { encoding: 'binary' }));
        } catch { /* directory entries that aren't readable as files */ }
    }
    return out;
}

function makeBlobUrl(bytes: Uint8Array, type: string): string {
    // Copy into a fresh ArrayBuffer — Emscripten's HEAPU8 view is backed by a
    // SharedArrayBuffer in threaded builds, which Blob refuses.
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type }));
    liveBlobUrls.add(url);
    return url;
}

// Load the core script via a blob URL (matching EmulatorJS). Threaded cores
// capture `document.currentScript.src` as `_scriptName` and reuse it to spawn
// pthread workers — pointing the tag at a same-origin /cores/… URL works on
// most browsers, but on ChromeOS the subsequent Worker fetch can hang under
// COEP/service-worker mediation. A blob URL sidesteps both.
function injectScript(blobUrl: string, sourceUrl: string): Promise<ModuleFactory> {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = blobUrl;
        script.setAttribute(SCRIPT_MARK, '1');
        script.onload = () => {
            const factory = window.EJS_Runtime;
            window.EJS_Runtime = undefined;
            if (typeof factory !== 'function') reject(new Error('Core script did not expose EJS_Runtime'));
            else resolve(factory);
        };
        script.onerror = () => reject(new Error(`Failed to load ${sourceUrl}`));
        document.head.appendChild(script);
    });
}

export function disposeCoreScripts(): void {
    document.querySelectorAll(`script[${SCRIPT_MARK}]`).forEach(s => s.remove());
    for (const url of liveBlobUrls) URL.revokeObjectURL(url);
    liveBlobUrls.clear();
}

const PCSX2_INFO: CoreInfo = {
    name: 'pcsx2',
    extensions: ['iso', 'bin', 'img', 'chd', 'cso', 'zso', 'gz'],
    save: 'ps2',
    repo: 'https://github.com/TabStationToo/TabStationToo',
};

/** PCSX2 comes as plain files, which its workers load by URL, rather than as an archive. */
async function loadPCSX2(): Promise<ResolvedCore> {
    const moduleFactory = await loadGlobalScript(`${PCSX2_ASSETS}pcsx2-wasm.js`, 'PCSX2');
    coreInfoByName.set('pcsx2', PCSX2_INFO);
    return { libretroName: 'pcsx2', coreInfo: PCSX2_INFO, moduleFactory, locateFile: file => PCSX2_ASSETS + file };
}

export async function loadCore(
    libretroName: string,
    onProgress?: (msg: string) => void,
): Promise<ResolvedCore> {
    const variant = pickVariant(libretroName);
    if (libretroName === 'pcsx2') {
        onProgress?.(`Loading ${libretroName}…`);
        return loadPCSX2();
    }
    const archiveUrl = `/cores/${libretroName}${VARIANT_SUFFIX[variant]}-wasm.data`;

    onProgress?.(`Loading ${libretroName} (${variant})…`);
    // The decoder loads alongside the archive. If it fails, extractArchive reports it.
    load7z().catch(() => {});
    const files = await extractArchive(new Uint8Array(await fetchBytes(archiveUrl)));

    const coreJsonBytes = files.get('core.json');
    if (!coreJsonBytes) throw new Error(`core.json missing in ${archiveUrl}`);
    const coreInfo = JSON.parse(new TextDecoder().decode(coreJsonBytes)) as CoreInfo;

    // The payload is usually named after coreInfo.name, but not always: the
    // beetle_vb archives ship mednafen_vb_libretro.*. Prefer the manifest name,
    // then fall back to whatever single *_libretro.<ext> the archive contains.
    const payload = (ext: string): Uint8Array => {
        const named = files.get(`${coreInfo.name}_libretro.${ext}`);
        if (named) return named;
        const suffix = `_libretro.${ext}`;
        for (const [name, bytes] of files) {
            if (name.endsWith(suffix)) return bytes;
        }
        throw new Error(`no *${suffix} in ${archiveUrl}`);
    };

    const jsBytes   = payload('js');
    const wasmBytes = payload('wasm');

    const wasmUrl    = makeBlobUrl(wasmBytes, 'application/wasm');
    const jsBlobUrl  = makeBlobUrl(jsBytes,  'application/javascript');
    const moduleFactory = await injectScript(jsBlobUrl, archiveUrl);

    coreInfoByName.set(libretroName, coreInfo);
    return {
        libretroName, coreInfo, moduleFactory,
        locateFile: file => {
            if (file.endsWith('.wasm')) return wasmUrl;
            if (file.endsWith('.worker.js')) return wasmUrl.replace(/\.wasm$/, '.worker.js');
            return file;
        },
    };
}
