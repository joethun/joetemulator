import type { Game } from '@/types';

/** 32-bit FNV-1a over every byte. Pass a subarray to hash a region in place. */
export function fnv1a(bytes: Uint8Array): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
    return h >>> 0;
}

/** Run an async load once and share its promise. A failure isn't kept, so the next call retries. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
    let promise: Promise<T> | null = null;
    return () => {
        promise ??= load().catch(e => { promise = null; throw e; });
        return promise;
    };
}

/** A signal: `emit` tells everyone subscribed. With nothing to pass on, `subscribe` fits useSyncExternalStore as is. */
export function createListeners<T = void>() {
    const listeners = new Set<(value: T) => void>();
    return {
        subscribe: (cb: (value: T) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
        emit: (value: T) => listeners.forEach(cb => cb(value)),
    };
}

export const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '');

// "(USA)", "(En,Ja,Fr)", "[!]", … but not "(Disc 2)", which tells apart discs added one by one.
const NAME_TAG = /\s*(?:\((?!(?:dis[ck]|cd|side)\s*(?:\d|[a-f]\b))(?:[^()]|\([^()]*\))*\)|\[[^[\]]*\])/gi;

// "Legend of Zelda, The - Ocarina of Time": rom sets put a leading article last, for sorting.
const TRAILING_ARTICLE = /(^| [-+~] )((?:(?! [-+~] ).)+), (The|An?|Les?|La|L'|Der|Die|Das|El|Los|Las|Il|Het)(?= [-+~(]|$)/g;

/** A game's title from its file's name: "Pokemon X (USA) (En,Ja,Fr)" -> "Pokemon X". Cleaning a clean one changes nothing. */
export const cleanTitle = (name: string): string =>
    name.replace(NAME_TAG, '').trim().replace(TRAILING_ARTICLE, (_, before: string, title: string, article: string) =>
        `${before}${article}${article.endsWith("'") ? '' : ' '}${title}`) || name;

/** What every way of writing a game's name has in common, to find it in another list by: no tags, accents, punctuation or "and". */
export const titleKey = (name: string): string =>
    cleanTitle(name).replace(/\([^()]*\)/g, '').normalize('NFD').replace(/\p{M}/gu, '')
        .toLowerCase().replace(/\band\b|[^a-z0-9]+/g, '');

/** Group items into a Map keyed by `keyOf`, preserving first-seen key order and push order. */
export function groupBy<T, K>(items: Iterable<T>, keyOf: (item: T) => K): Map<K, T[]> {
    const map = new Map<K, T[]>();
    for (const item of items) {
        const key = keyOf(item);
        const arr = map.get(key);
        if (arr) arr.push(item);
        else map.set(key, [item]);
    }
    return map;
}

/** Canonical base name keying a game's save states / SRAM: the ROM filename
 * without extension, falling back to the title. Must stay in sync across every
 * call site, so derive it here rather than inlining `stripExt(fileName || title)`. */
export const gameSaveName = (game: { fileName?: string; title?: string }): string =>
    stripExt(game.fileName || game.title || '');

/** Every stored file name a game owns: all disc names for a multi-disc game
 * (index 0 is `fileName`), else the single rom file. Duplicate checks key on
 * this, so derive it here rather than inlining the fallback chain. */
export const gameFileNames = (game: { fileName?: string; discNames?: string[] }): string[] =>
    game.discNames ?? (game.fileName ? [game.fileName] : []);

/** The user picked this cover themselves, so an automatic one must not replace it. */
export const hasCustomCover = (game: Game): boolean =>
    !!game.coverArt && game.coverArt !== game.autoCoverArt;

/** The change that gives a game its automatic cover. A custom cover stays in front of it. */
export const autoCoverPatch = (game: Game, cover: string): Partial<Game> => hasCustomCover(game)
    ? { autoCoverArt: cover }
    : { coverArt: cover, autoCoverArt: cover, coverArtFit: game.coverArtFit || 'cover' };

export function base64ToBytes(b64: string): Uint8Array {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
    const i = dataUrl.indexOf('base64,');
    if (i < 0) return null;
    try { return base64ToBytes(dataUrl.slice(i + 7)); }
    catch { return null; }
}

/** Open an IndexedDB database if it exists, without creating it: resolves null
 *  when there is no such database (or no IndexedDB at all). */
export function openExistingDB(name: string): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return resolve(null);
        const req = indexedDB.open(name);
        // Only fires when the database doesn't exist yet.
        req.onupgradeneeded = () => req.transaction?.abort();
        req.onerror = () => req.error?.name === 'AbortError' ? resolve(null) : reject(req.error);
        req.onsuccess = () => resolve(req.result);
    });
}
