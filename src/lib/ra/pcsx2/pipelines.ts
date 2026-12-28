// The GPU pipelines a game draws with. The browser takes about an eighth of a second to
// make one, and PCSX2 leaves out what needs it until then, so things showed up late the
// first time they came into view. They're kept per game, and made as it starts.

import type { PCSX2Module } from '@/lib/ra/types';
import { opfsDir, readFile, removeFiles, writeFile } from '@/lib/storage/opfs';

/** Words of the core's lists: a state, a count and a version, then the pipelines' keys. */
const HEAD = { STATE: 0, COUNT: 1, VERSION: 2, KEYS: 4 } as const;
const VERSION_WORDS = HEAD.KEYS - HEAD.VERSION;
const KEY_WORDS = 9;
const MAX_KEYS = 4096;
/** The state of a list that's there for the core to take. */
const READY = 2;

const KEEP_MS = 15_000;

const getDir = opfsDir('pcsx2');
const fileName = (gameName: string) => `${gameName}.pipelines`;

/** The keys in a list, each by its words. */
function byWords(list: Uint32Array): Map<string, Uint32Array> {
    const keys = new Map<string, Uint32Array>();
    for (let i = 0; i + KEY_WORDS <= list.length; i += KEY_WORDS) {
        const key = list.subarray(i, i + KEY_WORDS);
        keys.set(key.join(), key);
    }
    return keys;
}

export class PCSX2Pipelines {
    /** Keys by their words: those of this session first, then the ones stored. */
    private keys = new Map<string, Uint32Array>();
    /** What the keys mean to the core that made them. It ignores those of another. */
    private version = '';
    private read = 0;
    private timer: ReturnType<typeof setInterval> | null = null;
    private writing: Promise<void> = Promise.resolve();

    constructor(private readonly mod: PCSX2Module, private readonly gameName: string) {}

    /** Hand the core the stored ones. Call before it starts. */
    async start(): Promise<void> {
        try { await this.give(); }
        // The game runs without, too.
        catch (e) { console.warn("PCSX2's pipelines weren't read:", e); }
        this.timer = setInterval(() => this.keep(), KEEP_MS);
    }

    /** Call while the core's memory is still there. */
    dispose(): void {
        if (!this.timer) return;
        clearInterval(this.timer);
        this.keep();
    }

    private words(pointer: number): Uint32Array {
        return new Uint32Array(this.mod.wasmMemory.buffer, pointer >>> 0, HEAD.KEYS + KEY_WORDS * MAX_KEYS);
    }

    private async give(): Promise<void> {
        const file = await readFile(await getDir(), fileName(this.gameName));
        if (!file || file.size % 4) return;
        const stored = new Uint32Array(await file.arrayBuffer());
        const keys = stored.subarray(VERSION_WORDS, VERSION_WORDS + KEY_WORDS * MAX_KEYS);
        this.version = stored.subarray(0, VERSION_WORDS).join();
        this.keys = byWords(keys);

        const list = this.words(this.mod._pcsx2web_tfx_prewarm());
        list.set(stored.subarray(0, VERSION_WORDS), HEAD.VERSION);
        list.set(keys, HEAD.KEYS);
        Atomics.store(list, HEAD.COUNT, Math.floor(keys.length / KEY_WORDS));
        Atomics.store(list, HEAD.STATE, READY);
    }

    /** Store the ones the game used that aren't yet. */
    private keep(): void {
        const log = this.words(this.mod._pcsx2web_tfx_log());
        const count = Math.min(Atomics.load(log, HEAD.COUNT), MAX_KEYS);
        // The log starts over when the GPU was lost.
        if (count === this.read) return;
        this.read = count;
        const version = log.slice(HEAD.VERSION, HEAD.KEYS);
        if (version.join() !== this.version) this.keys.clear();
        this.version = version.join();
        const used = byWords(log.slice(HEAD.KEYS, HEAD.KEYS + count * KEY_WORDS));
        if ([...used.keys()].every(id => this.keys.has(id))) return;

        this.keys = new Map([...new Map([...used, ...this.keys])].slice(0, MAX_KEYS));
        const out = new Uint32Array(VERSION_WORDS + this.keys.size * KEY_WORDS);
        out.set(version);
        [...this.keys.values()].forEach((key, i) => out.set(key, VERSION_WORDS + i * KEY_WORDS));
        this.writing = this.writing
            .then(async () => writeFile(await getDir(), fileName(this.gameName), new Uint8Array(out.buffer)))
            .catch(e => console.warn("PCSX2's pipelines weren't stored:", e));
    }
}

export const deletePipelines = async (gameName: string): Promise<void> =>
    removeFiles(await getDir(), [fileName(gameName)]);
