// Files served as they are from public/, which the bundler doesn't know of.

export async function fetchBytes(url: string): Promise<ArrayBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.arrayBuffer();
}

/** Run a classic script. */
export function runScript(src: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`Failed to load ${src}`));
        document.head.append(script);
    });
}

/** Side-load a classic script (once per page) and resolve with the global it defines. */
export async function loadGlobalScript<K extends keyof Window>(src: string, name: K): Promise<NonNullable<Window[K]>> {
    if (!window[name]) await runScript(src);
    const value = window[name];
    if (!value) throw new Error(`${src} loaded but did not expose ${String(name)}`);
    return value;
}
