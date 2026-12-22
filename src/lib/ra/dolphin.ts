// What the Dolphin (GameCube and Wii) core needs beyond an ordinary libretro core. Its
// build wraps the module factory (dolphin-web's startup.js), which runs
// RetroArch on a worker and boots asynchronously; its picture comes from a
// separate WebGPU worker that draws straight to our canvas. DolphinController
// puts these parts to work.
//
// scripts/cores/dolphin/build.sh builds the core and the files in ASSETS, and
// joetemulator.patch there adds the exports used by DolphinMemory and DolphinDrive.

import type { FileContents, GameFile, RomFile } from '@/lib/discs';
import { writeFile } from '@/lib/ra/fs';
import type { DolphinModule } from '@/lib/ra/types';

const ASSETS = '/cores/dolphin-webgpu/';

declare global {
    interface Window {
        /** Read by the core's startup wrapper to choose the worker-driven WebGPU mode. */
        EJS_dolphinWebGPU?: { worker: boolean };
        /** Base URL the wrapper finds `cores/dolphin-webgpu/` under. */
        EJS_pathtodata?: string;
    }
}

interface HostModule {
    startDolphinGPU(
        mod: DolphinModule,
        onFailure: (error: Error) => void,
        opts: { display: HTMLCanvasElement },
    ): Promise<unknown>;
}
interface MaddProbeModule { probeRelaxedMadd(): string }

// Served as-is from public/: the module starts workers by paths relative to itself.
const importAsset = <T>(file: string): Promise<T> =>
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ ASSETS + file);

async function hasHardwareWebGPU(): Promise<boolean> {
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        return !!adapter && !adapter.info.isFallbackAdapter;
    } catch {
        return false;
    }
}

export interface DolphinVideo {
    /** The canvas RetroArch gets; the visible one belongs to the WebGPU worker. */
    placeholder: HTMLCanvasElement;
    /** Start the renderer. Call once the module exists, before it boots. */
    start(mod: DolphinModule, onFailure: (error: Error) => void): Promise<void>;
    dispose(): void;
}

/**
 * Hand `canvas` to the core's WebGPU renderer. Null when the browser has no
 * hardware WebGPU: the core then draws in software through RetroArch, which is
 * slow. Call before creating the module, whose wrapper reads the mode.
 */
export async function openDolphinVideo(canvas: HTMLCanvasElement): Promise<DolphinVideo | null> {
    window.EJS_pathtodata = '/';
    if (!await hasHardwareWebGPU()) {
        window.EJS_dolphinWebGPU = undefined;
        return null;
    }
    window.EJS_dolphinWebGPU = { worker: true };

    // RetroArch watches its canvas for resizes, so it must be laid out, not display:none.
    const placeholder = document.createElement('canvas');
    placeholder.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:4px;height:3px';
    document.body.appendChild(placeholder);

    return {
        placeholder,
        async start(mod, onFailure) {
            const [{ startDolphinGPU }, { probeRelaxedMadd }] = await Promise.all([
                importAsset<HostModule>('host.js'),
                importAsset<MaddProbeModule>('relaxed-madd-probe.js'),
            ]);
            mod._DolphinWeb_SetFusedMadd(Number(probeRelaxedMadd() === 'fused'));
            canvas.width = 640;
            canvas.height = 480;
            await startDolphinGPU(mod, onFailure, { display: canvas });
        },
        dispose() {
            placeholder.remove();
            window.EJS_dolphinWebGPU = undefined;
        },
    };
}

/**
 * Give the core a game's discs without loading them: it reads each from a URL,
 * a part at a time. RetroArch only checks that the files exist. Returns a
 * function that lets go of them.
 */
export function streamDiscs(mod: DolphinModule, discs: RomFile[]): () => void {
    const urls = discs.flatMap(({ name, file }) => {
        if (!file) return [];
        const url = URL.createObjectURL(file);
        writeFile(mod, '/' + name, new Uint8Array(0));
        mod.cwrap('DolphinWeb_StreamFile', 'null', ['string', 'string', 'number'])('/' + name, url, file.size);
        return [url];
    });
    return () => urls.forEach(url => URL.revokeObjectURL(url));
}

/**
 * Wii games draw a wide picture into the same 640x480 as the others. Lay the
 * canvas out as a wide screen, for it to be stretched to.
 */
export function showWide(canvas: HTMLCanvasElement): void {
    Object.assign(canvas.style, {
        width: 'min(100%, calc(100dvh * 16 / 9))', height: 'auto', aspectRatio: '16 / 9', objectFit: 'fill',
    });
}

/** 24 MB, all of it. */
const RAM_SIZE = 0x1800000;

/**
 * The console's memory as it stood at the end of each field, for achievements.
 * The game runs on another thread, so reading it directly could catch it halfway
 * through a frame. The core instead copies the words we list, field by field,
 * into a ring (struct MemoryWatch in joetemulator.patch).
 */
export class DolphinMemory {
    private static readonly CAPACITY = 16384;
    private static readonly FIELDS = 8;
    /** Fields it's safe to go back: the core may be filling the slot after the newest. */
    private static readonly HISTORY = DolphinMemory.FIELDS - 2;

    /** The console's RAM in the core's heap. */
    private readonly ram: number;
    private readonly watch: number;
    /** Position in the list of each RAM word, plus one; 0 when not listed. */
    private readonly slots = new Uint16Array(RAM_SIZE / 4);
    private listed = 0;
    /** The field reads refer to. */
    private field = 0;
    /** Copies older than this were made with a list since thrown away. */
    private validFrom = 0;
    private view: Uint32Array = new Uint32Array(0);

    /** Create once the game has booted; before that there's no RAM. */
    constructor(private readonly mod: DolphinModule) {
        this.watch = mod._DolphinWeb_MemoryWatch() >>> 2;
        this.ram = mod._DolphinWeb_Ram() >>> 0;
        this.field = this.latestField();
    }

    /** [core-heap pointer, size] of the console's RAM. */
    get block(): [number, number] { return [this.ram, RAM_SIZE]; }

    private get words(): Uint32Array {
        const { buffer } = this.mod.HEAPU8;
        if (this.view.buffer !== buffer) this.view = new Uint32Array(buffer);
        return this.view;
    }

    /** Fields the console has shown since the game booted. */
    latestField(): number { return Atomics.load(this.words, this.watch); }
    get currentField(): number { return this.field; }

    /** Call `fn` for each field finished since last time, with reads set to that field. */
    eachField(fn: () => void): void {
        const latest = this.latestField();
        // After a long gap (a hidden tab, fast-forward) only the recent ones are left.
        for (let f = Math.max(this.field + 1, latest - DolphinMemory.HISTORY + 1); f <= latest; f++) {
            this.field = f;
            fn();
        }
    }

    /** Read RAM at a core-heap address. False when it's outside the console's RAM. */
    read(ptr: number, dst: Uint8Array, dstPtr: number, length: number): boolean {
        const offset = ptr - this.ram;
        if (!this.ram || offset < 0 || offset + length > RAM_SIZE) return false;
        const { words, watch } = this;
        const slot = this.field % DolphinMemory.FIELDS;
        const counts = watch + 2 + DolphinMemory.CAPACITY;
        const copied = this.field >= this.validFrom ? words[counts + slot] : 0;
        const values = (counts + DolphinMemory.FIELDS + slot * DolphinMemory.CAPACITY) * 4;
        for (let i = 0; i < length; i++) {
            const word = (offset + i) >> 2;
            const at = this.slots[word] || this.list(word);
            // A word listed just now isn't in this field's copy yet: take it live this once.
            dst[dstPtr + i] = at && at <= copied
                ? this.mod.HEAPU8[values + (at - 1) * 4 + ((offset + i) & 3)]
                : this.mod.HEAPU8[ptr + i];
        }
        return true;
    }

    /** Ask for a word from the next field on. Returns its position plus one. */
    private list(word: number): number {
        const { words, watch } = this;
        if (this.listed === DolphinMemory.CAPACITY) {
            // Pointers that keep moving fill the list with words no longer read.
            this.slots.fill(0);
            this.listed = 0;
            Atomics.store(words, watch + 1, 0);
            // The core may be halfway through the next field's copy with the old list.
            this.validFrom = this.latestField() + 2;
        }
        words[watch + 2 + this.listed] = word * 4;
        this.slots[word] = ++this.listed;
        Atomics.store(words, watch + 1, this.listed);
        return this.listed;
    }
}

/** Fields a disc takes to go in, with room to spare: Dolphin waits a second. */
const SWAP_FIELDS = 90;

/** The disc drive of a multi-disc game. */
export class DolphinDrive {
    private wanted = 0;
    private inserted = 0;
    private readyAt = 0;
    private lastField = -1;
    private timer: ReturnType<typeof setInterval> | null = null;

    constructor(
        private readonly mod: DolphinModule,
        private readonly memory: DolphinMemory,
        private readonly discs: string[],
    ) {}

    /** The disc in the drive, or on its way in. */
    get current(): number { return this.wanted; }

    change(index: number): void {
        if (!this.discs[index]) return;
        this.wanted = index;
        // Dolphin takes one disc at a time and only notices while the game runs, so
        // the swap waits for that; changing your mind meanwhile costs nothing.
        this.timer ??= setInterval(() => this.tick(), 100);
    }

    dispose(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    private tick(): void {
        const field = this.memory.latestField();
        const running = field !== this.lastField;
        this.lastField = field;
        if (!running || field < this.readyAt) return;
        if (this.wanted === this.inserted) { this.dispose(); return; }
        const path = '/' + this.discs[this.wanted];
        if (!this.mod.cwrap<number>('DolphinWeb_ChangeDisc', 'number', ['string'])(path)) return;
        this.inserted = this.wanted;
        this.readyAt = field + SWAP_FIELDS;
    }
}

/** A disc's own contents, decompressed, read by the core a piece at a time. */
class DiscContents implements FileContents {
    /** `mount` points the core's reads at this disc; false when it can't. */
    constructor(private readonly mod: DolphinModule, private readonly mount: () => boolean) {}

    get length(): number { return this.mount() ? this.mod._GetDataSize() : 0; }

    subarray(begin = 0, end = this.length): Uint8Array {
        const { mod } = this;
        const size = Math.max(0, Math.min(end, this.length) - begin);
        const ptr = mod._malloc(size);
        try {
            // A copy: the core's buffer is about to be freed.
            return size && mod._ReadDisc(begin, size, ptr) === size
                ? new Uint8Array(mod.HEAPU8.subarray(ptr, ptr + size)) : new Uint8Array(0);
        } finally { mod._free(ptr); }
    }
}

/**
 * Readers for the discs' own contents, which achievements are matched by. The
 * core does the reading: it's the one that has the discs, and they may be
 * compressed. The first disc is the one that booted.
 */
export function discReaders(mod: DolphinModule, discs: RomFile[]): GameFile[] {
    let mounted = discs[0]?.name;
    const mount = (name: string): boolean => {
        if (name !== mounted && !mod.cwrap<number>('DolphinWeb_MountDisc', 'number', ['string'])('/' + name)) return false;
        mounted = name;
        return true;
    };
    return discs.map(({ name }) => ({ name, bytes: new DiscContents(mod, () => mount(name)) }));
}
