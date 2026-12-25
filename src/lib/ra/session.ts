import { CheevosSession } from '@/lib/cheevos/session';
import { loadCredentials, pushCheevosToast, pushHardcoreToast } from '@/lib/cheevos/store';
import { getSystemNameByCore } from '@/lib/constants';
import type { RomFile } from '@/lib/discs';
import { isDolphinSystem } from '@/lib/nintendo-disc';
import type { ControllerPort } from '@/lib/ra/controllers';
import type { CoreOption } from '@/lib/ra/core-options';
import { getCoreDisplayName, getOldStatesCore, resolveLibretroCore } from '@/lib/ra/cores';
import type { GameController } from '@/lib/ra/game';
import type { InputBindings } from '@/lib/ra/input';
import type { TextRequest } from '@/lib/ra/n3ds-keyboard';
import { Runtime, type DiscInfo } from '@/lib/ra/runtime';
import {
    announceSaveEvent, getSlotKeys, getStateBytes, getStateCheevosProgress, getStateCore, isBlankSave, storeSave, type SlotRef,
} from '@/lib/savestates';
import { createListeners } from '@/lib/utils';

const MIN_AUTOSAVE_MS = 15_000;
/** How often save RAM is checked for an in-game save. */
const SAVE_WATCH_MS = 1000;
/** Polls save RAM must hold still before it's captured, so a save the game is
 *  still writing (flash saves take a moment) isn't caught half-written. */
const SAVE_SETTLE_TICKS = 2;

const menuHotkey = createListeners();
/** Hear when the menu hotkey (key or pad button) is pressed in game. */
export const subscribeMenuHotkey = menuHotkey.subscribe;

/** A game to run, and how. */
export interface GameSpec {
    system: string;
    /** The player's choice of core, among those for the system. */
    coreOverride?: string;
    /** See RuntimeOptions.roms. */
    roms: RomFile[];
    /** The filename-derived key its saves are stored by. */
    gameBaseName: string;
    /** For display. Not the name above, so multi-disc games show "Game" rather than disc 1's file name. */
    gameTitle: string;
    /** Save/load states (button, hotkeys, autosave, autoload, save on exit). */
    saveStates: boolean;
    /** Keep a copy of the game's save file each time it saves in-game. */
    saveFiles: boolean;
    autoSave: boolean;
    autoSaveInterval: number;     // ms
    autoLoad: boolean;
    saveOnExit: boolean;
    /** Load this slot once booted, instead of the auto-load (play from a chosen save). */
    loadSlot?: SlotRef;
    /** Run RetroAchievements for this game (requires a stored login). */
    cheevos?: { hardcore: boolean };
}

/** 'error' is when the game couldn't start, 'crashed' when it had. */
type EmulatorPhase = 'idle' | 'loading-core' | 'booting' | 'running' | 'error' | 'crashed';

/** What the page shows of a session. */
interface SessionStatus {
    phase: EmulatorPhase;
    paused: boolean;
    error: string | null;
    /** The running game's gameBaseName. */
    game: string | null;
    title: string | null;
    system: string | null;
    libretroCore: string | null;
    /** Where that core's source is. Null until it's loaded. */
    coreRepo: string | null;
    /** Save states are on for this session (else Save/Load State are hidden). */
    statesEnabled: boolean;
    /** What the game wants typed in, while it waits for that. */
    textRequest: TextRequest | null;
    controllerPorts: readonly ControllerPort[];
}

export const IDLE_STATUS: SessionStatus = {
    phase: 'idle', paused: false, error: null,
    game: null, title: null, system: null, libretroCore: null, coreRepo: null,
    statesEnabled: true, textRequest: null, controllerPorts: [],
};

/** Systems whose games only read their in-game saves as they boot, rather than after a reset. */
export const readsSavesAtBoot = (system: string): boolean => isDolphinSystem(system);

/** Polls the game's save RAM, and calls `onSaved` once a change to it has settled: the game has saved. */
class SaveWatch {
    /** The content last stored or loaded. */
    private stored: number | null;
    /** The content at the last poll, and how many polls it has held still for. */
    private seen: number | null;
    private stable = 0;
    private readonly timer: ReturnType<typeof setInterval>;

    constructor(private readonly gc: GameController, onSaved: () => void) {
        this.stored = this.seen = gc.saveRamHash();
        this.timer = setInterval(() => {
            const hash = gc.saveRamHash();
            this.stable = hash === this.seen ? this.stable + 1 : 0;
            this.seen = hash;
            if (hash !== null && hash !== this.stored && this.stable >= SAVE_SETTLE_TICKS) onSaved();
        }, SAVE_WATCH_MS);
    }

    /** The game saved something that hasn't been stored. */
    get pending(): boolean { return this.gc.saveRamHash() !== this.stored; }

    /** Take what's there now as stored. */
    markStored(): void { this.stored = this.gc.saveRamHash(); }

    stop(): void { clearInterval(this.timer); }
}

/** One game being played, from its start until it's closed: the running core, its saves and its achievements. */
export class GameSession {
    private readonly runtime: Runtime;
    private status: SessionStatus;
    private closed = false;
    private cheevos: CheevosSession | null = null;
    private saveWatch: SaveWatch | null = null;
    private autoSaveTimer: ReturnType<typeof setInterval> | null = null;
    /** What the game is paused on. Its canvas is wiped by a change of size, like going full screen, until it draws again. */
    private still: HTMLCanvasElement | null = null;

    /** `onStatus` is called with every change, until the session is closed. */
    constructor(
        readonly game: GameSpec, canvas: HTMLCanvasElement, bindings: InputBindings,
        private readonly onStatus: (status: SessionStatus) => void,
    ) {
        const { system, gameBaseName, gameTitle, roms } = game;
        const libretroName = resolveLibretroCore(system, game.coreOverride);
        this.runtime = new Runtime({
            canvas, system, libretroName, roms, gameBaseName, bindings,
            handlers: {
                onSaveState: () => void this.saveState('manual'),
                onLoadState: () => void this.loadState(),
                onMenu: menuHotkey.emit,
            },
            onBooting: () => this.patch({ phase: 'booting' }),
            onTextRequest: textRequest => this.patch({ textRequest }),
            onTextMessage: description => this.tell(gameTitle, description),
            onCrash: e => {
                console.error('emulator crashed:', e);
                // There's no longer a machine to snapshot.
                this.patch({ error: e.message, phase: 'crashed', statesEnabled: false, textRequest: null });
            },
        });
        this.status = {
            ...IDLE_STATUS, phase: 'loading-core',
            game: gameBaseName, title: gameTitle, system, libretroCore: libretroName, statesEnabled: game.saveStates,
        };
        onStatus(this.status);
    }

    private patch(change: Partial<SessionStatus>): void {
        if (this.closed) return;
        this.status = { ...this.status, ...change };
        this.onStatus(this.status);
    }

    /** A message about the console or its core, rather than from RetroAchievements. */
    private tell(title: string, description: string): void {
        pushCheevosToast({ kind: 'info', label: getSystemNameByCore(this.game.system), title, description });
    }

    // ── from start to end ───────────────────────────────────────────────

    /** Boot the game. When that fails, the status says why, and it's for the player to close the session. */
    async start(): Promise<void> {
        try {
            await this.boot();
        } catch (e) {
            console.error('emulator start failed:', e);
            this.release();
            this.patch({ error: e instanceof Error ? e.message : String(e), phase: 'error' });
        }
    }

    private async boot(): Promise<void> {
        const { game, runtime } = this;
        const bootSave = game.loadSlot?.kind === 'save' && readsSavesAtBoot(game.system) ? game.loadSlot : null;
        await runtime.start(bootSave && await getStateBytes(bootSave.key, 'save'));
        const gc = runtime.controller!;
        if (gc.slowVideo) {
            // Not the Vulkan flag, which also gets WebGPU: on Wayland it hides every WebGL canvas.
            this.tell('Slow graphics', 'WebGPU is off, so this game will run slowly. On Linux, enable "Unsafe WebGPU Support" and "Override software rendering list" in chrome://flags.');
        }
        this.patch({ phase: 'running', coreRepo: runtime.coreRepo, controllerPorts: runtime.controllerPorts });
        this.cheevos = this.startCheevos(gc);

        // It may never have been stored, so it would be lost.
        if (runtime.saveLoaded && runtime.replacedSave) {
            await storeSave(game.gameBaseName, { kind: 'save', bytes: runtime.replacedSave });
        }
        if (game.saveFiles && gc.hasSaveRAM()) this.saveWatch = new SaveWatch(gc, () => void this.captureSaveFile());

        if (runtime.saveLoaded) announceSaveEvent({ type: 'load', source: 'manual' });
        else if (bootSave) pushCheevosToast({ kind: 'info', title: 'In-Game Saves', description: "This save couldn't be loaded. It may be another game's." });
        else if (game.loadSlot) void this.loadState(game.loadSlot);
        else if (game.autoLoad) void this.loadState(undefined, 'auto');

        if (game.autoSave && game.saveStates) {
            this.autoSaveTimer = setInterval(() => {
                if (!document.hidden) void this.saveState('auto');
            }, Math.max(MIN_AUTOSAVE_MS, game.autoSaveInterval));
        }
    }

    private startCheevos(gc: GameController): CheevosSession | null {
        const { game, runtime } = this;
        const credentials = game.cheevos ? loadCredentials() : null;
        if (!game.cheevos || !credentials) return null;
        const { files, path, discs } = runtime.bootInfo!;
        return new CheevosSession({
            host: {
                heap: () => gc.heap,
                readMemory: gc.readMemory,
                memoryInfo: id => gc.getMemoryInfo(id),
                memoryMap: () => gc.getMemoryMapRaw(),
                frameCount: () => gc.frameCount(),
                restart: () => gc.restart(),
                setFrameHook: fn => runtime.setFrameHook(fn),
                coreOptions: () => runtime.getCoreOptions(),
            },
            system: game.system, libretroName: runtime.libretroName,
            files, bootPath: path, discs,
            hardcore: game.cheevos.hardcore, credentials,
        });
    }

    /**
     * Store what would be lost by leaving now: an in-game save not yet captured,
     * and a state, if the player wants one on exit and `withState`.
     */
    async storeBeforeLeaving(withState = this.game.saveOnExit): Promise<void> {
        // First, as Dolphin may still be holding a save it hasn't written to its file.
        await this.runtime.controller?.persistSaves();
        // One made just now may not have settled yet.
        if (this.saveWatch?.pending) await this.captureSaveFile(true);
        if (withState && this.status.phase === 'running') await this.saveState('exit');
    }

    /** Stop the game. What there is to store has to be stored before: this aborts any saving still under way. */
    close(): void {
        this.release();
        this.closed = true;
    }

    private release(): void {
        this.saveWatch?.stop();
        this.saveWatch = null;
        if (this.autoSaveTimer) clearInterval(this.autoSaveTimer);
        this.cheevos?.dispose();
        this.cheevos = null;
        this.runtime.destroy();
    }

    // ── saves ───────────────────────────────────────────────────────────

    /** Save a new state. No-op when save states are turned off. */
    async saveState(source: 'manual' | 'auto' | 'exit' = 'manual'): Promise<void> {
        const gc = this.runtime.controller;
        const { statesEnabled, paused, textRequest } = this.status;
        if (!gc || !statesEnabled) return;
        // The core hasn't advanced since it was paused.
        if (source === 'auto' && paused) return;
        // The state would leave out the keyboard, which the game would then wait for forever.
        if (textRequest) {
            if (source === 'manual') pushCheevosToast({ kind: 'info', label: 'Save States', title: 'Not saved', description: 'Type what the game is asking for first.' });
            return;
        }
        try {
            const bytes = await gc.saveState();
            if (!bytes) return;
            const slot = await storeSave(this.game.gameBaseName, {
                kind: 'state', bytes, core: this.runtime.libretroName,
                // Captured with the state so loading it restores achievement progress.
                progress: this.cheevos?.serializeProgress(),
                snapshot: this.picture,
                allowDuplicate: source !== 'auto',
                leaving: source === 'exit',
            });
            if (slot && source !== 'exit') announceSaveEvent({ type: 'save', source });
        } catch (e) {
            console.error('save state failed:', e);
            if (source === 'manual') pushCheevosToast({ kind: 'error', label: 'Save States', title: 'Not saved', description: "The state couldn't be stored. This browser may be out of space." });
        }
    }

    /**
     * Store the game's save file (its battery save RAM) as a new slot — run when
     * the game has just saved in-game. A save identical to a stored one, or one
     * the game never wrote, isn't stored.
     */
    private async captureSaveFile(leaving = false): Promise<void> {
        const gc = this.runtime.controller;
        if (!gc || !this.saveWatch) return;
        this.saveWatch.markStored();
        try {
            const bytes = await gc.readSaveRAM();
            if (!bytes || isBlankSave(bytes)) return;
            const snapshot = this.picture;
            gc.flushSRAM();
            const slot = await storeSave(this.game.gameBaseName, { kind: 'save', bytes, snapshot, leaving });
            if (slot && !leaving) announceSaveEvent({ type: 'save', source: 'manual' });
        } catch (e) {
            console.error('save file capture failed:', e);
        }
    }

    /** Load a slot (a save file resets the game into it), or with none the latest state. */
    async loadState(slot?: SlotRef, source: 'manual' | 'auto' = 'manual'): Promise<void> {
        try {
            // Save files are in-game saves, which hardcore allows.
            const loaded = slot?.kind === 'save'
                ? await this.applySaveFile(slot.key)
                : await this.applyState(slot?.key, source);
            if (!loaded) return;
            this.patch({ textRequest: null });
            announceSaveEvent({ type: 'load', source });
        } catch (e) {
            console.error('load state failed:', e);
        }
    }

    /** The core a state was made with, when it's not the one running. Loading it would freeze or crash this one. */
    private foreignCore(key: string): string | null {
        const core = getStateCore(key) ?? getOldStatesCore(this.game.system);
        return core && core !== this.runtime.libretroName ? core : null;
    }

    private async applyState(key: string | undefined, source: 'manual' | 'auto'): Promise<boolean> {
        if (!key && !this.status.statesEnabled) return false;
        const { cheevos } = this;
        // Identification may still lift the lock (a game without achievements).
        if (cheevos?.hardcoreLocked) await cheevos.ready;
        if (cheevos?.hardcoreLocked) {
            if (source === 'manual') pushHardcoreToast('Loading save states is disabled while hardcore is on.');
            return false;
        }
        const keys = getSlotKeys(this.game.gameBaseName);
        const from = key ?? keys.findLast(k => !this.foreignCore(k)) ?? keys.at(-1);
        if (!from) return false;
        const foreign = this.foreignCore(from);
        if (foreign) {
            if (source === 'manual') {
                const made = getCoreDisplayName(foreign);
                pushCheevosToast({ kind: 'info', label: 'Save States', title: `Made with ${made}`, description: `To load this state, switch to ${made} in the game's core options.` });
            }
            return false;
        }
        const [data, progress] = await Promise.all([getStateBytes(from), cheevos ? getStateCheevosProgress(from) : null]);
        // The game may have been closed meanwhile.
        const gc = this.runtime.controller;
        if (!data || !gc) return false;
        await gc.loadState(data);
        cheevos?.onStateLoaded(progress);
        return true;
    }

    /** Put a stored save file into the game's save RAM and hard-reset into it, so the game reads it like at boot. */
    private async applySaveFile(key: string): Promise<boolean> {
        const bytes = await getStateBytes(key, 'save');
        const gc = this.runtime.controller;
        if (!bytes || !gc) return false;
        if (!await gc.writeSaveRAM(bytes)) {
            pushCheevosToast({ kind: 'info', title: 'In-Game Saves', description: "This game doesn't save in-game." });
            return false;
        }
        gc.flushSRAM();
        // It's stored already, so it isn't a new one.
        this.saveWatch?.markStored();
        gc.restart();
        this.cheevos?.onReset();
        return true;
    }

    // ── controls and settings ───────────────────────────────────────────

    pause(): void {
        this.still = this.picture;
        this.runtime.pause();
        this.patch({ paused: true });
    }

    resume(): void {
        this.still = null;
        this.runtime.resume();
        this.patch({ paused: false });
    }

    /** A copy of the game's picture. */
    get picture(): HTMLCanvasElement | null { return this.still ?? this.runtime.controller?.snapshot() ?? null; }

    /** Whether the player may pause now. Hardcore throttles pausing
     *  (rc_client_can_pause) so pause-buffering can't be used to react
     *  frame-perfectly; a refusal is explained in a toast. */
    requestPause(): boolean {
        const frames = this.cheevos?.pauseFramesRemaining() ?? 0;
        if (frames) pushHardcoreToast(`You can pause again in ${Math.max(1, Math.ceil(frames / 60))}s.`);
        return !frames;
    }

    /** Answer textRequest, with the button pressed. Returns why the game can't take that, if so. */
    answerText(text: string, button: number): string | null {
        const refusal = this.runtime.answerText(text, button);
        if (!refusal) this.patch({ textRequest: null });
        return refusal;
    }

    setBindings(bindings: InputBindings): void { this.runtime.setInputBindings(bindings); }

    getCoreOptions(): CoreOption[] { return this.runtime.getCoreOptions(); }
    /** Refused (with a toast) when the value is banned in hardcore. */
    setCoreOption(key: string, value: string): void {
        const reason = this.cheevos?.checkCoreOption(key, value);
        if (reason) pushHardcoreToast(reason);
        else this.runtime.setCoreOption(key, value);
    }
    resetCoreOptions(): void { this.runtime.resetCoreOptions(); }

    setControllerDevice(port: number, deviceId: number): void {
        this.runtime.setControllerDevice(port, deviceId);
        this.patch({ controllerPorts: this.runtime.controllerPorts });
    }

    getDiscInfo(): DiscInfo { return this.runtime.getDiscInfo(); }
    setDisc(index: number): void {
        this.runtime.setDisc(index);
        void this.cheevos?.changeDisc(index);
    }

    setShader(name: string): void {
        this.runtime.setShader(name).catch(e => console.error('shader load failed:', e));
    }
}
