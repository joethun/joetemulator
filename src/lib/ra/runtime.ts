import { requireBios } from '@/lib/bios';
import { discOrder, type BootFiles, type RomFile } from '@/lib/discs';
import { ensureAudioPatch } from '@/lib/ra/audio';
import { resolveLibretroCore } from '@/lib/ra/cores';
import { DolphinController, openDolphin, type DolphinSetup } from '@/lib/ra/dolphin-controller';
import {
    parseCoreOptions, loadStoredCoreOptions, saveStoredCoreOption, clearStoredCoreOptions,
    type CoreOption,
} from '@/lib/ra/core-options';
import {
    loadStoredControllerDevices, saveStoredControllerDevice, resolveDeviceForPort, type ControllerPort,
} from '@/lib/ra/controllers';
import {
    mountSaveFS, unmountSaveFS, writeFile, writeCoreOptionsFile,
    retroarchCfg, RA_CFG_PATH,
} from '@/lib/ra/fs';
import { GameController } from '@/lib/ra/game';
import {
    InputController, DEFAULT_BINDINGS, filterBindingsToButtons,
    type InputBindings, type InputHandlers,
} from '@/lib/ra/input';
import { N3DSController, openN3DS } from '@/lib/ra/n3ds-controller';
import type { TextRequest } from '@/lib/ra/n3ds-keyboard';
import { PCSX2Controller, openPCSX2 } from '@/lib/ra/pcsx2-controller';
import { getRetroIdsForCore } from '@/lib/ra/control-schemes';
import { disposeCoreScripts, loadCore } from '@/lib/ra/loader';
import { getStoredShader, setStoredShader, SHADER_DISABLED } from '@/lib/ra/shaders';
import type { DolphinModule, EmulatorPhase, LibretroModule, PCSX2Module, ResolvedCore } from '@/lib/ra/types';

const SRM_SYNC_INTERVAL_MS = 10_000;
/** How often to look for new frames from PCSX2, which has no main loop to hook into. */
const FRAME_POLL_MS = 10;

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
    roms: RomFile[];
    gameBaseName: string;
    /** A stored in-game save to start from, for a core that only reads them as the game boots. */
    save?: Uint8Array | null;
    bindings?: Partial<InputBindings>;
    handlers?: InputHandlers;
    onPhase?: (phase: EmulatorPhase, message?: string) => void;
    /** The game wants something typed in, and waits for answerText. */
    onTextRequest?: (request: TextRequest) => void;
    /** The game has something to say about what was typed in. */
    onTextMessage?: (message: string) => void;
    /** The core died after it started; the session can't continue. */
    onCrash?: (error: Error) => void;
}

export class Runtime {
    private mod: LibretroModule | null = null;
    private gc: GameController | null = null;
    private input: InputController | null = null;
    private resolved: ResolvedCore | null = null;
    private srmTimer: ReturnType<typeof setInterval> | null = null;
    private frameTimer: ReturnType<typeof setInterval> | null = null;
    private controllerPorts: ControllerPort[] = [];
    private allowedRetroIds: ReadonlySet<number> | null = null;
    private gameBaseName: string | null = null;
    private frameHook: (() => void) | null = null;
    private boot: BootFiles | null = null;
    /** The game started from RuntimeOptions.save. False without one, or when it wasn't this game's. */
    saveLoaded = false;
    /** What the game had saved before RuntimeOptions.save took its place. */
    replacedSave: Uint8Array | null = null;
    /** Set for GameCube and Wii games only. */
    private dolphin: DolphinSetup | null = null;
    /**
     * Each option's value as the core came up, before the user's saved choices
     * were replayed: what a fresh start gives you, so what "default" means here.
     * Many cores don't mark their default in the option list, which otherwise
     * leaves only the first choice to guess from (FCEUmm's volume would read 0).
     */
    private coreDefaults: Record<string, string> = {};

    get controller(): GameController | null { return this.gc; }
    get libretroName(): string | null { return this.resolved?.libretroName ?? null; }
    /** The core fell back to its slow software renderer for lack of WebGPU. */
    get slowVideo(): boolean { return this.gc?.slowVideo ?? false; }
    getControllerPorts(): readonly ControllerPort[] { return this.controllerPorts; }
    /** Path the core booted and every file it was given (incl. a generated .m3u). */
    get bootInfo(): BootFiles | null { return this.boot; }

    /** Called for each frame, after every main-loop iteration (i.e. after each
     *  retro_run). Used by RetroAchievements to evaluate achievements. */
    setFrameHook(fn: (() => void) | null): void { this.frameHook = fn; }
    private readonly afterFrames = (): void => { if (this.frameHook) this.gc?.eachFrame(this.frameHook); };

    async start(opts: RuntimeOptions): Promise<void> {
        const { canvas, system, coreOverride, roms, gameBaseName, save, bindings, handlers, onPhase, onTextRequest, onTextMessage, onCrash } = opts;
        this.gameBaseName = gameBaseName;

        // Before the core loads, which can take a while.
        const bios = await requireBios(system, roms[0].name, discOrder(roms).length);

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
        const { libretroName, coreInfo, locateFile, moduleFactory } = resolved;

        onPhase?.('booting');
        const dolphin = this.dolphin = libretroName === 'dolphin' ? await openDolphin(canvas, roms) : null;
        const pcsx2 = libretroName === 'pcsx2' ? await openPCSX2(canvas, bios[0].file) : null;
        const n3ds = libretroName === 'azahar' ? await openN3DS(roms, r => onTextRequest?.(r), m => onTextMessage?.(m)) : null;
        const mod = await moduleFactory({
            canvas: dolphin?.video?.placeholder ?? canvas,
            // Emscripten registers `specialHTMLTargets["!parent"] = Module.parent` and looks
            // it up via findEventTarget. Without this, the core eventually calls
            // document.querySelector("!parent") and throws SyntaxError.
            parent: canvas.parentElement ?? document.body,
            print:    (msg: string) => console.debug('[core]', msg),
            printErr: (msg: string) => console.warn('[core]', msg),
            locateFile,
            getSavExt: () => coreInfo.save ? `.${coreInfo.save}` : '.srm',
            noInitialRun: true,
            // MainLoop.init() registers this once, when the factory runs, so
            // it must be in the config — assigning it later has no effect.
            postMainLoop: this.afterFrames,
            ...pcsx2?.config,
            ...n3ds?.config,
        });
        this.mod = mod;

        await mountSaveFS(mod);
        if (!pcsx2) {
            writeFile(mod, RA_CFG_PATH, retroarchCfg(coreInfo));
            writeCoreOptionsFile(mod, coreInfo);
            for (const { path, file } of bios) writeFile(mod, path, new Uint8Array(await file.arrayBuffer()));
        }

        const storedDevices = loadStoredControllerDevices(gameBaseName);
        const gc = dolphin
            ? new DolphinController(mod as DolphinModule, canvas, dolphin, storedDevices, onCrash)
            : pcsx2 ? new PCSX2Controller(mod as PCSX2Module, canvas, pcsx2, gameBaseName, onCrash)
            : n3ds ? new N3DSController(mod, canvas, n3ds)
            : new GameController(mod, canvas, libretroName);
        this.gc = gc;
        const boot = this.boot = gc.install(roms);
        if (save) {
            this.replacedSave = await gc.readSaveRAM();
            this.saveLoaded = await gc.writeSaveRAM(save);
        }
        this.allowedRetroIds = getRetroIdsForCore(system);
        const merged = { ...DEFAULT_BINDINGS, ...bindings };
        this.input = new InputController(
            gc,
            filterBindingsToButtons(merged, this.allowedRetroIds),
            handlers ?? {},
        );

        await gc.boot(boot.path);
        onPhase?.('running');
        if (mod.resumeMainLoop) mod.resumeMainLoop();
        else this.frameTimer = setInterval(this.afterFrames, FRAME_POLL_MS);
        canvas.focus();
        this.input.attach();

        // Replay persisted core option overrides now that the core is live,
        // having first noted what the core came up with.
        this.readOptions({});
        for (const [key, value] of Object.entries(loadStoredCoreOptions(libretroName))) {
            gc.setVariable(key, value);
        }

        // Probe controller-port devices. Only PSX benefits from forcing one
        // (digital pad → DualShock so the analog stick is recognised on
        // PCSX-ReARMed). Other cores' first reported device is sometimes
        // "None"; leave them on the core's natural default instead of
        // overriding it.
        this.controllerPorts = gc.getControllerPorts();
        if (system === 'psx') {
            for (const port of this.controllerPorts) {
                const device = resolveDeviceForPort(port, storedDevices);
                if (device != null) {
                    gc.setControllerPortDevice(port.port, device);
                    port.currentDevice = device;
                }
            }
        }

        this.srmTimer = setInterval(() => gc.flushSRAM(), SRM_SYNC_INTERVAL_MS);

        // Re-apply the user's last shader. Swallow errors so a missing/renamed
        // shader doesn't break the boot — the core just runs without one.
        const storedShader = getStoredShader(libretroName);
        if (storedShader !== SHADER_DISABLED) {
            this.setShader(storedShader).catch(() => { /* shader unavailable */ });
        }
    }

    pause():  void { this.gc?.pause();  this.input?.setSuspended(true);  }
    resume(): void { this.gc?.resume(); this.input?.setSuspended(false); }
    answerText(text: string, button: number): string | null { return this.gc?.answerText?.(text, button) ?? null; }
    setInputBindings(b: InputBindings): void {
        if (!this.input || !this.allowedRetroIds) return;
        this.input.setBindings(filterBindingsToButtons(b, this.allowedRetroIds));
    }

    /**
     * The core's live options, given the ones the user has set. Records the
     * value of each option not set and not seen before as its default, so
     * options a core only lists later are caught the first time they're read.
     */
    private readOptions(userSet: Record<string, string>): CoreOption[] {
        if (!this.gc || !this.resolved) return [];
        return parseCoreOptions(this.gc.getCoreOptionsRaw(), this.resolved.libretroName).map(opt => {
            if (!(opt.key in this.coreDefaults) && !(opt.key in userSet)) this.coreDefaults[opt.key] = opt.current;
            const booted = this.coreDefaults[opt.key];
            return {
                ...opt,
                defaultValue: booted !== undefined && opt.choices.includes(booted) ? booted : opt.defaultValue,
                // Set live via setVariable, but the core still reports its own value.
                current: userSet[opt.key] || opt.current,
            };
        });
    }

    getCoreOptions(): CoreOption[] {
        return this.readOptions(this.resolved ? loadStoredCoreOptions(this.resolved.libretroName) : {});
    }

    async setShader(name: string): Promise<void> {
        if (!this.gc || !this.resolved) return;
        setStoredShader(this.resolved.libretroName, name);
        await this.gc.setShader(name);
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
        for (const opt of this.getCoreOptions()) {
            this.gc.setVariable(opt.key, opt.defaultValue);
        }
        clearStoredCoreOptions(this.resolved.libretroName);
    }

    destroy(): void {
        if (this.srmTimer) clearInterval(this.srmTimer);
        this.srmTimer = null;
        if (this.frameTimer) clearInterval(this.frameTimer);
        this.frameTimer = null;

        try { this.gc?.saveSRAM(); } catch { /* core may already be torn down */ }
        this.input?.detach();
        if (this.mod) {
            unmountSaveFS(this.mod);
            // Emscripten's abort() throws a RuntimeError to halt execution — swallow it.
            try { (this.mod.retireDolphin ?? this.mod.abort)?.(); } catch { /* expected */ }
        }
        this.gc?.dispose();
        this.dolphin?.video?.dispose();
        this.dolphin = null;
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
