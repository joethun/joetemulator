import { requireBios } from '@/lib/bios/bios';
import { discOrder, type BootFiles, type RomFile } from '@/lib/discs/disc-set';
import { ensureAudioPatch } from '@/lib/ra/audio';
import { filterBindingsToButtons, type InputBindings } from '@/lib/ra/controls/bindings';
import {
    loadStoredControllerDevices, saveStoredControllerDevice, resolveDeviceForPort, type ControllerPort,
} from '@/lib/ra/controls/devices';
import { InputController, type InputHandlers } from '@/lib/ra/controls/input';
import { getRetroIdsForCore } from '@/lib/ra/controls/schemes';
import {
    parseCoreOptions, loadStoredCoreOptions, saveStoredCoreOption, clearStoredCoreOptions, type CoreOption,
} from '@/lib/ra/core-options';
import { getCoreDisplayName } from '@/lib/ra/cores';
import { CrashWatch, type LoopHooks } from '@/lib/ra/crash-watch';
import { openDolphin } from '@/lib/ra/dolphin/controller';
import { openFlycast } from '@/lib/ra/flycast/controller';
import { mountSaveFS, unmountSaveFS } from '@/lib/ra/fs';
import { GameController, type CoreContext, type CoreSetup } from '@/lib/ra/game';
import { loadCore } from '@/lib/ra/loader';
import { openN3DS } from '@/lib/ra/n3ds/controller';
import { openPCSX2 } from '@/lib/ra/pcsx2/controller';
import type { LibretroModule, LoadedCore } from '@/lib/ra/types';
import { getStoredShader, setStoredShader, SHADER_DISABLED } from '@/lib/ra/video/shaders';

const SRM_SYNC_INTERVAL_MS = 10_000;

/** The cores that need more than RetroArch does for the others. */
const OPENERS: Record<string, (context: CoreContext) => Promise<CoreSetup>> = {
    dolphin: openDolphin,
    pcsx2: openPCSX2,
    azahar: openN3DS,
    flycast: openFlycast,
};

const openLibretro = async ({ canvas, libretroName }: CoreContext): Promise<CoreSetup> =>
    ({ control: mod => new GameController(mod, canvas, libretroName) });

/** Have cores keep what they've drawn, or a snapshot of the canvas would come out blank. */
function forcePreserveDrawingBuffer(canvas: HTMLCanvasElement): void {
    type GetContext = (id: string, opts?: object) => RenderingContext | null;
    const getContext = canvas.getContext.bind(canvas) as GetContext;
    Object.assign(canvas, {
        getContext: ((id, opts) => getContext(id, { ...opts, preserveDrawingBuffer: true })) satisfies GetContext,
    });
}

/** Disk-control state of the running core: playlist size and inserted disc. */
export interface DiscInfo {
    count: number;
    current: number;
}

export interface RuntimeOptions extends Pick<CoreContext, 'canvas' | 'libretroName' | 'gameBaseName' | 'onTextRequest' | 'onTextMessage' | 'onCrash'> {
    system: string;
    /** Game files in playlist order, primary disc/rom first (its name keys
     *  the generated .m3u and the .srm). Multi-disc sets boot from an .m3u so
     *  the core's disk-control interface can swap discs. */
    roms: RomFile[];
    bindings: InputBindings;
    handlers: InputHandlers;
    /** The core is there, and the game is about to start. */
    onBooting: () => void;
}

/** One game running on one core. */
export class Runtime {
    readonly libretroName: string;
    private core: LoadedCore | null = null;
    private setup: CoreSetup | null = null;
    private mod: LibretroModule | null = null;
    private gc: GameController | null = null;
    private input: InputController | null = null;
    private crashes: CrashWatch | null = null;
    private srmTimer: ReturnType<typeof setInterval> | null = null;
    private ports: ControllerPort[] = [];
    private readonly allowedRetroIds: ReadonlySet<number>;
    private frameHook: (() => void) | null = null;
    private boot: BootFiles | null = null;
    /** The game started from the save given to start(). False without one, or when it wasn't this game's. */
    saveLoaded = false;
    /** What the game had saved before that one took its place. */
    replacedSave: Uint8Array | null = null;
    /**
     * Each option's value as the core came up, before the user's saved choices
     * were replayed: what a fresh start gives you, so what "default" means here.
     * Many cores don't mark their default in the option list, which otherwise
     * leaves only the first choice to guess from (FCEUmm's volume would read 0).
     */
    private readonly coreDefaults: Record<string, string> = {};

    constructor(private readonly opts: RuntimeOptions) {
        this.libretroName = opts.libretroName;
        this.allowedRetroIds = getRetroIdsForCore(opts.system);
    }

    get controller(): GameController | null { return this.gc; }
    /** Path the core booted and every file it was given (incl. a generated .m3u). */
    get bootInfo(): BootFiles | null { return this.boot; }
    get controllerPorts(): readonly ControllerPort[] { return this.ports; }
    /** Where the core's source is. */
    get coreRepo(): string | null { return this.core?.info.repo ?? null; }

    /** Called for each frame, after every main-loop iteration (i.e. after each
     *  retro_run). Used by RetroAchievements to evaluate achievements. */
    setFrameHook(fn: (() => void) | null): void { this.frameHook = fn; }
    private readonly afterFrames = (): void => { if (this.frameHook) this.gc?.eachFrame(this.frameHook); };

    /** `save` is a stored in-game save to start from, for a core that only reads them as the game boots. */
    async start(save: Uint8Array | null): Promise<void> {
        const { opts, libretroName } = this;
        const { canvas, system, roms, gameBaseName } = opts;

        // Before the core loads, which can take a while.
        const bios = await requireBios(system, roms[0].name, discOrder(roms).length);

        // Before the core's module makes an AudioContext or a WebGL context.
        ensureAudioPatch();
        forcePreserveDrawingBuffer(canvas);

        const { info, moduleFactory, locateFile } = this.core = await loadCore(libretroName);

        opts.onBooting();
        const devices = loadStoredControllerDevices(gameBaseName);
        const setup = this.setup = await (OPENERS[libretroName] ?? openLibretro)({ ...opts, bios, devices, onFrames: this.afterFrames });
        const hooks: LoopHooks = { preMainLoop: setup.config?.preMainLoop, postMainLoop: this.afterFrames };
        if (!setup.reportsCrashes) {
            this.crashes = new CrashWatch(cause =>
                opts.onCrash(new Error(`${getCoreDisplayName(libretroName)} stopped unexpectedly.`, { cause })));
        }
        const mod = this.mod = await moduleFactory({
            canvas: setup.canvas ?? canvas,
            // Emscripten registers `specialHTMLTargets["!parent"] = Module.parent` and looks
            // it up via findEventTarget. Without this, the core eventually calls
            // document.querySelector("!parent") and throws SyntaxError.
            parent: canvas.parentElement ?? document.body,
            print:    (msg: string) => console.debug('[core]', msg),
            printErr: (msg: string) => console.warn('[core]', msg),
            locateFile,
            getSavExt: () => info.save ? `.${info.save}` : '.srm',
            noInitialRun: true,
            ...setup.config,
            // MainLoop.init() registers these once, when the factory runs, so
            // they must be in the config — assigning them later has no effect.
            ...(this.crashes?.wrap(hooks) ?? hooks),
        });
        await mountSaveFS(mod);

        const gc = this.gc = setup.control(mod);
        await gc.configure(info, bios);
        const boot = this.boot = gc.install(roms);
        if (save) {
            this.replacedSave = await gc.readSaveRAM();
            this.saveLoaded = await gc.writeSaveRAM(save);
        }
        this.input = new InputController(gc, filterBindingsToButtons(opts.bindings, this.allowedRetroIds), opts.handlers);

        await gc.boot(boot.path);
        gc.run();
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
        this.ports = gc.getControllerPorts();
        if (system === 'psx') {
            this.ports = this.ports.map(port => {
                const currentDevice = resolveDeviceForPort(port, devices);
                if (currentDevice != null) gc.setControllerPortDevice(port.port, currentDevice);
                return { ...port, currentDevice };
            });
        }

        this.srmTimer = setInterval(() => gc.flushSRAM(), SRM_SYNC_INTERVAL_MS);

        // The game runs without the user's last shader too, if that can't be had.
        const shader = getStoredShader(libretroName);
        if (shader !== SHADER_DISABLED) gc.setShader(shader).catch(e => console.warn('shader unavailable:', e));
    }

    pause():  void { this.gc?.pause();  this.input?.setSuspended(true);  }
    resume(): void { this.gc?.resume(); this.input?.setSuspended(false); }
    answerText(text: string, button: number): string | null { return this.gc?.answerText?.(text, button) ?? null; }
    setInputBindings(b: InputBindings): void { this.input?.setBindings(filterBindingsToButtons(b, this.allowedRetroIds)); }

    /**
     * The core's live options, given the ones the user has set. Records the
     * value of each option not set and not seen before as its default, so
     * options a core only lists later are caught the first time they're read.
     */
    private readOptions(userSet: Record<string, string>): CoreOption[] {
        if (!this.gc) return [];
        return parseCoreOptions(this.gc.getCoreOptionsRaw(), this.libretroName).map(opt => {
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

    getCoreOptions(): CoreOption[] { return this.readOptions(loadStoredCoreOptions(this.libretroName)); }

    setCoreOption(key: string, value: string): void {
        this.gc?.setVariable(key, value);
        saveStoredCoreOption(this.libretroName, key, value);
    }

    resetCoreOptions(): void {
        for (const opt of this.getCoreOptions()) this.gc?.setVariable(opt.key, opt.defaultValue);
        clearStoredCoreOptions(this.libretroName);
    }

    async setShader(name: string): Promise<void> {
        setStoredShader(this.libretroName, name);
        await this.gc?.setShader(name);
    }

    getDiscInfo(): DiscInfo {
        return { count: this.gc?.getDiscCount() ?? 0, current: this.gc?.getCurrentDisc() ?? 0 };
    }

    setDisc(index: number): void { this.gc?.setCurrentDisc(index); }

    setControllerDevice(port: number, deviceId: number): void {
        this.gc?.setControllerPortDevice(port, deviceId);
        saveStoredControllerDevice(this.opts.gameBaseName, port, deviceId);
        this.ports = this.ports.map(p => p.port === port ? { ...p, currentDevice: deviceId } : p);
    }

    /** Stop the core. Nothing here works after. */
    destroy(): void {
        // Before abort(), which looks like a crash.
        this.crashes?.stop();
        if (this.srmTimer) clearInterval(this.srmTimer);
        try { this.gc?.saveSRAM(); } catch (e) { console.error('writing the save on the way out failed:', e); }
        this.input?.detach();
        if (this.mod) {
            unmountSaveFS(this.mod);
            // Emscripten's abort() throws a RuntimeError to halt execution.
            try { (this.mod.retireDolphin ?? this.mod.abort)?.(); } catch { /* expected */ }
        }
        this.gc?.dispose();
        this.setup?.dispose?.();
        this.core?.dispose();
        this.gc = null;
    }
}
