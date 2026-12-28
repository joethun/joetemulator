/** 32-bit FNV-1a over every byte. Pass a subarray to hash a region in place. */
export function fnv1a(bytes: Uint8Array): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
    return h >>> 0;
}

/** Run an async load once and share its promise. A failure isn't kept, so the next call retries. */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
    const loadKey = oncePerKey(load);
    return () => loadKey('');
}

/** `once`, for each key. */
export function oncePerKey<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
    const loaded = new Map<string, Promise<T>>();
    return key => {
        let promise = loaded.get(key);
        if (!promise) {
            promise = load(key).catch(e => { loaded.delete(key); throw e; });
            loaded.set(key, promise);
        }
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

/** An object without one of its keys. */
export function omit<K extends PropertyKey, V>(record: Readonly<Record<K, V>>, key: NoInfer<K>): Record<K, V> {
    const rest = { ...record };
    delete rest[key];
    return rest;
}

export function base64ToBytes(b64: string): Uint8Array {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
