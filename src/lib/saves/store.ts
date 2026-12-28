import { looksLikeZip } from '@/lib/files/zip';
import { migrateFromIndexedDB } from '@/lib/saves/migrate';
import { CHEEVOS_EXT, SAVE_EXT, SLOT_EXTS, STATE_EXT, THUMB_EXT, slotFile } from '@/lib/saves/slot-files';
import { canvasToPng } from '@/lib/saves/snapshot';
import { loadJSON, loadString, removeKey, saveJSON, saveString } from '@/lib/storage/local-storage';
import { opfsDir, readFile, removeFiles, writeFile } from '@/lib/storage/opfs';
import { createListeners, fnv1a, once } from '@/lib/utils';

const STATE_TS_PREFIX = 'ejs_state_ts_';
const STATE_COVER_ASPECT_PREFIX = 'ejs_state_cover_aspect_';
const STATE_HASH_PREFIX = 'ejs_state_hash_';
const STATE_CORE_PREFIX = 'ejs_state_core_';
const META_PREFIXES = [STATE_TS_PREFIX, STATE_COVER_ASPECT_PREFIX, STATE_HASH_PREFIX, STATE_CORE_PREFIX];
const SLOT_PREFIX = 'ejs_slots_';
const SAVE_SLOT_PREFIX = 'ejs_savs_';

/** Tells which game's list of saves has changed. */
const listChanges = createListeners<string>();
export const subscribeSaves = listChanges.subscribe;

const MAX_SLOTS = 10;

// The bytes, thumbnails and achievement progress are files (slot-files.ts). The
// per-slot metadata (slot manifest, timestamp, hash, cover aspect) stays in
// localStorage: it's tiny, and the autosave duplicate check reads it every tick
// without touching the state files.

/**
 * What a slot holds: a save state (a snapshot of the whole machine) or a save
 * file (the game's own battery save — the .sav a cartridge would keep). Both
 * live side by side in the same store, each kind with its own slot list.
 */
export type SaveKind = 'state' | 'save';

/** A stored slot: its key and which kind of save it holds. */
export type SlotRef = { key: string; kind: SaveKind };

/** Per-kind storage facts: data file extension and slot-manifest key prefix. */
const KINDS: Record<SaveKind, { ext: string; manifestPrefix: string }> = {
    state: { ext: STATE_EXT, manifestPrefix: SLOT_PREFIX },
    save: { ext: SAVE_EXT, manifestPrefix: SAVE_SLOT_PREFIX },
};
const dataExt = (kind: SaveKind) => KINDS[kind].ext;
const manifestKey = (name: string, kind: SaveKind) => KINDS[kind].manifestPrefix + name;

export interface SaveState extends SlotRef {
    savedAt: Date | null;
    /** Object URL of the cover thumbnail. */
    thumbnail: string | null;
    /** The thumbnail is still being made. */
    coverPending: boolean;
    /** Width / height of the cover image, for a placeholder until it's there. */
    coverAspect: number | null;
}

/** Keys of a game's slots, oldest first. */
export const getSlotKeys = (name: string, kind: SaveKind = 'state'): string[] =>
    loadJSON<{ slots: string[] }>(manifestKey(name, kind), { slots: [] }).slots;

/**
 * Store a new slot list and delete the data (files, localStorage metadata) of
 * every slot that fell out of it, which nothing would find again otherwise.
 * All slot-list changes must go through here.
 */
async function commitSlots(name: string, kind: SaveKind, slots: string[]): Promise<void> {
    const evicted = getSlotKeys(name, kind).filter(key => !slots.includes(key));
    if (slots.length) saveJSON(manifestKey(name, kind), { slots });
    else removeKey(manifestKey(name, kind));
    for (const key of evicted) {
        for (const prefix of META_PREFIXES) removeKey(prefix + key);
        forgetThumbnail(key);
    }
    listChanges.emit(name);
    if (!evicted.length) return;
    try { await removeFiles(await getDir(), evicted.flatMap(key => SLOT_EXTS.map(ext => slotFile(key, ext)))); }
    catch (e) { console.error('failed to delete evicted saves:', e); }
}

// ─── Files ───────────────────────────────────────────────────────────────────

const openStatesDir = opfsDir('states');

/** The states directory, after any pending IndexedDB migration has run. */
const getDir = once(async () => {
    const dir = await openStatesDir();
    await migrateFromIndexedDB(dir);
    return dir;
});

const readSlotFile = async (key: string, ext: string) => readFile(await getDir(), slotFile(key, ext));

async function readSlotBytes(key: string, ext: string): Promise<Uint8Array | null> {
    const file = await readSlotFile(key, ext);
    return file ? new Uint8Array(await file.arrayBuffer()) : null;
}

// ─── State data ──────────────────────────────────────────────────────────────

/** States from this size up are stored gzipped: a console's memory shrinks a lot. */
const COMPRESS_FROM_BYTES = 8 * 1024 * 1024;

const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

const pipeBytes = async (bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
    new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(through)).arrayBuffer());

export async function getStateBytes(key: string, kind: SaveKind = 'state'): Promise<Uint8Array | null> {
    try {
        const bytes = await readSlotBytes(key, dataExt(kind));
        return kind === 'state' && bytes && isGzip(bytes) ? await pipeBytes(bytes, new DecompressionStream('gzip')) : bytes;
    }
    catch (e) { console.error('read state failed:', e); return null; }
}

/** The core a state was made with: '' when it was imported, and null when it's from before this was noted. */
export const getStateCore = (key: string): string | null => loadString(STATE_CORE_PREFIX + key);

export async function getStateCheevosProgress(key: string): Promise<Uint8Array | null> {
    try { return await readSlotBytes(key, CHEEVOS_EXT); }
    catch (e) { console.error('read achievement progress failed:', e); return null; }
}

interface NewSave {
    kind: SaveKind;
    bytes: Uint8Array;
    /** The core a state was made with. An imported one doesn't say. */
    core?: string;
    /** Achievement progress as of a state. */
    progress?: Uint8Array | null;
    /** Now, unless it was made elsewhere. */
    savedAt?: Date;
    /** The game's picture, for its cover. */
    snapshot?: HTMLCanvasElement | null;
    /** Store it even if it's the same as one already there. */
    allowDuplicate?: boolean;
    /** The page is about to go away, so everything has to be done by the time this resolves. */
    leaving?: boolean;
}

/**
 * Store a save in a slot of its own; when there are too many, the oldest makes
 * way for it. The list only changes once the files are there, so a write that
 * fails (which throws) costs nothing. Null when it's a duplicate.
 */
export async function storeSave(
    name: string, { kind, bytes, core = '', progress, savedAt = new Date(), snapshot, allowDuplicate = false, leaving = false }: NewSave,
): Promise<SlotRef | null> {
    const hash = hashBytes(bytes, kind);
    if (!allowDuplicate && (await slotHashes(name, kind)).has(hash)) return null;

    const key = `${name}${dataExt(kind)}${Date.now()}`;
    const dir = await getDir();
    if (progress) await writeFile(dir, slotFile(key, CHEEVOS_EXT), progress);
    // PCSX2's states are zips already.
    const shrinks = kind === 'state' && bytes.length >= COMPRESS_FROM_BYTES && !looksLikeZip(bytes);
    await writeFile(dir, slotFile(key, dataExt(kind)), shrinks ? await pipeBytes(bytes, new CompressionStream('gzip')) : bytes);

    saveString(STATE_TS_PREFIX + key, savedAt.toISOString());
    saveString(STATE_HASH_PREFIX + key, hash);
    if (kind === 'state') saveString(STATE_CORE_PREFIX + key, core);
    if (snapshot) {
        pendingCovers.add(key);
        setCoverAspect(key, snapshot.width / snapshot.height);
    }
    await commitSlots(name, kind, [...getSlotKeys(name, kind), key].slice(-MAX_SLOTS));

    const slot = { key, kind };
    if (snapshot && leaving) await storeCover(name, slot, snapshot);
    else if (snapshot) void idle().then(() => storeCover(name, slot, snapshot));
    return slot;
}

// ─── Thumbnails ──────────────────────────────────────────────────────────────

// Object URLs by slot key.
const thumbUrls = new Map<string, string>();

function forgetThumbnail(key: string): void {
    const url = thumbUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    thumbUrls.delete(key);
}

async function getThumbnailUrl(key: string): Promise<string | null> {
    const cached = thumbUrls.get(key);
    if (cached) return cached;
    const file = await getCoverFile(key);
    if (!file) return null;
    const url = URL.createObjectURL(file);
    thumbUrls.set(key, url);
    return url;
}

export const getCoverFile = (key: string): Promise<File | null> => readSlotFile(key, THUMB_EXT);

async function putThumbnail(key: string, png: Blob): Promise<void> {
    await writeFile(await getDir(), slotFile(key, THUMB_EXT), png);
    thumbUrls.set(key, URL.createObjectURL(png));
}

/** Give a stored save the cover it was exported with. */
export async function setCover(name: string, { key }: SlotRef, png: Blob, aspect: number): Promise<void> {
    setCoverAspect(key, aspect);
    await putThumbnail(key, png);
    listChanges.emit(name);
}

const setCoverAspect = (key: string, aspect: number): void => saveString(STATE_COVER_ASPECT_PREFIX + key, String(aspect));

function getCoverAspect(key: string): number | null {
    const n = parseFloat(loadString(STATE_COVER_ASPECT_PREFIX + key) ?? '');
    return n > 0 ? n : null;
}

/** Slots whose cover is being made. */
const pendingCovers = new Set<string>();

/** Until the game leaves the page a quiet moment, as encoding a cover could make it stutter; 3 seconds at most. */
const idle = (): Promise<void> => new Promise(resolve => {
    // Not in every Safari.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 3000 });
    else setTimeout(resolve, 0);
});

async function storeCover(name: string, { key, kind }: SlotRef, snapshot: HTMLCanvasElement): Promise<void> {
    try {
        const png = await canvasToPng(snapshot);
        // The save may have been deleted meanwhile.
        if (png && getSlotKeys(name, kind).includes(key)) await putThumbnail(key, png);
    } catch (e) {
        console.error("storing a save's cover failed:", e);
    }
    pendingCovers.delete(key);
    listChanges.emit(name);
}

function getTimestamp(key: string): Date | null {
    const raw = loadString(STATE_TS_PREFIX + key);
    if (!raw) return null;
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Content fingerprint, over every byte: two states of the same game can differ
 * in very little (most of a console's memory sits still), and sampling would
 * mistake a new one for a duplicate. States run to tens of MB, so they hash a
 * 32-bit word at a time.
 */
function hashBytes(bytes: Uint8Array, kind: SaveKind): string {
    if (kind === 'save') return `${bytes.length}:fnv:${fnv1a(bytes)}`;
    const aligned = bytes.byteOffset % 4 ? bytes.slice() : bytes;
    const words = new Uint32Array(aligned.buffer, aligned.byteOffset, aligned.length >> 2);
    let h = 0x811c9dc5;
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 0x01000193);
    for (let i = words.length * 4; i < aligned.length; i++) h = Math.imul(h ^ aligned[i], 0x01000193);
    return `${bytes.length}:w:${h >>> 0}`;
}

/**
 * Fingerprints of every stored slot. Hashes are recorded in localStorage when a
 * state is written, so the common case reads no state files at all — important
 * because the autosave timer calls this on every tick and states run to tens of
 * megabytes. Slots written before hashes were persisted are read once here and
 * backfilled.
 */
async function slotHashes(gameName: string, kind: SaveKind): Promise<Set<string>> {
    const hashes = new Set<string>();
    const missing: string[] = [];
    for (const key of getSlotKeys(gameName, kind)) {
        const stored = loadString(STATE_HASH_PREFIX + key);
        if (stored) hashes.add(stored);
        else missing.push(key);
    }
    for (const key of missing) {
        const bytes = await getStateBytes(key, kind);
        if (!bytes) continue;
        const hash = hashBytes(bytes, kind);
        saveString(STATE_HASH_PREFIX + key, hash);
        hashes.add(hash);
    }
    return hashes;
}

/** True when every byte is the same — a battery save the game never wrote to
 *  (cores fill fresh save RAM with 0x00 or 0xFF). Not worth keeping. */
export function isBlankSave(bytes: Uint8Array): boolean {
    const first = bytes[0];
    for (let i = 1; i < bytes.length; i++) if (bytes[i] !== first) return false;
    return true;
}

export async function deleteAllStates(gameName: string): Promise<void> {
    await Promise.all((Object.keys(KINDS) as SaveKind[]).map(kind => commitSlots(gameName, kind, [])));
}

async function fetchKind(gameName: string, kind: SaveKind): Promise<SaveState[]> {
    const rows = await Promise.all(getSlotKeys(gameName, kind).map(async (key): Promise<SaveState | null> => {
        if (!await readSlotFile(key, dataExt(kind))) return null;
        return {
            key,
            kind,
            savedAt: getTimestamp(key),
            thumbnail: await getThumbnailUrl(key),
            coverPending: pendingCovers.has(key),
            coverAspect: getCoverAspect(key),
        };
    }));
    return rows.filter(r => r !== null).reverse();
}

/** List a game's states and save files, newest first. Only checks that each
 *  data file exists and resolves thumbnail URLs — bytes are read on load or
 *  download. */
export async function fetchStates(gameName: string): Promise<SaveState[]> {
    const [states, saves] = await Promise.all([fetchKind(gameName, 'state'), fetchKind(gameName, 'save')]);
    const time = (s: SaveState) => s.savedAt?.getTime() ?? -Infinity;
    // Stable sort: rows without a timestamp keep their slot order.
    return [...states, ...saves].sort((a, b) => time(b) - time(a));
}

export const removeState = (gameName: string, { key, kind }: SlotRef): Promise<void> =>
    commitSlots(gameName, kind, getSlotKeys(gameName, kind).filter(k => k !== key));
