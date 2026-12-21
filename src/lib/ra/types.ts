type CwrapPrimitive = 'string' | 'number' | 'null';

interface EmscriptenFS {
    writeFile(path: string, data: string | Uint8Array): void;
    mkdir(path: string): void;
    unlink(path: string): void;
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
}

export type CoreVariant = 'default' | 'thread' | 'legacy' | 'thread-legacy';

export interface ResolvedCore {
    libretroName: string;
    coreInfo: CoreInfo;
    moduleFactory: ModuleFactory;
    wasmUrl: string;
}

export type EmulatorPhase = 'idle' | 'loading-core' | 'booting' | 'running' | 'error';
