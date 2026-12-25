import { loadJSON, saveJSON, loadString, saveString, removeKey } from '@/lib/local-storage';
import { createListeners, dataUrlToBytes, fnv1a, groupBy, once, openExistingDB } from '@/lib/utils';
import { opfsDir, readFile, removeFiles, writeFile } from '@/lib/opfs';
import { fileExt, looksLikeZip } from '@/lib/files';
import { canvasToPng, DEFAULT_COVER_ASPECT } from '@/lib/snapshot';
import { buildZip, openZipEntry, readZipDirectory } from '@/lib/zip';
import { gciToSaves, isSavesZip } from '@/lib/ra/dolphin-saves';
import { isTitleSavesZip } from '@/lib/ra/n3ds-saves';
import { CARD_BYTES } from '@/lib/ra/pcsx2';

const STATE_TS_PREFIX = 'ejs_state_ts_';
const STATE_COVER_ASPECT_PREFIX = 'ejs_state_cover_aspect_';
const STATE_HASH_PREFIX = 'ejs_state_hash_';
const STATE_CORE_PREFIX = 'ejs_state_core_';
const META_PREFIXES = [STATE_TS_PREFIX, STATE_COVER_ASPECT_PREFIX, STATE_HASH_PREFIX, STATE_CORE_PREFIX];
const SLOT_PREFIX = 'ejs_slots_';
const SAVE_SLOT_PREFIX = 'ejs_savs_';

/** A save/load that happened, for the transient on-screen icon. `source`
 *  distinguishes user-triggered actions from the autosave/autoload timers, which
 *  the user can silence independently in settings. */
export interface SaveEvent {
    type: 'save' | 'load';
    source: 'manual' | 'auto';
}

const saveEvents = createListeners<SaveEvent>();
export const subscribeSaveEvents = saveEvents.subscribe;
export const announceSaveEvent = saveEvents.emit;

/** Tells which game's list of saves has changed. */
const listChanges = createListeners<string>();
export const subscribeSaves = listChanges.subscribe;

const MAX_SLOTS = 10;

// State bytes, thumbnails and achievement progress are files in OPFS, one set
// per slot key. The per-slot metadata (slot manifest, timestamp, hash, cover
// aspect) stays in localStorage: it's tiny, and the autosave duplicate check
// reads it every tick without touching the state files.
const STATE_EXT = '.state';
/** A snapshot of the game's battery save (its SAVE_RAM), as a raw .sav, or of what a disc's game saved (DiscSaves). */
const SAVE_EXT = '.sav';
const THUMB_EXT = '.thumb.png';
/** RetroAchievements progress captured with a state (rc_client_serialize_progress). */
const CHEEVOS_EXT = '.rc';
const SLOT_EXTS = [STATE_EXT, SAVE_EXT, THUMB_EXT, CHEEVOS_EXT];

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

/** IndexedDB store that held states before OPFS; read once to migrate. */
const LEGACY_DB_NAME = 'EmulatorJS-states';
const LEGACY_STORE_NAME = 'states';
const LEGACY_THUMB_SUFFIX = ':thumb';
const LEGACY_CHEEVOS_SUFFIX = ':rc';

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

// ─── OPFS files ──────────────────────────────────────────────────────────────

// Keys come from ROM file names; encoding keeps any character OPFS rejects
// (path separators) out of the file name.
const slotFile = (key: string, ext: string) => encodeURIComponent(key) + ext;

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

// ─── IndexedDB migration ─────────────────────────────────────────────────────

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function toBytes(data: unknown): Uint8Array | null {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (data && typeof data === 'object' && 'data' in data) {
        const d = (data as { data: unknown }).data;
        if (d instanceof Uint8Array) return d;
        if (d instanceof ArrayBuffer) return new Uint8Array(d);
    }
    return null;
}

/** OPFS file name and contents for a legacy IndexedDB entry, or null if unusable. */
function legacyEntryToFile(key: string, value: unknown): { name: string; data: Blob | Uint8Array } | null {
    if (key.endsWith(LEGACY_THUMB_SUFFIX)) {
        // Thumbnails were PNG data URLs.
        const bytes = typeof value === 'string' ? dataUrlToBytes(value) : null;
        if (!bytes) return null;
        return {
            name: slotFile(key.slice(0, -LEGACY_THUMB_SUFFIX.length), THUMB_EXT),
            data: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
        };
    }
    const bytes = toBytes(value);
    if (!bytes) return null;
    return key.endsWith(LEGACY_CHEEVOS_SUFFIX)
        ? { name: slotFile(key.slice(0, -LEGACY_CHEEVOS_SUFFIX.length), CHEEVOS_EXT), data: bytes }
        : { name: slotFile(key, STATE_EXT), data: bytes };
}

/**
 * Move states saved before OPFS out of IndexedDB. Each entry is deleted as soon
 * as its copy lands, so the two stores never both hold a large state; whatever
 * fails stays put and is retried on the next page load.
 */
async function migrateFromIndexedDB(dir: FileSystemDirectoryHandle): Promise<void> {
    const db = await openExistingDB(LEGACY_DB_NAME).catch(() => null);
    if (!db) return;
    let failed = false;
    try {
        if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
            const store = () => db.transaction(LEGACY_STORE_NAME, 'readwrite').objectStore(LEGACY_STORE_NAME);
            const keys = await idbReq(store().getAllKeys());
            for (const key of keys) {
                try {
                    // One entry in memory at a time; the OPFS write ends the
                    // transaction, so each step opens its own.
                    const file = legacyEntryToFile(String(key), await idbReq(store().get(key)));
                    if (file) await writeFile(dir, file.name, file.data);
                    await idbReq(store().delete(key));
                } catch (e) {
                    failed = true;
                    console.error('save state migration failed:', key, e);
                }
            }
        }
    } catch (e) {
        failed = true;
        console.error('save state migration failed:', e);
    } finally {
        db.close();
    }
    if (!failed) indexedDB.deleteDatabase(LEGACY_DB_NAME);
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
    const file = await readSlotFile(key, THUMB_EXT);
    if (!file) return null;
    const url = URL.createObjectURL(file);
    thumbUrls.set(key, url);
    return url;
}

async function putThumbnail(key: string, png: Blob): Promise<void> {
    await writeFile(await getDir(), slotFile(key, THUMB_EXT), png);
    thumbUrls.set(key, URL.createObjectURL(png));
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

const BUNDLE_STATE_ENTRY = 'state.bin';
const BUNDLE_THUMB_ENTRY = 'thumb.png';

/**
 * Battery-save extensions other emulators write: .sav (most), .srm
 * (RetroArch), .dsv (DeSmuME), .eep/.fla/.sra/.mpk (N64 by chip), .mcr/.mcd
 * (PlayStation memory cards), .ps2 (PCSX2 memory cards), .bkr/.brm (Saturn/Sega
 * CD backup RAM).
 */
const SAVE_FILE_EXTS = new Set(['sav', 'srm', 'dsv', 'eep', 'fla', 'sra', 'mpk', 'mcr', 'mcd', 'ps2', 'bkr', 'brm']);

async function unpackImportFile(file: File): Promise<{ kind: SaveKind; data: Uint8Array; thumbnail: Blob | null }> {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (SAVE_FILE_EXTS.has(fileExt(file.name))) {
        return { kind: 'save', data: bytes, thumbnail: null };
    }
    if (fileExt(file.name) === 'gci') {
        return { kind: 'save', data: await gciToSaves(bytes), thumbnail: null };
    }
    if (!looksLikeZip(bytes.subarray(0, 4))) {
        return { kind: 'state', data: bytes, thumbnail: null };
    }
    const entries = await readZipDirectory(file);
    const paths = entries?.map(e => e.path) ?? [];
    // A GameCube, Wii or 3DS save, as downloadState makes them.
    if (isSavesZip(paths) || isTitleSavesZip(paths)) return { kind: 'save', data: bytes, thumbnail: null };
    const stateEntry = entries?.find(e => e.path === BUNDLE_STATE_ENTRY);
    if (!entries || !stateEntry) throw new Error('invalid bundle: missing state');
    const state = new Uint8Array(await new Response(await openZipEntry(file, stateEntry)).arrayBuffer());
    const thumbEntry = entries.find(e => e.path === BUNDLE_THUMB_ENTRY);
    const thumbnail = thumbEntry
        ? new Blob([await new Response(await openZipEntry(file, thumbEntry)).arrayBuffer()], { type: 'image/png' })
        : null;
    return { kind: 'state', data: state, thumbnail };
}

/** Import a save state (raw or bundle) or a save file (by extension, e.g.
 *  .sav/.srm/.gci). Resolves to the kind it was stored as, or null for a duplicate. */
export async function importState(gameName: string, file: File): Promise<SaveKind | null> {
    const { kind, data, thumbnail } = await unpackImportFile(file);
    const slot = await storeSave(gameName, { kind, bytes: data, savedAt: new Date(file.lastModified || Date.now()) });
    if (!slot) return null;
    if (thumbnail) {
        setCoverAspect(slot.key, await measureImageAspect(thumbnail) ?? DEFAULT_COVER_ASPECT);
        await putThumbnail(slot.key, thumbnail);
        listChanges.emit(gameName);
    }
    return kind;
}

async function measureImageAspect(image: Blob): Promise<number | null> {
    try {
        const bitmap = await createImageBitmap(image);
        const aspect = bitmap.width > 0 && bitmap.height > 0 ? bitmap.width / bitmap.height : null;
        bitmap.close();
        return aspect;
    } catch {
        return null;
    }
}

function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    URL.revokeObjectURL(url);
}

/** A download's name, less its extension. Says what it is, as a save would otherwise pass for the game itself. */
function downloadName(gameName: string, { kind, savedAt }: SaveState): string {
    const date = savedAt
        ? savedAt.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            .replace(/[/:,]/g, '').replace(/\s+/g, ' ').trim()
        : 'Unknown';
    return `${gameName} - ${kind === 'save' ? 'In-Game Save' : 'Save State'} - ${date}`;
}

export async function downloadState(gameName: string, slot: SaveState): Promise<void> {
    const { key, kind } = slot;
    const name = downloadName(gameName, slot);
    if (kind === 'save') {
        // Raw, as other emulators have them. GameCube, Wii and 3DS saves are zips of a game's files (SaveFiles).
        const save = await getStateBytes(key, 'save');
        if (!save) return;
        const ext = looksLikeZip(save.subarray(0, 4)) ? '.zip' : save.length === CARD_BYTES ? '.ps2' : SAVE_EXT;
        triggerDownload(new Blob([save as Uint8Array<ArrayBuffer>]), `${name}${ext}`);
        return;
    }
    const [state, thumb] = await Promise.all([
        getStateBytes(key),
        readSlotFile(key, THUMB_EXT),
    ]);
    if (!state) return;

    if (thumb) {
        const blob = buildZip([
            { path: BUNDLE_STATE_ENTRY, data: state },
            { path: BUNDLE_THUMB_ENTRY, data: new Uint8Array(await thumb.arrayBuffer()) },
        ]);
        triggerDownload(blob, `${name}.zip`);
    } else {
        triggerDownload(new Blob([state as Uint8Array<ArrayBuffer>]), `${name}.state`);
    }
}

export function fmtTime(d: Date | null): string {
    if (!d) return 'Unknown';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

const DAY_MS = 86400000;

export function groupByDay(states: SaveState[]): Array<{ label: string; items: SaveState[] }> {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const labelFor = (s: SaveState): string => {
        if (!s.savedAt) return 'Unknown';
        const day = new Date(s.savedAt.getFullYear(), s.savedAt.getMonth(), s.savedAt.getDate()).getTime();
        return day === today ? 'Today'
            : day === today - DAY_MS ? 'Yesterday'
            : s.savedAt.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    };
    return Array.from(groupBy(states, labelFor), ([label, items]) => ({ label, items }));
}
