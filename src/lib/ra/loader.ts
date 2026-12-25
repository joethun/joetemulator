import { CORES_REQUIRING_JSPI } from '@/lib/ra/cores';
import { PCSX2_ASSETS } from '@/lib/ra/pcsx2';
import type { CoreInfo, LoadedCore, ModuleFactory } from '@/lib/ra/types';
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

const hasWebGL2 = (): boolean => {
    try { return !!document.createElement('canvas').getContext('webgl2'); }
    catch { return false; }
};

/** Throws, saying what to do about it, when the browser can't run a core. Every core is built with threads. */
function assertCanRun(libretroName: string): void {
    if (!window.isSecureContext) {
        throw new Error('Games only run over a secure connection. Open this page at its https:// address, or on localhost.');
    }
    // Threads need the page to be isolated, which takes the COOP and COEP headers (see next.config.ts).
    if (!window.crossOriginIsolated) {
        throw new Error('Games need a newer browser, such as an up-to-date Chrome or Edge. If you host this site yourself, check that it sends the COOP and COEP headers.');
    }
    // PCSX2 doesn't use WebGL: it draws with WebGPU, or slowly without.
    if (libretroName !== 'pcsx2' && !hasWebGL2()) {
        throw new Error("Games need WebGL 2. Turn on graphics acceleration in your browser's settings, or try another browser.");
    }
    if (CORES_REQUIRING_JSPI.has(libretroName) && !('Suspending' in WebAssembly)) {
        throw new Error('This system needs a newer browser, such as an up-to-date Chrome or Edge.');
    }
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

/** Run a classic script. */
function runScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`Failed to load ${src}`));
        document.head.append(script);
    });
}

/** Side-load a classic script (once per page) and resolve with the global it defines. */
export async function loadGlobalScript<K extends keyof Window>(src: string, name: K): Promise<NonNullable<Window[K]>> {
    if (!window[name]) await runScript(src);
    const value = window[name];
    if (!value) throw new Error(`${src} loaded but did not expose ${String(name)}`);
    return value;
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
        if (name !== archiveName && sevenZip.FS.isFile(sevenZip.FS.stat(name).mode)) {
            out.set(name, sevenZip.FS.readFile(name, { encoding: 'binary' }));
        }
    }
    return out;
}

const PCSX2_INFO: CoreInfo = {
    name: 'pcsx2',
    extensions: ['iso', 'bin', 'img', 'chd', 'cso', 'zso', 'gz'],
    save: 'ps2',
    repo: 'https://github.com/TabStationToo/TabStationToo',
};

/** PCSX2 comes as plain files, which its workers load by URL, rather than as an archive. */
const loadPCSX2 = async (): Promise<LoadedCore> => ({
    info: PCSX2_INFO,
    moduleFactory: await loadGlobalScript(`${PCSX2_ASSETS}pcsx2-wasm.js`, 'PCSX2'),
    locateFile: file => PCSX2_ASSETS + file,
    dispose: () => { /* it stays for the next game */ },
});

/** Get a core's files. Throws when this browser can't run it. */
export async function loadCore(libretroName: string): Promise<LoadedCore> {
    assertCanRun(libretroName);
    if (libretroName === 'pcsx2') return loadPCSX2();

    const archiveUrl = `/cores/${libretroName}-thread-wasm.data`;
    // The decoder loads alongside the archive. If it fails, extractArchive reports it.
    load7z().catch(() => {});
    const files = await extractArchive(new Uint8Array(await fetchBytes(archiveUrl)));

    // By their endings, as the rest of their names isn't always the core's.
    const urlOf = (ending: string, type: string): string => {
        const name = [...files.keys()].find(n => n.endsWith(ending));
        if (!name) throw new Error(`no *${ending} in ${archiveUrl}`);
        return URL.createObjectURL(new Blob([files.get(name) as Uint8Array<ArrayBuffer>], { type }));
    };
    const infoBytes = files.get('core.json');
    if (!infoBytes) throw new Error(`core.json missing in ${archiveUrl}`);

    const wasmUrl = urlOf('_libretro.wasm', 'application/wasm');
    // Cores start their threads from the URL they were run from. Theirs is a blob, as EmulatorJS
    // has it: on ChromeOS, fetching a worker from /cores/ can hang under COEP and the service worker.
    const scriptUrl = urlOf('_libretro.js', 'application/javascript');
    await runScript(scriptUrl);
    const moduleFactory = window.EJS_Runtime;
    window.EJS_Runtime = undefined;
    if (!moduleFactory) throw new Error(`${archiveUrl} did not expose EJS_Runtime`);

    return {
        info: JSON.parse(new TextDecoder().decode(infoBytes)) as CoreInfo,
        moduleFactory,
        locateFile: file => file.endsWith('.wasm') ? wasmUrl : file,
        dispose: () => [wasmUrl, scriptUrl].forEach(url => URL.revokeObjectURL(url)),
    };
}
