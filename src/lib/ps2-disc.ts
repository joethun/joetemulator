import { PagedFile } from '@/lib/paged-file';

/** The systems PCSX2 runs. */
export const isPS2 = (system: string | undefined): boolean => system === 'ps2';

/** What a PlayStation 2 disc says it is. */
export interface PS2Disc {
    /** The game's serial as our cover lists key it, e.g. "scus97167". Null for homebrew. */
    serial: string | null;
}

/** Extensions of the disc images it reads. */
export const PS2_DISC_EXTS = new Set(['iso', 'cso']);

const SECTOR = 2048;
/** Where an ISO 9660 disc describes itself. */
const VOLUME_SECTOR = 16;

/** Reads `count` sectors of a disc image. */
type SectorReader = (sector: number, count: number) => Promise<Uint8Array>;

const bytesOf = async (blob: Blob): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await blob.arrayBuffer());
const viewOf = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const ascii = (b: Uint8Array): string => new TextDecoder('ascii').decode(b);

/** Reads a CSO image: raw-deflated blocks behind an index of their offsets. */
function csoReader(image: Blob, header: DataView): SectorReader {
    const blockSize = header.getUint32(0x10, true);
    const align = header.getUint8(0x15);
    const readBlock = async (block: number) => {
        const index = viewOf(await bytesOf(image.slice(0x18 + block * 4, 0x18 + block * 4 + 8)));
        const [start, end] = [index.getUint32(0, true), index.getUint32(4, true)];
        const at = (entry: number) => (entry & 0x7fffffff) * 2 ** align;
        // The top bit marks a block stored as it is.
        if (start >>> 31) return bytesOf(image.slice(at(start), at(start) + blockSize));
        // The stream ends before the padding an aligned image puts between blocks.
        const out = new Uint8Array(blockSize);
        let filled = 0;
        const reader = image.slice(at(start), at(end)).stream()
            .pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        try {
            for (let part = await reader.read(); !part.done && filled < blockSize; part = await reader.read()) {
                out.set(part.value.subarray(0, blockSize - filled), filled);
                filled += part.value.length;
            }
        } catch (e) {
            if (filled < blockSize) throw e;
        }
        return out;
    };
    return async (sector, count) => {
        const out = new Uint8Array(count * SECTOR);
        for (let i = 0; i < count; i++) {
            const offset = (sector + i) * SECTOR;
            const block = await readBlock(Math.floor(offset / blockSize));
            out.set(block.subarray(offset % blockSize, offset % blockSize + SECTOR), i * SECTOR);
        }
        return out;
    };
}

/** Opens a disc image, compressed or not. `size` is the disc's. */
async function openImage(image: Blob): Promise<{ read: SectorReader; size: number }> {
    const header = await bytesOf(image.slice(0, 0x18));
    if (ascii(header.subarray(0, 4)) === 'CISO') {
        const view = viewOf(header);
        return { read: csoReader(image, view), size: Number(view.getBigUint64(8, true)) };
    }
    return {
        read: (sector, count) => bytesOf(image.slice(sector * SECTOR, (sector + count) * SECTOR)),
        size: image.size,
    };
}

/** What's on a disc, for achievements to identify it by. */
export function ps2DiscContents(image: Blob): PagedFile {
    let opened: ReturnType<typeof openImage> | null = null;
    return new PagedFile(async (offset, length) => {
        const { read, size } = await (opened ??= openImage(image));
        const sectors = Math.max(0, Math.ceil((Math.min(offset + length, size) - offset) / SECTOR));
        return { bytes: sectors ? await read(offset / SECTOR, sectors) : new Uint8Array(0), size };
    });
}

/** Extent and size of a file in the disc's root directory. */
async function findInRoot(read: SectorReader, name: string): Promise<{ sector: number; size: number } | null> {
    const volume = await read(VOLUME_SECTOR, 1);
    if (volume.length < SECTOR || ascii(volume.subarray(1, 6)) !== 'CD001') return null;
    const root = viewOf(volume.subarray(156, 190));
    // A few sectors hold more names than any game's root has.
    const sectors = Math.min(8, Math.ceil(root.getUint32(10, true) / SECTOR));
    const directory = await read(root.getUint32(2, true), sectors);
    for (let at = 0; at < directory.length;) {
        const length = directory[at];
        // Records don't cross sectors: the rest of this one is padding.
        if (!length) { at = (Math.floor(at / SECTOR) + 1) * SECTOR; continue; }
        const record = directory.subarray(at, at + length);
        if (ascii(record.subarray(33, 33 + record[32])).split(';')[0].toUpperCase() === name) {
            const view = viewOf(record);
            return { sector: view.getUint32(2, true), size: view.getUint32(10, true) };
        }
        at += length;
    }
    return null;
}

/**
 * Identify a PlayStation 2 disc image (.iso or .cso); null for anything else.
 * Reads a few sectors: PS2 discs name what they boot as BOOT2 in SYSTEM.CNF,
 * where PlayStation discs have BOOT.
 */
export async function readPS2Disc(image: Blob): Promise<PS2Disc | null> {
    try {
        const { read } = await openImage(image);
        const config = await findInRoot(read, 'SYSTEM.CNF');
        if (!config) return null;
        const text = ascii((await read(config.sector, 1)).subarray(0, config.size));
        const boot = /BOOT2\s*=\s*cdrom0?:\\*([^\s;]+)/i.exec(text)?.[1];
        if (!boot) return null;
        const serial = /^([A-Z]{4})[_-]?(\d{3})\.?(\d{2})$/i.exec(boot);
        return { serial: serial && serial.slice(1).join('').toLowerCase() };
    } catch {
        return null;    // cut short, or not the format it claims to be
    }
}
