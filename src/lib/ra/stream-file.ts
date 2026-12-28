import { writeFile } from '@/lib/ra/fs';
import type { LibretroModule } from '@/lib/ra/types';

/** Small enough that waiting for one goes unnoticed. */
const BLOCK = 256 * 1024;
/** Blocks kept in memory, 128 MB of them. Those used longest ago go first. */
const MAX_BLOCKS = 512;
/** Blocks to have ready past the one just read, as games mostly read on from where they were. */
const READ_AHEAD = 4;
/**
 * Goes before a block that's read as text. One that starts with the bytes of a byte order
 * mark (FF FE, say) would otherwise be decoded as Unicode, whatever charset is asked for.
 */
const SPACER = new Uint8Array(1);

/** Reads a file in blocks. The core can't wait for a read, so one that isn't in memory yet holds up the page. */
class BlockReader {
    /** In the order they were last used. */
    private readonly blocks = new Map<number, Uint8Array>();
    private readonly fetching = new Set<number>();

    constructor(private readonly file: Blob) {}

    /** Copy part of the file, which has to be inside it. */
    copy(target: Uint8Array | Int8Array, at: number, position: number, length: number): void {
        for (let done = 0; done < length;) {
            const index = Math.floor((position + done) / BLOCK);
            const within = (position + done) % BLOCK;
            const part = this.block(index).subarray(within, within + length - done);
            target.set(part, at + done);
            done += part.length;
        }
    }

    private block(index: number): Uint8Array {
        const bytes = this.blocks.get(index) ?? this.readNow(index);
        this.keep(index, bytes);
        for (let next = 1; next <= READ_AHEAD; next++) this.prefetch(index + next);
        return bytes;
    }

    private keep(index: number, bytes: Uint8Array): void {
        this.blocks.delete(index);
        this.blocks.set(index, bytes);
        if (this.blocks.size > MAX_BLOCKS) this.blocks.delete(this.blocks.keys().next().value!);
    }

    private slice(index: number): Blob { return this.file.slice(index * BLOCK, (index + 1) * BLOCK); }

    /** A synchronous request is the only way to read a file on the page's own thread without waiting. */
    private readNow(index: number): Uint8Array {
        const url = URL.createObjectURL(new Blob([SPACER, this.slice(index)]));
        try {
            const request = new XMLHttpRequest();
            request.open('GET', url, false);
            // These can only answer in text. This charset keeps each byte as a character's low half.
            request.overrideMimeType('text/plain; charset=x-user-defined');
            request.send();
            const text = request.responseText;
            const bytes = new Uint8Array(text.length - SPACER.length);
            for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i + SPACER.length);
            return bytes;
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    private prefetch(index: number): void {
        if (index * BLOCK >= this.file.size || this.blocks.has(index) || this.fetching.has(index)) return;
        this.fetching.add(index);
        this.slice(index).arrayBuffer()
            .then(buffer => { if (!this.blocks.has(index)) this.keep(index, new Uint8Array(buffer)); })
            .catch(() => { /* readNow gets it, or says why not */ })
            .finally(() => this.fetching.delete(index));
    }
}

/** Give the core a file without loading it, for those too big to. It's read a part at a time, as the core gets to it. */
export function streamFile(mod: LibretroModule, path: string, file: Blob): void {
    writeFile(mod, path, new Uint8Array(0));
    const { node } = mod.FS.lookupPath(path);
    const reader = new BlockReader(file);
    // What the file system takes for its size.
    node.usedBytes = file.size;
    node.stream_ops = {
        ...node.stream_ops,
        read(_stream, buffer, offset, length, position) {
            const count = Math.max(0, Math.min(length, file.size - position));
            reader.copy(buffer, offset, position, count);
            return count;
        },
    };
}
