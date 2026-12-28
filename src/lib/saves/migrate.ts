// Save states were kept in IndexedDB before OPFS. This moves the ones still there.

import { CHEEVOS_EXT, STATE_EXT, THUMB_EXT, slotFile } from '@/lib/saves/slot-files';
import { idbResult, openExistingDB } from '@/lib/storage/indexed-db';
import { writeFile } from '@/lib/storage/opfs';
import { base64ToBytes } from '@/lib/utils';

const LEGACY_DB_NAME = 'EmulatorJS-states';
const LEGACY_STORE_NAME = 'states';
const LEGACY_THUMB_SUFFIX = ':thumb';
const LEGACY_CHEEVOS_SUFFIX = ':rc';

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
    const i = dataUrl.indexOf('base64,');
    if (i < 0) return null;
    try { return base64ToBytes(dataUrl.slice(i + 7)); }
    catch { return null; }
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
export async function migrateFromIndexedDB(dir: FileSystemDirectoryHandle): Promise<void> {
    const db = await openExistingDB(LEGACY_DB_NAME).catch(() => null);
    if (!db) return;
    let failed = false;
    try {
        if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
            const store = () => db.transaction(LEGACY_STORE_NAME, 'readwrite').objectStore(LEGACY_STORE_NAME);
            const keys = await idbResult(store().getAllKeys());
            for (const key of keys) {
                try {
                    // One entry in memory at a time; the OPFS write ends the
                    // transaction, so each step opens its own.
                    const file = legacyEntryToFile(String(key), await idbResult(store().get(key)));
                    if (file) await writeFile(dir, file.name, file.data);
                    await idbResult(store().delete(key));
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
