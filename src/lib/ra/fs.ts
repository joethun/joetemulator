import type { CoreInfo, LibretroModule } from '@/lib/ra/types';
import { idbDone, idbResult, openExistingDB } from '@/lib/storage/indexed-db';

/** Where in-game saves go; kept between sessions. */
export const SAVES_DIR = '/data/saves';
/** Where cores look for BIOSes. */
export const SYSTEM_DIR = '/home/web_user/retroarch/system';
/** Flycast's folder in there, for its BIOS and the console's settings. */
export const FLYCAST_SYSTEM_DIR = `${SYSTEM_DIR}/dc`;
const RA_CFG_PATH = '/home/web_user/.config/retroarch/retroarch.cfg';
const CORE_OPTS_DIR = '/home/web_user/retroarch/userdata/config';

const RETROARCH_CFG = [
    'autosave_interval = 60',
    'screenshot_directory = "/"',
    'block_sram_overwrite = false',
    'video_gpu_screenshot = false',
    'audio_latency = 64',
    'video_top_portrait_viewport = true',
    'video_vsync = true',
    'video_smooth = false',
    'fastforward_ratio = 0',
    'slowmotion_ratio = 0',
    `savefile_directory = "${SAVES_DIR}"`,
    // melonDS DS (and other newer cores) refuse to load content without a real
    // system directory ("No system directory is available").
    `system_directory = "${SYSTEM_DIR}"`,
    // Browser microphone capture. Our RetroArch fork builds the rwebmic driver
    // (audio/drivers_microphone/rwebmic.c + emscripten/library_rwebmic.js);
    // RetroArch would otherwise pick the null driver and cores would get
    // silence. microphone_enable defaults to true upstream.
    'microphone_driver = "rwebmic"',
].join('\n') + '\n';

export function mkdirP(mod: LibretroModule, path: string): void {
    let current = '';
    for (const part of path.split('/').filter(Boolean)) {
        current += '/' + part;
        try { mod.FS.mkdir(current); } catch { /* exists */ }
    }
}

export function writeFile(mod: LibretroModule, path: string, data: Uint8Array | string): void {
    const slash = path.lastIndexOf('/');
    if (slash > 0) mkdirP(mod, path.slice(0, slash));
    mod.FS.writeFile(path, data);
}

export async function mountSaveFS(mod: LibretroModule): Promise<void> {
    mkdirP(mod, SAVES_DIR);
    mod.FS.mount(mod.FS.filesystems.IDBFS, { autoPersist: true }, SAVES_DIR);
    await new Promise<void>((resolve, reject) => mod.FS.syncfs(true, err => err ? reject(err) : resolve()));
}

export function unmountSaveFS(mod: LibretroModule): void {
    try { mod.FS.unmount(SAVES_DIR); } catch { /* not mounted */ }
}

/** Write the RetroArch config: our settings plus any the core's archive asks for. */
export function writeRetroArchConfig(mod: LibretroModule, info: CoreInfo): void {
    const own = (info.retroarchOpts ?? []).map(o => `${o.name} = "${o.default}"\n`).join('');
    writeFile(mod, RA_CFG_PATH, RETROARCH_CFG + own);
}

export function writeCoreOptionsFile(mod: LibretroModule, info: CoreInfo): void {
    const { file, settings } = info.options ?? {};
    if (!file || !settings) return;
    const body = Object.entries(settings).map(([k, v]) => `${k} = "${v}"`).join('\n') + '\n';
    writeFile(mod, `${CORE_OPTS_DIR}/${file}`, body);
}

// Emscripten's IDBFS keeps a mount in a database named after its mount point,
// one record per file keyed by full path.
const IDBFS_STORE = 'FILE_DATA';

/**
 * Delete a game's in-game saves (SRAM, memory card…) from the IDBFS store
 * behind SAVES_DIR. Only call while no core is mounted — a live mount would
 * sync its in-memory copy straight back. Cores name saves after the boot file
 * (disc 1's name for multi-disc sets), so they're `<saveName>.<ext>`, either
 * in SAVES_DIR or a per-core folder inside it (e.g. `FCEUmm/`). Flycast adds which
 * of the Dreamcast's memory cards it is: `<saveName>.A1.bin`.
 */
export async function deleteSaveFiles(saveName: string): Promise<void> {
    // A bare extension only: "Game.v2.srm" belongs to "Game.v2", not "Game".
    const name = escapeRegExp(saveName);
    await deleteStored(new RegExp(`^${SAVES_DIR}/(?:(?:[^/]+/)?${name}\\.[^./]+|Flycast/${name}\\.[A-D][12]\\.bin)$`));
}

export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Delete the files whose path matches from the store. Same caveat as deleteSaveFiles. */
export async function deleteStored(ours: RegExp): Promise<void> {
    // No database means nothing was ever saved.
    const db = await openExistingDB(SAVES_DIR);
    if (!db) return;
    try {
        if (!db.objectStoreNames.contains(IDBFS_STORE)) return;
        const tx = db.transaction(IDBFS_STORE, 'readwrite');
        const done = idbDone(tx);
        const store = tx.objectStore(IDBFS_STORE);
        // Keys only: a value cursor would load every game's save contents.
        for (const key of await idbResult(store.getAllKeys())) {
            if (ours.test(String(key))) store.delete(key);
        }
        await done;
    } finally {
        db.close();
    }
}
