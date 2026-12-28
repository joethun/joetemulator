// Reads a console's memory for achievements, in the cores that run the game on
// another thread (Dolphin and PCSX2), where reading it directly could catch the
// game halfway through a frame. The core instead copies the words we list, frame
// by frame, into a ring: struct MemoryWatch in each one's joetemulator.patch.

/** One of the console's memories. */
export interface MemoryBlock {
    /** Where it is in the core's heap. */
    ptr: number;
    size: number;
    /** Where it starts in the addresses the core takes. */
    start: number;
    /** Where it starts on the console, as rcheevos has it (consoleinfo.c). */
    address: number;
}

const CAPACITY = 16384;
const FRAMES = 8;
/** Frames it's safe to go back: the core may be filling the slot after the newest. */
const HISTORY = FRAMES - 2;

// The ring's layout, in words.
const COUNT = 1;
const ADDRESSES = 2;
const COUNTS = ADDRESSES + CAPACITY;
const VALUES = COUNTS + FRAMES;

/** Position in the list of each of a block's words, plus one; 0 when not listed. */
const newSlots = ({ size }: MemoryBlock) => new Uint16Array(size / 4);

export class MemoryWatch {
    /** The blocks as a libretro memory map, the way getMemoryMapRaw gives one. */
    readonly map: string;

    private readonly watch: number;
    private slots: Uint16Array[];
    private listed = 0;
    /** The frame reads refer to. */
    private frame: number;
    /** Copies older than this were made with a list since thrown away. */
    private validFrom = 0;
    private words: Uint32Array = new Uint32Array(0);
    private bytes: Uint8Array = new Uint8Array(0);

    /** Create once the game has booted; before that there's no memory. `watch` points to the ring. */
    constructor(
        private readonly buffer: () => ArrayBufferLike,
        watch: number,
        private readonly blocks: MemoryBlock[],
    ) {
        this.watch = watch >>> 2;
        this.slots = blocks.map(newSlots);
        this.map = blocks.map(b => [0, b.ptr, 0, b.address, 0, 0, b.size].join('|')).join(';');
        this.frame = this.latestFrame();
    }

    /** The core's heap is another buffer once it has grown. */
    private refresh(): void {
        const buffer = this.buffer();
        if (this.bytes.buffer === buffer) return;
        this.bytes = new Uint8Array(buffer);
        this.words = new Uint32Array(buffer);
    }

    get heap(): Uint8Array {
        this.refresh();
        return this.bytes;
    }

    /** Frames the console has shown since the game booted. */
    latestFrame(): number {
        this.refresh();
        return Atomics.load(this.words, this.watch);
    }

    get currentFrame(): number { return this.frame; }

    /** Call `fn` for each frame finished since last time, with reads set to that frame. */
    eachFrame(fn: () => void): void {
        const latest = this.latestFrame();
        // After a long gap (a hidden tab, fast-forward) only the recent ones are left.
        for (let f = Math.max(this.frame + 1, latest - HISTORY + 1); f <= latest; f++) {
            this.frame = f;
            fn();
        }
    }

    /** Leave out the frames finished so far, which a loaded state has made history. */
    skip(): void { this.frame = this.latestFrame(); }

    /** Read a block at a core-heap address. False when it's outside all of them. */
    read(ptr: number, dst: Uint8Array, dstPtr: number, length: number): boolean {
        const index = this.blocks.findIndex(b => ptr >= b.ptr && ptr + length <= b.ptr + b.size);
        if (index < 0) return false;
        this.refresh();
        const { bytes, words, watch } = this;
        const offset = ptr - this.blocks[index].ptr;
        const slot = this.frame % FRAMES;
        const values = (watch + VALUES + slot * CAPACITY) * 4;
        for (let i = 0; i < length; i++) {
            const word = (offset + i) >> 2;
            const at = this.slots[index][word] || this.list(index, word);
            // Not before that call, which may have thrown the list away.
            const copied = this.frame >= this.validFrom ? words[watch + COUNTS + slot] : 0;
            // A word listed just now isn't in this frame's copy yet: take it live this once.
            dst[dstPtr + i] = at <= copied ? bytes[values + (at - 1) * 4 + ((offset + i) & 3)] : bytes[ptr + i];
        }
        return true;
    }

    /** Ask for a word from the next frame on. Returns its position plus one. */
    private list(index: number, word: number): number {
        const { words, watch } = this;
        if (this.listed === CAPACITY) {
            // Pointers that keep moving fill the list with words no longer read.
            this.slots = this.blocks.map(newSlots);
            this.listed = 0;
            Atomics.store(words, watch + COUNT, 0);
            // The core may be halfway through the next frame's copy with the old list.
            this.validFrom = this.latestFrame() + 2;
        }
        words[watch + ADDRESSES + this.listed] = this.blocks[index].start + word * 4;
        this.slots[index][word] = ++this.listed;
        Atomics.store(words, watch + COUNT, this.listed);
        return this.listed;
    }
}
