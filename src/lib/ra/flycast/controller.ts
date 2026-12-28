// Drives the Flycast core. What a Dreamcast game does its own way is an override
// here: its discs are read as it plays, and it saves to a memory card (a VMU).

import { bootFiles, type BootFiles, type RomFile } from '@/lib/discs/disc-set';
import { stripExt } from '@/lib/files/names';
import { pagedBlob } from '@/lib/files/paged-file';
import { FLYCAST_SYSTEM_DIR, SAVES_DIR, mkdirP, writeFile } from '@/lib/ra/fs';
import { GameController, type CoreContext, type CoreSetup } from '@/lib/ra/game';
import { streamFile } from '@/lib/ra/stream-file';
import type { FlycastModule, LibretroModule } from '@/lib/ra/types';
import { isVMU } from '@/lib/saves/memory-cards';
import { fnv1a } from '@/lib/utils';

/** RetroArch gives each core a folder of its own for saves. */
const CARDS_DIR = `${SAVES_DIR}/Flycast`;

export const openFlycast = async (context: CoreContext): Promise<CoreSetup> =>
    ({ control: mod => new FlycastController(mod as FlycastModule, context) });

class FlycastController extends GameController {
    /** The memory card in the first player's controller. The core has one for each game. */
    private card = '';
    /** Time in the game, in fields: the core runs any number of them each time RetroArch asks for a frame. */
    private readonly fields: () => number;

    constructor(protected override readonly mod: FlycastModule, context: CoreContext) {
        super(mod as LibretroModule, context.canvas, context.libretroName);
        this.fields = mod.cwrap<number>('joetemulator_fields', 'number', []);
        // The core writes the console's settings there, whether or not there's a BIOS.
        mkdirP(mod, FLYCAST_SYSTEM_DIR);
    }

    /** Discs are over a GB, so the core reads them from disk. */
    override install(roms: RomFile[]): BootFiles {
        const { path, files, discs } = bootFiles(roms);
        this.card = `${CARDS_DIR}/${stripExt(path.slice(1))}.A1.bin`;
        for (const { name, bytes, file } of files) {
            if (file) streamFile(this.mod, '/' + name, file);
            else writeFile(this.mod, '/' + name, bytes);
        }
        return { path, discs, files: files.map(({ name, bytes, file }) => ({ name, bytes: file ? pagedBlob(file) : bytes })) };
    }

    override dispose(): void {
        super.dispose();
        // The core has its own way of playing sound, which would go on in silence.
        void this.mod._flyAud?.ctx.close();
    }

    /** For achievements, which go by how long things last. */
    override frameCount(): number { return this.fields(); }

    // ── in-game saves ───────────────────────────────────────────────────

    override hasSaveRAM(): boolean { return true; }

    override saveRamHash(): number | null {
        const card = this.readSaveRAM();
        return card && fnv1a(card);
    }

    override readSaveRAM(): Uint8Array | null {
        try { return this.mod.FS.readFile(this.card); } catch { return null; /* the game hasn't run yet */ }
    }

    /** Only before boot, as the console keeps what's on the card in memory. */
    override writeSaveRAM(bytes: Uint8Array): boolean {
        if (!isVMU(bytes)) return false;
        writeFile(this.mod, this.card, bytes);
        return true;
    }
}
