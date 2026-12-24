import type { MemoryReadFn } from '@/lib/cheevos/memory';
import { bootFiles, type BootFiles, type RomFile } from '@/lib/discs';
import { DEFAULT_COVER_ASPECT, snapshotCover } from '@/lib/savestates';
import { fnv1a } from '@/lib/utils';
import { parseControllerPortInfo, type ControllerPort } from '@/lib/ra/controllers';
import { writeFile } from '@/lib/ra/fs';
import { writeShaderFiles } from '@/lib/ra/shaders';
import type { LibretroModule } from '@/lib/ra/types';

const STATE_FILE = '/game.state';

/** Key strings the fork's get_memory_data accepts, indexed by RETRO_MEMORY_* id. */
const MEMORY_KEYS = [
    'RETRO_MEMORY_SAVE_RAM', 'RETRO_MEMORY_RTC', 'RETRO_MEMORY_SYSTEM_RAM', 'RETRO_MEMORY_VIDEO_RAM',
];

/**
 * Save RAM buffer size for cores whose RETRO_MEMORY_SAVE_RAM size isn't it.
 * Genesis Plus GX reports only the used length once running (0 until the game
 * first writes its save), so importing a save would be truncated or refused.
 */
const SAVE_RAM_CAPACITY: Record<string, number> = {
    genesis_plus_gx: 0x10000,
};

/** The core's exported C functions. */
const bindCore = (mod: LibretroModule) => ({
    saveStateInfo:      mod.cwrap<string>('save_state_info',    'string', []),
    loadState:          mod.cwrap<number>('load_state',         'number', ['string', 'number']),
    simulateInput:      mod.cwrap<void>  ('simulate_input',     'null',   ['number', 'number', 'number']),
    toggleLoop:         mod.cwrap<void>  ('toggleMainLoop',     'null',   ['number']),
    cmdSavefiles:       mod.cwrap<void>  ('cmd_savefiles',      'null',   []),
    fastForward:        mod.cwrap<void>  ('toggle_fastforward', 'null',   ['number']),
    getCoreOpts:        mod.cwrap<string>('get_core_options',   'string', []),
    setVariable:        mod.cwrap<void>  ('ejs_set_variable',   'null',   ['string', 'string']),
    toggleShader:       mod.cwrap<void>  ('shader_enable',      'null',   ['number']),
    getVideoDimensions: mod.cwrap<number>('get_video_dimensions', 'number', ['string']),
    setPortDevice:      mod.cwrap<void>  ('ejs_set_controller_port_device', 'null',   ['number', 'number']),
    getPortInfo:        mod.cwrap<string>('ejs_get_controller_port_info',   'string', []),
    getDiskCount:       mod.cwrap<number>('get_disk_count',     'number', []),
    getCurrentDisk:     mod.cwrap<number>('get_current_disk',   'number', []),
    setCurrentDisk:     mod.cwrap<void>  ('set_current_disk',   'null',   ['number']),
    getMemoryData:      mod.cwrap<string>('get_memory_data',    'string', ['string']),
    frameCount:         mod.cwrap<number>('get_current_frame_count', 'number', []),
    restart:            mod.cwrap<void>  ('system_restart',     'null',   []),
});

/** Runs a game on a core, the way RetroArch runs most of them. DolphinController overrides what it does its own way. */
export class GameController {
    private readonly fn: ReturnType<typeof bindCore>;
    private readonly saveRamCapacity: number | undefined;
    protected disposed = false;
    /** Reads the core's memory for achievements, where its heap won't do. */
    readMemory?: MemoryReadFn;

    constructor(
        protected readonly mod: LibretroModule,
        /** The canvas the game is drawn on. Read directly to grab cover snapshots. */
        protected readonly videoCanvas: HTMLCanvasElement,
        libretroName: string,
    ) {
        this.saveRamCapacity = SAVE_RAM_CAPACITY[libretroName];
        this.fn = bindCore(mod);
    }

    /** Put the game where the core can read it. Returns what there is to boot. */
    install(roms: RomFile[]): BootFiles {
        const boot = bootFiles(roms);
        for (const f of boot.files) writeFile(this.mod, '/' + f.name, f.bytes);
        return boot;
    }

    /** Start the game. */
    boot(path: string): void | Promise<void> { this.mod.callMain([path]); }

    /** Let go of what's held outside the core. Call once the core has stopped. */
    dispose(): void { this.disposed = true; }

    /** Call `fn` for each frame the last main-loop iteration emulated. */
    eachFrame(fn: () => void): void { fn(); }

    // ASYNCIFY: cores like ppsspp serialize on the emu thread and the main-thread call
    // yields via emscripten_sleep, so cwrap returns a Promise. Sync cores return a string
    // directly; awaiting the non-Promise is a no-op.
    async saveState(): Promise<Uint8Array | null> {
        const info = await this.fn.saveStateInfo();
        const [sizeStr, ptrStr, ok] = info.split('|');
        if (ok !== '1') return null;
        const size = parseInt(sizeStr, 10);
        const ptr = parseInt(ptrStr, 10);
        const state = new Uint8Array(this.mod.HEAPU8.subarray(ptr, ptr + size));
        this.releaseState?.(ptr);
        return state;
    }

    /** Lets go of a state in the core's memory, once it's been copied. */
    protected releaseState?(ptr: number): void;

    async loadState(state: Uint8Array): Promise<void> {
        this.mod.FS.writeFile(STATE_FILE, state);
        await this.fn.loadState(STATE_FILE, 0);
    }

    /**
     * Give the game what it wanted typed in (RuntimeOptions.onTextRequest), and which of
     * the buttons was pressed. Returns why it can't be that, if so; the game still waits then.
     */
    answerText?(text: string, button: number): string | null;

    pause():  void { this.fn.toggleLoop(0); }
    resume(): void { this.fn.toggleLoop(1); }

    saveSRAM(): void { this.fn.cmdSavefiles(); }
    /** Write the live .srm and persist it now, rather than on the next SRAM tick. */
    flushSRAM(): void {
        this.saveSRAM();
        this.mod.FS.syncfs(false, () => {});
    }

    /** Write every in-game save out and wait until it's stored, before leaving the game. */
    persistSaves(): Promise<void> {
        // A core that never finished booting has nothing to write.
        try {
            this.writeSaves();
        } catch (e) {
            console.error('writing in-game saves failed:', e);
        }
        return new Promise(resolve => this.mod.FS.syncfs(false, err => {
            if (err) console.error('saving in-game saves failed:', err);
            resolve();
        }));
    }

    /** Have the core write every in-game save to its file. */
    protected writeSaves(): void { this.saveSRAM(); }

    simulateInput(player: number, button: number, value: number): void {
        this.fn.simulateInput(player, button, value);
    }

    /**
     * Plug a player's controller in or out, for games that change what they
     * offer by how many there are. Absent for the cores that read every player
     * regardless, which is most of them.
     */
    setPlayerConnected?(player: number, connected: boolean): void;

    toggleFastForward(enabled: boolean): void { this.fn.fastForward(enabled ? 1 : 0); }
    setVariable(option: string, value: string): void { this.fn.setVariable(option, value); }

    /** Draw the game through a shader, or without one for SHADER_DISABLED. */
    async setShader(name: string): Promise<void> {
        const enabled = await writeShaderFiles(this.mod, name);
        // The session may have been torn down while the shader data loaded.
        if (!this.disposed) this.fn.toggleShader(enabled ? 1 : 0);
    }

    /** The canvas holds just the picture, stretched to fill it, rather than having bars around it. */
    protected get fillsCanvas(): boolean { return false; }

    /** The core draws in software, which is slow, for lack of WebGPU. */
    get slowVideo(): boolean { return false; }

    /** Copy the picture for a save's thumbnail. See snapshotCover. */
    snapshot(): HTMLCanvasElement | null {
        return snapshotCover(this.videoCanvas, this.getDisplayAspect(), this.fillsCanvas);
    }

    /** Raw EmulatorJS core-options dump. Returns '' if the core hasn't exported the function. */
    getCoreOptionsRaw(): string { return this.fn.getCoreOpts() ?? ''; }

    /** Tell the core which libretro device type is connected to a port. */
    setControllerPortDevice(port: number, device: number): void {
        try { this.fn.setPortDevice(port, device); } catch { /* core may not export */ }
    }

    /** The controller ports and what can be plugged into each. */
    getControllerPorts(): ControllerPort[] {
        try { return parseControllerPortInfo(this.fn.getPortInfo() ?? ''); } catch { return []; }
    }

    /** Discs in the core's disk-control playlist (m3u/pbp). 0 or 1 when not multi-disc. */
    getDiscCount(): number {
        try { return this.fn.getDiskCount() || 0; } catch { return 0; }
    }

    getCurrentDisc(): number {
        try { return this.fn.getCurrentDisk() || 0; } catch { return 0; }
    }

    setCurrentDisc(index: number): void {
        try { this.fn.setCurrentDisk(index); } catch { /* core may not export */ }
    }

    /**
     * [core-heap pointer, size] of a libretro memory block (RETRO_MEMORY_* id),
     * or [0, 0] if the core doesn't expose it.
     *
     * Deliberately not EmulatorJS's `EmulatorJSGetMemoryData` wrapper: the C
     * side returns a pointer into its own (already popped) stack frame and
     * the wrapper then free()s it. cwrap's 'string' return copies the text
     * out immediately and never frees.
     *
     * `sizeOverride` replaces the size the core reports (see SAVE_RAM_CAPACITY).
     */
    getMemoryInfo(id: number, sizeOverride?: number): [number, number] {
        const key = MEMORY_KEYS[id];
        if (!key) return [0, 0];
        try {
            const [reported, ptr] = (this.fn.getMemoryData(key) ?? '').split('|').map(Number);
            const size = sizeOverride ?? reported;
            return Number.isFinite(size) && Number.isFinite(ptr) && ptr > 0 && size > 0 ? [ptr, size] : [0, 0];
        } catch {
            // e.g. mGBA traps before content is loaded
            return [0, 0];
        }
    }

    /**
     * The memory map the core registered (RETRO_ENVIRONMENT_SET_MEMORY_MAPS),
     * as the raw "flags|ptr|offset|start|select|disconnect|len;…" string from
     * the ejs_get_memory_map export (scripts/cores/retroarch-memory-map.patch).
     * null when the core predates the export; "" when it registered no map.
     */
    getMemoryMapRaw(): string | null {
        if (!this.mod._ejs_get_memory_map) return null;
        try {
            const ptr = this.mod._ejs_get_memory_map();
            // Static buffer owned by RetroArch: read, never free.
            return ptr ? this.mod.UTF8ToString(ptr) : '';
        } catch {
            return null;
        }
    }

    /** [pointer, size] of the save RAM buffer, or [0, 0] without one. */
    private saveRamSlot(): [number, number] {
        return this.getMemoryInfo(0, this.saveRamCapacity);
    }

    hasSaveRAM(): boolean { return this.saveRamSlot()[1] > 0; }

    /** Tells save RAM's content apart, for cheap change polling: its FNV-1a, read in place. null without one. */
    saveRamHash(): number | null {
        const [ptr, size] = this.saveRamSlot();
        return size ? fnv1a(this.mod.HEAPU8.subarray(ptr, ptr + size)) : null;
    }

    /**
     * Copy of the game's battery save (RETRO_MEMORY_SAVE_RAM) — the same bytes
     * RetroArch writes to its .srm, i.e. a raw .sav. null when the core exposes
     * no save RAM (no battery on the cart, or a core that saves elsewhere).
     */
    readSaveRAM(): Uint8Array | null | Promise<Uint8Array | null> {
        const [ptr, size] = this.saveRamSlot();
        return size ? this.mod.HEAPU8.slice(ptr, ptr + size) : null;
    }

    /**
     * Overwrite the game's save RAM in place. A file shorter than the core's
     * buffer fills its start (as RetroArch does when loading a .srm); a longer
     * one is truncated (e.g. a .sav with an appended RTC footer). The game only
     * notices after a reset, since it read its save at boot. False when the core
     * exposes no save RAM.
     */
    writeSaveRAM(bytes: Uint8Array): boolean | Promise<boolean> {
        const [ptr, size] = this.saveRamSlot();
        if (!size) return false;
        this.mod.HEAPU8.set(bytes.subarray(0, size), ptr);
        return true;
    }

    /** RetroArch main-loop iterations so far (advances once per emulated frame). */
    frameCount(): number {
        try { return this.fn.frameCount() || 0; } catch { return 0; }
    }

    /** Hard-reset the emulated system. */
    restart(): void {
        try { this.fn.restart(); } catch { /* core may not export */ }
    }

    get heap(): Uint8Array { return this.mod.HEAPU8; }

    /**
     * Core-reported DAR for the running game (e.g. ~4/3 for SNES, despite the 256×224
     * framebuffer). Returns 4/3 if the core doesn't export the function.
     */
    getDisplayAspect(): number {
        try {
            const v = this.fn.getVideoDimensions('aspect');
            if (Number.isFinite(v) && v > 0) return v;
        } catch { /* core may not export this */ }
        return DEFAULT_COVER_ASPECT;
    }
}
