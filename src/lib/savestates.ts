import { loadJSON, saveJSON, loadString, saveString, removeKey } from '@/lib/local-storage';
import { afterPaint, dataUrlToBytes, fnv1a, groupBy, once, openExistingDB } from '@/lib/utils';
import { opfsDir, readFile, removeFiles, writeFile } from '@/lib/opfs';
import { fileExt, looksLikeZip } from '@/lib/files';
import { buildZip, openZipEntry, readZipDirectory } from '@/lib/zip';
import { gciToSaves, isSavesZip } from '@/lib/ra/dolphin-saves';
import { isTitleSavesZip } from '@/lib/ra/n3ds-saves';
import { CARD_BYTES } from '@/lib/ra/pcsx2';

const STATE_TS_PREFIX = 'ejs_state_ts_';
const STATE_COVER_ASPECT_PREFIX = 'ejs_state_cover_aspect_';
const STATE_HASH_PREFIX = 'ejs_state_hash_';
const SLOT_PREFIX = 'ejs_slots_';
const SAVE_SLOT_PREFIX = 'ejs_savs_';

export const SAVE_STATE_THUMBNAIL_EVENT = 'savestate_thumbnail';
export const EMULATOR_NOTIFICATION_EVENT = 'emulator_notification';

/** A save/load that happened, for the transient on-screen icon. `source`
 *  distinguishes user-triggered actions from the autosave/autoload timers, which
 *  the user can silence independently in settings. */
export interface EmulatorNotificationDetail {
    type: 'save' | 'load';
    source: 'manual' | 'auto';
}

export function notifyEmulator(detail: EmulatorNotificationDetail): void {
    window.dispatchEvent(new CustomEvent(EMULATOR_NOTIFICATION_EVENT, { detail }));
}

export const parseEmulatorNotificationEvent = (e: Event): EmulatorNotificationDetail | null =>
    (e as CustomEvent<EmulatorNotificationDetail>).detail ?? null;

interface SaveStateThumbnailDetail {
    gameName: string;
    key: string;
    phase: 'pending' | 'ready';
    thumbnail?: string | null;
    coverAspect?: number | null;
}

export function parseSaveStateThumbnailEvent(
    e: Event,
    gameName: string,
): SaveStateThumbnailDetail | null {
    const detail = (e as CustomEvent<SaveStateThumbnailDetail>).detail;
    if (detail?.gameName !== gameName || !detail.key) return null;
    return detail;
}

const MAX_SLOTS = 10;
/** Stored covers are normalized to this width; height scales with the canvas aspect. */
const COVER_TARGET_WIDTH = 512;
const COVER_MAX_WIDTH = 768;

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

export interface SaveState {
    key: string;
    kind: SaveKind;
    savedAt: Date | null;
    /** Object URL of the cover thumbnail. */
    thumbnail: string | null;
    /** Width / height of the cover image, for placeholders before a thumb exists. */
    coverAspect: number | null;
}

interface SlotManifest { slots: string[]; nextIndex: number; }

const EMPTY_MANIFEST: SlotManifest = { slots: [], nextIndex: 0 };

const getManifest = (name: string, kind: SaveKind): SlotManifest =>
    loadJSON(manifestKey(name, kind), EMPTY_MANIFEST);

const saveManifest = (name: string, m: SlotManifest, kind: SaveKind): void =>
    saveJSON(manifestKey(name, kind), m);

/**
 * Persist a new manifest and delete the data (state files, localStorage meta) of
 * every slot that fell out of it — otherwise evicted slots would orphan their
 * files forever. All slot-list mutations must go through here.
 */
async function commitManifest(name: string, next: SlotManifest, kind: SaveKind): Promise<void> {
    const prev = getManifest(name, kind);
    saveManifest(name, next, kind);
    const kept = new Set(next.slots);
    const evicted = prev.slots.filter(k => !kept.has(k));
    if (!evicted.length) return;
    for (const key of evicted) {
        clearSlotMeta(key);
        forgetThumbnail(key);
    }
    try { await removeFiles(await getDir(), evicted.flatMap(key => SLOT_EXTS.map(ext => slotFile(key, ext)))); }
    catch (e) { console.error('failed to delete evicted states:', e); }
}

export const getSlotKeys = (name: string, kind: SaveKind = 'state') => getManifest(name, kind).slots;

/** Slot list with `key` moved/added to the newest position, capped at MAX_SLOTS. */
const withSlot = (m: SlotManifest, key: string): string[] =>
    [...m.slots.filter(s => s !== key), key].slice(-MAX_SLOTS);

/** Claim the slot for a new save, evicting the oldest when full, and date it now. */
export function claimSlot(name: string, kind: SaveKind = 'state'): string {
    const m = getManifest(name, kind);
    const key = `${name}${dataExt(kind)}${m.nextIndex}`;
    void commitManifest(name, {
        slots: withSlot(m, key),
        nextIndex: (m.nextIndex + 1) % MAX_SLOTS,
    }, kind);
    stampSlot(key);
    return key;
}

function stampSlot(key: string, at = new Date()): void {
    saveString(STATE_TS_PREFIX + key, at.toISOString());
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

/** Store a slot's bytes. Resolves false if the write didn't land. */
export async function putStateBytes(key: string, bytes: Uint8Array, kind: SaveKind = 'state'): Promise<boolean> {
    try {
        const stored = kind === 'state' && bytes.length >= COMPRESS_FROM_BYTES
            // PCSX2's are zips already.
            && !looksLikeZip(bytes) ? await pipeBytes(bytes, new CompressionStream('gzip')) : bytes;
        await writeFile(await getDir(), slotFile(key, dataExt(kind)), stored);
    }
    catch (e) { console.error('write state failed:', e); return false; }
    // Fingerprint only a state that actually landed: a hash left behind by a
    // failed write would make the next identical autosave look like a
    // duplicate and get silently skipped.
    stampHash(key, bytes, kind);
    return true;
}

export async function getStateCheevosProgress(key: string): Promise<Uint8Array | null> {
    try { return await readSlotBytes(key, CHEEVOS_EXT); }
    catch (e) { console.error('read achievement progress failed:', e); return null; }
}

/** Store (or, with null, clear) the achievement progress for a slot. Always
 *  written alongside the state so a reused slot never keeps stale progress. */
export async function putStateCheevosProgress(key: string, progress: Uint8Array | null): Promise<void> {
    try {
        if (progress) await writeFile(await getDir(), slotFile(key, CHEEVOS_EXT), progress);
        else await removeFiles(await getDir(), [slotFile(key, CHEEVOS_EXT)]);
    } catch (e) {
        console.error('write achievement progress failed:', e);
    }
}

// ─── Thumbnails ──────────────────────────────────────────────────────────────

// Object URLs by slot key. A thumbnail written this session points at its
// in-memory blob, so overwriting the file never invalidates a URL still shown.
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

/** Store a slot's thumbnail and return its object URL. */
async function putStateThumbnail(key: string, png: Blob, aspect: number): Promise<string> {
    stampCoverAspect(key, aspect);
    await writeFile(await getDir(), slotFile(key, THUMB_EXT), png);
    forgetThumbnail(key);
    const url = URL.createObjectURL(png);
    thumbUrls.set(key, url);
    return url;
}

/** Placeholder aspect when no cover exists yet for a slot. */
export const DEFAULT_COVER_ASPECT = 4 / 3;

export function stampCoverAspect(key: string, aspect: number): void {
    if (!(aspect > 0)) return;
    saveString(STATE_COVER_ASPECT_PREFIX + key, String(aspect));
}

function getCoverAspect(key: string): number | null {
    const n = parseFloat(loadString(STATE_COVER_ASPECT_PREFIX + key) ?? '');
    return n > 0 ? n : null;
}

/** Drop the per-slot localStorage metadata (timestamp, cover aspect, content hash). */
function clearSlotMeta(key: string): void {
    removeKey(STATE_TS_PREFIX + key);
    removeKey(STATE_COVER_ASPECT_PREFIX + key);
    removeKey(STATE_HASH_PREFIX + key);
}

function dispatchThumbnail(detail: SaveStateThumbnailDetail): void {
    window.dispatchEvent(new CustomEvent(SAVE_STATE_THUMBNAIL_EVENT, { detail }));
}

/**
 * Whether drawImage works on a WebGL canvas. With Vulkan turned on by itself,
 * some Chromium browsers copy nothing, and lose the canvas's frame in trying,
 * so this finds out, once, on a canvas of its own.
 */
let webGLCopies: boolean | null = null;
const canCopyWebGL = (): boolean => webGLCopies ??= testWebGLCopy();

function testWebGLCopy(): boolean {
    const probe = document.createElement('canvas');
    const copy = document.createElement('canvas');
    probe.width = probe.height = copy.width = copy.height = 1;
    const gl = probe.getContext('webgl');
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    if (!gl || !ctx) return true;
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    ctx.drawImage(probe, 0, 0);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ctx.getImageData(0, 0, 1, 1).data[3] !== 0;
}

/** Part of a WebGL canvas, read back through its own context. Null if it has none. */
function readWebGL(source: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement | null {
    // Returns the context the core already made, or null when it made the other kind.
    const gl = (source.getContext('webgl2') ?? source.getContext('webgl')) as WebGL2RenderingContext | null;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!gl || !ctx) return null;

    const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const isWebGL2 = gl instanceof WebGL2RenderingContext;
    const packBuffer = isWebGL2 ? gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) : null;
    const image = ctx.createImageData(w, h);
    const rows = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    // WebGL counts rows from the bottom.
    gl.readPixels(x, source.height - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rows);
    // The core carries on drawing with this context.
    if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, packBuffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

    const stride = w * 4;
    for (let row = 0; row < h; row++) {
        image.data.set(rows.subarray((h - 1 - row) * stride, (h - row) * stride), row * stride);
    }
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    ctx.putImageData(image, 0, 0);
    return out;
}

/**
 * Snapshot the GL canvas synchronously. Must run while the canvas is still
 * alive; the returned offscreen canvas survives the core being destroyed.
 * `filled` means the whole source is picture; otherwise bars that don't fit
 * `aspect` are cropped off.
 */
export function snapshotCover(
    source: HTMLCanvasElement,
    aspect: number,
    filled = false,
): HTMLCanvasElement | null {
    const srcW = source.width;
    const srcH = source.height;
    if (!(srcW > 0 && srcH > 0 && aspect > 0)) return null;

    // A filled canvas is drawn whole: stretching it to `aspect` undoes how it was squeezed in.
    const srcAspect = filled ? aspect : srcW / srcH;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (srcAspect > aspect) {
        sw = srcH * aspect;
        sx = (srcW - sw) / 2;
    } else if (srcAspect < aspect) {
        sh = srcW / aspect;
        sy = (srcH - sh) / 2;
    }

    const w = Math.min(COVER_MAX_WIDTH, Math.max(COVER_TARGET_WIDTH, Math.round(sw)));
    const h = Math.max(1, Math.round(w / aspect));

    try {
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        // In memory: some browsers can't copy Dolphin's canvas to one on the GPU, and
        // leave it empty.
        const ctx = out.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = false;
        const pixels = filled || canCopyWebGL() ? null
            : readWebGL(source, Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh));
        if (pixels) ctx.drawImage(pixels, 0, 0, w, h);
        else ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
        return out;
    } catch {
        return null;
    }
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise(resolve => {
        try { canvas.toBlob(resolve, 'image/png'); }
        catch { resolve(null); }
    });
}

/** Run after save I/O finishes and a couple of frames have rendered (avoids hitching). */
function deferThumbnailEncode(task: () => void): void {
    const run = () => { afterPaint(task); };
    if (typeof requestIdleCallback !== 'undefined') requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 0);
}

async function encodeAndPersistThumbnail(
    key: string,
    gameName: string,
    snapshot: HTMLCanvasElement,
): Promise<void> {
    const aspect = snapshot.width / snapshot.height;
    const png = await canvasToPng(snapshot);
    let url: string | null = null;
    if (png) {
        try { url = await putStateThumbnail(key, png, aspect); }
        catch { /* still notify so UI leaves pending state */ }
    }
    dispatchThumbnail({
        gameName, key, phase: 'ready',
        thumbnail: url,
        coverAspect: url ? aspect : getCoverAspect(key),
    });
}

/**
 * Give a slot its cover. The encode waits for a quiet moment in the game;
 * `onExit` it runs straight away and is awaited, since the page is about to
 * reload and a deferred callback wouldn't fire in time.
 */
export async function saveStateThumbnail(
    key: string,
    gameName: string,
    snapshot: HTMLCanvasElement | null,
    onExit: boolean,
): Promise<void> {
    if (!snapshot) return;
    dispatchThumbnail({ gameName, key, phase: 'pending' });
    if (onExit) await encodeAndPersistThumbnail(key, gameName, snapshot);
    else deferThumbnailEncode(() => { void encodeAndPersistThumbnail(key, gameName, snapshot); });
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

/** Record a slot's fingerprint, and return it. */
function stampHash(key: string, bytes: Uint8Array, kind: SaveKind): string {
    const hash = hashBytes(bytes, kind);
    saveString(STATE_HASH_PREFIX + key, hash);
    return hash;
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
        hashes.add(stampHash(key, bytes, kind));
    }
    return hashes;
}

export const isStateDuplicate = async (gameName: string, incoming: Uint8Array, kind: SaveKind = 'state'): Promise<boolean> =>
    (await slotHashes(gameName, kind)).has(hashBytes(incoming, kind));

/** True when every byte is the same — a battery save the game never wrote to
 *  (cores fill fresh save RAM with 0x00 or 0xFF). Not worth keeping. */
export function isBlankSave(bytes: Uint8Array): boolean {
    const first = bytes[0];
    for (let i = 1; i < bytes.length; i++) if (bytes[i] !== first) return false;
    return true;
}

export async function deleteAllStates(gameName: string): Promise<void> {
    await Promise.all((Object.keys(KINDS) as SaveKind[]).map(async kind => {
        await commitManifest(gameName, EMPTY_MANIFEST, kind);
        removeKey(manifestKey(gameName, kind));
    }));
}

async function fetchKind(gameName: string, kind: SaveKind): Promise<SaveState[]> {
    const rows = await Promise.all(getSlotKeys(gameName, kind).map(async (key): Promise<SaveState | null> => {
        if (!await readSlotFile(key, dataExt(kind))) return null;
        return {
            key,
            kind,
            savedAt: getTimestamp(key),
            thumbnail: await getThumbnailUrl(key),
            coverAspect: getCoverAspect(key),
        };
    }));
    return rows.filter((r): r is SaveState => r !== null).reverse();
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

export async function removeState(key: string, gameName: string, kind: SaveKind): Promise<void> {
    const m = getManifest(gameName, kind);
    await commitManifest(gameName, { ...m, slots: m.slots.filter(s => s !== key) }, kind);
}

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
 *  .sav/.srm/.gci). Resolves to the kind it was stored as. */
export async function importState(gameName: string, file: File): Promise<SaveKind> {
    const { kind, data: incoming, thumbnail } = await unpackImportFile(file);
    if (await isStateDuplicate(gameName, incoming, kind)) throw new Error('duplicate');

    const key = `${gameName}${dataExt(kind)}_imported_${Date.now()}`;
    if (!await putStateBytes(key, incoming, kind)) throw new Error('state storage unavailable');

    const m = getManifest(gameName, kind);
    await commitManifest(gameName, { ...m, slots: withSlot(m, key) }, kind);
    stampSlot(key, new Date(file.lastModified || Date.now()));
    if (thumbnail) {
        const aspect = await measureImageAspect(thumbnail);
        await putStateThumbnail(key, thumbnail, aspect ?? DEFAULT_COVER_ASPECT);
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

export async function downloadState(gameName: string, key: string, savedAt: Date | null, kind: SaveKind): Promise<void> {
    if (kind === 'save') {
        // Raw, under the name emulators look for next to the ROM. GameCube, Wii
        // and 3DS saves are zips of a game's files (SaveFiles).
        const save = await getStateBytes(key, 'save');
        if (!save) return;
        const ext = looksLikeZip(save.subarray(0, 4)) ? '.zip' : save.length === CARD_BYTES ? '.ps2' : SAVE_EXT;
        triggerDownload(new Blob([save as Uint8Array<ArrayBuffer>]), `${gameName}${ext}`);
        return;
    }
    const [state, thumb] = await Promise.all([
        getStateBytes(key),
        readSlotFile(key, THUMB_EXT),
    ]);
    if (!state) return;
    const datePart = savedAt
        ? savedAt.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            .replace(/[/:,]/g, '').replace(/\s+/g, ' ').trim()
        : 'Unknown';
    const baseName = `${gameName} - ${datePart}`;

    if (thumb) {
        const blob = buildZip([
            { path: BUNDLE_STATE_ENTRY, data: state },
            { path: BUNDLE_THUMB_ENTRY, data: new Uint8Array(await thumb.arrayBuffer()) },
        ]);
        triggerDownload(blob, `${baseName}.zip`);
    } else {
        triggerDownload(new Blob([state as Uint8Array<ArrayBuffer>]), `${baseName}.state`);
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
