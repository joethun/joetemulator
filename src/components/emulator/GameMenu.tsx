'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AchievementsPanel } from '@/components/emulator/AchievementsPanel';
import { MenuSettings, type MenuSection } from '@/components/emulator/MenuSettings';
import { MenuTiles } from '@/components/emulator/MenuTiles';
import { SaveStatesPanel } from '@/components/emulator/SaveStatesPanel';
import { GameBox } from '@/components/game/GameBox';
import { Pivot } from '@/components/ui/Pivot';
import type { EmulatorSession } from '@/hooks/useEmulator';
import { useBoxAspect } from '@/lib/boxes/kinds';
import { useCheevosSelector } from '@/lib/cheevos/store';
import { focusElement, isTextField, planMove, tabsOf } from '@/lib/gamepad/focus';
import type { Dir } from '@/lib/gamepad/scroll';
import { setRing } from '@/lib/gamepad/state';
import type { Cover } from '@/lib/library/custom-art';
import { duration, usePlayTime } from '@/lib/library/play-time';
import type { SlotRef } from '@/lib/saves/store';
import type { Game } from '@/types';

export type MenuTab = 'game' | 'saves' | 'achievements' | 'settings';

const ARROWS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

interface GameMenuProps {
    isClosing: boolean;
    /** The running game's library entry and its cover. */
    game?: Game;
    cover: Cover;
    title: string;
    systemName?: string;
    /** The game's save name, for its save states. */
    gameName: string;
    session: EmulatorSession;
    /** False while hardcore achievements forbid loading states. */
    canLoadState: boolean;
    tab: MenuTab;
    onTab: (tab: MenuTab) => void;
    /** Achievement to highlight (a toast was clicked). */
    focusAchievementId: number | null;
    onResume: () => void;
    onLoad: (slot?: SlotRef) => void;
    onExit: () => void;
}

/**
 * The menu over a running game, which stops but stays in view around it: the
 * game's box and name, with tabs under them for what to do with the game, its
 * saves, achievements and settings.
 */
export function GameMenu({
    isClosing, game, cover, title, systemName, gameName, session, canLoadState,
    tab, onTab, focusAchievementId, onResume, onLoad, onExit,
}: GameMenuProps) {
    const { status, actions } = session;
    const pageRef = useRef<HTMLElement>(null);
    const [section, setSection] = useState<MenuSection | null>(null);
    const coverAspect = useBoxAspect(game?.genre ?? '');
    const played = usePlayTime().games[game?.id ?? -1];
    // Shown whenever a RetroAchievements session exists, so its page can
    // explain why achievements are unavailable (unknown game, unsupported…).
    const cheevosActive = useCheevosSelector(s => s.status !== 'idle');

    const tabs: MenuTab[] = ['game', 'saves', ...(cheevosActive ? ['achievements' as const] : []), 'settings'];
    const active = tabs.includes(tab) ? tab : 'game';
    const at = tabs.indexOf(active);

    // Pages slide in from the side their tab is on.
    const [shown, setShown] = useState({ at, from: 1 });
    if (shown.at !== at) setShown({ at, from: at > shown.at ? 1 : -1 });

    // Focus goes along to the page that opened, unless it's on the tabs, going through them.
    useEffect(() => {
        if (document.activeElement?.getAttribute('role') === 'tab') return;
        const page = pageRef.current;
        (page?.querySelector<HTMLElement>('[data-autofocus]') ?? page)?.focus({ preventScroll: true });
    }, [active, section]);

    const inSection = active === 'settings' && section !== null;

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.defaultPrevented) return;
        // Esc (a controller's B) steps out of a page of settings first.
        if (e.key === 'Escape') {
            e.preventDefault();
            if (inSection) setSection(null);
            else onResume();
            return;
        }
        // The arrow keys get around as a controller does, and up from the top of the page to the tabs.
        const dir = ARROWS[e.key];
        const from = document.activeElement;
        if (!dir || e.ctrlKey || e.metaKey || e.altKey || !(from instanceof HTMLElement) || isTextField(from)) return;
        const menu = e.currentTarget;
        e.preventDefault();
        setRing(true);
        if (from.getAttribute('role') === 'tab' && (dir === 'left' || dir === 'right')) {
            const row = tabsOf(from.closest('[role="tablist"]')!, menu);
            const next = row[row.indexOf(from) + (dir === 'right' ? 1 : -1)];
            next?.click();
            next?.focus();
            return;
        }
        const plan = planMove(from, dir, menu);
        if (plan?.kind === 'focus') focusElement(plan.target);
        else if (plan) plan.container.scrollBy({ top: dir === 'down' ? plan.by : -plan.by, behavior: 'smooth' });
        else if (dir === 'up') menu.querySelector<HTMLElement>(':scope > [role="tablist"] [aria-selected="true"]')?.focus();
    };

    const pages: Record<MenuTab, () => ReactNode> = {
        game: () => (
            <MenuTiles
                gameName={gameName}
                system={status.system}
                statesEnabled={status.statesEnabled}
                canLoadState={canLoadState}
                onResume={onResume}
                onSaveState={() => void actions.saveState()}
                onLoadLatest={() => onLoad()}
                onExit={onExit}
            />
        ),
        saves: () => (
            <SaveStatesPanel
                gameName={gameName}
                onLoad={onLoad}
                initialTab={status.statesEnabled ? 'state' : 'save'}
            />
        ),
        achievements: () => (
            // Rows light up a little wider than their text; the margin leaves them room.
            <div className="min-h-0 overflow-y-auto -mx-2 px-2 pb-5 md:pb-7">
                <AchievementsPanel focusId={focusAchievementId} />
            </div>
        ),
        settings: () => <MenuSettings session={session} section={section} onSection={setSection} />,
    };

    return (
        <div className="absolute inset-0 z-[56] flex items-center justify-center overflow-clip" data-closing={isClosing || undefined}>
            {/* The game, still there but stepped back. A click on it goes back to it. */}
            <div
                className="absolute inset-0 bg-black/55"
                style={{ animation: isClosing ? 'fadeOut 0.2s ease-out forwards' : 'fadeIn 0.25s ease-out both' }}
                onClick={onResume}
            />
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                data-pad-back={inSection ? 'back' : 'resume'}
                onKeyDown={onKeyDown}
                className="game-menu metro-rise relative flex flex-col bg-page text-fg border border-line"
                style={isClosing ? { animation: 'fadeOut 0.15s ease-out forwards' } : undefined}
            >
                <header className="shrink-0 flex items-center gap-4 md:gap-6 px-5 md:px-7 pt-4 md:pt-6 [@media(height<30rem)]:pt-3">
                    {game && cover.src && (
                        // Standing a little out of the top, where there's room.
                        <div className="relative shrink-0 h-24 md:h-28 -mt-9 md:-mt-12 [@media(height<30rem)]:h-12 [@media(height<30rem)]:mt-0" style={{ aspectRatio: coverAspect }}>
                            <GameBox game={game} cover={cover} sizes="160px" className="absolute inset-0" />
                        </div>
                    )}
                    <div className="min-w-0 flex-1">
                        <h2 className="text-2xl md:text-4xl font-light tracking-tight leading-tight line-clamp-2 break-words text-balance">{title}</h2>
                        <p className="text-sm text-subtle truncate">
                            {[systemName, played ? `${duration(played)} played` : null].filter(Boolean).join(' · ')}
                        </p>
                    </div>
                    <Clock />
                </header>

                {/* A page of settings has its own title in their place. */}
                {!inSection && (
                    <Pivot
                        size="menu"
                        items={tabs.map(key => ({ key, label: key }))}
                        active={active}
                        onSelect={onTab}
                        ariaLabel="Menu"
                        className="shrink-0 px-5 md:px-7 pt-5 md:pt-6 pb-3 md:pb-4 [@media(height<30rem)]:pt-2 [@media(height<30rem)]:pb-1"
                    />
                )}

                {/* Clipped, or what slides in would stick out at the side. */}
                <div className="flex-1 min-h-0 overflow-clip">
                    <section
                        key={active}
                        ref={pageRef}
                        role="tabpanel"
                        aria-label={active}
                        tabIndex={-1}
                        data-pad-default
                        className="h-full flex flex-col px-5 md:px-7 pt-1 outline-none metro-enter"
                        style={{ '--enter-x': `${shown.from * 60}px` } as CSSProperties}
                    >
                        {pages[active]()}
                    </section>
                </div>
            </div>
        </div>
    );
}

/** The time, kept to the minute. Full screen hides the computer's own. */
function Clock() {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const t = setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000) + 20);
        return () => clearTimeout(t);
    }, [now]);
    return (
        <time className="hidden sm:block shrink-0 text-xl md:text-2xl font-light tabular-nums">
            {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </time>
    );
}
