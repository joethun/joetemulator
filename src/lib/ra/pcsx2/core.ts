// The parts PCSX2Controller is put together from. PCSX2 isn't a libretro core and
// RetroArch doesn't run it: it's TabStationToo's build of the emulator itself, which
// runs on its own threads and is driven through the pcsx2web_* exports.
//
// scripts/cores/pcsx2/build.sh builds the files in PCSX2_ASSETS, and
// joetemulator.patch there adds the joetemulator_* exports.

import type { RomFile } from '@/lib/discs/disc-set';
import { fileExt } from '@/lib/files/names';
import { SAVES_DIR, writeFile } from '@/lib/ra/fs';
import { MemoryWatch } from '@/lib/ra/memory-watch';
import { FramePacer } from '@/lib/ra/pcsx2/frame-pacer';
import type { PCSX2Module } from '@/lib/ra/types';
import { PS2_CARD_BYTES } from '@/lib/saves/memory-cards';
import { fnv1a } from '@/lib/utils';

export const PCSX2_ASSETS = '/cores/pcsx2/';

/** Wait for the core's threads to get to something. */
async function until(mod: PCSX2Module, done: () => boolean): Promise<void> {
    while (!done()) {
        if (mod.stopped) throw new Error('The game was closed.');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

/** Read a word the core's threads write, `index` words past `pointer`. */
const loadWord = (mod: PCSX2Module, pointer: number, index = 0): number =>
    Atomics.load(new Uint32Array(mod.wasmMemory.buffer), (pointer >>> 2) + index);

/** Call an export that takes strings. */
const call = (mod: PCSX2Module, name: string, ...args: (string | number)[]): number =>
    mod.cwrap<number>(name, 'number', args.map(a => typeof a === 'string' ? 'string' : 'number'))(...args);

/**
 * Queue an operation on the emulator's own thread and wait for it. Its results
 * read `(count << 1) | succeeded`, so a new one always differs from the last.
 */
async function queued(mod: PCSX2Module, start: () => number, result: () => number): Promise<boolean> {
    const before = result();
    if (start() !== 0) return false;
    await until(mod, () => result() !== before);
    return (result() & 1) === 1;
}

// ── picture ─────────────────────────────────────────────────────────────────

/** Words of the core's description of the frame it last drew in software. */
const FRAME = { SEQ: 0, WIDTH: 1, HEIGHT: 2, PIXELS: 3 } as const;

/** A frame drawn on the GPU, as its thread posts it. */
interface FrameMessage { type: string; bitmap?: ImageBitmap; vsync: number }

/** More frames than this waiting means drawing has fallen behind. */
const MAX_WAITING = 3;
/** Screen refreshes this far apart have stopped, as they do in a hidden tab. */
const STALLED_MS = 100;

/** Shows the core's frames, which it draws off screen, on the game's canvas. */
export class PCSX2Screen {
    private readonly ctx: CanvasRenderingContext2D;
    private port: MessagePort | null = null;
    private rafId = 0;
    private lastSeq = 0;
    /** Frames drawn in software, before they're stretched to their shape. */
    private readonly software = new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })!;
    /** The picture's width over its height. Frames drawn on the GPU come that way; those drawn in software don't. */
    aspect = 4 / 3;
    private readonly pacer = new FramePacer();
    /** Frames drawn on the GPU that wait for their time, oldest first. */
    private waiting: Array<{ bitmap: ImageBitmap; due: number }> = [];
    private lastRefresh = 0;
    private refreshMs = 1000 / 60;

    constructor(private readonly canvas: HTMLCanvasElement) {
        // A 2D canvas takes either kind of frame, so losing the GPU mid-game doesn't need another.
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error("This browser couldn't make a canvas for the game.");
        this.ctx = ctx;
    }

    /** Receives the channel for frames drawn on the GPU, once the core has one. */
    readonly connect = (port: MessagePort): void => {
        this.port = port;
        port.onmessage = ({ data }: MessageEvent<FrameMessage | null>) => {
            if (data?.type !== 'frame' || !data.bitmap) return;
            const now = performance.now();
            this.waiting.push({ bitmap: data.bitmap, due: this.pacer.schedule(now, data.vsync) });
            if (now - this.lastRefresh > STALLED_MS) this.showDue(Infinity);
            else if (this.waiting.length > MAX_WAITING) this.waiting.shift()?.bitmap.close();
        };
    };

    /** Draw the newest frame whose time has come by `time`. Older ones are skipped. */
    private showDue(time: number): void {
        let next: ImageBitmap | undefined;
        while (this.waiting.length && this.waiting[0].due <= time) {
            next?.close();
            next = this.waiting.shift()!.bitmap;
        }
        if (!next) return;
        this.fit(this.canvas, next.width, next.height);
        this.ctx.drawImage(next, 0, 0);
        next.close();
    }

    /** Show frames as the screen refreshes: those waiting, and any drawn in software, which the core leaves in its memory. */
    watch(mod: PCSX2Module): void {
        const frame = mod._pcsx2web_frame() >>> 2;
        const tick = (now: number) => {
            this.rafId = requestAnimationFrame(tick);
            this.refreshMs += (Math.min(now - this.lastRefresh, STALLED_MS) - this.refreshMs) / 10;
            this.lastRefresh = now;
            // Whichever refresh is nearest to its time.
            this.showDue(now + this.refreshMs / 2);
            const { buffer } = mod.wasmMemory;
            const words = new Uint32Array(buffer);
            const seq = Atomics.load(words, frame + FRAME.SEQ);
            if (seq === this.lastSeq) return;
            const width = words[frame + FRAME.WIDTH];
            const height = words[frame + FRAME.HEIGHT];
            if (!width || !height) return;
            const image = new ImageData(width, height);
            image.data.set(new Uint8Array(buffer, words[frame + FRAME.PIXELS], image.data.length));
            // Drawn over while it was copied: the next tick gets the new one.
            if (Atomics.load(words, frame + FRAME.SEQ) !== seq) return;
            this.lastSeq = seq;
            this.fit(this.software.canvas, width, height);
            this.software.putImageData(image, 0, 0);
            this.fit(this.canvas, Math.round(height * this.aspect), height);
            this.ctx.drawImage(this.software.canvas, 0, 0, this.canvas.width, height);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    dispose(): void {
        cancelAnimationFrame(this.rafId);
        this.port?.close();
        for (const { bitmap } of this.waiting) bitmap.close();
        this.waiting = [];
    }

    /** Setting a canvas's size clears it, even to the size it has. */
    private fit(canvas: HTMLCanvasElement | OffscreenCanvas, width: number, height: number): void {
        if (canvas.width === width && canvas.height === height) return;
        canvas.width = width;
        canvas.height = height;
    }
}

// ── sound ───────────────────────────────────────────────────────────────────

/** Play the core's sound. Returns a function that stops it. */
export function startAudio(mod: PCSX2Module): () => void {
    // At the console's own rate. The app's volume applies to every AudioContext (audio.ts).
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    mod.pcsx2webAudioContext = ctx;
    mod.pcsx2webAudioReady = node => {
        if (node) node.connect(ctx.destination);
        else console.error('PCSX2 could not start its sound.');
    };
    mod._pcsx2web_audio_start();
    return () => { void ctx.close(); };
}

// ── discs ───────────────────────────────────────────────────────────────────

interface DiscReply { type: string; id?: number; ok?: boolean; error?: { message: string } | null }

/** The disc drive. A worker reads the disc from storage as the game asks for it. */
export class PCSX2Drive {
    private readonly worker = new Worker(PCSX2_ASSETS + 'disc-worker.js');
    private readonly waiting = new Map<number, (reply: DiscReply) => void>();
    private lastId = 0;
    private swap: Promise<void> = Promise.resolve();
    /** The disc in the drive, or on its way in. */
    current = 0;

    constructor(private readonly mod: PCSX2Module, private readonly discs: RomFile[]) {
        this.worker.onmessage = ({ data }: MessageEvent<DiscReply>) => {
            if (data.type !== 'reply' || data.id === undefined) return;
            this.waiting.get(data.id)?.(data);
            this.waiting.delete(data.id);
        };
        this.worker.onerror = e => {
            for (const settle of this.waiting.values()) settle({ type: 'reply', ok: false, error: { message: e.message } });
            this.waiting.clear();
        };
    }

    /** Connect to the core and put the first disc in. Returns its path. */
    async open(): Promise<string> {
        await this.ask({ type: 'attach', memory: this.mod.wasmMemory, block: this.mod._pcsx2web_disc_block() >>> 0 });
        return this.load(0);
    }

    /** Swap discs while the game runs. */
    change(index: number): void {
        if (index === this.current || !this.discs[index]) return;
        this.current = index;
        // One at a time; only the last choice made meanwhile matters.
        this.swap = this.swap.then(async () => {
            if (index !== this.current) return;
            const change = (path: string) => queued(
                this.mod, () => call(this.mod, 'pcsx2web_change_disc', path), () => this.mod._pcsx2web_disc_change_result());
            // Out first, so nothing reads the old disc once the worker has let go of it.
            await change('');
            if (!await change(await this.load(index))) throw new Error('PCSX2 refused the disc');
        }).catch(e => console.error('disc change failed:', e));
    }

    dispose(): void { this.worker.terminate(); }

    /** Have the worker read from a disc. PCSX2 only checks that a file is there, and goes by its extension. */
    private async load(index: number): Promise<string> {
        const { name, file } = this.discs[index];
        await this.ask({ type: 'open', file, name });
        const path = `/disc/${index}.${fileExt(name)}`;
        writeFile(this.mod, path, new Uint8Array(0));
        return path;
    }

    private async ask(message: object): Promise<void> {
        const id = ++this.lastId;
        const reply = await new Promise<DiscReply>(resolve => {
            this.waiting.set(id, resolve);
            this.worker.postMessage({ ...message, id });
        });
        if (!reply.ok) throw new Error(reply.error?.message ?? "This disc couldn't be read.");
    }
}

// ── memory card ─────────────────────────────────────────────────────────────

/** Where PCSX2 looks for cards. */
const CARDS_DIR = '/memcards';
/** Where PCSX2 keeps a card's checksum, in a page consoles don't use. */
const CHECKSUM = { START: 0x210, END: 0x218 } as const;

/**
 * Note a card's checksum on it. A save state remembers the checksum the card had. If the card
 * has another when the state is loaded, PCSX2 takes it out for a moment, so the game reads it
 * again. Otherwise the game would go by what it remembers, and save over anything newer. PCSX2
 * itself only writes the checksum once it's done with a card, which is too late here.
 */
function noteChecksum(card: Uint8Array): void {
    card.fill(0, CHECKSUM.START, CHECKSUM.END);
    new DataView(card.buffer, card.byteOffset).setUint32(CHECKSUM.START, fnv1a(card));
}

/**
 * The game's memory card: each game has its own, in slot 1. PCSX2 writes to a
 * working copy, which goes to the saves directory whenever the game has saved.
 */
export class PCSX2Card {
    private readonly stored: string;
    /** How many cards have been in the slot, counting the one that's in it. */
    private count = 0;
    /** Date of the working copy as last stored. */
    private kept: number;
    /** Its date when the game last wasn't in the middle of a save. */
    private settled: number;

    /** Create once the saves directory is mounted. */
    constructor(private readonly mod: PCSX2Module, gameName: string) {
        this.stored = `${SAVES_DIR}/${gameName}.ps2`;
        let card: Uint8Array | null = null;
        try { card = mod.FS.readFile(this.stored); } catch { /* the game hasn't saved yet */ }
        if (card?.length === PS2_CARD_BYTES) noteChecksum(card);
        else card = new Uint8Array(PS2_CARD_BYTES).fill(0xff); // Blank, for the game to format.
        this.insert(card);
        this.kept = this.settled = this.date;
    }

    /** The working copy's file. */
    private get name(): string { return `card${this.count}.ps2`; }
    private get path(): string { return `${CARDS_DIR}/${this.name}`; }
    private get date(): number { return Number(this.mod.FS.stat(this.path).mtime); }

    /** Put a card in the slot. Each has a name of its own, as PCSX2 only looks at a card again if its name is another. */
    private insert(card: Uint8Array): void {
        const last = this.count ? this.path : null;
        this.count++;
        writeFile(this.mod, this.path, card);
        // It's 1 for the instant PCSX2 takes to read the last request.
        while (call(this.mod, 'pcsx2web_memcard', 0, this.name, this.count) === 1);
        // PCSX2 may still have it open, and can go on using it until it gets to the new one.
        if (last) this.mod.FS.unlink(last);
    }

    /** The game wrote to the card in the last few seconds, and may not be done. */
    private get busy(): boolean {
        return (loadWord(this.mod, this.mod._pcsx2web_memcard_status()) & 1) !== 0;
    }

    /** Changes once the game has finished saving. */
    stamp(): number {
        if (!this.busy) this.settled = this.date;
        return this.settled;
    }

    read(): Uint8Array { return this.mod.FS.readFile(this.path); }

    /** Swap the card for another. The game has to be reset to read it. */
    write(card: Uint8Array): boolean {
        if (card.length !== PS2_CARD_BYTES) return false;
        noteChecksum(card);
        this.insert(card);
        this.settled = this.date;
        return true;
    }

    /** Store what the game saved. `now` doesn't wait for it to finish, as it won't get to. */
    keep(now = false): void {
        if (now) this.settled = this.date;
        const stamp = this.stamp();
        if (stamp === this.kept) return;
        this.mod.FS.writeFile(this.stored, this.read());
        this.kept = stamp;
    }
}

// ── save states ─────────────────────────────────────────────────────────────

const STATE_PATH = '/states/game.p2s';

/** Save states, which PCSX2 passes through a file. One operation at a time. */
export class PCSX2States {
    private last: Promise<unknown> = Promise.resolve();

    constructor(private readonly mod: PCSX2Module) {}

    /** Null when there's nothing to save yet. */
    save(): Promise<Uint8Array | null> {
        return this.next(async () =>
            this.gameStarted() && await this.run('save') ? this.mod.FS.readFile(STATE_PATH) : null);
    }

    /** False when PCSX2 refuses it, as it does while the game is saving to its card. */
    load(state: Uint8Array): Promise<boolean> {
        return this.next(async () => {
            // Loaded over the BIOS, while that's still starting the game, a state leaves the console stuck.
            await until(this.mod, () => this.gameStarted());
            writeFile(this.mod, STATE_PATH, state);
            return this.run('load');
        });
    }

    /** The BIOS is done and the game's own program runs: PCSX2 then has its checksum. */
    private gameStarted(): boolean {
        const PROGRAM_CRC = 2;
        return loadWord(this.mod, this.mod._pcsx2web_game(), PROGRAM_CRC) !== 0;
    }

    private run(what: 'save' | 'load'): Promise<boolean> {
        return queued(this.mod, () => call(this.mod, `pcsx2web_${what}_state`, STATE_PATH), () => this.mod._pcsx2web_state_result());
    }

    private next<T>(run: () => Promise<T>): Promise<T> {
        const result = this.last.then(run).finally(() => {
            try { this.mod.FS.unlink(STATE_PATH); } catch { /* never written */ }
        });
        this.last = result.catch(() => {});
        return result;
    }
}

// ── memory ──────────────────────────────────────────────────────────────────

const RAM_SIZE = 0x2000000;
const SCRATCHPAD_SIZE = 0x4000;

/** Watch the console's memory: its RAM, and the scratchpad next to its CPU. Call once the game runs. */
export const watchPCSX2Memory = (mod: PCSX2Module): MemoryWatch =>
    new MemoryWatch(() => mod.wasmMemory.buffer, mod._joetemulator_memory_watch(), [
        { ptr: mod._joetemulator_ram() >>> 0, size: RAM_SIZE, start: 0, address: 0 },
        { ptr: mod._joetemulator_scratchpad() >>> 0, size: SCRATCHPAD_SIZE, start: RAM_SIZE, address: 0x70000000 },
    ]);

// ── starting up ─────────────────────────────────────────────────────────────

/** Values of pcsx2web_state(). */
const STATE = { WAITING: 0, STARTING: 1, RUNNING: 2 } as const;

/** Start the console with a BIOS and a disc. Settles once the game runs. */
export async function bootDisc(mod: PCSX2Module, bios: Uint8Array, disc: string): Promise<void> {
    const BIOS = 'ps2.bin';
    writeFile(mod, `/bios/${BIOS}`, bios);
    if (call(mod, 'pcsx2web_boot_disc', BIOS, disc, 0) !== 0) throw new Error("PCSX2 couldn't start.");
    await until(mod, () => mod._pcsx2web_state() > STATE.STARTING);
    if (!isRunning(mod)) throw new Error("PCSX2 couldn't start this disc. Check that your BIOS is a good dump.");
}

export const isRunning = (mod: PCSX2Module): boolean => mod._pcsx2web_state() === STATE.RUNNING;
