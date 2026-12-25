import type { Game, PickerRequest } from '@/types';
import type { useGameLibrary } from '@/hooks/useGameLibrary';
import type { useFileHandler } from '@/hooks/useFileHandler';
import type { useAppSettings } from '@/hooks/useAppSettings';
import type { useEmulator } from '@/hooks/useEmulator';
import { selectFiles, hasBigDiscs } from '@/lib/files';
import { getCorePref } from '@/lib/ra/cores';
import { getGameDiscs } from '@/lib/rom-storage';
import { saveCustomCover } from '@/lib/cover-storage';
import { gameSaveName } from '@/lib/utils';
import { forgetPlayTime } from '@/lib/play-time';
import { forgetPlayed, markPlayed } from '@/lib/recent';
import type { SlotRef } from '@/lib/savestates';
import { showAlert } from '@/components/Alert';
import { confirmAction } from '@/components/ConfirmDialog';

interface Deps {
    lib: ReturnType<typeof useGameLibrary>;
    files: ReturnType<typeof useFileHandler>;
    settings: ReturnType<typeof useAppSettings>;
    session: ReturnType<typeof useEmulator>;
}

export function usePageHandlers({ lib, files, settings, session }: Deps) {
    const handleAddGame = async () => {
        try { await files.handleIncomingFiles(await selectFiles()); }
        catch (err) {
            if (err instanceof Error && err.name !== 'AbortError') console.error(err);
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const dt = e.dataTransfer;
        if (!dt) return;
        const fs = dt.items?.length
            ? Array.from(dt.items).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => f !== null)
            : Array.from(dt.files);
        if (fs.length) files.handleIncomingFiles(fs);
    };

    const handlePlay = (game: Game, slot?: SlotRef) => session.start(async () => {
        const { core } = game;
        const roms = core ? await getGameDiscs(game.id, game.discNames ?? [game.fileName ?? ''], hasBigDiscs(core)) : [];
        if (!core || !roms.length) throw new Error("This game's file is missing from this browser. Add it again to play it.");
        markPlayed(game.id);
        return {
            system: core,
            coreOverride: getCorePref(core),
            roms,
            gameBaseName: gameSaveName(game),
            gameTitle: game.title,
            autoLoad: settings.autoLoadState,
            loadSlot: slot,
            autoSave: settings.autoSaveState,
            autoSaveInterval: settings.autoSaveInterval * 1000,
            saveOnExit: settings.saveOnExit,
            saveStates: settings.saveStatesEnabled,
            saveFiles: settings.saveFilesEnabled,
            cheevos: settings.raEnabled ? { hardcore: settings.raHardcore } : undefined,
        };
    });

    /** Resolves true when the game was deleted (the user can cancel). */
    const handleDeleteGame = async (game: Game): Promise<boolean> => {
        const ok = await confirmAction({
            eyebrow: game.title,
            title: 'delete this game?',
            message: 'The game and its saves will be removed from this browser.',
            confirmLabel: 'delete',
            danger: true,
        });
        if (!ok) return false;
        await lib.deleteGame(game);
        forgetPlayed(game.id);
        forgetPlayTime(game.id);
        return true;
    };

    const handleResetCover = (id: number) => {
        const g = lib.games.find(x => x.id === id);
        if (g?.autoCoverArt) lib.updateGame(id, { coverArt: g.autoCoverArt });
    };

    /** The system picker's answer. */
    const handlePickSystem = ({ add, edit }: PickerRequest, core: string) => {
        if (!edit) for (const item of add) void files.processGameFile(item, core);
        else if (edit.core !== core) void lib.changeSystem(edit, core);
    };

    const handleUploadCover = async (id: number, image: File) => {
        try { lib.updateGame(id, { coverArt: await saveCustomCover(id, image) }); }
        catch (e) {
            console.error('Failed to save cover:', e);
            showAlert('Could not save cover image');
        }
    };

    return {
        handleAddGame,
        handleDragOver,
        handleDrop,
        handlePlay,
        handleDeleteGame,
        handleResetCover,
        handlePickSystem,
        handleUploadCover,
    };
}
