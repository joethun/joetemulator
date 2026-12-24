'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Runtime, type RuntimeOptions, type DiscInfo } from '@/lib/ra/runtime';
import type { EmulatorPhase } from '@/lib/ra/types';
import {
    isStateDuplicate, claimSlot, getSlotKeys,
    getStateBytes, putStateBytes, saveStateThumbnail,
    notifyEmulator, getStateCheevosProgress, putStateCheevosProgress,
    isBlankSave, type SlotRef,
} from '@/lib/savestates';
import { CheevosSession } from '@/lib/cheevos/session';
import { getSystemNameByCore } from '@/lib/constants';
import { isDolphinSystem } from '@/lib/nintendo-disc';
import { loadCredentials, pushCheevosToast, pushHardcoreToast, type RACredentials } from '@/lib/cheevos/store';
import {
    loadStoredBindings, saveStoredBindings, resetStoredBindings,
} from '@/lib/ra/bindings-storage';
import type { CoreOption } from '@/lib/ra/core-options';
import { setCorePref } from '@/lib/ra/cores';
import type { InputBindings } from '@/lib/ra/input';
import type { ControllerPort } from '@/lib/ra/controllers';
import type { TextRequest } from '@/lib/ra/n3ds-keyboard';

/** Fired on window when the pause-menu hotkey (key or pad button) is pressed in game. */
export const EMULATOR_MENU_EVENT = 'emulator-menu';

const MIN_AUTOSAVE_MS = 15_000;
const DEFAULT_AUTOSAVE_MS = 60_000;
/** How often save RAM is checked for an in-game save. */
const SAVE_WATCH_MS = 1000;
/** Polls save RAM must hold still before it's captured, so a save the game is
 *  still writing (flash saves take a moment) isn't caught half-written. */
const SAVE_SETTLE_TICKS = 2;

/** Save RAM change tracking: `captured` is the content last stored (or
 *  loaded), `seen` the last poll, `stable` how many polls it held still. */
interface SaveWatch {
    timer: ReturnType<typeof setInterval>;
    captured: number | null;
    seen: number | null;
    stable: number;
}

/** Treat save RAM's current content as already stored, so it isn't captured. */
function markSaveCaptured(watch: SaveWatch | null, hash: number | null): void {
    if (watch) { watch.captured = watch.seen = hash; watch.stable = 0; }
}

// Stable empty arrays so memo'd consumers don't see a new reference each render
// when the runtime is null.
const EMPTY_CONTROLLER_PORTS: ControllerPort[] = [];
const EMPTY_CORE_OPTIONS: CoreOption[] = [];
const EMPTY_DISC_INFO: DiscInfo = { count: 0, current: 0 };

interface UseEmulatorOpts {
    /** Save/load states (button, hotkeys, autosave, autoload, save on exit). Default on. */
    saveStates?: boolean;
    /** Keep a copy of the game's save file each time it saves in-game. */
    saveFiles?: boolean;
    autoSave?: boolean;
    autoLoad?: boolean;
    /** Load this slot once booted, instead of the auto-load (play from a chosen save). */
    loadSlot?: SlotRef;
    autoSaveInterval?: number;     // ms
    saveOnExit?: boolean;
    /** Run RetroAchievements for this game (requires a stored login). */
    cheevos?: { hardcore: boolean };
}

type StartArgs = Omit<RuntimeOptions, 'canvas' | 'handlers' | 'onPhase' | 'onTextRequest' | 'onTextMessage'> & {
    opts?: UseEmulatorOpts;
    /** Clean game title for display. Falls back to gameBaseName (the
     * filename-derived save key) when omitted. Kept separate so multi-disc
     * games show "Game", not the disc-1 filename. */
    gameTitle?: string;
};

interface SessionStatus {
    phase: EmulatorPhase;
    message: string;
    paused: boolean;
    error: string | null;
    game: string | null;
    title: string | null;
    system: string | null;
    libretroCore: string | null;
    statesEnabled: boolean;
    textRequest: TextRequest | null;
}

const IDLE_STATUS: SessionStatus = {
    phase: 'idle', message: '', paused: false, error: null,
    game: null, title: null, system: null, libretroCore: null, statesEnabled: true,
    textRequest: null,
};

interface EmulatorActions {
    pause: () => void;
    resume: () => void;
    /** Save a new state. No-op when save states are turned off. */
    saveState: (source?: 'manual' | 'auto' | 'exit') => Promise<void>;
    /** Load a slot (a save file resets the game into it), or with none the
     *  latest state. */
    loadState: (slot?: SlotRef, source?: 'manual' | 'auto') => Promise<void>;
    /** Flush save-on-exit (if enabled) and any in-game save not yet captured,
     * without tearing down the runtime — used
     * by the in-game exit button, which reloads the page rather than going
     * through the full stop/idle transition. */
    flushExitSave: () => Promise<void>;
    setBindings: (b: InputBindings) => void;
    resetBindings: () => void;
    getCoreOptions: () => CoreOption[];
    /** Refused (with a toast) when the value is banned in hardcore. */
    setCoreOption: (key: string, value: string) => void;
    resetCoreOptions: () => void;
    getControllerPorts: () => readonly ControllerPort[];
    setControllerDevice: (port: number, deviceId: number) => void;
    getDiscInfo: () => DiscInfo;
    setDisc: (index: number) => void;
    switchCore: (libretroName: string) => Promise<void>;
    setShader: (name: string) => void;
    /** Whether the player may pause now. Hardcore throttles pausing
     *  (rc_client_can_pause) so pause-buffering can't be used to react
     *  frame-perfectly; a refusal is explained in a toast. */
    requestPause: () => boolean;
    /** Answer textRequest, with the button pressed. Returns why the game can't take that, if so. */
    answerText: (text: string, button: number) => string | null;
}

export interface EmulatorSession {
    /** Start a new game. Stops any running session first. */
    start: (args: StartArgs) => Promise<void>;
    /** Read-only ref to the currently mounted <canvas> (or null between sessions). */
    canvasRef: RefObject<HTMLCanvasElement | null>;
    /** Ref callback for the <canvas>. Pass to React `ref={...}`. */
    setCanvas: (el: HTMLCanvasElement | null) => void;
    /** Bumps each session. Pass as the canvas `key` so React remounts it and we get a fresh GL context. */
    canvasEpoch: number;
    actions: EmulatorActions;
    phase: EmulatorPhase;
    message: string;
    paused: boolean;
    error: string | null;
    /** Filename-derived save-state key for the running game (stable across discs). */
    currentGame: string | null;
    /** Clean title for display; differs from currentGame for multi-disc games. */
    currentTitle: string | null;
    currentCore: string | null;
    currentLibretroCore: string | null;
    /** Save states are on for this session (else Save/Load State are hidden). */
    statesEnabled: boolean;
    /** What the game wants typed in, while it waits for that. */
    textRequest: TextRequest | null;
    bindings: InputBindings;
}

/** Wire a RetroAchievements session to a freshly started runtime. */
function startCheevos(rt: Runtime, system: string, hardcore: boolean, credentials: RACredentials): CheevosSession | null {
    const boot = rt.bootInfo;
    const libretroName = rt.libretroName;
    if (!boot || !libretroName) return null;
    return new CheevosSession({
        host: {
            heap: () => rt.controller?.heap ?? new Uint8Array(0),
            readMemory: rt.controller?.readMemory,
            memoryInfo: id => rt.controller?.getMemoryInfo(id) ?? [0, 0],
            memoryMap: () => rt.controller?.getMemoryMapRaw() ?? null,
            frameCount: () => rt.controller?.frameCount() ?? 0,
            restart: () => rt.controller?.restart(),
            setFrameHook: fn => rt.setFrameHook(fn),
            coreOptions: () => rt.getCoreOptions(),
        },
        system,
        libretroName,
        files: boot.files,
        bootPath: boot.path,
        discs: boot.discs,
        hardcore,
        credentials,
    });
}

export function useEmulator(): EmulatorSession {
    const runtimeRef = useRef<Runtime | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const canvasReadyResolvers = useRef<Array<(c: HTMLCanvasElement) => void>>([]);
    const autoSaveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const saveOnExitRef = useRef(false);
    const startArgsRef = useRef<StartArgs | null>(null);
    const bindingsRef = useRef<InputBindings | null>(null);
    const pausedRef = useRef(false);
    const startingRef = useRef(false);
    const cheevosRef = useRef<CheevosSession | null>(null);
    const statesEnabledRef = useRef(true);
    const saveWatchRef = useRef<SaveWatch | null>(null);
    const textRequestRef = useRef<TextRequest | null>(null);

    const [status, setStatus] = useState<SessionStatus>(IDLE_STATUS);
    const [canvasEpoch, setCanvasEpoch] = useState(0);
    // useState's lazy initializer parses stored bindings exactly once. Seed the
    // mutable ref (the runtime's render-independent view) from that same value so
    // storage is read once, not twice, on mount.
    const [bindings, setBindingsState] = useState<InputBindings>(loadStoredBindings);
    if (bindingsRef.current === null) bindingsRef.current = bindings;
    const patchStatus = useCallback(
        (p: Partial<SessionStatus>) => setStatus(s => ({ ...s, ...p })),
        [],
    );
    const setTextRequest = useCallback((textRequest: TextRequest | null) => {
        textRequestRef.current = textRequest;
        patchStatus({ textRequest });
    }, [patchStatus]);

    // Cores leak GL state into the shared WebGL context; each session needs a fresh one.
    const setCanvas = useCallback((el: HTMLCanvasElement | null) => {
        canvasRef.current = el;
        if (el) {
            const pending = canvasReadyResolvers.current;
            canvasReadyResolvers.current = [];
            pending.forEach(resolve => resolve(el));
        }
    }, []);

    const saveState = useCallback(async (source: 'manual' | 'auto' | 'exit' = 'manual') => {
        if (!statesEnabledRef.current) return;
        const rt = runtimeRef.current;
        const gc = rt?.controller;
        const game = startArgsRef.current?.gameBaseName;
        if (!gc || !game) return;
        // Skip timed saves while paused — the core hasn't advanced. Manual saves
        // (from the pause menu) and exit saves still run.
        if (source === 'auto' && pausedRef.current) return;
        // The state would leave out the keyboard, which the game would then wait for forever.
        if (textRequestRef.current) {
            if (source === 'manual') pushCheevosToast({ kind: 'info', label: 'Save States', title: 'Not saved', description: 'Type what the game is asking for first.' });
            return;
        }
        try {
            const bytes = await gc.saveState();
            if (!bytes) return;
            // Captured with the state so loading it restores achievement progress.
            const progress = cheevosRef.current?.serializeProgress() ?? null;
            if (source === 'auto' && await isStateDuplicate(game, bytes)) return;
            // Capture now — save-on-exit tears the canvas down before any async work.
            const snapshot = gc.snapshot();

            const slotKey = claimSlot(game);
            await Promise.all([putStateBytes(slotKey, bytes), putStateCheevosProgress(slotKey, progress)]);
            if (source !== 'exit') notifyEmulator({ type: 'save', source });
            await saveStateThumbnail(slotKey, game, snapshot, source === 'exit');
        } catch (e) {
            console.error('save state failed:', e);
        }
    }, []);

    /**
     * Store the game's save file (its battery save RAM) as a new slot — run when
     * the game has just saved in-game. A save identical to a stored one, or one
     * the game never wrote, isn't stored.
     */
    const captureSaveFile = useCallback(async (onExit = false) => {
        const gc = runtimeRef.current?.controller;
        const game = startArgsRef.current?.gameBaseName;
        const watch = saveWatchRef.current;
        if (!gc || !game || !watch) return;
        markSaveCaptured(watch, gc.saveRamHash());
        const bytes = await gc.readSaveRAM();
        if (!bytes || isBlankSave(bytes)) return;
        try {
            // Capture now — an exit tears the canvas down before any async work.
            const snapshot = gc.snapshot();
            gc.flushSRAM();
            if (await isStateDuplicate(game, bytes, 'save')) return;
            const slotKey = claimSlot(game, 'save');
            if (!await putStateBytes(slotKey, bytes, 'save')) return;
            if (!onExit) notifyEmulator({ type: 'save', source: 'manual' });
            await saveStateThumbnail(slotKey, game, snapshot, onExit);
        } catch (e) {
            console.error('save file capture failed:', e);
        }
    }, []);

    /** Poll save RAM; once a change has settled, the game has saved — store it. */
    const startSaveWatch = useCallback(() => {
        const gc = runtimeRef.current?.controller;
        if (!gc?.hasSaveRAM()) return;
        const baseline = gc.saveRamHash();
        const watch: SaveWatch = {
            captured: baseline, seen: baseline, stable: 0,
            timer: setInterval(() => {
                const hash = runtimeRef.current?.controller?.saveRamHash() ?? null;
                if (hash === null || hash === watch.captured) { watch.seen = hash; return; }
                if (hash !== watch.seen) { watch.seen = hash; watch.stable = 0; return; }
                if (++watch.stable >= SAVE_SETTLE_TICKS) void captureSaveFile();
            }, SAVE_WATCH_MS),
        };
        saveWatchRef.current = watch;
    }, [captureSaveFile]);

    const stopSaveWatch = useCallback(() => {
        if (saveWatchRef.current) clearInterval(saveWatchRef.current.timer);
        saveWatchRef.current = null;
    }, []);

    /** Put a stored save file into the game's save RAM and hard-reset into it,
     *  so the game reads it like at boot. */
    const applySaveFile = useCallback(async (key: string, source: 'manual' | 'auto') => {
        const rt = runtimeRef.current;
        if (!rt?.controller) return;
        const bytes = await getStateBytes(key, 'save');
        const gc = rt.controller;
        if (!bytes || runtimeRef.current !== rt || !gc) return;
        if (!await gc.writeSaveRAM(bytes)) {
            pushCheevosToast({ kind: 'info', title: 'In-Game Saves', description: "This game doesn't save in-game." });
            return;
        }
        gc.flushSRAM();
        // The loaded save is already stored — don't capture it as a new one.
        markSaveCaptured(saveWatchRef.current, gc.saveRamHash());
        gc.restart();
        setTextRequest(null);
        cheevosRef.current?.onReset();
        notifyEmulator({ type: 'load', source });
    }, [setTextRequest]);

    const loadState = useCallback(async (slot?: SlotRef, source: 'manual' | 'auto' = 'manual') => {
        const rt = runtimeRef.current;
        const game = startArgsRef.current?.gameBaseName;
        if (!rt?.controller || !game) return;
        // Save files are in-game saves, which hardcore allows.
        if (slot?.kind === 'save') { await applySaveFile(slot.key, source); return; }
        if (!slot && !statesEnabledRef.current) return;
        const ra = cheevosRef.current;
        if (ra?.hardcoreLocked) {
            // Identification may still lift the lock (a game without achievements).
            await ra.ready;
            if (runtimeRef.current !== rt) return;
            if (ra.hardcoreLocked) {
                if (source === 'manual') pushHardcoreToast('Loading save states is disabled while hardcore is on.');
                return;
            }
        }
        try {
            const key = slot?.key ?? getSlotKeys(game).at(-1);
            if (!key) return;
            const [data, progress] = await Promise.all([
                getStateBytes(key),
                ra ? getStateCheevosProgress(key) : null,
            ]);
            if (!data) return;
            await rt.controller.loadState(data);
            setTextRequest(null);
            ra?.onStateLoaded(progress);
            notifyEmulator({ type: 'load', source });
        } catch (e) {
            console.error('load state failed:', e);
        }
    }, [applySaveFile, setTextRequest]);

    // See EmulatorActions.flushExitSave. stop() reuses it before destroy().
    const flushExitSave = useCallback(async () => {
        if (!runtimeRef.current || !startArgsRef.current) return;
        // First, as Dolphin may still be holding a save it hasn't written to its file.
        await runtimeRef.current.controller?.persistSaves();
        // An in-game save made just before exiting may not have settled yet.
        const watch = saveWatchRef.current;
        if (watch && runtimeRef.current.controller?.saveRamHash() !== watch.captured) {
            await captureSaveFile(true);
        }
        if (saveOnExitRef.current) await saveState('exit');
    }, [saveState, captureSaveFile]);

    const stop = useCallback(async () => {
        // Save-on-exit must complete BEFORE destroy() — destroy aborts the wasm
        // runtime, which would orphan any in-flight async serialize (ASYNCIFY cores
        // like ppsspp).
        await flushExitSave();
        stopSaveWatch();
        canvasReadyResolvers.current = [];
        if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
        cheevosRef.current?.dispose();
        cheevosRef.current = null;
        runtimeRef.current?.destroy();
        runtimeRef.current = null;
        saveOnExitRef.current = false;
        startArgsRef.current = null;
        pausedRef.current = false;
        textRequestRef.current = null;
        setStatus(IDLE_STATUS);
    }, [flushExitSave, stopSaveWatch]);

    const boot = useCallback(async (args: StartArgs) => {
        if (runtimeRef.current) await stop();

        const canvas = await new Promise<HTMLCanvasElement>(resolve => {
            canvasReadyResolvers.current.push(resolve);
            setCanvasEpoch(e => e + 1);
        });

        startArgsRef.current = args;
        const { opts = {}, gameTitle, ...runtimeOpts } = args;

        const statesEnabled = opts.saveStates ?? true;
        setStatus({
            ...IDLE_STATUS,
            phase: 'loading-core',
            game: runtimeOpts.gameBaseName,
            title: gameTitle ?? runtimeOpts.gameBaseName,
            system: runtimeOpts.system,
            statesEnabled,
        });
        // saveState/loadState check this, which also covers autoload,
        // autosave and save on exit.
        statesEnabledRef.current = statesEnabled;

        // GameCube and Wii games read their saves as they boot, so this one goes in before.
        const bootSave = opts.loadSlot?.kind === 'save' && isDolphinSystem(runtimeOpts.system) ? opts.loadSlot : null;
        const save = bootSave && await getStateBytes(bootSave.key, 'save');

        const rt = new Runtime();
        runtimeRef.current = rt;
        await rt.start({
            ...runtimeOpts,
            canvas,
            save,
            bindings: bindingsRef.current!,
            handlers: {
                onSaveState: () => saveState('manual'),
                onLoadState: () => loadState(undefined, 'manual'),
                onMenu: () => window.dispatchEvent(new Event(EMULATOR_MENU_EVENT)),
            },
            onPhase: (p, m) => patchStatus(m ? { phase: p, message: m } : { phase: p }),
            onTextRequest: setTextRequest,
            onTextMessage: description => pushCheevosToast({
                kind: 'info', label: getSystemNameByCore(runtimeOpts.system), title: gameTitle ?? runtimeOpts.gameBaseName, description,
            }),
            onCrash: e => {
                console.error('emulator crashed:', e);
                // There's no longer a machine to snapshot.
                statesEnabledRef.current = false;
                patchStatus({ error: e.message, phase: 'error' });
            },
        });
        if (rt.slowVideo) {
            // Not the Vulkan flag, which also gets WebGPU: on Wayland it hides every WebGL canvas.
            pushCheevosToast({
                kind: 'info',
                label: getSystemNameByCore(runtimeOpts.system),
                title: 'Slow graphics',
                description: 'WebGPU is off, so this game will run slowly. On Linux, enable "Unsafe WebGPU Support" and "Override software rendering list" in chrome://flags.',
            });
        }

        patchStatus({ phase: 'running', paused: false, libretroCore: rt.libretroName });

        saveOnExitRef.current = opts.saveOnExit ?? false;

        const { cheevos } = opts;
        const credentials = cheevos ? loadCredentials() : null;
        cheevosRef.current = cheevos && credentials
            ? startCheevos(rt, runtimeOpts.system, cheevos.hardcore, credentials)
            : null;

        // It may never have been stored, so it would be lost.
        if (rt.saveLoaded && rt.replacedSave && !await isStateDuplicate(runtimeOpts.gameBaseName, rt.replacedSave, 'save')) {
            await putStateBytes(claimSlot(runtimeOpts.gameBaseName, 'save'), rt.replacedSave, 'save');
        }

        if (opts.saveFiles) startSaveWatch();
        if (rt.saveLoaded) notifyEmulator({ type: 'load', source: 'manual' });
        else if (bootSave) pushCheevosToast({ kind: 'info', title: 'In-Game Saves', description: "This save couldn't be loaded. It may be another game's." });
        else if (opts.loadSlot) loadState(opts.loadSlot, 'manual');
        else if (opts.autoLoad) loadState(undefined, 'auto');
        if (opts.autoSave && statesEnabled) {
            const ms = Math.max(MIN_AUTOSAVE_MS, opts.autoSaveInterval ?? DEFAULT_AUTOSAVE_MS);
            autoSaveTimerRef.current = setInterval(() => {
                if (runtimeRef.current && !document.hidden) saveState('auto');
            }, ms);
        }
    }, [stop, saveState, loadState, startSaveWatch, patchStatus, setTextRequest]);

    const start: EmulatorSession['start'] = useCallback(async (args) => {
        if (!canvasRef.current) {
            throw new Error('useEmulator: canvasRef has no current canvas. Render <EmulatorView session={...}/> before calling start().');
        }
        // Re-entry guard: rapid double clicks call start() twice before runtimeRef
        // is set, which would otherwise spawn two Runtimes on the same canvas.
        if (startingRef.current) return;
        startingRef.current = true;
        try {
            await boot(args);
        } catch (e) {
            console.error('emulator start failed:', e);
            await stop().catch(err => console.error('emulator stop failed:', err));
            // After stop(), which resets the status.
            patchStatus({ error: e instanceof Error ? e.message : String(e), phase: 'error' });
        }
        startingRef.current = false;
    }, [boot, stop, patchStatus]);

    const switchCore = useCallback(async (libretroName: string) => {
        const prev = startArgsRef.current;
        if (!prev) return;
        setCorePref(prev.system, libretroName);
        // saveOnExit is desired across normal exits; suppress it for in-place
        // core swap so the user doesn't get a phantom auto-save.
        saveOnExitRef.current = false;
        await start({ ...prev, coreOverride: libretroName });
    }, [start]);

    /** Start the game over from an in-game save, for the systems that only read them then. */
    const bootFromSave = useCallback(async (slot: SlotRef) => {
        const prev = startArgsRef.current;
        if (!prev) return;
        // As with any core, going back to a save doesn't leave a state behind.
        saveOnExitRef.current = false;
        await start({ ...prev, opts: { ...prev.opts, loadSlot: slot } });
    }, [start]);

    useEffect(() => () => { void stop(); }, [stop]);

    const applyBindings = useCallback((b: InputBindings) => {
        bindingsRef.current = b;
        setBindingsState(b);
        runtimeRef.current?.setInputBindings(b);
    }, []);

    const actions = useMemo<EmulatorActions>(() => ({
        saveState, switchCore, flushExitSave,
        loadState: (slot, source) => slot?.kind === 'save' && isDolphinSystem(startArgsRef.current?.system)
            ? bootFromSave(slot) : loadState(slot, source),
        pause:  () => { runtimeRef.current?.pause();  pausedRef.current = true;  patchStatus({ paused: true  }); },
        resume: () => { runtimeRef.current?.resume(); pausedRef.current = false; patchStatus({ paused: false }); },
        setBindings: (b) => { saveStoredBindings(b); applyBindings(b); },
        resetBindings: () => applyBindings(resetStoredBindings()),
        getCoreOptions:   () => runtimeRef.current?.getCoreOptions() ?? EMPTY_CORE_OPTIONS,
        setCoreOption:    (key, value) => {
            const reason = cheevosRef.current?.checkCoreOption(key, value);
            if (reason) pushHardcoreToast(reason);
            else runtimeRef.current?.setCoreOption(key, value);
        },
        resetCoreOptions: () => runtimeRef.current?.resetCoreOptions(),
        getControllerPorts:  () => runtimeRef.current?.getControllerPorts() ?? EMPTY_CONTROLLER_PORTS,
        setControllerDevice: (port, deviceId) => runtimeRef.current?.setControllerDevice(port, deviceId),
        getDiscInfo:      () => runtimeRef.current?.getDiscInfo() ?? EMPTY_DISC_INFO,
        setDisc:          (index) => {
            runtimeRef.current?.setDisc(index);
            void cheevosRef.current?.changeDisc(index);
        },
        setShader:        (name) => {
            runtimeRef.current?.setShader(name).catch(e => console.error('shader load failed:', e));
        },
        requestPause: () => {
            const frames = cheevosRef.current?.pauseFramesRemaining() ?? 0;
            if (frames) pushHardcoreToast(`You can pause again in ${Math.max(1, Math.ceil(frames / 60))}s.`);
            return !frames;
        },
        answerText: (text, button) => {
            const refusal = runtimeRef.current?.answerText(text, button) ?? null;
            if (!refusal) setTextRequest(null);
            return refusal;
        },
    }), [saveState, loadState, bootFromSave, switchCore, flushExitSave, patchStatus, applyBindings, setTextRequest]);

    return useMemo<EmulatorSession>(() => ({
        start, canvasRef, setCanvas, canvasEpoch, actions,
        phase: status.phase,
        message: status.message,
        paused: status.paused,
        error: status.error,
        currentGame: status.game,
        currentTitle: status.title,
        currentCore: status.system,
        currentLibretroCore: status.libretroCore,
        statesEnabled: status.statesEnabled,
        textRequest: status.textRequest,
        bindings,
    }), [start, setCanvas, canvasEpoch, actions, status, bindings]);
}
