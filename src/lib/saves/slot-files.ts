// The files a slot is made of, in the OPFS directory "states". One set per slot key.

/** A snapshot of the whole machine. */
export const STATE_EXT = '.state';
/** A copy of the game's battery save (its SAVE_RAM), as a raw .sav, or of what a disc's game saved (DiscSaves). */
export const SAVE_EXT = '.sav';
export const THUMB_EXT = '.thumb.png';
/** RetroAchievements progress captured with a state (rc_client_serialize_progress). */
export const CHEEVOS_EXT = '.rc';
export const SLOT_EXTS = [STATE_EXT, SAVE_EXT, THUMB_EXT, CHEEVOS_EXT];

// Keys come from ROM file names; encoding keeps any character OPFS rejects
// (path separators) out of the file name.
export const slotFile = (key: string, ext: string) => encodeURIComponent(key) + ext;
