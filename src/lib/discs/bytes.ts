// What the readers of discs and other big games share, to look at a few bytes of each.

/** Read a part of a file. What's past the end is left out. */
export const view = async (blob: Blob, offset: number, length: number): Promise<DataView> =>
    new DataView(await blob.slice(offset, offset + length).arrayBuffer());

/** The characters at an offset, or '' past the end. */
export const text = (data: DataView, offset: number, length: number): string =>
    data.byteLength < offset + length ? '' : String.fromCharCode(...new Uint8Array(data.buffer, offset, length));

/** The room a section takes in a WAD or a CIA, as Nintendo's consoles install: each starts at a multiple of 64. */
export const align64 = (size: number): number => Math.ceil(size / 64) * 64;
