// Drives PCSX2, the PlayStation 2 emulator. It isn't a libretro core, so this does
// all of what RetroArch does for the others, and the runtime and the rest of the app
// can treat it like any of them. Its parts are in core.ts.

import { discOrder, type BootFiles, type RomFile } from '@/lib/discs/disc-set';
import { ps2DiscContents } from '@/lib/discs/ps2';
import { ANALOG_BASE, ANALOG_MAX } from '@/lib/ra/controls/bindings';
import { EmulatorOptions, type EmulatorSetting } from '@/lib/ra/core-options';
import { GameController, type CoreContext, type CoreSetup } from '@/lib/ra/game';
import type { MemoryWatch } from '@/lib/ra/memory-watch';
import { PCSX2Card, PCSX2Drive, PCSX2Screen, PCSX2States, bootDisc, isRunning, startAudio, watchPCSX2Memory } from '@/lib/ra/pcsx2/core';
import { PCSX2Pipelines } from '@/lib/ra/pcsx2/pipelines';
import type { PCSX2Module } from '@/lib/ra/types';
import { CanvasShader } from '@/lib/ra/video/canvas-shader';
import { SHADER_DISABLED } from '@/lib/ra/video/shaders';
import { hasHardwareWebGPU } from '@/lib/ra/video/webgpu';

/** PCSX2's name for each retropad id. */
const PAD_INPUTS = [
    'Cross', 'Square', 'Select', 'Start', 'Up', 'Down', 'Left', 'Right',
    'Circle', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3',
    'LRight', 'LLeft', 'LDown', 'LUp', 'RRight', 'RLeft', 'RDown', 'RUp',
];
const NUM_PORTS = 2;

const GRAPHICS = 'EmuCore/GS';
const SPEED = 'EmuCore/Speedhacks';

/** Shapes of TV to choose from, as width over height. */
const ASPECTS: Record<string, number> = { auto: 4 / 3, '4:3': 4 / 3, '16:9': 16 / 9, '10:7': 10 / 7 };

/** The settings worth changing here, named and numbered as in PCSX2's Config.h. */
const SETTINGS: Record<string, EmulatorSetting> = {
    // Its WebGPU renderer doesn't go beyond 2x yet.
    pcsx2_internal_resolution: { section: GRAPHICS, key: 'upscale_multiplier', initial: '1x', choices: { '1x': '1', '2x': '2' } },
    // The player picks the shape, as a game can't say it's drawing for a wide TV. On auto, PCSX2
    // fits the picture in a 4:3 one itself. On the others, it fills the shape sizePicture gives it.
    pcsx2_aspect_ratio: {
        section: GRAPHICS, key: 'AspectRatio', initial: 'auto',
        choices: { auto: 'Auto 4:3/3:2', '4:3': 'Stretch', '16:9': 'Stretch', '10:7': 'Stretch' },
    },
    pcsx2_texture_filtering: {
        section: GRAPHICS, key: 'filter', initial: 'auto',
        choices: { auto: '2', nearest: '0', bilinear: '1', bilinear_except_sprites: '3' },
    },
    pcsx2_anisotropic_filtering: {
        section: GRAPHICS, key: 'MaxAnisotropy', initial: 'off',
        choices: { off: '0', '2x': '2', '4x': '4', '8x': '8', '16x': '16' },
    },
    pcsx2_mipmapping: { section: GRAPHICS, key: 'hw_mipmap', initial: 'on', choices: { on: 'true', off: 'false' } },
    pcsx2_blending_accuracy: {
        section: GRAPHICS, key: 'accurate_blending_unit', initial: 'basic',
        choices: { minimum: '0', basic: '1', medium: '2', high: '3', full: '4', maximum: '5' },
    },
    pcsx2_dithering: {
        section: GRAPHICS, key: 'dithering_ps2', initial: 'unscaled',
        choices: { off: '0', scaled: '1', unscaled: '2' },
    },
    pcsx2_deinterlacing: {
        section: GRAPHICS, key: 'deinterlace_mode', initial: 'auto',
        choices: {
            auto: '0', off: '1', weave_top_first: '2', weave_bottom_first: '3', bob_top_first: '4', bob_bottom_first: '5',
            blend_top_first: '6', blend_bottom_first: '7', adaptive_top_first: '8', adaptive_bottom_first: '9',
        },
    },
    // Fetching pictures back from the graphics card is slow, and some games only do it for an effect.
    pcsx2_gpu_readbacks: {
        section: GRAPHICS, key: 'HWDownloadMode', initial: 'accurate',
        choices: { accurate: '0', unsynchronized: '3', off: '4' },
    },
    pcsx2_cpu_underclock: {
        section: SPEED, key: 'EECycleRate', initial: 'off',
        choices: { off: '0', '75%': '-1', '60%': '-2', '50%': '-3' },
    },
    pcsx2_cpu_cycle_skip: {
        section: SPEED, key: 'EECycleSkip', initial: 'off',
        choices: { off: '0', mild: '1', moderate: '2', maximum: '3' },
    },
};

/** How often to check that it's still running. */
const WATCH_MS = 1000;
/** How often to look for new frames, as there's no main loop to hook into. */
const FRAME_POLL_MS = 10;

export async function openPCSX2(context: CoreContext): Promise<CoreSetup> {
    const hardware = await hasHardwareWebGPU();
    const screen = new PCSX2Screen(context.canvas);
    return {
        control: mod => new PCSX2Controller(mod as PCSX2Module, context, screen, hardware),
        dispose: () => screen.dispose(),
        reportsCrashes: true,
        config: {
            tstFramePort: screen.connect,
            // Called as the core settles on how to draw. The screen shows either kind of frame.
            tstGpuMode: () => {},
            tstGpuFallback: (reason: string) => console.warn('PCSX2 draws in software:', reason),
        },
    };
}

class PCSX2Controller extends GameController {
    private readonly card: PCSX2Card;
    private readonly states: PCSX2States;
    private readonly pipelines: PCSX2Pipelines;
    /** The core's number for each retropad id. */
    private readonly pad: number[];
    private readonly options = new EmulatorOptions(SETTINGS);
    private readonly set: (section: string, key: string, value: string) => void;
    /** These two are set as the game boots. */
    private drive: PCSX2Drive | null = null;
    private memory: MemoryWatch | null = null;
    private discs: RomFile[] = [];
    private stopAudio: (() => void) | null = null;
    private watch: ReturnType<typeof setInterval> | null = null;
    private frames: ReturnType<typeof setInterval> | null = null;
    private overlay: CanvasShader | null = null;

    constructor(
        protected override readonly mod: PCSX2Module,
        private readonly context: CoreContext,
        private readonly screen: PCSX2Screen,
        /** Draws on the GPU. Without, it draws in software, which is slow. */
        private readonly hardware: boolean,
    ) {
        super(mod, context.canvas, context.libretroName);
        this.card = new PCSX2Card(mod, context.gameBaseName);
        this.states = new PCSX2States(mod);
        this.pipelines = new PCSX2Pipelines(mod, context.gameBaseName);
        const number = mod.cwrap<number>('pcsx2web_pad_input', 'number', ['string']);
        this.pad = PAD_INPUTS.map(name => number(name));
        this.set = mod.cwrap<void>('joetemulator_set_setting', 'null', ['string', 'string', 'string']);
        this.sizePicture();
    }

    // ── session ─────────────────────────────────────────────────────────

    /** It has no config files, and gets its BIOS as it boots. */
    override async configure(): Promise<void> { /* nothing to write */ }

    override install(roms: RomFile[]): BootFiles {
        const order = discOrder(roms);
        this.discs = order.length ? order.map(name => roms.find(r => r.name === name)!) : roms.slice(0, 1);
        return {
            path: '/' + this.discs[0].name,
            files: roms.map(({ name, file }) => ({ name, bytes: ps2DiscContents(file!) })),
            discs: order,
        };
    }

    override async boot(): Promise<void> {
        const { mod } = this;
        this.drive = new PCSX2Drive(mod, this.discs);
        const [disc, bios] = await Promise.all([this.drive.open(), this.context.bios[0].file.arrayBuffer(), this.pipelines.start()]);
        this.screen.watch(mod);
        mod.callMain(['-gpu', this.hardware ? '1' : '0']);
        this.stopAudio = startAudio(mod);
        await bootDisc(mod, new Uint8Array(bios), disc);
        this.memory = watchPCSX2Memory(mod);
        this.readMemory = this.memory.read.bind(this.memory);
        this.watch = setInterval(() => {
            if (isRunning(mod)) return;
            this.stopWatching();
            this.context.onCrash(new Error('PCSX2 stopped unexpectedly.'));
        }, WATCH_MS);
    }

    /** It runs already. */
    override run(): void { this.frames = setInterval(this.context.onFrames, FRAME_POLL_MS); }

    private stopWatching(): void {
        if (this.watch) clearInterval(this.watch);
        this.watch = null;
    }

    override dispose(): void {
        super.dispose();
        this.stopWatching();
        if (this.frames) clearInterval(this.frames);
        this.overlay?.dispose();
        this.drive?.dispose();
        this.stopAudio?.();
        this.pipelines.dispose();
        this.mod.stopped = true;
        this.mod.PThread.terminateAllThreads();
    }

    override pause(): void { this.mod._joetemulator_set_paused(1); }
    override resume(): void { this.mod._joetemulator_set_paused(0); }
    override restart(): void { this.mod._joetemulator_reset(); }
    override toggleFastForward(enabled: boolean): void { this.mod._joetemulator_set_fast_forward(Number(enabled)); }

    // ── saves ───────────────────────────────────────────────────────────

    override saveState(): Promise<Uint8Array | null> { return this.states.save(); }
    override async loadState(state: Uint8Array): Promise<void> {
        if (!await this.states.load(state)) throw new Error('PCSX2 refused the save state.');
        this.memory?.skip();
    }

    override saveSRAM(): void { this.card.keep(); }
    protected override writeSaves(): void { this.card.keep(true); }
    override hasSaveRAM(): boolean { return true; }
    override saveRamHash(): number { return this.card.stamp(); }
    override readSaveRAM(): Uint8Array { return this.card.read(); }
    override writeSaveRAM(bytes: Uint8Array): boolean { return this.card.write(bytes); }

    // ── controls ────────────────────────────────────────────────────────

    override simulateInput(player: number, button: number, value: number): void {
        if (player >= NUM_PORTS) return;
        this.mod._pcsx2web_pad(player, this.pad[button], button >= ANALOG_BASE ? value / ANALOG_MAX : value);
    }

    override getControllerPorts(): [] { return []; }
    override setControllerPortDevice(): void { /* always a DualShock 2 */ }

    // ── picture ─────────────────────────────────────────────────────────

    override get slowVideo(): boolean { return !this.hardware; }

    /** The core can't say, but the canvas has the shape of the frames it shows. */
    override getDisplayAspect(): number { return this.videoCanvas.width / this.videoCanvas.height; }

    override async setShader(name: string): Promise<void> {
        if (name === SHADER_DISABLED && !this.overlay) return;
        this.overlay ??= new CanvasShader(this.videoCanvas);
        await this.overlay.set(name);
    }

    // ── options ─────────────────────────────────────────────────────────

    override getCoreOptionsRaw(): string { return this.options.serialize(); }

    override setVariable(option: string, choice: string): void {
        const setting = this.options.choose(option, choice);
        if (!setting) return;
        this.set(setting.section, setting.key, setting.value);
        this.sizePicture();
    }

    /** Frames come at this size, so the canvas and the shaders see the console's own pixels. */
    private sizePicture(): void {
        const height = 480 * parseInt(this.options.get('pcsx2_internal_resolution')!);
        this.screen.aspect = ASPECTS[this.options.get('pcsx2_aspect_ratio')!];
        this.mod._pcsx2web_surface_size(Math.round(height * this.screen.aspect), height, 1);
    }

    // ── discs ───────────────────────────────────────────────────────────

    override getDiscCount(): number { return this.discs.length; }
    override getCurrentDisc(): number { return this.drive?.current ?? 0; }
    override setCurrentDisc(index: number): void { this.drive?.change(index); }

    // ── memory, for achievements ────────────────────────────────────────

    override get heap(): Uint8Array { return this.memory?.heap ?? super.heap; }
    override eachFrame(fn: () => void): void { this.memory?.eachFrame(fn); }
    override frameCount(): number { return this.memory?.currentFrame ?? 0; }
    /** The map has it all. */
    override getMemoryInfo(): [number, number] { return [0, 0]; }
    override getMemoryMapRaw(): string { return this.memory?.map ?? ''; }
}
