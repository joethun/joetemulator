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

/** Resolves once what a transaction did is stored. */
export function idbDone(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

/** A request's result, as a promise. */
export function idbResult<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
