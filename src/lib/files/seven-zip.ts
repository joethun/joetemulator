import { fetchBytes, loadGlobalScript } from '@/lib/files/side-load';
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
    interface Window { SevenZip?: SevenZipFactory }
}

// The 7z decoder is loaded once via a side-loaded UMD script (the npm package
// has Node-only branches that confuse the bundler). The wasm binary is fetched
// alongside it and reused per extraction so each archive gets a fresh FS but
// pays the wasm cost only once.
export const load7z = once(() => Promise.all([
    loadGlobalScript('/lib/7zz.js', 'SevenZip'),
    fetchBytes('/lib/7zz.wasm'),
]));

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
