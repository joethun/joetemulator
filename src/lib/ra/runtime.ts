import { bootFiles, type BootFiles } from '@/lib/discs';
import { ensureAudioPatch } from '@/lib/ra/audio';
import { resolveLibretroCore } from '@/lib/ra/cores';
import {
    parseCoreOptions, getCoreOptionOverrides, saveStoredCoreOption, clearStoredCoreOptions,
    type CoreOption,
} from '@/lib/ra/core-options';
import {
    parseControllerPortInfo, loadStoredControllerDevices, saveStoredControllerDevice,
    resolveDeviceForPort, type ControllerPort,
} from '@/lib/ra/controllers';
import {
    mountSaveFS, unmountSaveFS, writeFile, writeCoreOptionsFile,
    RETROARCH_CFG, RA_CFG_PATH,
} from '@/lib/ra/fs';
import { GameController } from '@/lib/ra/game';
import {
    InputController, DEFAULT_BINDINGS, filterBindingsToButtons,
    type InputBindings, type InputHandlers,
} from '@/lib/ra/input';
import { getRetroIdsForCore } from '@/lib/ra/control-schemes';
import { disposeCoreScripts, loadCore } from '@/lib/ra/loader';
import {
    writeShaderFiles, getStoredShader, setStoredShader, SHADER_DISABLED,
} from '@/lib/ra/shaders';
import type { EmulatorPhase, LibretroModule, ResolvedCore } from '@/lib/ra/types';

const SRM_SYNC_INTERVAL_MS = 10_000;

const patchedCanvases = new WeakSet<HTMLCanvasElement>();

function forcePreserveDrawingBuffer(canvas: HTMLCanvasElement): void {
    if (patchedCanvases.has(canvas)) return;
    type GetContext = (id: string, opts?: object) => RenderingContext | null;
    const orig = canvas.getContext.bind(canvas) as GetContext;
    (canvas as unknown as { getContext: GetContext }).getContext =
        (id, opts) => orig(id, { ...opts, preserveDrawingBuffer: true });
    patchedCanvases.add(canvas);
}

/** Disk-control state of the running core: playlist size and inserted disc. */
export interface DiscInfo {
    count: number;
    current: number;
}

export interface RuntimeOptions {
    canvas: HTMLCanvasElement;
    system: string;
    coreOverride?: string;
    /** Game files in playlist order, primary disc/rom first (its name keys
     *  the generated .m3u and the .srm). Multi-disc sets boot from an .m3u so
     *  the core's disk-control interface can swap discs. */
    roms: Array<{ name: string; bytes: Uint8Array }>;
    gameBaseName: string;
    bindings?: Partial<InputBindings>;
    handlers?: InputHandlers;
    onPhase?: (phase: EmulatorPhase, message?: string) => void;
}

export class Runtime {
    private mod: LibretroModule | null = null;
    private gc: GameController | null = null;
    private input: InputController | null = null;
    private resolved: ResolvedCore | null = null;
    private srmTimer: ReturnType<typeof setInterval> | null = null;
    private controllerPorts: ControllerPort[] = [];
    private allowedRetroIds: ReadonlySet<number> | null = null;
    private gameBaseName: string | null = null;
    private frameHook: (() => void) | null = null;
    private boot: BootFiles | null = null;
    /**
     * Each option's value as the core came up, before the user's saved choices
     * were replayed: what a fresh start gives you, so what "default" means here.
     * Many cores don't mark their default in the option list, which otherwise
     * leaves only the first choice to guess from (FCEUmm's volume would read 0).
     */
    private coreDefaults: Record<string, string> = {};

    get controller(): GameController | null { return this.gc; }
    get libretroName(): string | null { return this.resolved?.libretroName ?? null; }
    getControllerPorts(): readonly ControllerPort[] { return this.controllerPorts; }
    /** Path the core booted and every file written for it (incl. a generated .m3u). */
    get bootInfo(): BootFiles | null { return this.boot; }

    /** Called after every main-loop iteration (i.e. after each retro_run).
     *  Used by RetroAchievements to evaluate achievements once per frame. */
    setFrameHook(fn: (() => void) | null): void { this.frameHook = fn; }

    async start(opts: RuntimeOptions): Promise<void> {
        const { canvas, system, coreOverride, roms, gameBaseName, bindings, handlers, onPhase } = opts;
        this.gameBaseName = gameBaseName;

        // Patch AudioContext before the core's module factory creates one.
        ensureAudioPatch();

        // Cover snapshots use toBlob; without this flag the readback is blank.
        forcePreserveDrawingBuffer(canvas);

        onPhase?.('loading-core');
        const resolved = await loadCore(
            resolveLibretroCore(system, coreOverride),
            msg => onPhase?.('loading-core', msg),
        );
        this.resolved = resolved;
        const { libretroName, coreInfo, wasmUrl, moduleFactory } = resolved;

        onPhase?.('booting');
        const mod = await moduleFactory({
            canvas,
            // Emscripten registers `specialHTMLTargets["!parent"] = Module.parent` and looks
            // it up via findEventTarget. Without this, the core eventually calls
            // document.querySelector("!parent") and throws SyntaxError.
            parent: canvas.parentElement ?? document.body,
            print:    (msg: string) => console.debug('[core]', msg),
            printErr: (msg: string) => console.warn('[core]', msg),
            locateFile: (fileName: string) => {
                if (fileName.endsWith('.wasm')) return wasmUrl;
                if (fileName.endsWith('.worker.js')) return wasmUrl.replace(/\.wasm$/, '.worker.js');
                return fileName;
            },
            getSavExt: () => coreInfo.save ? `.${coreInfo.save}` : '.srm',
            noInitialRun: true,
            // MainLoop.init() registers this once, when the factory runs, so
            // it must be in the config — assigning it later has no effect.
            postMainLoop: () => this.frameHook?.(),
        });
        this.mod = mod;

        await mountSaveFS(mod);
        writeFile(mod, RA_CFG_PATH, RETROARCH_CFG);
        writeCoreOptionsFile(mod, coreInfo);
        const boot = bootFiles(roms);
        for (const f of boot.files) writeFile(mod, '/' + f.name, f.bytes);
        this.boot = boot;

        const gc = new GameController(mod, canvas, libretroName);
        this.gc = gc;
        this.allowedRetroIds = getRetroIdsForCore(system);
        const merged = { ...DEFAULT_BINDINGS, ...bindings };
        this.input = new InputController(
            gc,
            filterBindingsToButtons(merged, this.allowedRetroIds),
            handlers ?? {},
        );

        onPhase?.('running');
        mod.callMain([boot.path]);
        mod.resumeMainLoop();
        canvas.focus();
        this.input.attach();

        // Replay persisted core option overrides now that the core is live,
        // having first noted what the core came up with.
        this.noteCoreDefaults({});
        for (const [key, value] of Object.entries(getCoreOptionOverrides(libretroName))) {
            gc.setVariable(key, value);
        }

        // Probe controller-port devices. Only PSX exposes a picker in the UI
        // and benefits from forcing a device (digital pad → DualShock so the
        // analog stick is recognised on PCSX-ReARMed). Other cores' first
        // reported device is sometimes "None"; leave them on the core's
        // natural default instead of overriding it.
        this.controllerPorts = parseControllerPortInfo(gc.getControllerPortInfoRaw());
        if (system === 'psx') {
            const storedDevices = loadStoredControllerDevices(gameBaseName);
            for (const port of this.controllerPorts) {
                const device = resolveDeviceForPort(port, storedDevices);
                if (device != null) {
                    gc.setControllerPortDevice(port.port, device);
                    port.currentDevice = device;
                }
            }
        }

        this.srmTimer = setInterval(() => gc.flushSRAM(),SRM_SYNC_INTERVAL_MS);

        // Re-apply the user's last shader. Swallow errors so a missing/renamed
        // shader doesn't break the boot — the core just runs without one.
        const storedShader = getStoredShader(libretroName);
        if (storedShader !== SHADER_DISABLED) {
            this.setShader(storedShader).catch(() => { /* shader unavailable */ });
        }
    }

    pause():  void { this.gc?.pause();  this.input?.setSuspended(true);  }
    resume(): void { this.gc?.resume(); this.input?.setSuspended(false); }
    setInputBindings(b: InputBindings): void {
        if (!this.input || !this.allowedRetroIds) return;
        this.input.setBindings(filterBindingsToButtons(b, this.allowedRetroIds));
    }

    /** Parse the core's live option dump. Callers must guard on this.gc/this.resolved. */
    private parsedCoreOptions(): CoreOption[] {
        return parseCoreOptions(this.gc!.getCoreOptionsRaw(), this.resolved!.libretroName).map(opt => {
            const d = this.coreDefaults[opt.key];
            return d !== undefined && opt.choices.includes(d) ? { ...opt, defaultValue: d } : opt;
        });
    }

    /**
     * Record the current value of every option not yet recorded and not set by
     * the user (in `overrides`). Options a core only lists later are caught
     * the first time they're read.
     */
    private noteCoreDefaults(overrides: Record<string, string>): void {
        for (const opt of parseCoreOptions(this.gc!.getCoreOptionsRaw(), this.resolved!.libretroName)) {
            if (!(opt.key in this.coreDefaults) && !(opt.key in overrides)) this.coreDefaults[opt.key] = opt.current;
        }
    }

    getCoreOptions(): CoreOption[] {
        if (!this.gc || !this.resolved) return [];
        // Surface the overriding value (set live via setVariable, but the core
        // still reports its own internal current value in get_core_options).
        const overrides = getCoreOptionOverrides(this.resolved.libretroName);
        this.noteCoreDefaults(overrides);
        return this.parsedCoreOptions()
            .map(opt => overrides[opt.key] ? { ...opt, current: overrides[opt.key] } : opt);
    }

    async setShader(name: string): Promise<void> {
        const { mod, gc, resolved } = this;
        if (!mod || !gc || !resolved) return;
        setStoredShader(resolved.libretroName, name);
        const enabled = await writeShaderFiles(mod, name);
        // The session may have been torn down while the shader data loaded.
        if (this.gc === gc) gc.toggleShader(enabled);
    }

    setCoreOption(key: string, value: string): void {
        if (!this.gc || !this.resolved) return;
        this.gc.setVariable(key, value);
        saveStoredCoreOption(this.resolved.libretroName, key, value);
    }

    getDiscInfo(): DiscInfo {
        if (!this.gc) return { count: 0, current: 0 };
        return { count: this.gc.getDiscCount(), current: this.gc.getCurrentDisc() };
    }

    setDisc(index: number): void { this.gc?.setCurrentDisc(index); }

    setControllerDevice(port: number, deviceId: number): void {
        if (!this.gc || !this.gameBaseName) return;
        this.gc.setControllerPortDevice(port, deviceId);
        saveStoredControllerDevice(this.gameBaseName, port, deviceId);
        const entry = this.controllerPorts.find(p => p.port === port);
        if (entry) entry.currentDevice = deviceId;
    }

    resetCoreOptions(): void {
        if (!this.gc || !this.resolved) return;
        for (const opt of this.parsedCoreOptions()) {
            this.gc.setVariable(opt.key, opt.defaultValue);
        }
        clearStoredCoreOptions(this.resolved.libretroName);
    }

    destroy(): void {
        if (this.srmTimer) clearInterval(this.srmTimer);
        this.srmTimer = null;

        try { this.gc?.saveSRAM(); } catch { /* core may already be torn down */ }
        this.input?.detach();
        if (this.mod) {
            unmountSaveFS(this.mod);
            // Emscripten's abort() throws a RuntimeError to halt execution — swallow it.
            try { this.mod.abort?.(); } catch { /* expected */ }
        }
        this.mod = null;
        this.gc = null;
        this.input = null;
        this.resolved = null;
        this.controllerPorts = [];
        this.allowedRetroIds = null;
        this.gameBaseName = null;
        this.frameHook = null;
        this.boot = null;
        this.coreDefaults = {};
        disposeCoreScripts();
    }
}
