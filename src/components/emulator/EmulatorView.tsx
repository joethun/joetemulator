'use client';

import { memo, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { EmulatorSession } from '@/hooks/useEmulator';
import { compactKey } from '@/components/emulator/ControllerLayout';
import { GameMenu, type MenuTab } from '@/components/emulator/GameMenu';
import { MenuButton } from '@/components/emulator/MenuButton';
import { TextPrompt } from '@/components/emulator/TextPrompt';
import { useIsTouch } from '@/hooks/useIsTouch';
import { useUnloadWarning } from '@/hooks/useUnloadWarning';
import { usePresence } from '@/hooks/usePresence';
import { useTimer } from '@/hooks/useTimer';
import { subscribeMenuHotkey } from '@/lib/ra/session';
import { subscribeSaveEvents, type SlotRef } from '@/lib/savestates';
import { CheevosOverlay } from '@/components/cheevos/CheevosOverlay';
import { isHardcoreLocked, useCheevosSelector } from '@/lib/cheevos/store';
import { useCover } from '@/lib/cover-storage';
import { useBoxAspect } from '@/lib/boxes';
import { getSystemNameByCore } from '@/lib/constants';
import { Button } from '@/components/Button';
import { GameBox } from '@/components/GameBox';
import { FlyingDots } from '@/components/emulator/shared';
import { useSuspendPadNav } from '@/lib/gamepad/state';
import { usePadNav } from '@/components/gamepad/GamepadLayer';
import { PadGlyph } from '@/components/gamepad/PadGlyph';
import type { Game } from '@/types';

interface EmulatorViewProps {
    session: EmulatorSession;
    /** The running game's library entry, for its title and cover. */
    game?: Game;
}

const BUTTON_VISIBLE_MS = 2000;
// Touch has no continuous pointer movement to keep the button alive, so give the
// tapped-open button a slightly longer idle window before it auto-hides.
const TOUCH_BUTTON_VISIBLE_MS = 4000;
/** Where the mouse is the game's pointer, it has to come this near the button to bring it up, in pixels. */
const BUTTON_REACH = 90;

/** How far a point is from an element's box. */
function distanceTo(el: Element, x: number, y: number): number {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
}

export const EmulatorView = memo(({ session, game }: EmulatorViewProps) => {
    const { status, actions, canvasRef } = session;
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
    const [showButton, setShowButton] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [pointerLocked, setPointerLocked] = useState(false);
    const hideTimer = useTimer();
    const isTouch = useIsTouch();
    const canvasWrapRef = useRef<HTMLDivElement>(null);
    // Set by handleExit so its intentional reload skips the close-page prompt.
    const exitingRef = useRef(false);
    const hardcoreLocked = useCheevosSelector(isHardcoreLocked);
    const cover = useCover(game?.coverArt);
    const coverAspect = useBoxAspect(game?.genre ?? '');
    const title = game?.title ?? status.title;
    const systemName = status.system ? getSystemNameByCore(status.system) : undefined;
    const pad = usePadNav();
    const pointerIsMouse = status.system === 'wii';
    // Its name, where there's a keyboard to press it on.
    const menuKey = isTouch ? null : compactKey(session.bindings.menuKey);

    // While the game runs (or loads), the controller plays it; the menus take it back.
    useSuspendPadNav(isVisible && !anyPanelOpen && !error);

    // Warn before the tab closes/refreshes while a game is active so progress
    // isn't lost by accident.
    useUnloadWarning(isVisible, () => !exitingRef.current);

    // Track pointer-lock state so the button can be suppressed while the cursor is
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

    // The menu goes when the game does, or fails.
    if (menuOpen && (!isVisible || error)) setMenuOpen(false);

    // Any successful load (menu, hotkey, external dialog) resumes gameplay.
    useEffect(() => subscribeSaveEvents(({ type }) => {
        if (type === 'load') setMenuOpen(false);
    }), []);

    // Show the menu button on mouse movement, hide after idle. Suppressed while the
    // cursor is pointer-locked or the core is still loading (otherwise the button
    // flashes in during the boot sequence).
    useEffect(() => {
        const hide = () => {
            setShowButton(false);
            hideTimer.clear();
        };
        // Force-hidden states, regardless of input type.
        if (!isVisible || error || pointerLocked || isLoading) { hide(); return; }
        // Touch devices emit no mousemove, so they reveal the button with an explicit
        // tap (the touch listener below), which also handles auto-hide.
        if (isTouch) return;
        // Non-touch: hide under a panel modal; the next mousemove re-reveals it.
        if (anyPanelOpen) { hide(); return; }

        const onMove = (e: MouseEvent) => {
            // On the Wii the mouse is the pointer, so only coming near it brings up the button.
            if (pointerIsMouse && buttonRef.current && distanceTo(buttonRef.current, e.clientX, e.clientY) > BUTTON_REACH) return;
            setShowButton(true);
            // Stay up while the pointer rests on the button; hide after idle elsewhere.
            if (e.target instanceof Element && e.target.closest('[data-menu-button]')) hideTimer.clear();
            else hideTimer.set(() => setShowButton(false), BUTTON_VISIBLE_MS);
        };
        window.addEventListener('mousemove', onMove);
        return () => {
            window.removeEventListener('mousemove', onMove);
            hideTimer.clear();
        };
    }, [isVisible, error, anyPanelOpen, pointerLocked, isLoading, isTouch, hideTimer, pointerIsMouse]);

    // Touch auto-hide: the tapped-open button fades out after an idle window (there's
    // no mousemove to drive the desktop timer); a tap on the game (the touch listener
    // below) toggles it off sooner.
    useEffect(() => {
        if (!isTouch || !isVisible || !showButton || anyPanelOpen) return;
        const t = setTimeout(() => setShowButton(false), TOUCH_BUTTON_VISIBLE_MS);
        return () => clearTimeout(t);
    }, [isTouch, isVisible, showButton, anyPanelOpen]);

    // Touch tap → toggle the menu button. We listen in the CAPTURE phase on the canvas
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

    const canOpenMenu = isVisible && !isLoading && !error && !textRequest;

    const openMenu = (tab: MenuTab = 'game', focusId: number | null = null) => {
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
    const closeMenu = () => setMenuOpen(false);

    // The menu hotkey (Esc, or a pad's Home button) opens and closes it.
    const toggleMenu = useEffectEvent(() => {
        if (menuOpen) closeMenu();
        else openMenu();
    });
    useEffect(() => {
        if (canOpenMenu) return subscribeMenuHotkey(() => toggleMenu());
    }, [canOpenMenu]);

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

    // Mouse click locks the cursor for mouse-driven cores (Esc releases). Touch taps are
    // handled by the capture-phase touch listener above; we bail on touch here so a
    // synthetic click (if the browser fires one) can't double-toggle the button.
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
        >
            <div
                ref={canvasWrapRef}
                className="flex-1 flex items-center justify-center overflow-hidden"
                style={{ backgroundColor: '#000000' }}
            >
                <canvas
                    ref={canvasRef}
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
                {status.paused && <StoppedPicture canvasRef={canvasRef} getPicture={actions.getPicture} />}
            </div>

            {isLoading && (
                // A Windows 8 splash screen: the accent edge to edge, the game in the middle.
                <div
                    className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-6 pointer-events-none bg-accent text-on-accent"
                    style={{ animation: 'fadeIn 0.2s ease-out both' }}
                >
                    {game && cover.src && (
                        <div
                            className="relative metro-rise"
                            style={{
                                aspectRatio: coverAspect,
                                width: `min(220px, 45vw, calc(40vh * ${coverAspect}))`,
                            }}
                        >
                            <GameBox game={game} cover={cover} sizes="320px" className="absolute inset-0" />
                        </div>
                    )}
                    <div className="text-center max-w-[80vw] metro-rise" style={{ animationDelay: '0.05s' }}>
                        {systemName && (
                            <p className="text-xs font-semibold uppercase tracking-[0.1em] opacity-80">{systemName}</p>
                        )}
                        <p className="text-3xl sm:text-4xl font-light leading-tight mt-1">{title ?? 'Loading'}</p>
                        <p className="text-sm opacity-80 mt-3 lowercase">
                            {phase === 'booting' ? 'starting' : 'loading'} {libretroCore}…
                        </p>
                    </div>
                    <FlyingDots className="on-accent w-[min(28rem,80vw)]" />
                    {(pad.connected || menuKey) && (
                        // How to bring up the menu, while there's time to read it.
                        <p className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] inset-x-6 flex flex-wrap items-center justify-center gap-2 text-sm lowercase opacity-80 metro-rise" style={{ animationDelay: '0.3s' }}>
                            {pad.connected ? (
                                <>
                                    <span>menu: hold</span>
                                    <PadGlyph button="select" style={pad.glyphs} />
                                    <span>+</span>
                                    <PadGlyph button="start" style={pad.glyphs} />
                                    <span>or press home</span>
                                </>
                            ) : (
                                <>
                                    <span>menu: press</span>
                                    <kbd className="font-sans font-semibold border border-current/50 px-1.5">{menuKey}</kbd>
                                </>
                            )}
                        </p>
                    )}
                </div>
            )}

            {error && (
                // A Metro message dialog: a band across the middle of the screen.
                <div className="absolute inset-0 flex items-center bg-black/60">
                    <div role="alertdialog" aria-modal="true" aria-labelledby="emu-error-title" className="w-full bg-surface text-fg py-8" style={{ animation: 'band-in 0.4s var(--ease-metro) both' }}>
                        <div className="max-w-xl mx-auto px-6">
                            <h2 id="emu-error-title" className="text-3xl font-light lowercase">{phase === 'crashed' ? 'this game stopped' : "this game couldn't start"}</h2>
                            <p className="text-subtle mt-3 break-words">{error}</p>
                            <div className="mt-6 flex justify-end">
                                <Button variant="primary" onClick={handleExit} data-autofocus data-pad-start="back to library">back to library</Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {canOpenMenu && (
                <MenuButton
                    ref={buttonRef}
                    visible={showButton && !anyPanelOpen}
                    hotkey={menuKey}
                    onClick={() => openMenu()}
                />
            )}

            {isVisible && !isLoading && (
                <CheevosOverlay onOpenAchievement={id => openMenu('achievements', id)} />
            )}

            {menu.shown && status.game && (
                <GameMenu
                    isClosing={menu.isClosing}
                    game={game}
                    cover={cover}
                    coverAspect={coverAspect}
                    title={title ?? status.game}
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
            )}

            {textPrompt.shown && (
                <TextPrompt
                    key={textPrompt.shown.id}
                    request={textPrompt.shown}
                    game={title ?? 'the game'}
                    isClosing={textPrompt.isClosing}
                    onAnswer={actions.answerText}
                />
            )}
        </div>
    );
});

EmulatorView.displayName = 'EmulatorView';

/** Stands in for the paused game's canvas once that changes size (going full screen, say), which wipes it. */
function StoppedPicture({ canvasRef, getPicture }: {
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    getPicture: () => HTMLCanvasElement | null;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const show = useEffectEvent(() => {
        const picture = getPicture();
        if (!picture) return;
        // Where RetroArch draws it: in the middle, or on an upright screen, at the top.
        picture.className = 'w-full h-full object-contain portrait:object-top';
        ref.current?.replaceChildren(picture);
    });
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const { clientWidth, clientHeight } = canvas;
        const observer = new ResizeObserver(() => {
            if (canvas.clientWidth !== clientWidth || canvas.clientHeight !== clientHeight) show();
        });
        observer.observe(canvas);
        return () => observer.disconnect();
    }, [canvasRef]);
    return <div ref={ref} className="absolute inset-0 pointer-events-none empty:hidden" />;
}
