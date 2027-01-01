import { isBiosName } from '@/lib/bios/bios';
import { N3DS_ROM_EXTS } from '@/lib/discs/n3ds';
import { NINTENDO_DISC_EXTS } from '@/lib/discs/nintendo';
import { fileExt, isJunkPath, stripExt } from '@/lib/files/names';
import { openZipEntry, readZipDirectory } from '@/lib/files/zip';
import { normalizeTitle } from '@/lib/titles';
import type { ZipDiscRef } from '@/types';

/** File extensions that can be part of a disc set, and those of 3DS and WiiWare games, which are as big and unpacked from zips alike. */
export const DISC_EXTS = new Set([
    'cue', 'ccd', 'toc', 'mdf', 'gdi', 'cdi', 'chd', 'pbp', 'iso', 'img', 'bin', 'raw', 'sub', ...NINTENDO_DISC_EXTS, ...N3DS_ROM_EXTS,
]);

/** Descriptor files that reference companion track files (cue → bin, ccd → img/sub, …).
 *  When any are present, only descriptors belong in the playlist. */
const DESCRIPTOR_EXTS = new Set(['cue', 'ccd', 'toc', 'mdf', 'gdi']);

// "(Disc 1)", "[Disk 2]", "(CD 3 of 4)", "- disc1", … A separator is required
// before the keyword so titles like "ABCD 2" don't match.
const DISC_TAG = /(?:^|[\s._([-])(?:dis[ck]|cd)\s*[#._-]?\s*(\d+)(?:\s*of\s*\d+)?[)\]]?/i;

// "(Track 01)" — redump-style cue sheets split each disc into per-track .bin files.
const TRACK_TAG = /(?:^|[\s._([-])track\s*[#._-]?\s*\d+[)\]]?/i;

/** Whether a file is called just "track03.bin", say, as those of any .gdi are. */
export const isBareTrack = (name: string): boolean => !baseKey(name) && TRACK_TAG.test(stripExt(name));

function discNumber(name: string): number | null {
    const m = stripExt(name).match(DISC_TAG);
    return m ? parseInt(m[1], 10) : null;
}

/** Identity of a file ignoring disc/track tags and extension, for set grouping. */
const baseKey = (name: string) =>
    normalizeTitle(stripExt(name).replace(DISC_TAG, ' ').replace(TRACK_TAG, ' '));

/** The file names that belong in an .m3u playlist (descriptors when present,
 *  raw disc images otherwise), sorted by disc number. */
function playlistEntries(names: string[]): string[] {
    const descriptors = names.filter(n => DESCRIPTOR_EXTS.has(fileExt(n)));
    const entries = descriptors.length
        ? descriptors
        : names.filter(n => DISC_EXTS.has(fileExt(n)) && fileExt(n) !== 'sub');
    return [...entries].sort((a, b) =>
        (discNumber(a) ?? 0) - (discNumber(b) ?? 0) || a.localeCompare(b));
}

export interface DiscSet<T extends { name: string } = File> {
    /** Game title with the disc tag stripped, e.g. "Final Fantasy VII (USA)". */
    title: string;
    /** Playlist entries (disc order) first, then companion track files. */
    files: T[];
}

function arrange<T extends { name: string }>(files: T[], entryNames: string[], title: string): DiscSet<T> {
    const byName = new Map(files.map(f => [f.name, f]));
    const entrySet = new Set(entryNames);
    return {
        title,
        files: [
            ...entryNames.map(n => byName.get(n)!),
            ...files.filter(f => !entrySet.has(f.name)),
        ],
    };
}

/**
 * Decide whether a multi-file selection is one multi-disc game (or one
 * cue/bin-style disc with its track files) rather than separate games: every
 * file must be a CD-image type sharing the same name once disc/track tags are
 * stripped, and each playlist entry must carry a disc number when there is
 * more than one. Files named after nothing but their track go with the one
 * descriptor they come with.
 */
export function detectDiscSet<T extends { name: string }>(files: T[]): DiscSet<T> | null {
    if (files.length < 2) return null;
    if (!files.every(f => DISC_EXTS.has(fileExt(f.name)))) return null;

    const named = files.filter(f => !isBareTrack(f.name));
    const key = named.length ? baseKey(named[0].name) : '';
    if (!key || named.some(f => baseKey(f.name) !== key)) return null;

    const entryNames = playlistEntries(files.map(f => f.name));
    if (!entryNames.length) return null;
    if (named.length < files.length && (entryNames.length > 1 || !DESCRIPTOR_EXTS.has(fileExt(entryNames[0])))) return null;
    if (entryNames.length > 1 && !entryNames.every(n => discNumber(n) !== null)) return null;

    const title = stripExt(entryNames[0])
        .replace(DISC_TAG, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/[\s._-]+$/, '')
        .trim();

    return arrange(files, entryNames, title || stripExt(entryNames[0]));
}

/** A file's contents: plain bytes, or something that reads itself in pieces. */
export type FileContents = Pick<Uint8Array, 'length' | 'subarray'> & {
    /** Get what reads so far found missing (PagedFile). False when nothing was. */
    load?(): Promise<boolean>;
    /** Let go of what was loaded. */
    release?(): void;
};

/** One of the files a game is made of. */
export interface GameFile { name: string; bytes: FileContents }

/** A game file for the core. Discs too big to load come as `file`, with no `bytes`. */
export interface RomFile extends GameFile { bytes: Uint8Array; file?: File }

export interface BootFiles<F extends GameFile = GameFile> {
    /** Path the core should boot from. */
    path: string;
    /** Every file in the core's FS, including a generated .m3u. */
    files: F[];
    /** A multi-disc set's discs in order (empty for a single disc). */
    discs: string[];
}

/** The discs of a multi-disc set in order; empty for a single disc. */
export function discOrder(roms: GameFile[]): string[] {
    const entries = playlistEntries(roms.map(r => r.name));
    return entries.length < 2 ? [] : entries;
}

/** How a core should boot a set of rom files (primary first): a single file
 *  directly, or a multi-disc set from a generated .m3u over the disc entries
 *  (cue/chd/…; bin track files stay out of the playlist) so the core's
 *  disk-control interface can swap discs. The .m3u is named after disc 1 so
 *  the core writes the same .srm as playing that disc standalone. */
export function bootFiles(roms: RomFile[]): BootFiles<RomFile> {
    const discs = discOrder(roms);
    if (!discs.length) return { path: '/' + roms[0].name, files: roms, discs };
    const m3uName = stripExt(roms[0].name) + '.m3u';
    const m3u = { name: m3uName, bytes: new TextEncoder().encode(discs.join('\n') + '\n') };
    return { path: '/' + m3uName, files: [...roms, m3u], discs };
}

// Extras that ride along in rom-site zips (readmes, art, checksums) and can be
// dropped. A zip-internal .m3u is dropped too — the runtime generates its own.
export const IGNORABLE_EXTS = new Set([
    'txt', 'nfo', 'diz', 'md', 'htm', 'html', 'url',
    'jpg', 'jpeg', 'png', 'gif', 'bmp', 'pdf', 'sfv', 'md5', 'sha1', 'm3u',
]);

/**
 * If `file` is a zip of CD-image files (a zipped disc set), list its disc
 * entries in playlist order, titled after the zip itself — cores read cue/chd
 * files from the FS, not zips, so the discs upload as one game. Readme/art
 * extras are dropped, and so is a BIOS: those are imported in the settings
 * (bios.ts), and would pass for a disc here. Nothing is extracted or even
 * fully read here: only the zip's central directory is parsed (ranged reads, a
 * few KB), so the system picker can open immediately; extraction happens later
 * via zippedDiscSources. Returns null when the file isn't a listable zip or
 * holds any other content (DOS games, zipped cartridge ROMs): those keep
 * today's behavior of being stored whole.
 */
export async function listZippedDiscs(file: File): Promise<DiscSet<ZipDiscRef> | null> {
    const entries = (await readZipDirectory(file))
        ?.filter(e => !isJunkPath(e.path) && !isBiosName(e.path.split('/').pop() ?? e.path));
    if (!entries) return null;

    const discs = entries.filter(e => DISC_EXTS.has(fileExt(e.path)));
    if (!discs.length) return null;
    if (!entries.every(e => DISC_EXTS.has(fileExt(e.path)) || IGNORABLE_EXTS.has(fileExt(e.path)))) return null;

    let refs: ZipDiscRef[] = discs.map(e => ({ ...e, name: e.path.split('/').pop() ?? e.path }));
    // Beside files called just "track03.bin", what lists them says no more of the game: the zip's name does.
    const [list, ...others] = refs.filter(r => DESCRIPTOR_EXTS.has(fileExt(r.name)));
    if (list && !others.length && refs.some(r => isBareTrack(r.name))) {
        const name = `${stripExt(file.name)}.${fileExt(list.name)}`;
        refs = refs.map(r => r === list ? { ...r, name } : r);
    }
    const entryNames = playlistEntries(refs.map(r => r.name));
    return entryNames.length ? arrange(refs, entryNames, stripExt(file.name)) : null;
}

/** One disc of a game being uploaded: name and size known up front, content
 *  produced on demand (a plain file, or a zip entry extracted lazily). */
export interface DiscSource {
    name: string;
    /** Uncompressed size in bytes — drives upload progress weighting. */
    size: number;
    /** Materialize the disc: a Blob (plain file or stored zip entry — progress
     *  comes from whoever reads it), or a stream that inflates as it is
     *  consumed, reporting `onProgress` 0–100 against the uncompressed size. */
    open(onProgress?: (percent: number) => void): Promise<Blob | ReadableStream<Uint8Array>>;
}

/** Lazily-extracting sources for the discs listed by listZippedDiscs — each
 *  open() reads only its own entry's byte range, during the visible upload,
 *  not at drop time or while the system picker sits open. */
export function zippedDiscSources(zip: File, refs: ZipDiscRef[]): DiscSource[] {
    return refs.map(ref => ({
        name: ref.name,
        size: ref.size,
        open: onProgress => openZipEntry(zip, ref, onProgress),
    }));
}
