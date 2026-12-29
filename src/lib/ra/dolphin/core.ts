// What the Dolphin (GameCube and Wii) core needs beyond an ordinary libretro core. Its
// build wraps the module factory (dolphin-web's startup.js), which runs
// RetroArch on a worker and boots asynchronously; its picture comes from a
// separate WebGPU worker that draws straight to our canvas. DolphinController
// puts these parts to work.
//
// scripts/cores/dolphin/build.sh builds the core and the files in ASSETS, and
// joetemulator.patch there adds the DolphinWeb_* exports used here.

import type { GameFile, RomFile } from '@/lib/discs/disc-set';
import { PagedFile, type PartReader } from '@/lib/files/paged-file';
import type { EmulatorSetting } from '@/lib/ra/core-options';
import { writeFile } from '@/lib/ra/fs';
import { MemoryWatch } from '@/lib/ra/memory-watch';
import type { DolphinModule } from '@/lib/ra/types';
import { hardwareAdapter } from '@/lib/ra/video/webgpu';
import type { DolphinSystem } from '@/lib/systems';

const ASSETS = '/cores/dolphin-webgpu/';

/**
 * Room for what's on its way to the graphics card. Loading a state sends the whole
 * picture, and can hang the core when that doesn't fit. The usual 32 is close at 3x.
 */
const UPLOAD_MB = 64;
/**
 * The highest internal resolutions that leave room for save states, in the 1.5 GB the
 * core has at most. A Wii has far more memory of its own to fit in there.
 */
const MAX_RESOLUTION: Record<DolphinSystem, number> = { gamecube: 3, wii: 2 };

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
interface EnhancementsModule {
    internalResolutionCeiling(adapter: GPUAdapter, machine: { deviceMemory?: number }): { ceiling: number };
}

// Served as-is from public/: the module starts workers by paths relative to itself.
const importAsset = <T>(file: string): Promise<T> =>
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ ASSETS + file);

export interface DolphinVideo {
    /** The canvas RetroArch gets; the visible one belongs to the WebGPU worker. */
    placeholder: HTMLCanvasElement;
    /** The highest internal resolution this machine is up to, 1 to 4. */
    maxResolution: number;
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
    const adapter = await hardwareAdapter();
    if (!adapter) {
        window.EJS_dolphinWebGPU = undefined;
        return null;
    }
    window.EJS_dolphinWebGPU = { worker: true };
    const { internalResolutionCeiling } = await importAsset<EnhancementsModule>('wgpu-enhancements.js');
    const { deviceMemory } = navigator as { deviceMemory?: number };

    // RetroArch watches its canvas for resizes, so it must be laid out, not display:none.
    const placeholder = document.createElement('canvas');
    placeholder.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:4px;height:3px';
    document.body.appendChild(placeholder);

    return {
        placeholder,
        maxResolution: internalResolutionCeiling(adapter, { deviceMemory }).ceiling,
        async start(mod, onFailure) {
            const [{ startDolphinGPU }, { probeRelaxedMadd }] = await Promise.all([
                importAsset<HostModule>('host.js'),
                importAsset<MaddProbeModule>('relaxed-madd-probe.js'),
            ]);
            mod._DolphinWeb_SetFusedMadd(Number(probeRelaxedMadd() === 'fused'));
            mod._SetWebGpuUploadArenaMiB(UPLOAD_MB);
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

/** `section` starts with the file it's in: Dolphin.ini, or GFX.ini for graphics. */
const setting = (section: string, key: string, initial: string, choices: Record<string, string>): EmulatorSetting =>
    ({ section, key, initial, choices });

const OFF_ON = { off: 'False', on: 'True' };
/** For what Dolphin has a setting to turn off. */
const ON_OFF = { off: 'True', on: 'False' };

/** Dolphin's settings worth changing here, for a game's console and what draws it. */
export function dolphinSettings(system: DolphinSystem, video: DolphinVideo | null): Record<string, EmulatorSetting> {
    const cpu = {
        dolphin_cpu_clock: setting('Dolphin/Core', 'Overclock', '100%', {
            '50%': '0.5', '75%': '0.75', '100%': '1', '125%': '1.25', '150%': '1.5', '200%': '2',
        }),
    };
    // Drawn in software, a game always looks as it did on the console.
    if (!video) return cpu;
    const scales = [1, 2, 3].filter(n => n <= Math.min(video.maxResolution, MAX_RESOLUTION[system]));
    return {
        ...(scales.length > 1 && {
            dolphin_internal_resolution: setting('GFX/Settings', 'InternalResolution', '1x',
                Object.fromEntries(scales.map(n => [`${n}x`, String(n)]))),
        }),
        dolphin_anisotropic_filtering: setting('GFX/Enhancements', 'MaxAnisotropy', 'auto', {
            auto: '-1', off: '0', '2x': '1', '4x': '2', '8x': '3', '16x': '4',
        }),
        dolphin_texture_filtering: setting('GFX/Enhancements', 'ForceTextureFiltering', 'auto', {
            auto: '0', nearest: '1', linear: '2',
        }),
        // Wii games are wide as they are.
        ...(system === 'gamecube' && { [WIDESCREEN]: setting('GFX/Settings', 'wideScreenHack', 'off', OFF_ON) }),
        dolphin_fog: setting('GFX/Settings', 'DisableFog', 'on', ON_OFF),
        ...cpu,
        dolphin_texture_cache_accuracy: setting('GFX/Settings', 'SafeTextureCacheColorSamples', 'fast', {
            fast: '128', medium: '512', safe: '0',
        }),
        // What some games need to look right, at the cost of speed: the CPU seeing what the graphics chip drew.
        dolphin_store_copies_in_ram: setting('GFX/Hacks', 'EFBToTextureEnable', 'off', ON_OFF),
        dolphin_cpu_picture_access: setting('GFX/Hacks', 'EFBAccessEnable', 'off', OFF_ON),
    };
}

/** The option that has a GameCube game show more to the sides. */
export const WIDESCREEN = 'dolphin_widescreen_hack';

const MEM1_SIZE = 0x1800000;
const MEM2_SIZE = 0x4000000;

/** Watch the console's memory: MEM1, and the MEM2 only a Wii has. Call once the game has booted. */
export function watchDolphinMemory(mod: DolphinModule): MemoryWatch {
    const blocks = [{ ptr: mod._DolphinWeb_Ram() >>> 0, size: MEM1_SIZE, start: 0, address: 0x80000000 }];
    const mem2 = mod._DolphinWeb_ExRam() >>> 0;
    if (mem2) blocks.push({ ptr: mem2, size: MEM2_SIZE, start: 0x10000000, address: 0x90000000 });
    return new MemoryWatch(() => mod.HEAPU8.buffer, mod._DolphinWeb_MemoryWatch(), blocks);
}

/** Frames a disc takes to go in, with room to spare: Dolphin waits a second. */
const SWAP_FRAMES = 90;

/** The disc drive of a multi-disc game. */
export class DolphinDrive {
    private wanted = 0;
    private inserted = 0;
    private readyAt = 0;
    private lastFrame = -1;
    private timer: ReturnType<typeof setInterval> | null = null;

    constructor(
        private readonly mod: DolphinModule,
        private readonly memory: MemoryWatch,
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
        const frame = this.memory.latestFrame();
        const running = frame !== this.lastFrame;
        this.lastFrame = frame;
        if (!running || frame < this.readyAt) return;
        if (this.wanted === this.inserted) { this.dispose(); return; }
        const path = '/' + this.discs[this.wanted];
        if (!this.mod.cwrap<number>('DolphinWeb_ChangeDisc', 'number', ['string'])(path)) return;
        this.inserted = this.wanted;
        this.readyAt = frame + SWAP_FRAMES;
    }
}

/** How often to check whether the core has read part of a disc. */
const READ_POLL_MS = 5;

/**
 * Reads a disc as it was pressed, out of whatever format its file is in. The
 * core does the reading, on a thread of its own. `closed` tells it's gone.
 */
const rawDisc = (mod: DolphinModule, path: string, closed: () => boolean): PartReader => async (offset, length) => {
    // The disc's size as a double, the result, and the bytes.
    const HEADER = 16;
    const ptr = mod._malloc(HEADER + length) >>> 0;
    if (!ptr) throw new Error('Ran out of memory reading the disc.');
    mod.cwrap('DolphinWeb_ReadRaw', 'null', ['string', 'number', 'number', 'number', 'number', 'number'])(
        path, offset, length, ptr + HEADER, ptr, ptr + 8);
    let result = 0;
    while (!(result = Atomics.load(new Int32Array(mod.HEAPU8.buffer), (ptr + 8) >>> 2))) {
        await new Promise(resolve => setTimeout(resolve, READ_POLL_MS));
        // Its threads are too, so nothing would ever come.
        if (closed()) throw new Error('The game was closed.');
    }
    try {
        if (result < 0) throw new Error("This disc couldn't be read.");
        const heap = mod.HEAPU8;
        const size = new DataView(heap.buffer).getFloat64(ptr, true);
        const read = Math.max(0, Math.min(length, size - offset));
        return { bytes: heap.slice(ptr + HEADER, ptr + HEADER + read), size };
    } finally { mod._free(ptr); }
};

/** The discs as they were pressed, which achievements are matched by. */
export const discReaders = (mod: DolphinModule, discs: RomFile[], closed: () => boolean): GameFile[] =>
    discs.map(({ name }) => ({ name, bytes: new PagedFile(rawDisc(mod, '/' + name, closed)) }));
