// Drives the Dolphin core. Whatever a GameCube or Wii game does its own way is an
// override here, so the runtime and the rest of the app can treat it like any
// other core. The parts it's put together from are in dolphin.ts,
// dolphin-saves.ts and wii-remote.ts.

import { discOrder, type BootFiles, type RomFile } from '@/lib/discs';
import { readNintendoDisc, type NintendoDisc } from '@/lib/nintendo-disc';
import { CanvasShader } from '@/lib/ra/canvas-shader';
import type { ControllerPort } from '@/lib/ra/controllers';
import { EmulatorOptions } from '@/lib/ra/core-options';
import {
    DolphinDrive, WIDESCREEN, discReaders, dolphinSettings, openDolphinVideo, showWide, streamDiscs, watchDolphinMemory,
    type DolphinVideo,
} from '@/lib/ra/dolphin';
import { DiscSaves, linkSaves } from '@/lib/ra/dolphin-saves';
import { GameController } from '@/lib/ra/game';
import type { MemoryWatch } from '@/lib/ra/memory-watch';
import type { DolphinModule } from '@/lib/ra/types';
import { WiiRemotes, plugGameCubePad } from '@/lib/ra/wii-remote';

/** What has to be settled before the core's module is made. */
export interface DolphinSetup {
    disc: NintendoDisc;
    /** Null when the core draws in software, which is slow, for lack of WebGPU. */
    video: DolphinVideo | null;
}

export async function openDolphin(canvas: HTMLCanvasElement, roms: RomFile[]): Promise<DolphinSetup> {
    const disc = await readNintendoDisc(roms[0].file!);
    if (!disc) throw new Error("This isn't a GameCube or Wii disc image. Use an .iso, .rvz or .wbfs file.");
    return { disc, video: await openDolphinVideo(canvas) };
}

export class DolphinController extends GameController {
    private readonly video: DolphinVideo | null;
    private readonly saves: DiscSaves;
    /** Takes the controls while a Wii game runs. */
    private readonly wii: WiiRemotes | null;
    private readonly options: EmulatorOptions;
    private readonly set: (graphics: number, section: string, key: string, value: string) => void;
    private discs: string[] = [];
    private releaseDiscs: (() => void) | null = null;
    /** These two are set once the game has booted. */
    private memory: MemoryWatch | null = null;
    private drive: DolphinDrive | null = null;
    /** Applies shaders, as the WebGPU picture never passes through RetroArch. */
    private overlay: CanvasShader | null = null;
    private crashed = false;

    /** Create once the saves directory is mounted. `devices` is each player's stored choice of controller. */
    constructor(
        protected override readonly mod: DolphinModule,
        canvas: HTMLCanvasElement,
        setup: DolphinSetup,
        devices: Record<number, number>,
        private readonly onCrash?: (error: Error) => void,
    ) {
        super(mod, canvas, 'dolphin');
        this.video = setup.video;
        linkSaves(mod);
        this.saves = new DiscSaves(mod, setup.disc);
        this.wii = setup.disc.system === 'wii' ? new WiiRemotes(mod, canvas, devices) : null;
        if (this.wii) showWide(canvas);
        this.options = new EmulatorOptions(dolphinSettings(setup.disc.system, this.video));
        this.set = mod.cwrap<void>('DolphinWeb_SetSetting', 'null', ['number', 'string', 'string', 'string']);
    }

    // ── session ─────────────────────────────────────────────────────────

    /** Dolphin reads no .m3u: it boots the first disc, and DolphinDrive swaps them. */
    override install(roms: RomFile[]): BootFiles {
        this.discs = discOrder(roms);
        this.releaseDiscs = streamDiscs(this.mod, roms);
        return {
            path: '/' + (this.discs[0] ?? roms[0].name),
            files: discReaders(this.mod, roms, () => this.disposed || this.crashed),
            discs: this.discs,
        };
    }

    override async boot(path: string): Promise<void> {
        const { mod } = this;
        await this.video?.start(mod, e => this.crash(e));
        mod.callMain([path]);
        await mod.dolphinReady;
        if (this.disposed) return;
        mod.onDolphinStop = () => this.crash(new Error('Dolphin stopped unexpectedly.'));
        this.memory = watchDolphinMemory(mod);
        this.readMemory = this.memory.read.bind(this.memory);
        this.drive = new DolphinDrive(mod, this.memory, this.discs);
        this.wii?.start();
    }

    private crash(error: Error): void {
        if (this.disposed) return;
        this.crashed = true;
        this.mod.retireDolphin();
        this.onCrash?.(error);
    }

    override dispose(): void {
        super.dispose();
        this.overlay?.dispose();
        this.drive?.dispose();
        this.wii?.dispose();
        this.releaseDiscs?.();
    }

    protected override writeSaves(): void {
        super.writeSaves();
        // After a crash the core's workers are gone, and this would wait on them
        // forever. Dolphin has already written any save over a second old.
        if (!this.crashed) this.mod._FlushMemoryCards();
    }

    // ── in-game saves ───────────────────────────────────────────────────
    // On a memory card or the Wii's own storage, as files, rather than in save RAM.

    override hasSaveRAM(): boolean { return true; }
    override saveRamHash(): number | null { return this.saves.stamp(); }
    override readSaveRAM(): Promise<Uint8Array | null> { return this.saves.read(); }
    /** Only before boot. */
    override writeSaveRAM(bytes: Uint8Array): Promise<boolean> { return this.saves.write(bytes); }

    // ── controls ────────────────────────────────────────────────────────

    override simulateInput(player: number, button: number, value: number): void {
        if (!this.wii?.input(player, button, value)) super.simulateInput(player, button, value);
    }

    /** Dolphin starts with only the first player's plugged in. */
    override setPlayerConnected(player: number, connected: boolean): void {
        if (this.wii) this.wii.connect(player, connected);
        else plugGameCubePad(this.mod, player, connected);
    }

    override getControllerPorts(): ControllerPort[] {
        return this.wii?.ports ?? super.getControllerPorts();
    }

    override setControllerPortDevice(port: number, device: number): void {
        if (this.wii) this.wii.setDevice(port, device);
        else super.setControllerPortDevice(port, device);
    }

    // ── picture ─────────────────────────────────────────────────────────

    protected override get fillsCanvas(): boolean { return !!this.video; }
    override get slowVideo(): boolean { return !this.video; }

    override async setShader(name: string): Promise<void> {
        if (!this.video) return super.setShader(name);
        this.overlay ??= new CanvasShader(this.videoCanvas);
        await this.overlay.set(name);
    }

    /** The canvas is as wide as the picture then. */
    override getDisplayAspect(): number {
        return this.options.get(WIDESCREEN) === 'on' ? 16 / 9 : super.getDisplayAspect();
    }

    // ── options ─────────────────────────────────────────────────────────

    override getCoreOptionsRaw(): string { return this.options.serialize(); }

    /** Only once the game has booted, as Dolphin has no settings before. */
    override setVariable(option: string, choice: string): void {
        const setting = this.options.choose(option, choice);
        if (!setting) return;
        const [file, section] = setting.section.split('/');
        this.set(Number(file === 'GFX'), section, setting.key, setting.value);
    }

    // ── discs ───────────────────────────────────────────────────────────

    override getDiscCount(): number { return this.discs.length; }
    override getCurrentDisc(): number { return this.drive?.current ?? 0; }
    override setCurrentDisc(index: number): void { this.drive?.change(index); }

    // ── memory, for achievements ────────────────────────────────────────

    override eachFrame(fn: () => void): void { this.memory?.eachFrame(fn); }
    override frameCount(): number { return this.memory?.currentFrame ?? 0; }
    /** The map has it all. */
    override getMemoryInfo(): [number, number] { return [0, 0]; }
    override getMemoryMapRaw(): string | null { return this.memory?.map ?? null; }
}
