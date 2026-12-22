type CwrapPrimitive = 'string' | 'number' | 'null';

interface EmscriptenFS {
    writeFile(path: string, data: string | Uint8Array): void;
    mkdir(path: string): void;
    symlink(target: string, path: string): void;
    unlink(path: string): void;
    readdir(path: string): string[];
    readFile(path: string): Uint8Array;
    stat(path: string): { mode: number; size: number; mtime: Date | number };
    isDir(mode: number): boolean;
    mount(fs: unknown, opts: object, path: string): void;
    unmount(path: string): void;
    syncfs(populate: boolean, cb: (err?: Error) => void): void;
    filesystems: { IDBFS: unknown };
}

export interface LibretroModule {
    FS: EmscriptenFS;
    HEAPU8: Uint8Array;
    callMain(args: string[]): void;
    resumeMainLoop(): void;
    cwrap<R = unknown>(name: string, ret: CwrapPrimitive, args: CwrapPrimitive[]): (...a: unknown[]) => R;
    UTF8ToString(ptr: number): string;
    abort?: () => void;
    /** Only in cores built with scripts/cores/retroarch-memory-map.patch. */
    _ejs_get_memory_map?: () => number;
    /** Dolphin only: stops the core and its workers, which don't survive abort(). */
    retireDolphin?: () => void;
}

/** What Dolphin's module adds: its startup wrapper's hooks and our exports (see dolphin.ts). */
export interface DolphinModule extends LibretroModule {
    /** Settles once callMain has booted the disc, which this core does asynchronously. */
    dolphinReady?: Promise<unknown>;
    retireDolphin: () => void;
    /** Called if the core shuts itself down. */
    onDolphinStop?: () => void;
    _retro_set_controller_port_device: (port: number, device: number) => void;
    _DolphinWeb_SetFusedMadd: (fused: number) => void;
    /** Writes the memory cards' pending saves to their files. */
    _FlushMemoryCards: () => number;
    /** Pointer to the values of the players' Wii inputs (WiiRemotes). */
    _DolphinWeb_WiiInputs: () => number;
    /** Connects the Wii Remotes of the players in `remotes`, a bit each. */
    _DolphinWeb_SetWiiRemotes: (remotes: number) => number;
    /** Pointer to the ring of memory copies (DolphinMemory). */
    _DolphinWeb_MemoryWatch: () => number;
    /** Pointer to the console's RAM; 0 before a game boots. */
    _DolphinWeb_Ram: () => number;
    /** Size and contents of the mounted disc, decompressed. */
    _GetDataSize: () => number;
    _ReadDisc: (offset: number, length: number, ptr: number) => number;
    _malloc: (size: number) => number;
    _free: (ptr: number) => void;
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

export type CoreVariant = 'default' | 'thread' | 'legacy' | 'thread-legacy';

export interface ResolvedCore {
    libretroName: string;
    coreInfo: CoreInfo;
    moduleFactory: ModuleFactory;
    wasmUrl: string;
}

export type EmulatorPhase = 'idle' | 'loading-core' | 'booting' | 'running' | 'error';
