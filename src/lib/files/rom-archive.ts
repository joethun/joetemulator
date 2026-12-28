import { baseName, fileExt, isJunkPath } from '@/lib/files/names';
import { readZipDirectory, readZipEntry } from '@/lib/files/zip';

// ROM extensions, ordered by priority. Rank by index; `ext in ROM_EXT_RANK` is the presence check.
const ROM_EXT_RANK: Record<string, number> = Object.fromEntries([
    'nes', 'sfc', 'smc', 'gb', 'gbc', 'gba', 'n64', 'z64', 'v64', 'nds',
    'md', 'gen', 'smd', 'sms', 'gg', 'iso', 'bin', 'img', 'cue', 'chd',
    'psx', 'pbp', 'cso', 'a26', 'a52', 'a78', 'lnx', 'j64',
    'pce', 'pcx', 'fx', 'ws', 'wsc', 'ngp', 'ngc', 'int',
    'adf', 'd64', 'prg', 't64', 'tap', 'crt', 'col', 'rom', 'jag',
].map((ext, i) => [ext, i]));

/** Order archive members so the likeliest ROM comes first: known ROM
 *  extensions by priority, then the largest file. */
export function rankRomEntries<T extends { path: string; size: number }>(entries: T[]): T[] {
    const candidates = entries.filter(e => !isJunkPath(e.path) && fileExt(e.path) in ROM_EXT_RANK);
    const pool = candidates.length ? candidates : entries.filter(e => !isJunkPath(e.path));
    return [...pool].sort((a, b) =>
        (ROM_EXT_RANK[fileExt(a.path)] ?? 999) - (ROM_EXT_RANK[fileExt(b.path)] ?? 999)
        || b.size - a.size);
}

/** The ROM inside a zipped cartridge dump, or null if `file` isn't a usable zip. */
export async function extractRomFromZip(file: File): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> } | null> {
    const entries = await readZipDirectory(file);
    const entry = entries && rankRomEntries(entries)[0];
    if (!entry) return null;
    try {
        const bytes = await readZipEntry(file, entry);
        return { name: baseName(entry.path), bytes };
    } catch (err) {
        console.warn('Zip extraction failed:', err);
        return null;
    }
}
