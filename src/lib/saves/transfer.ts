// Saves coming from, and going to, files on the user's computer.

import { fileExt } from '@/lib/files/names';
import { buildZip, looksLikeZip, readZipDirectory, readZipEntry } from '@/lib/files/zip';
import { gciToSaves, isSavesZip } from '@/lib/ra/dolphin/saves';
import { isTitleSavesZip } from '@/lib/ra/n3ds/saves';
import { PS2_CARD_BYTES, isVMU } from '@/lib/saves/memory-cards';
import { SAVE_EXT } from '@/lib/saves/slot-files';
import { DEFAULT_COVER_ASPECT } from '@/lib/saves/snapshot';
import { getCoverFile, getStateBytes, setCover, storeSave, type SaveKind, type SaveState } from '@/lib/saves/store';

const BUNDLE_STATE_ENTRY = 'state.bin';
const BUNDLE_THUMB_ENTRY = 'thumb.png';

/**
 * Battery-save extensions other emulators write: .sav (most), .srm
 * (RetroArch), .dsv (DeSmuME), .eep/.fla/.sra/.mpk (N64 by chip), .mcr/.mcd
 * (PlayStation memory cards), .ps2 (PCSX2 memory cards), .bkr/.brm (Saturn/Sega
 * CD backup RAM).
 */
const SAVE_FILE_EXTS = new Set(['sav', 'srm', 'dsv', 'eep', 'fla', 'sra', 'mpk', 'mcr', 'mcd', 'ps2', 'bkr', 'brm']);

async function unpackImportFile(file: File): Promise<{ kind: SaveKind; data: Uint8Array; thumbnail: Blob | null }> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (SAVE_FILE_EXTS.has(fileExt(file.name))) {
        return { kind: 'save', data: bytes, thumbnail: null };
    }
    if (fileExt(file.name) === 'gci') {
        return { kind: 'save', data: await gciToSaves(bytes), thumbnail: null };
    }
    if (isVMU(bytes)) return { kind: 'save', data: bytes, thumbnail: null };
    if (!looksLikeZip(bytes.subarray(0, 4))) {
        return { kind: 'state', data: bytes, thumbnail: null };
    }
    const entries = await readZipDirectory(file);
    const paths = entries?.map(e => e.path) ?? [];
    // A GameCube, Wii or 3DS save, as downloadState makes them.
    if (isSavesZip(paths) || isTitleSavesZip(paths)) return { kind: 'save', data: bytes, thumbnail: null };
    const stateEntry = entries?.find(e => e.path === BUNDLE_STATE_ENTRY);
    if (!entries || !stateEntry) throw new Error('invalid bundle: missing state');
    const state = await readZipEntry(file, stateEntry);
    const thumbEntry = entries.find(e => e.path === BUNDLE_THUMB_ENTRY);
    const thumbnail = thumbEntry
        ? new Blob([await readZipEntry(file, thumbEntry)], { type: 'image/png' })
        : null;
    return { kind: 'state', data: state, thumbnail };
}

/** Import a save state (raw or bundle) or a save file (by extension, e.g.
 *  .sav/.srm/.gci). Resolves to the kind it was stored as, or null for a duplicate. */
export async function importState(gameName: string, file: File): Promise<SaveKind | null> {
    const { kind, data, thumbnail } = await unpackImportFile(file);
    const slot = await storeSave(gameName, { kind, bytes: data, savedAt: new Date(file.lastModified || Date.now()) });
    if (!slot) return null;
    if (thumbnail) await setCover(gameName, slot, thumbnail, await measureImageAspect(thumbnail) ?? DEFAULT_COVER_ASPECT);
    return kind;
}

async function measureImageAspect(image: Blob): Promise<number | null> {
    try {
        const bitmap = await createImageBitmap(image);
        const aspect = bitmap.width > 0 && bitmap.height > 0 ? bitmap.width / bitmap.height : null;
        bitmap.close();
        return aspect;
    } catch {
        return null;
    }
}

function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: filename }).click();
    URL.revokeObjectURL(url);
}

/** A download's name, less its extension. Says what it is, as a save would otherwise pass for the game itself. */
function downloadName(gameName: string, { kind, savedAt }: SaveState): string {
    const date = savedAt
        ? savedAt.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            .replace(/[/:,]/g, '').replace(/\s+/g, ' ').trim()
        : 'Unknown';
    return `${gameName} - ${kind === 'save' ? 'In-Game Save' : 'Save State'} - ${date}`;
}

export async function downloadState(gameName: string, slot: SaveState): Promise<void> {
    const { key, kind } = slot;
    const name = downloadName(gameName, slot);
    if (kind === 'save') {
        // Raw, as other emulators have them. GameCube, Wii and 3DS saves are zips of a game's files (SaveFiles).
        const save = await getStateBytes(key, 'save');
        if (!save) return;
        const ext = looksLikeZip(save.subarray(0, 4)) ? '.zip' : save.length === PS2_CARD_BYTES ? '.ps2' : isVMU(save) ? '.bin' : SAVE_EXT;
        triggerDownload(new Blob([save as Uint8Array<ArrayBuffer>]), `${name}${ext}`);
        return;
    }
    const [state, thumb] = await Promise.all([
        getStateBytes(key),
        getCoverFile(key),
    ]);
    if (!state) return;

    if (thumb) {
        const blob = buildZip([
            { path: BUNDLE_STATE_ENTRY, data: state },
            { path: BUNDLE_THUMB_ENTRY, data: new Uint8Array(await thumb.arrayBuffer()) },
        ]);
        triggerDownload(blob, `${name}.zip`);
    } else {
        triggerDownload(new Blob([state as Uint8Array<ArrayBuffer>]), `${name}.state`);
    }
}
