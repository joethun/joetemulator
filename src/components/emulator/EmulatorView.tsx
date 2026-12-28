'use client';

import { Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { CheevosOverlay } from '@/components/cheevos/CheevosOverlay';
import { GameError } from '@/components/emulator/GameError';
import type { MenuTab } from '@/components/emulator/GameMenu';
import { MenuButton } from '@/components/emulator/MenuButton';
import { SplashScreen } from '@/components/emulator/SplashScreen';
import { StoppedPicture } from '@/components/emulator/StoppedPicture';
import { TextPrompt } from '@/components/emulator/TextPrompt';
import type { EmulatorSession } from '@/hooks/useEmulator';
import { useIsTouch } from '@/hooks/useIsTouch';
import { useMenuButtonShown } from '@/hooks/useMenuButtonShown';
import { usePresence } from '@/hooks/usePresence';
import { useUnloadWarning } from '@/hooks/useUnloadWarning';
import { isHardcoreLocked, useCheevosSelector } from '@/lib/cheevos/store';
import { useSuspendPadNav } from '@/lib/gamepad/state';
import { useCover } from '@/lib/library/custom-art';
import { compactKey } from '@/lib/ra/controls/names';
import { subscribeSaveEvents } from '@/lib/saves/events';
import type { SlotRef } from '@/lib/saves/store';
import { getSystemNameByCore } from '@/lib/systems';
import type { Game } from '@/types';

const loadGameMenu = () => import('@/components/emulator/GameMenu').then(m => m.GameMenu);
const GameMenu = dynamic(loadGameMenu);

interface EmulatorViewProps {
    session: EmulatorSession;
    /** The running game's library entry, for its title and cover. */
    game?: Game;
}

/** The game being played, over the whole page, with everything that goes over it. */
export function EmulatorView({ session, game }: EmulatorViewProps) {
    const { status, actions, canvasRef, subscribeMenuHotkey } = session;
    const { phase, error, textRequest, libretroCore } = status;
    const isVisible = phase !== 'idle';
    const isLoading = phase === 'loading-core' || phase === 'booting';

    const [menuOpen, setMenuOpen] = useState(false);
    const menu = usePresence(menuOpen);
    const [menuTab, setMenuTab] = useState<MenuTab>('game');
    // Achievement a toast opened the menu to; null for a plain open.
    const [focusAchievementId, setFocusAchievementId] = useState<number | null>(null);
    const textPrompt = usePresence(textRequest);
    const anyPanelOpen = menuOpen || !!textRequest;
    const canOpenMenu = isVisible && !isLoading && !error && !textRequest;

    const gameRef = useRef<HTMLDivElement>(null);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const showMenuButton = useMenuButtonShown({
        buttonRef: menuButtonRef, enabled: canOpenMenu && !menuOpen, gameRef, canvasRef, pointerIsMouse: status.system === 'wii',
    });
    const isTouch = useIsTouch();
    // Its name, where there's a keyboard to press it on.
    const menuKey = isTouch ? null : compactKey(session.bindings.menuKey);

    const cover = useCover(game?.coverArt);
    const title = game?.title ?? status.title ?? '';
    const systemName = status.system ? getSystemNameByCore(status.system) : undefined;
    const hardcoreLocked = useCheevosSelector(isHardcoreLocked);
    // Set by handleExit so its intentional reload skips the close-page prompt.
    const exitingRef = useRef(false);

    // While the game runs (or loads), the controller plays it; the menus take it back.
    useSuspendPadNav(isVisible && !anyPanelOpen && !error);

    // Warn before the tab closes/refreshes while a game is active so progress
    // isn't lost by accident.
    useUnloadWarning(isVisible, () => !exitingRef.current);

    // By the time it's opened, the menu is there.
    useEffect(() => { if (isVisible) void loadGameMenu(); }, [isVisible]);

    // The menu, and typing, need the cursor back from a mouse-driven game.
    useEffect(() => {
        if (anyPanelOpen && document.pointerLockElement) document.exitPointerLock();
    }, [anyPanelOpen]);

    // The menu goes when the game does, or fails.
    if (menuOpen && (!isVisible || error)) setMenuOpen(false);

    // Any successful load (menu, hotkey, external dialog) resumes gameplay.
    useEffect(() => subscribeSaveEvents(({ type }) => {
        if (type === 'load') setMenuOpen(false);
    }), []);

    // The menu pauses the game, as a game asking for text does. An event, so that pausing doesn't itself re-run the effect.
    const syncPaused = useEffectEvent(() => {
        if (anyPanelOpen) {
            if (!status.paused) actions.pause();
        } else if (phase === 'running') {
            actions.resume();
        }
    });
    useEffect(() => {
        if (isVisible) syncPaused();
    }, [anyPanelOpen, isVisible, phase]);

    const openMenu = (tab: MenuTab = 'game', focusId: number | null = null) => {
        if (!canOpenMenu) return;
        setMenuTab(tab);
        setFocusAchievementId(focusId);
        // Hardcore throttles pausing; a refusal is explained in a toast.
        if (!menuOpen && actions.requestPause()) setMenuOpen(true);
    };
    const closeMenu = () => setMenuOpen(false);

    // The menu hotkey (Esc, or a pad's Home button) opens and closes it.
    const toggleMenu = useEffectEvent(() => {
        if (menuOpen) closeMenu();
        else openMenu();
    });
    useEffect(() => {
        if (canOpenMenu) return subscribeMenuHotkey(() => toggleMenu());
    }, [canOpenMenu, subscribeMenuHotkey]);

    const handleLoadState = (slot?: SlotRef) => {
        actions.loadState(slot);
        closeMenu();
    };

    const handleExit = async () => {
        // The exit reload is intentional — don't show the close-page prompt.
        exitingRef.current = true;
        // A reload, rather than closing the session, tears down the listeners,
        // RAF queues, wasm code cache and GPU contexts that hardware-rendered
        // cores leak (in-place Emscripten disposal is unsolved — RomM does the
        // same, EmulatorJS punts).
        await actions.storeBeforeLeaving().catch(e => console.error('exit save failed:', e));
        window.location.reload();
    };

    // A mouse click locks the cursor for mouse-driven cores (Esc releases). A
    // tap doesn't, though some browsers follow one with a click: see useMenuButtonShown.
    const handleCanvasClick = () => {
        const canvas = canvasRef.current;
        if (!canvas || isLoading || anyPanelOpen || isTouch || document.pointerLockElement === canvas) return;
        // why: rejection (browser refusal, sandbox restriction) is non-fatal — keep gameplay going.
        // Not a promise in every browser.
        Promise.resolve(canvas.requestPointerLock()).catch(() => {});
    };

    return (
        <div
            className={`fixed inset-0 z-50 flex flex-col bg-black transition-opacity duration-[120ms] ease-linear ${isVisible ? 'pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        >
            <div ref={gameRef} className="flex-1 flex items-center justify-center overflow-hidden">
                <canvas
                    ref={canvasRef}
                    key={session.canvasEpoch}
                    id="ra-canvas"
                    tabIndex={-1}
                    onClick={handleCanvasClick}
                    className="outline-none"
                    // Not classes: cores style their canvas too (see showWide in ra/dolphin/core.ts).
                    style={{ width: '100%', height: '100%', objectFit: 'contain', imageRendering: 'pixelated' }}
                />
                {status.paused && <StoppedPicture canvasRef={canvasRef} getPicture={actions.getPicture} />}
            </div>

            {isLoading && (
                <SplashScreen
                    game={game}
                    cover={cover}
                    title={title}
                    systemName={systemName}
                    progress={`${phase === 'booting' ? 'starting' : 'loading'} ${libretroCore}…`}
                    menuKey={menuKey}
                />
            )}

            {error && <GameError title={phase === 'crashed' ? 'this game stopped' : "this game couldn't start"} message={error} onExit={handleExit} />}

            {canOpenMenu && <MenuButton ref={menuButtonRef} visible={showMenuButton} hotkey={menuKey} onClick={() => openMenu()} />}

            {isVisible && !isLoading && <CheevosOverlay onOpenAchievement={id => openMenu('achievements', id)} />}

            {menu.shown && status.game && (
                <Suspense>
                    <GameMenu
                        isClosing={menu.isClosing}
                        game={game}
                        cover={cover}
                        title={title}
                        systemName={systemName}
                        gameName={status.game}
                        session={session}
                        canLoadState={!hardcoreLocked}
                        tab={menuTab}
                        onTab={setMenuTab}
                        focusAchievementId={focusAchievementId}
                        onResume={closeMenu}
                        onLoad={handleLoadState}
                        onExit={handleExit}
                    />
                </Suspense>
            )}

            {textPrompt.shown && (
                <TextPrompt
                    key={textPrompt.shown.id}
                    request={textPrompt.shown}
                    isClosing={textPrompt.isClosing}
                    onAnswer={actions.answerText}
                />
            )}
        </div>
    );
}
