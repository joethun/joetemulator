// In-game saves of the consoles that keep them as files on a memory card or
// storage of their own, named after the game's ID, rather than in save RAM.

import { writeFile } from '@/lib/ra/fs';
import type { LibretroModule } from '@/lib/ra/types';
import { fnv1a } from '@/lib/utils';
import { buildZip, openZipEntry, readZipDirectory } from '@/lib/zip';

/** Where a game's saves are, and what they're called in a zip of them. */
export interface SaveLayout {
    /** The folder to look in. */
    root: string;
    /** Matches the paths of the game's own files. */
    ours: RegExp;
    toZipPath(path: string): string;
    /** Null for what isn't a save. */
    fromZipPath(path: string): string | null;
}

/**
 * What a game has saved, in the running core. Read and written as a zip of its
 * files, where they'd be in the emulator's own user folder: any number of them
 * then make one save, which unpacks into that emulator on a computer.
 */
export class SaveFiles {
    constructor(private readonly mod: LibretroModule, private readonly layout: SaveLayout) {}

    /** Changes when the game saves. Goes by the files' dates, as saves can be big. Null without any. */
    stamp(): number | null {
        const files = this.list();
        if (!files.length) return null;
        return fnv1a(new TextEncoder().encode(files.map(path => {
            const { size, mtime } = this.mod.FS.stat(path);
            return `${path}:${size}:${Number(mtime)}`;
        }).join('\n')));
    }

    async read(): Promise<Uint8Array | null> {
        const files = this.list().map(path => ({ path: this.layout.toZipPath(path), data: this.mod.FS.readFile(path) }));
        return files.length ? new Uint8Array(await buildZip(files).arrayBuffer()) : null;
    }

    /** Replace the game's saves. Only while it isn't using them. False if they're another game's. */
    async write(zip: Uint8Array): Promise<boolean> {
        const file = new File([zip as Uint8Array<ArrayBuffer>], 'saves.zip');
        const files: Array<[path: string, data: Uint8Array]> = [];
        for (const entry of await readZipDirectory(file) ?? []) {
            const path = this.layout.fromZipPath(entry.path);
            if (!path || !this.layout.ours.test(path) || path.includes('/../')) continue;
            files.push([path, new Uint8Array(await new Response(await openZipEntry(file, entry)).arrayBuffer())]);
        }
        if (!files.length) return false;
        for (const path of this.list()) this.mod.FS.unlink(path);
        for (const [path, data] of files) writeFile(this.mod, path, data);
        return true;
    }

    private list(dir = this.layout.root): string[] {
        const { FS } = this.mod;
        let names: string[];
        try { names = FS.readdir(dir); } catch { return []; }
        return names.filter(name => name !== '.' && name !== '..').sort().flatMap(name => {
            const path = `${dir}/${name}`;
            if (FS.isDir(FS.stat(path).mode)) return this.list(path);
            return this.layout.ours.test(path) ? [path] : [];
        });
    }
}
