// Memory cards as emulators keep them: copies of a whole card, told apart by their size and format.

/** An 8 MB PlayStation 2 card as PCSX2 stores it, error correction included. */
export const PS2_CARD_BYTES = 8650752;

/** The Dreamcast's memory card: 256 blocks of 512 bytes. */
const VMU_BYTES = 128 * 1024;
/** Its last block describes the card, and starts with this once it's been formatted. */
const ROOT_BLOCK = 255 * 512;
const FORMATTED = 0x55;

/** Whether this is a copy of a whole memory card, as Flycast and other emulators keep them. */
export const isVMU = (bytes: Uint8Array): boolean =>
    bytes.length === VMU_BYTES && bytes.subarray(ROOT_BLOCK, ROOT_BLOCK + 16).every(b => b === FORMATTED);
