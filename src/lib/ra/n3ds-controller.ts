// Drives the Azahar core. What a 3DS game does its own way is an override here:
// it's read from disk as it plays, and saves to an SD card rather than save RAM.

import type { BootFiles, RomFile } from '@/lib/discs';
import { openN3DSRom, type N3DSRom } from '@/lib/n3ds-rom';
import { parseCoreOptions } from '@/lib/ra/core-options';
import { GameController } from '@/lib/ra/game';
import { keyboardConfig, refusal, type KeyboardConfig, type TextRequest } from '@/lib/ra/n3ds-keyboard';
import { TitleSaves } from '@/lib/ra/n3ds-saves';
import { guardTouchScreen } from '@/lib/ra/n3ds-touch';
import { streamFile } from '@/lib/ra/stream-file';
import type { LibretroModule } from '@/lib/ra/types';

/** How long the console shows each picture. */
const FRAME_MS = 4481136 / 268111.856;
/** A frame may start this early, rather than wait for the display's next refresh. */
const EARLY_MS = 2;

/**
 * Keeps a game from running faster than the console, on displays with a higher
 * refresh rate. RetroArch goes by the sound for that, but there isn't always any:
 * a game first has to turn the console's sound chip on.
 */
class FrameLimit {
    /** Counts the frames that have run, once there's a core to ask. */
    count: (() => number) | null = null;
    /** Fast-forward. */
    off = false;
    private frames = 0;
    private due = 0;

    /** Whether it's time for the next frame. */
    readonly ready = (): boolean => {
        if (!this.count || this.off) return true;
        const now = performance.now();
        const frames = this.count();
        if (frames !== this.frames) {
            this.frames = frames;
            // One that's late doesn't make the next ones hurry, but by a frame at most.
            this.due = Math.max(this.due + FRAME_MS, now - FRAME_MS);
        }
        return now >= this.due - EARLY_MS;
    };
}

/** What has to be settled before the core's module is made. */
export interface N3DSSetup {
    rom: N3DSRom;
    limit: FrameLimit;
    /** For the module: Emscripten asks preMainLoop before each turn of the main loop. */
    config: { preMainLoop: () => boolean } & KeyboardConfig;
}

/** `ask` is called when the game wants something typed in, and `notify` with a message from it. */
export async function openN3DS(
    roms: RomFile[], ask: (request: TextRequest) => void, notify: (message: string) => void,
): Promise<N3DSSetup> {
    const limit = new FrameLimit();
    return {
        rom: await openN3DSRom(roms[0].file!, roms[0].name),
        limit,
        config: { preMainLoop: limit.ready, ...keyboardConfig(ask, notify) },
    };
}

export class N3DSController extends GameController {
    private readonly rom: N3DSRom;
    private readonly limit: FrameLimit;
    private readonly saves: TitleSaves | null;
    private readonly options = new Map<string, string>();
    private readonly answer: (text: string, button: number) => number;
    private releaseTouch: (() => void) | null = null;

    /** Create once the saves directory is mounted. */
    constructor(mod: LibretroModule, canvas: HTMLCanvasElement, setup: N3DSSetup) {
        super(mod, canvas, 'azahar');
        this.rom = setup.rom;
        this.limit = setup.limit;
        this.saves = this.rom.titleId ? new TitleSaves(mod, this.rom.titleId) : null;
        this.answer = mod.cwrap<number>('joetemulator_answer_text', 'number', ['string', 'number']);
    }

    override install(): BootFiles {
        const path = '/' + this.rom.name;
        streamFile(this.mod, path, this.rom.contents);
        return { path, files: [], discs: [] };
    }

    override boot(path: string): void {
        // Before the core adds its own listeners, and so ahead of them.
        this.releaseTouch = guardTouchScreen(this.videoCanvas, key => this.options.get(key));
        super.boot(path);
        this.limit.count = () => this.frameCount();
        for (const { key, current } of parseCoreOptions(this.getCoreOptionsRaw())) this.options.set(key, current);
    }

    override dispose(): void {
        super.dispose();
        this.releaseTouch?.();
    }

    override toggleFastForward(enabled: boolean): void {
        super.toggleFastForward(enabled);
        this.limit.off = enabled;
    }

    override answerText(text: string, button: number): string | null { return refusal(this.answer(text, button)); }

    /** The core keeps reporting the value it started with, so note what's been set since. */
    override setVariable(option: string, value: string): void {
        super.setVariable(option, value);
        this.options.set(option, value);
    }

    /** These states take tens of MB, and RetroArch leaves the core's copy of each to us. */
    protected override releaseState(ptr: number): void { this.mod._free?.(ptr); }

    override hasSaveRAM(): boolean { return !!this.saves; }
    override saveRamHash(): number | null { return this.saves?.stamp() ?? null; }
    override async readSaveRAM(): Promise<Uint8Array | null> { return this.saves?.read() ?? null; }
    override async writeSaveRAM(bytes: Uint8Array): Promise<boolean> { return this.saves?.write(bytes) ?? false; }
}
