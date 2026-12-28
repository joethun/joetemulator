import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { InputBindings } from '@/lib/ra/controls/bindings';
import { loadStoredBindings, resetStoredBindings, saveStoredBindings } from '@/lib/ra/controls/bindings-storage';
import { setCorePref } from '@/lib/ra/cores';
import type { GameSession, GameSpec } from '@/lib/ra/session';
import { IDLE_STATUS } from '@/lib/ra/status';
import type { SlotRef } from '@/lib/saves/store';
import { readsSavesAtBoot } from '@/lib/systems';
import { createListeners } from '@/lib/utils';

export type EmulatorSession = ReturnType<typeof useEmulator>;

/** What runs games is loaded apart from the page: it's a lot of code, and the library has no use for it. */
const loadRuntime = () => import('@/lib/ra/session');
/** How long after the page opens it's loaded anyway, so that the first game doesn't wait for it. */
const PRELOAD_AFTER_MS = 2000;

/** The game being played, if any, for the page: <EmulatorView> shows it, and has to be mounted before one starts. */
export function useEmulator() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sessionRef = useRef<GameSession | null>(null);
    const startingRef = useRef(false);
    const [status, setStatus] = useState(IDLE_STATUS);
    const [canvasEpoch, setCanvasEpoch] = useState(0);
    const [bindings, setBindingsState] = useState(loadStoredBindings);
    const [menuHotkey] = useState(() => createListeners());

    /** End the running game, if there is one. See GameSession.storeBeforeLeaving for `withState`. */
    const stop = async (withState?: boolean) => {
        const session = sessionRef.current;
        if (!session) return;
        // Before it's closed, which would cut off a state still being made (cores like ppsspp take a while).
        await session.storeBeforeLeaving(withState);
        session.close();
        sessionRef.current = null;
        setStatus(IDLE_STATUS);
    };

    const launch = async (load: () => Promise<GameSpec>, withState?: boolean) => {
        const [game, { GameSession }] = await Promise.all([load(), loadRuntime()]);
        await stop(withState);
        // Cores leak GL state into their canvas's context, so each game gets a new one.
        flushSync(() => setCanvasEpoch(e => e + 1));
        const session = new GameSession(game, canvasRef.current!, bindings, { onStatus: setStatus, onMenu: menuHotkey.emit });
        sessionRef.current = session;
        await session.start();
    };

    /** Start the game `load` gets, in place of any that's running. Ignored while another is starting, as a double click would. */
    const start = async (load: () => Promise<GameSpec>, withState?: boolean) => {
        if (startingRef.current) return;
        startingRef.current = true;
        await launch(load, withState).catch(e => {
            console.error('launch failed:', e);
            setStatus({ ...IDLE_STATUS, phase: 'error', error: e instanceof Error ? e.message : String(e) });
        });
        startingRef.current = false;
    };

    /** Start the running game over with something changed. That's not leaving it, so no state is kept. */
    const restartWith = (change: Partial<GameSpec>) => {
        const game = sessionRef.current?.game;
        return game && start(async () => ({ ...game, ...change }), false);
    };

    useEffect(() => {
        const timer = setTimeout(() => void loadRuntime().catch(() => { /* start() says so */ }), PRELOAD_AFTER_MS);
        return () => clearTimeout(timer);
    }, []);

    const leave = useEffectEvent(() => { void stop(); });
    useEffect(() => () => leave(), []);

    const applyBindings = (b: InputBindings) => {
        setBindingsState(b);
        sessionRef.current?.setBindings(b);
    };

    return {
        /** What the page shows of the game. */
        status,
        bindings,
        canvasRef,
        /** The canvas's `key`, for each game to get a new one. */
        canvasEpoch,
        start,
        /** Hear when the menu hotkey is pressed in game. */
        subscribeMenuHotkey: menuHotkey.subscribe,
        // See GameSession for what these do.
        actions: {
            pause: () => sessionRef.current?.pause(),
            resume: () => sessionRef.current?.resume(),
            getPicture: () => sessionRef.current?.picture ?? null,
            requestPause: () => sessionRef.current?.requestPause() ?? false,
            saveState: () => sessionRef.current?.saveState(),
            loadState: (slot?: SlotRef) => {
                const session = sessionRef.current;
                return slot?.kind === 'save' && session && readsSavesAtBoot(session.game.system)
                    ? restartWith({ loadSlot: slot })
                    : session?.loadState(slot);
            },
            storeBeforeLeaving: async () => sessionRef.current?.storeBeforeLeaving(),
            switchCore: (libretroName: string) => {
                const session = sessionRef.current;
                if (!session) return;
                setCorePref(session.game.system, libretroName);
                void restartWith({ coreOverride: libretroName });
            },
            setBindings: (b: InputBindings) => { saveStoredBindings(b); applyBindings(b); },
            resetBindings: () => applyBindings(resetStoredBindings()),
            getCoreOptions: () => sessionRef.current?.getCoreOptions() ?? [],
            setCoreOption: (key: string, value: string) => sessionRef.current?.setCoreOption(key, value),
            resetCoreOptions: () => sessionRef.current?.resetCoreOptions(),
            setControllerDevice: (port: number, deviceId: number) => sessionRef.current?.setControllerDevice(port, deviceId),
            getDiscInfo: () => sessionRef.current?.getDiscInfo() ?? { count: 0, current: 0 },
            setDisc: (index: number) => sessionRef.current?.setDisc(index),
            setShader: (name: string) => sessionRef.current?.setShader(name),
            answerText: (text: string, button: number) => sessionRef.current?.answerText(text, button) ?? null,
        },
    };
}
