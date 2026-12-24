'use client';

import { memo, useEffect, useEffectEvent, useRef, useState } from 'react';
import Image from 'next/image';
import { EMULATOR_MENU_EVENT, type EmulatorSession } from '@/hooks/useEmulator';
import { EmulatorMenu } from '@/components/emulator/EmulatorMenu';
import { PauseButton, PauseMenu, type PauseTab } from '@/components/emulator/PauseMenu';
import { TextPrompt } from '@/components/emulator/TextPrompt';
import { useIsTouch } from '@/hooks/useIsTouch';
import { useUnloadWarning } from '@/hooks/useUnloadWarning';
import { useDelayedUnmount } from '@/hooks/useDelayedUnmount';
import { useTimer } from '@/hooks/useTimer';
import { EMULATOR_NOTIFICATION_EVENT, parseEmulatorNotificationEvent, type SlotRef } from '@/lib/savestates';
import { CheevosOverlay } from '@/components/cheevos/CheevosOverlay';
import { isHardcoreLocked, useCheevosSelector } from '@/lib/cheevos/store';
import { useCover } from '@/lib/cover-storage';
import { getSystemAspectRatio, getSystemNameByCore } from '@/lib/constants';
import { Button } from '@/components/Button';
import { FlyingDots } from '@/components/emulator/shared';
import { useSuspendPadNav } from '@/lib/gamepad/state';
import { usePadNav } from '@/components/gamepad/GamepadLayer';
import { PadGlyph } from '@/components/gamepad/PadGlyph';
import type { TextRequest } from '@/lib/ra/n3ds-keyboard';
import type { Game } from '@/types';

interface EmulatorViewProps {
    session: EmulatorSession;
    onDuplicateError: (msg: string) => void;
    /** The running game's library entry, for its title and cover. */
    game?: Game;
}

const BUTTON_VISIBLE_MS = 2000;
// Touch has no continuous pointer movement to keep the button alive, so give the
// tapped-open button a slightly longer idle window before it auto-hides.
const TOUCH_BUTTON_VISIBLE_MS = 4000;

export const EmulatorView = memo(({ session, onDuplicateError, game }: EmulatorViewProps) => {
    const { actions, phase, error, canvasRef, setCanvas } = session;
    const isVisible = phase !== 'idle';
    const isLoading = phase === 'loading-core' || phase === 'booting';

    // The pause menu; game settings open as a panel over it.
    const [menuOpen, setMenuOpen] = useState(false);
    const menu = useDelayedUnmount(menuOpen, 150);
    // The page in the middle of the pause menu; it opens with none showing.
    const [menuTab, setMenuTab] = useState<PauseTab | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    // Achievement a toast opened the menu to; null for a plain open.
    const [focusAchievementId, setFocusAchievementId] = useState<number | null>(null);
    // Bumped on each save so the menu's list picks it up.
    const [savesVersion, setSavesVersion] = useState(0);
    // What the game wants typed in. Kept through the close animation, after it's been answered.
    const { textRequest } = session;
    const [shownRequest, setShownRequest] = useState<TextRequest | null>(null);
    const [requestKey, setRequestKey] = useState(0);
    if (textRequest && textRequest !== shownRequest) {
        setShownRequest(textRequest);
        setRequestKey(k => k + 1);
    }
    const textPrompt = useDelayedUnmount(!!textRequest);
    const anyPanelOpen = menuOpen || settingsOpen || !!textRequest;
    const [showButton, setShowButton] = useState(false);
    const [pointerLocked, setPointerLocked] = useState(false);
    const hideTimer = useTimer();
    const isTouch = useIsTouch();
    const canvasWrapRef = useRef<HTMLDivElement>(null);
    // Set by handleExit so its intentional reload skips the close-page prompt.
    const exitingRef = useRef(false);
    const hardcoreLocked = useCheevosSelector(isHardcoreLocked);
    const cover = useCover(game?.coverArt);
    const coverAspect = getSystemAspectRatio(game?.genre);
    const title = game?.title ?? session.currentTitle;
    const systemName = session.currentCore ? getSystemNameByCore(session.currentCore) : undefined;
    const pad = usePadNav();
    const pointerIsMouse = session.currentCore === 'wii';

    // While the game runs (or loads), the controller plays it; the menus take it back.
    useSuspendPadNav(isVisible && !anyPanelOpen && !error);

    // Warn before the tab closes/refreshes while a game is active so progress
    // isn't lost by accident.
    useUnloadWarning(isVisible, () => !exitingRef.current);

    // Track pointer-lock state so the bar can be suppressed while the cursor is
    // captured by the game (otherwise mousemove deltas keep retriggering it).
    useEffect(() => {
        const onChange = () => setPointerLocked(document.pointerLockElement === canvasRef.current);
        document.addEventListener('pointerlockchange', onChange);
        return () => document.removeEventListener('pointerlockchange', onChange);
    }, [canvasRef]);

    // Typing needs the cursor back from a mouse-driven game.
    useEffect(() => {
        if (textRequest && document.pointerLockElement) document.exitPointerLock();
    }, [textRequest]);

    // Reset transient UI state when the session leaves the active screen or fails.
    useEffect(() => {
        if (isVisible && !error) return;
        setSettingsOpen(false);
        setMenuOpen(false);
        setShowButton(false);
        hideTimer.clear();
    }, [isVisible, error, hideTimer]);

    // Any successful load (menu, hotkey, external dialog) resumes gameplay; a
    // save shows up in the menu's list.
    useEffect(() => {
        const onNotify = (e: Event) => {
            const type = parseEmulatorNotificationEvent(e)?.type;
            if (type === 'load') { setSettingsOpen(false); setMenuOpen(false); }
            if (type === 'save') setSavesVersion(v => v + 1);
        };
        window.addEventListener(EMULATOR_NOTIFICATION_EVENT, onNotify);
        return () => window.removeEventListener(EMULATOR_NOTIFICATION_EVENT, onNotify);
    }, []);

    // Show the pause button on mouse movement, hide after idle. Suppressed while the
    // cursor is pointer-locked or the core is still loading (otherwise the button
    // flashes in during the boot sequence).
    useEffect(() => {
        const hide = () => {
            setShowButton(false);
            hideTimer.clear();
        };
        // Force-hidden states, regardless of input type.
        if (!isVisible || pointerLocked || isLoading) { hide(); return; }
        // Touch devices emit no mousemove, so they reveal the button with an explicit
        // tap (the touch listener below), which also handles auto-hide.
        if (isTouch) return;
        // Non-touch: hide under a panel modal; the next mousemove re-reveals it.
        if (anyPanelOpen) { hide(); return; }

        const onMove = (e: MouseEvent) => {
            // On the Wii the mouse is the pointer, so only its corner brings up the button.
            if (pointerIsMouse && (e.clientX > 240 || e.clientY < window.innerHeight - 120)) return;
            setShowButton(true);
            // Stay up while the pointer rests on the button; hide after idle elsewhere.
            if (e.target instanceof Element && e.target.closest('[data-app-bar]')) hideTimer.clear();
            else hideTimer.set(() => setShowButton(false), BUTTON_VISIBLE_MS);
        };
        window.addEventListener('mousemove', onMove);
        return () => {
            window.removeEventListener('mousemove', onMove);
            hideTimer.clear();
        };
    }, [isVisible, anyPanelOpen, pointerLocked, isLoading, isTouch, hideTimer, pointerIsMouse]);

    // Touch auto-hide: the tapped-open button fades out after an idle window (there's
    // no mousemove to drive the desktop timer); a tap on the game (the touch listener
    // below) toggles it off sooner.
    useEffect(() => {
        if (!isTouch || !isVisible || !showButton || anyPanelOpen) return;
        const t = setTimeout(() => setShowButton(false), TOUCH_BUTTON_VISIBLE_MS);
        return () => clearTimeout(t);
    }, [isTouch, isVisible, showButton, anyPanelOpen]);

    // Touch tap → toggle the pause button. We listen in the CAPTURE phase on the canvas
    // wrapper instead of using the canvas's onClick: the core registers its own canvas
    // pointer/touch listeners that call preventDefault, which swallows the synthetic
    // click on touch devices (so onClick never fires). Capture phase runs before the
    // core's handlers, and the button is a sibling of this wrapper — taps on it never
    // reach here, so tapping the game toggles it and tapping again dismisses.
    useEffect(() => {
        if (!isTouch || !isVisible) return;
        const el = canvasWrapRef.current;
        if (!el) return;
        let sx = 0, sy = 0, st = 0, tracking = false;
        const onStart = (e: TouchEvent) => {
            tracking = e.touches.length === 1;
            if (!tracking) return;
            sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = e.timeStamp;
        };
        const onEnd = (e: TouchEvent) => {
            if (!tracking) return;
            tracking = false;
            if (isLoading || anyPanelOpen) return;
            const t = e.changedTouches[0];
            if (!t) return;
            // Only a quick, near-stationary tap toggles — ignore swipes and long presses.
            if (Math.hypot(t.clientX - sx, t.clientY - sy) > 12) return;
            if (e.timeStamp - st > 600) return;
            setShowButton(v => !v);
        };
        el.addEventListener('touchstart', onStart, { capture: true, passive: true });
        el.addEventListener('touchend', onEnd, { capture: true, passive: true });
        return () => {
            el.removeEventListener('touchstart', onStart, true);
            el.removeEventListener('touchend', onEnd, true);
        };
    }, [isTouch, isVisible, isLoading, anyPanelOpen]);

    // Menus pause the game. An event, so that pausing doesn't itself re-run the effect.
    const syncPaused = useEffectEvent(() => {
        if (anyPanelOpen) {
            if (!session.paused) actions.pause();
        } else if (phase === 'running') {
            actions.resume();
        }
    });
    useEffect(() => {
        if (isVisible) syncPaused();
    }, [anyPanelOpen, isVisible, phase]);

    const canOpenMenu = isVisible && !isLoading && !error && !textRequest;

    const openMenu = (tab: PauseTab | null = null, focusId: number | null = null) => {
        if (!canOpenMenu) return;
        setMenuTab(tab);
        setFocusAchievementId(focusId);
        if (menuOpen) return;
        // Hardcore throttles pausing; a refusal is explained in a toast.
        if (!actions.requestPause()) return;
        // The menu needs the cursor back from a mouse-driven game.
        if (document.pointerLockElement) document.exitPointerLock();
        setShowButton(false);
        setMenuOpen(true);
    };
    const closeMenu = () => {
        setSettingsOpen(false);
        setMenuOpen(false);
    };

    // The pause-menu hotkey (Esc, or a pad's Home button) opens and closes it.
    // With game settings open over the menu, Esc closes those instead.
    const toggleMenu = useEffectEvent(() => {
        if (settingsOpen) return;
        if (menuOpen) setMenuOpen(false);
        else openMenu();
    });
    useEffect(() => {
        if (!canOpenMenu) return;
        const onMenu = () => toggleMenu();
        window.addEventListener(EMULATOR_MENU_EVENT, onMenu);
        return () => window.removeEventListener(EMULATOR_MENU_EVENT, onMenu);
    }, [canOpenMenu]);

    const handleLoadState = (slot?: SlotRef) => {
        actions.loadState(slot);
        closeMenu();
    };

    const handleExit = async () => {
        // The exit reload is intentional — don't show the close-page prompt.
        exitingRef.current = true;
        // Flush save-on-exit (if enabled) BEFORE reload — destroy() inside
        // stop() would otherwise abort the wasm runtime mid-serialize. We
        // skip stop() itself so the library/idle screen doesn't flash; the
        // reload tears down listeners, RAF queues, the wasm code cache and
        // GPU contexts that hardware-rendered cores leak (in-place Emscripten
        // disposal is unsolved — RomM does the same, EmulatorJS punts).
        await actions.flushExitSave().catch(e => console.error('exit save failed:', e));
        window.location.reload();
    };

    // Mouse click locks the cursor for mouse-driven cores (Esc releases). Touch taps are
    // handled by the capture-phase touch listener above; we bail on touch here so a
    // synthetic click (if the browser fires one) can't double-toggle the bar.
    const handleCanvasClick = () => {
        const canvas = canvasRef.current;
        if (!canvas || isLoading || anyPanelOpen || isTouch) return;
        if (document.pointerLockElement === canvas) return;
        // why: rejection (browser refusal, sandbox restriction) is non-fatal — keep gameplay going.
        const result = canvas.requestPointerLock();
        if (result instanceof Promise) result.catch(() => {});
    };

    return (
        <div
            className="fixed inset-0 z-50 flex flex-col"
            style={{
                backgroundColor: '#000000',
                opacity: isVisible ? 1 : 0,
                pointerEvents: isVisible ? 'auto' : 'none',
                transition: 'opacity 120ms linear',
            }}
            data-emulator-root="1"
        >
            <div
                ref={canvasWrapRef}
                className="flex-1 flex items-center justify-center overflow-hidden"
                style={{ backgroundColor: '#000000' }}
            >
                <canvas
                    ref={setCanvas}
                    key={session.canvasEpoch}
                    id="ra-canvas"
                    tabIndex={-1}
                    onClick={handleCanvasClick}
                    className="outline-none"
                    style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                        imageRendering: 'pixelated',
                    }}
                />
            </div>

            {isLoading && (
                // A Windows 8 splash screen: the accent edge to edge, the game in the middle.
                <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-6 pointer-events-none bg-accent text-on-accent"
                    style={{ animation: 'fadeIn 0.2s ease-out both' }}
                >
                    {cover.src && (
                        <div
                            className="relative overflow-hidden metro-rise"
                            style={{
                                aspectRatio: coverAspect,
                                width: `min(220px, 45vw, calc(40vh * ${coverAspect}))`,
                            }}
                        >
                            <Image
                                src={cover.src}
                                alt=""
                                fill
                                sizes="320px"
                                draggable={false}
                                onError={cover.onError}
                                style={{ objectFit: game?.coverArtFit || 'cover', objectPosition: 'center', userSelect: 'none' }}
                            />
                        </div>
                    )}
                    <div className="text-center max-w-[80vw] metro-rise" style={{ animationDelay: '0.05s' }}>
                        {systemName && (
                            <p className="text-xs font-semibold uppercase tracking-[0.1em] opacity-80">{systemName}</p>
                        )}
                        <p className="text-3xl sm:text-4xl font-light leading-tight mt-1">{title ?? 'Loading'}</p>
                        <p className="text-sm opacity-80 mt-3 lowercase">
                            {session.message || (phase === 'booting' ? 'starting…' : 'loading…')}
                        </p>
                    </div>
                    <FlyingDots className="on-accent w-[min(28rem,80vw)]" />
                    {pad.connected && (
                        // How a controller gets back out of the game, while there's time to read it.
                        <p className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] inset-x-6 flex flex-wrap items-center justify-center gap-2 text-sm lowercase opacity-80 metro-rise" style={{ animationDelay: '0.3s' }}>
                            <span>pause menu: hold</span>
                            <PadGlyph button="select" style={pad.glyphs} />
                            <span>+</span>
                            <PadGlyph button="start" style={pad.glyphs} />
                            <span>or press home</span>
                        </p>
                    )}
                </div>
            )}

            {error && (
                // A Metro message dialog: a band across the middle of the screen.
                <div className="absolute inset-0 flex items-center bg-black/60">
                    <div role="alertdialog" aria-modal="true" aria-labelledby="emu-error-title" className="w-full bg-surface text-fg py-8" style={{ animation: 'band-in 0.4s var(--ease-metro) both' }}>
                        <div className="max-w-xl mx-auto px-6">
                            <h2 id="emu-error-title" className="text-3xl font-light lowercase">this game couldn&apos;t start</h2>
                            <p className="text-subtle mt-3 break-words">{error}</p>
                            <div className="mt-6 flex justify-end">
                                <Button variant="primary" onClick={handleExit} data-autofocus data-pad-start="back to library">back to library</Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {canOpenMenu && (
                <PauseButton
                    visible={showButton && !anyPanelOpen}
                    hotkey={isTouch ? undefined : session.bindings.menuKey}
                    onClick={() => openMenu()}
                />
            )}

            {isVisible && !isLoading && (
                <CheevosOverlay onOpenAchievement={id => openMenu('achievements', id)} />
            )}

            {menu.shouldRender && session.currentGame && (
                <PauseMenu
                    isClosing={menu.isClosing}
                    title={title ?? session.currentGame}
                    systemName={systemName}
                    gameName={session.currentGame}
                    statesEnabled={session.statesEnabled}
                    canLoadState={!hardcoreLocked}
                    tab={menuTab}
                    onTab={setMenuTab}
                    focusAchievementId={focusAchievementId}
                    savesVersion={savesVersion}
                    onResume={closeMenu}
                    onSaveState={() => actions.saveState('manual')}
                    onLoadLatest={() => handleLoadState()}
                    onLoadSlot={handleLoadState}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onExit={handleExit}
                    onDuplicateError={onDuplicateError}
                />
            )}

            {textPrompt.shouldRender && shownRequest && (
                <TextPrompt
                    key={requestKey}
                    request={shownRequest}
                    game={title ?? 'the game'}
                    isClosing={textPrompt.isClosing}
                    onAnswer={actions.answerText}
                />
            )}

            <EmulatorMenu
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                session={session}
            />
        </div>
    );
});

EmulatorView.displayName = 'EmulatorView';
