import { gameSaveName } from '@/lib/library/game';
import { markPlayed } from '@/lib/library/recent';
import { getGameDiscs } from '@/lib/library/rom-storage';
import { getCorePref } from '@/lib/ra/cores';
import type { GameSpec } from '@/lib/ra/session';
import type { SlotRef } from '@/lib/saves/store';
import { getSettings } from '@/lib/settings';
import { hasBigDiscs } from '@/lib/systems';
import type { Game } from '@/types';

/** A library game as something to run, the way the settings say, from a chosen save if there is one. */
export async function toGameSpec(game: Game, loadSlot?: SlotRef): Promise<GameSpec> {
    const { core } = game;
    const roms = core ? await getGameDiscs(game.id, game.discNames ?? [game.fileName ?? ''], hasBigDiscs(core)) : [];
    if (!core || !roms.length) throw new Error("This game's file is missing from this browser. Add it again to play it.");
    markPlayed(game.id);
    const settings = getSettings();
    return {
        system: core,
        coreOverride: getCorePref(core),
        roms,
        gameBaseName: gameSaveName(game),
        gameTitle: game.title,
        autoLoad: settings.autoLoadState,
        loadSlot,
        autoSave: settings.autoSaveState,
        autoSaveInterval: settings.autoSaveInterval * 1000,
        saveOnExit: settings.saveOnExit,
        saveStates: settings.saveStatesEnabled,
        saveFiles: settings.saveFilesEnabled,
        cheevos: settings.raEnabled ? { hardcore: settings.raHardcore } : undefined,
    };
}
