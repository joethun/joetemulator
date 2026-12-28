import type { FileContents } from '@/lib/discs/disc-set';

const PAGE = 256 * 1024;
/** Pages next to each other that are read together, up to 4 MB. */
const MAX_RUN = 16;

/** Reads part of a file, less past its end. `size` is the whole file's. */
export type PartReader = (offset: number, length: number) => Promise<{ bytes: Uint8Array; size: number }>;

/**
 * A file too big to load, for code that can't wait for reads: rcheevos, to
 * identify a disc by a few MB of it. What isn't in memory yet reads as zeros and
 * is noted. load() then gets it, and the caller starts over, until nothing was
 * missing. See CheevosClient.generateHash.
 */
export class PagedFile implements FileContents {
    private readonly pages = new Map<number, Uint8Array>();
    private readonly missed = new Set<number>();
    private size: number | null = null;

    constructor(private readonly read: PartReader) {}

    /** Until the first read there's only that to go by. */
    get length(): number { return this.size ?? PAGE; }

    subarray(begin = 0, end = this.length): Uint8Array {
        const to = Math.min(end, this.length);
        const out = new Uint8Array(Math.max(0, to - begin));
        for (let at = begin; at < to;) {
            const page = Math.floor(at / PAGE);
            const within = at % PAGE;
            const count = Math.min(PAGE - within, to - at);
            const bytes = this.pages.get(page);
            if (bytes) out.set(bytes.subarray(within, within + count), at - begin);
            else this.missed.add(page);
            at += count;
        }
        return out;
    }

    async load(): Promise<boolean> {
        const missed = [...this.missed].sort((a, b) => a - b);
        this.missed.clear();
        for (let i = 0; i < missed.length;) {
            const first = missed[i];
            let count = 1;
            while (count < MAX_RUN && missed[i + count] === first + count) count++;
            const { bytes, size } = await this.read(first * PAGE, count * PAGE);
            this.size = size;
            for (let p = 0; p < count; p++) this.pages.set(first + p, bytes.subarray(p * PAGE, (p + 1) * PAGE));
            i += count;
        }
        return missed.length > 0;
    }

    release(): void {
        this.pages.clear();
        this.missed.clear();
    }
}

/** A file on disk as it is. */
export const pagedBlob = (blob: Blob): PagedFile => new PagedFile(async (offset, length) => ({
    bytes: new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
    size: blob.size,
}));
