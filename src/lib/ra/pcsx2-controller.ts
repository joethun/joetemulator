// Drives PCSX2, the PlayStation 2 emulator. It isn't a libretro core, so this does
// all of what RetroArch does for the others, and the runtime and the rest of the app
// can treat it like any of them. Its parts are in pcsx2.ts.

import { discOrder, type BootFiles, type RomFile } from '@/lib/discs';
import { CanvasShader } from '@/lib/ra/canvas-shader';
import { GameController } from '@/lib/ra/game';
import { ANALOG_BASE, ANALOG_MAX } from '@/lib/ra/input';
import type { MemoryWatch } from '@/lib/ra/memory-watch';
import {
    PCSX2Card, PCSX2Drive, PCSX2Screen, PCSX2States, bootDisc, isRunning, startAudio, watchPCSX2Memory,
} from '@/lib/ra/pcsx2';
import { PCSX2Pipelines } from '@/lib/ra/pcsx2-pipelines';
import { SHADER_DISABLED } from '@/lib/ra/shaders';
import type { PCSX2Module } from '@/lib/ra/types';
import { hasHardwareWebGPU } from '@/lib/ra/webgpu';
import { ps2DiscContents } from '@/lib/ps2-disc';

/** PCSX2's name for each retropad id. */
const PAD_INPUTS = [
    'Cross', 'Square', 'Select', 'Start', 'Up', 'Down', 'Left', 'Right',
    'Circle', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'L3', 'R3',
    'LRight', 'LLeft', 'LDown', 'LUp', 'RRight', 'RLeft', 'RDown', 'RUp',
];
const NUM_PORTS = 2;

/** The options it has, each choice with the number the core takes for it. The first is the default. */
const OPTIONS: Record<string, Record<string, number>> = {
    pcsx2_internal_resolution: { '1x': 1, '2x': 2 },
    pcsx2_cpu_underclock: { off: 0, '75%': -1, '60%': -2, '50%': -3 },
};

/** How often to check that it's still running. */
const WATCH_MS = 1000;

/** What has to be settled before the core's module is made. */
export interface PCSX2Setup {
    bios: File;
    screen: PCSX2Screen;
    /** Draws on the GPU. Without, it draws in software, which is slow. */
    hardware: boolean;
    /** What the module needs to be made with. */
    config: object;
}

export async function openPCSX2(canvas: HTMLCanvasElement, bios: File): Promise<PCSX2Setup> {
    const hardware = await hasHardwareWebGPU();
    const screen = new PCSX2Screen(canvas);
    return {
        bios, hardware, screen,
        config: {
            tstFramePort: screen.connect,
            // Called as the core settles on how to draw. The screen shows either kind of frame.
            tstGpuMode: () => {},
            tstGpuFallback: (reason: string) => console.warn('PCSX2 draws in software:', reason),
        },
    };
}

export class PCSX2Controller extends GameController {
    private readonly card: PCSX2Card;
    private readonly states: PCSX2States;
    private readonly pipelines: PCSX2Pipelines;
    /** The core's number for each retropad id. */
    private readonly pad: number[];
    private readonly options: Record<string, string> = {};
    /** These two are set as the game boots. */
    private drive: PCSX2Drive | null = null;
    private memory: MemoryWatch | null = null;
    private discs: RomFile[] = [];
    private stopAudio: (() => void) | null = null;
    private watch: ReturnType<typeof setInterval> | null = null;
    private overlay: CanvasShader | null = null;

    /** Create once the saves directory is mounted. */
    constructor(
        protected override readonly mod: PCSX2Module,
        canvas: HTMLCanvasElement,
        private readonly setup: PCSX2Setup,
        gameName: string,
        private readonly onCrash?: (error: Error) => void,
    ) {
        super(mod, canvas, 'pcsx2');
        this.card = new PCSX2Card(mod, gameName);
        this.states = new PCSX2States(mod);
        this.pipelines = new PCSX2Pipelines(mod, gameName);
        const number = mod.cwrap<number>('pcsx2web_pad_input', 'number', ['string']);
        this.pad = PAD_INPUTS.map(name => number(name));
        for (const [key, choices] of Object.entries(OPTIONS)) this.setVariable(key, Object.keys(choices)[0]);
    }

    // ── session ─────────────────────────────────────────────────────────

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
        const { mod, setup } = this;
        this.drive = new PCSX2Drive(mod, this.discs);
        const [disc, bios] = await Promise.all([this.drive.open(), setup.bios.arrayBuffer(), this.pipelines.start()]);
        setup.screen.watch(mod);
        mod.callMain(['-gpu', setup.hardware ? '1' : '0']);
        this.stopAudio = startAudio(mod);
        await bootDisc(mod, new Uint8Array(bios), disc);
        this.memory = watchPCSX2Memory(mod);
        this.readMemory = this.memory.read.bind(this.memory);
        this.watch = setInterval(() => {
            if (isRunning(mod)) return;
            this.stopWatching();
            this.onCrash?.(new Error('PCSX2 stopped unexpectedly.'));
        }, WATCH_MS);
    }

    private stopWatching(): void {
        if (this.watch) clearInterval(this.watch);
        this.watch = null;
    }

    override dispose(): void {
        super.dispose();
        this.stopWatching();
        this.overlay?.dispose();
        this.setup.screen.dispose();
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

    override get slowVideo(): boolean { return !this.setup.hardware; }

    override async setShader(name: string): Promise<void> {
        if (name === SHADER_DISABLED && !this.overlay) return;
        this.overlay ??= new CanvasShader(this.videoCanvas);
        await this.overlay.set(name);
    }

    // ── options ─────────────────────────────────────────────────────────

    override getCoreOptionsRaw(): string {
        return Object.entries(OPTIONS).map(([key, choices]) => {
            const [first, ...rest] = Object.keys(choices);
            return `${key}|${this.options[key]}; ${[`(Default) ${first}`, ...rest].join('|')}`;
        }).join('\n');
    }

    override setVariable(option: string, value: string): void {
        const number = OPTIONS[option]?.[value];
        if (number === undefined) return;
        this.options[option] = value;
        if (option === 'pcsx2_cpu_underclock') this.mod._pcsx2web_set_ee_cycle_rate(number);
        else {
            this.mod._pcsx2web_set_upscale(number);
            // Frames come at this size, so the canvas and the shaders see the console's own pixels.
            this.mod._pcsx2web_surface_size(640 * number, 480 * number, 1);
        }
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
    override getMemoryMapRaw(): string | null { return this.memory?.map ?? null; }
}
