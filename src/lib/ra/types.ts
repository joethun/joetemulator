type CwrapPrimitive = 'string' | 'number' | 'null';

/** A file in the core's file system, with what Emscripten calls to use it. */
interface FSNode {
    usedBytes: number;
    stream_ops: {
        read(stream: unknown, buffer: Int8Array | Uint8Array, offset: number, length: number, position: number): number;
    };
}

/** The files in a mount: those the core has, or those that are stored. */
interface FileSet {
    type: 'local' | 'remote';
    /** By path. */
    entries: Record<string, { timestamp: Date }>;
}

/** Emscripten's file system that's kept in IndexedDB. */
interface IDBFS {
    /** Make the files in `to` the same as those in `from`. */
    reconcile(from: FileSet, to: FileSet, done: (err: unknown) => void): void;
}

interface EmscriptenFS {
    writeFile(path: string, data: string | Uint8Array): void;
    mkdir(path: string): void;
    symlink(target: string, path: string): void;
    unlink(path: string): void;
    readdir(path: string): string[];
    lookupPath(path: string): { node: FSNode };
    readFile(path: string): Uint8Array;
    stat(path: string): { mode: number; size: number; mtime: Date | number };
    isDir(mode: number): boolean;
    mount(fs: unknown, opts: object, path: string): void;
    syncfs(populate: boolean, cb: (err?: Error) => void): void;
    filesystems: { IDBFS: IDBFS };
}

export interface LibretroModule {
    FS: EmscriptenFS;
    HEAPU8: Uint8Array;
    callMain(args: string[]): void;
    /** Absent in PCSX2, which runs by itself. */
    resumeMainLoop?(): void;
    cwrap<R = unknown>(name: string, ret: CwrapPrimitive, args: CwrapPrimitive[]): (...a: unknown[]) => R;
    UTF8ToString(ptr: number): string;
    abort?: () => void;
    _free?: (ptr: number) => void;
    /** From scripts/cores/retroarch-memory-map.patch. Absent in Dolphin and PCSX2, whose memory MemoryWatch reads. */
    _ejs_get_memory_map?: () => number;
    /** Dolphin only: stops the core and its workers, which don't survive abort(). */
    retireDolphin?: () => void;
}

/** What Dolphin's module adds: its startup wrapper's hooks and our exports (see dolphin/core.ts). */
export interface DolphinModule extends LibretroModule {
    /** Settles once callMain has booted the disc, which this core does asynchronously. */
    dolphinReady?: Promise<unknown>;
    retireDolphin: () => void;
    /** Called if the core shuts itself down. */
    onDolphinStop?: () => void;
    _retro_set_controller_port_device: (port: number, device: number) => void;
    _DolphinWeb_SetFusedMadd: (fused: number) => void;
    /** Takes 32 or 64, before the renderer starts. */
    _SetWebGpuUploadArenaMiB: (size: number) => void;
    /** Writes the memory cards' pending saves to their files. */
    _FlushMemoryCards: () => number;
    /** Pointer to the values of the players' Wii inputs (WiiRemotes). */
    _DolphinWeb_WiiInputs: () => number;
    /** Connects the Wii Remotes of the players in `remotes`, a bit each. */
    _DolphinWeb_SetWiiRemotes: (remotes: number) => number;
    /** Pointer to the ring of memory copies (MemoryWatch). */
    _DolphinWeb_MemoryWatch: () => number;
    /** Pointer to the console's RAM; 0 before a game boots. */
    _DolphinWeb_Ram: () => number;
    /** Pointer to a Wii's second memory; 0 on a GameCube. */
    _DolphinWeb_ExRam: () => number;
    _malloc: (size: number) => number;
    _free: (ptr: number) => void;
}

/** PCSX2's module (see pcsx2/core.ts). Its exports never block: they queue work for its own threads. */
export interface PCSX2Module extends LibretroModule {
    /** Shared with the disc worker. HEAPU8 can lag behind when it grows, so read this one. */
    wasmMemory: WebAssembly.Memory;
    PThread: { terminateAllThreads(): void };
    /** Set by us once its threads are gone, for whatever still waits on them. */
    stopped?: boolean;
    pcsx2webAudioContext?: AudioContext;
    /** Called with the core's sound output, or null when it couldn't start. */
    pcsx2webAudioReady?: (node: AudioNode | null) => void;
    _pcsx2web_audio_start: () => number;
    _pcsx2web_state: () => number;
    /** Pointer to the last frame drawn in software. */
    _pcsx2web_frame: () => number;
    _pcsx2web_surface_size: (width: number, height: number, scale: number) => void;
    _pcsx2web_pad: (port: number, input: number, value: number) => number;
    /** Pointer to the running game's details. */
    _pcsx2web_game: () => number;
    /** Pointer to the block the disc worker takes requests from. */
    _pcsx2web_disc_block: () => number;
    _pcsx2web_disc_change_result: () => number;
    _pcsx2web_state_result: () => number;
    _pcsx2web_memcard_status: () => number;
    /** Pointer to the log of the GPU pipelines the game used, and to where the core takes a list of them to make. */
    _pcsx2web_tfx_log: () => number;
    _pcsx2web_tfx_prewarm: () => number;
    // Ours (scripts/cores/pcsx2/joetemulator.patch).
    _joetemulator_set_paused: (paused: number) => void;
    _joetemulator_set_fast_forward: (enabled: number) => void;
    _joetemulator_reset: () => void;
    /** Pointer to the ring of memory copies (MemoryWatch). */
    _joetemulator_memory_watch: () => number;
    /** Pointers to the console's RAM and scratchpad. */
    _joetemulator_ram: () => number;
    _joetemulator_scratchpad: () => number;
}

/** What Flycast's module adds (see flycast/controller.ts). */
export interface FlycastModule extends LibretroModule {
    /** The core's own sound output, once it has made any. */
    _flyAud?: { ctx: AudioContext };
}

export type ModuleFactory = (config: object) => Promise<LibretroModule>;

export interface CoreInfo {
    name: string;
    extensions: string[];
    save: string | false;
    repo?: string;
    options?: {
        file?: string;
        settings?: Record<string, string>;
    };
    /** RetroArch settings this core needs. */
    retroarchOpts?: Array<{ name: string; default: string }>;
}

/** A core's files, ready to make its module with. */
export interface LoadedCore {
    info: CoreInfo;
    moduleFactory: ModuleFactory;
    /** URL of a file the module asks for by name. */
    locateFile: (fileName: string) => string;
    /** Let go of the files. Its threads start from them, so not while it runs. */
    dispose: () => void;
}
