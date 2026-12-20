'use client';

import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pause } from 'lucide-react';
import type { SlotRef } from '@/lib/savestates';
import { Button } from '@/components/Button';
import { stagger } from '@/components/emulator/shared';
import { SaveStatesPanel } from '@/components/emulator/SaveStatesPanel';
import { AchievementsPanel } from '@/components/emulator/AchievementsPanel';
import { RetroAchievementsPageButton } from '@/components/cheevos/RetroAchievementsPageButton';
import { useCheevosSelector } from '@/lib/cheevos/store';
import { tilt } from '@/lib/tilt';
import {
    getVolume, isMuted, setVolume, setMuted, subscribe as subscribeVolume,
} from '@/lib/ra/audio';

export type PauseTab = 'saves' | 'achievements';

interface PauseMenuProps {
    isClosing: boolean;
    title: string;
    systemName?: string;
    /** The game's save name, for its save states. */
    gameName: string;
    /** False when save states are turned off in settings. */
    statesEnabled: boolean;
    /** False while hardcore achievements forbid loading states. */
    canLoadState: boolean;
    /** What the middle of the screen shows; null shows nothing. */
    tab: PauseTab | null;
    onTab: (tab: PauseTab | null) => void;
    /** Achievement to highlight (a toast was clicked). */
    focusAchievementId: number | null;
    /** Bumped when a state is saved, to show it in the list. */
    savesVersion: number;
    onResume: () => void;
    onSaveState: () => void;
    onLoadLatest: () => void;
    onLoadSlot: (slot: SlotRef) => void;
    onOpenSettings: () => void;
    onExit: () => void;
    onDuplicateError: (msg: string) => void;
}

interface Command {
    key: string;
    label: string;
    onClick: () => void;
    /** Shows a page in the middle of the screen, which is open now. */
    selected?: boolean;
    /** Set apart from the commands above it. */
    apart?: boolean;
}

/**
 * The pause menu: the game stops and this covers it. Commands down the left
 * as big lowercase words. "saves" and "achievements" open their page in the
 * middle of the screen (save states with their screenshots, or achievement
 * progress); until one is picked, the middle stays clear.
 */
export const PauseMenu = memo(({
    isClosing, title, systemName, gameName, statesEnabled, canLoadState,
    tab, onTab, focusAchievementId, savesVersion,
    onResume, onSaveState, onLoadLatest, onLoadSlot, onOpenSettings, onExit, onDuplicateError,
}: PauseMenuProps) => {
    const resumeRef = useRef<HTMLButtonElement>(null);
    const importRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const pageRef = useRef<HTMLElement>(null);
    const [exiting, setExiting] = useState(false);
    const isFullscreen = useFullscreen();
    const sound = useSoundOn();
    // Shown whenever a RetroAchievements session exists, so the panel can
    // explain why achievements are unavailable (unknown game, unsupported…).
    const cheevosActive = useCheevosSelector(s => s.status !== 'idle');
    const raGameId = useCheevosSelector(s => s.game?.id);
    const active = tab === 'achievements' && !cheevosActive ? null : tab;
    // Picking the open page again closes it.
    const show = (page: PauseTab) => () => onTab(active === page ? null : page);

    // Keyboard focus moves into the menu, ready to resume with Enter.
    useEffect(() => { resumeRef.current?.focus(); }, []);

    const commands: Command[] = [
        { key: 'resume', label: 'resume', onClick: onResume },
        ...(statesEnabled ? [{ key: 'save', label: 'save state', onClick: onSaveState }] : []),
        ...(statesEnabled && canLoadState ? [{ key: 'load', label: 'load last state', onClick: onLoadLatest }] : []),
        { key: 'saves', label: 'saves', onClick: show('saves'), selected: active === 'saves' },
        ...(cheevosActive ? [{ key: 'achievements', label: 'achievements', onClick: show('achievements'), selected: active === 'achievements' }] : []),
        { key: 'settings', label: 'game settings', onClick: onOpenSettings },
        { key: 'fullscreen', label: isFullscreen ? 'leave full screen' : 'full screen', onClick: toggleFullscreen },
        { key: 'sound', label: sound ? 'mute' : 'unmute', onClick: () => toggleSound(sound) },
        {
            key: 'exit', label: exiting ? 'exiting…' : 'exit game', apart: true,
            onClick: () => { if (!exiting) { setExiting(true); onExit(); } },
        },
    ];

    // ButtonMouseFocusGuard stops clicked buttons taking focus (so Space can't
    // re-press the last one), so a clicked command wouldn't get the focus bar;
    // move focus there so the bar and the arrow keys follow the click.
    const onListPointerDown = (e: React.PointerEvent<HTMLUListElement>) => {
        const button = (e.target as Element).closest('button');
        if (button && button !== document.activeElement) button.focus({ preventScroll: true });
    };

    // Up and down step through the commands, as in a list.
    const onListKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const items = [...e.currentTarget.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
        e.preventDefault();
        next?.focus();
    };

    // Esc (a controller's B) steps out of the open page back to its command
    // first; from the commands it resumes.
    const onEscape = (e: React.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        if (pageRef.current?.contains(document.activeElement)) {
            listRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
            return;
        }
        onResume();
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-title"
            data-closing={isClosing || undefined}
            data-pad-back="resume"
            // The paused game frosted behind the menu: the same blur, darkening and
            // colour lift as the cover backdrop on "jump back in" tiles. Browsers
            // without backdrop filters get a plain dark tint instead.
            className="absolute inset-0 z-[56] bg-black/80 supports-[backdrop-filter]:bg-transparent backdrop-blur-xl backdrop-brightness-[0.45] backdrop-saturate-150 text-fg flex flex-col overflow-y-auto md:overflow-hidden"
            style={{ animation: isClosing ? 'fadeOut 0.15s ease-out forwards' : 'fadeIn 0.2s ease-out both' }}
            onKeyDown={onEscape}
        >
            <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-10 md:gap-16 lg:gap-24 px-6 sm:px-10 md:px-16 pt-8 md:pt-14 pb-10 md:pb-12">
                <nav aria-label="Pause menu" className="md:w-72 lg:w-80 shrink-0 flex flex-col">
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] break-words">
                        {title}{systemName ? ` · ${systemName}` : ''}
                    </p>
                    <h2 id="pause-title" className="text-6xl md:text-7xl font-light lowercase tracking-tight leading-none mt-2 metro-enter">
                        paused
                    </h2>
                    <ul ref={listRef} className="mt-6 md:mt-12 grid grid-cols-2 gap-x-5 md:flex md:flex-col" onKeyDown={onListKey} onPointerDown={onListPointerDown}>
                        {commands.map((c, i) => (
                            <li key={c.key} className={c.apart ? 'col-span-2 mt-3 md:mt-6' : ''}>
                                <button
                                    ref={c.key === 'resume' ? resumeRef : undefined}
                                    type="button"
                                    onClick={c.onClick}
                                    aria-pressed={c.selected === undefined ? undefined : c.selected}
                                    // Start resumes, as it does on a console.
                                    data-pad-start={c.key === 'resume' ? 'resume' : undefined}
                                    {...tilt}
                                    // The focused command is marked by an accent bar at its left, in place of an outline.
                                    className={`relative w-full py-1.5 text-left text-[1.375rem] md:text-3xl font-light lowercase leading-tight transition-colors ${c.selected ? 'text-accent' : 'hover:text-accent'} pad-hover pad-focus:text-accent focus-visible:outline-none before:absolute before:-left-4 md:before:-left-5 before:inset-y-2.5 before:w-1 before:bg-accent before:scale-y-0 before:transition-transform focus-visible:before:scale-y-100 pad-focus:before:scale-y-100 metro-enter`}
                                    style={{ animationDelay: stagger(i + 1, 0.025) }}
                                >
                                    {c.label}
                                </button>
                            </li>
                        ))}
                    </ul>
                </nav>

                {active && (
                    <section key={active} ref={pageRef} data-pad-back="back" aria-labelledby="pause-page-title" className="flex-1 min-w-0 min-h-0 flex flex-col metro-enter">
                        <div className="flex items-end justify-between gap-4 shrink-0">
                            <h3 id="pause-page-title" className="text-[2rem] md:text-5xl font-light tracking-tight leading-none lowercase">
                                {active}
                            </h3>
                            {active === 'achievements' && raGameId ? <RetroAchievementsPageButton gameId={raGameId} /> : null}
                        </div>
                        <div className="flex-1 min-h-0 flex flex-col mt-6">
                            {active === 'saves' ? (
                                <SaveStatesPanel
                                    gameName={gameName}
                                    gameTitle={title}
                                    onDuplicateError={onDuplicateError}
                                    onLoad={onLoadSlot}
                                    importRef={importRef}
                                    initialTab={statesEnabled ? 'state' : 'save'}
                                    refreshKey={savesVersion}
                                    toolbar={<Button onClick={() => importRef.current?.click()} className="shrink-0">import</Button>}
                                />
                            ) : (
                                <div className="flex-1 min-h-0 overflow-y-auto">
                                    <AchievementsPanel focusId={focusAchievementId} />
                                </div>
                            )}
                        </div>
                    </section>
                )}
            </div>
        </div>
    );
});
PauseMenu.displayName = 'PauseMenu';

interface PauseButtonProps {
    visible: boolean;
    /** The pause-menu key (a KeyboardEvent code), shown as a hint. */
    hotkey?: string;
    onClick: () => void;
}

/** The only thing over a running game: a small button, shown when the pointer moves or the screen is tapped. */
export function PauseButton({ visible, hotkey, onClick }: PauseButtonProps) {
    const hint = hotkey ? (hotkey === 'Escape' ? 'Esc' : hotkey.replace(/^(Key|Digit)/, '')) : null;
    return (
        <button
            type="button"
            onClick={onClick}
            data-app-bar
            aria-label="Pause"
            aria-hidden={!visible}
            tabIndex={visible ? 0 : -1}
            {...tilt}
            className="fixed left-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[55] h-11 pl-3.5 pr-3 flex items-center gap-3 bg-black/75 text-white transition-colors hover:bg-accent hover:text-on-accent"
            style={{
                opacity: visible ? 1 : 0,
                transform: visible ? 'none' : 'translateY(0.5rem)',
                transition: 'opacity 0.2s, transform 0.35s cubic-bezier(0.1, 0.9, 0.2, 1), background-color 0.15s, color 0.15s',
                pointerEvents: visible ? 'auto' : 'none',
            }}
        >
            <Pause className="w-4 h-4" fill="currentColor" strokeWidth={0} />
            <span className="text-[15px] font-semibold lowercase">pause</span>
            {hint && <kbd className="font-sans text-xs border border-current/40 px-1.5 py-0.5 opacity-80">{hint}</kbd>}
        </button>
    );
}

const subscribeFullscreen = (cb: () => void) => {
    document.addEventListener('fullscreenchange', cb);
    return () => document.removeEventListener('fullscreenchange', cb);
};

function useFullscreen() {
    return useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null, () => false);
}

type KeyboardLock = { lock?: (keys?: string[]) => Promise<void> };

function toggleFullscreen() {
    if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return;
    }
    // The whole page (like F11), so panels and the menu still show over the game.
    document.documentElement.requestFullscreen()
        // Where supported, a tap of Esc then reaches the page (opening this
        // menu) and holding it leaves full screen.
        .then(() => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(['Escape']))
        .catch(() => {});
}

function useSoundOn() {
    return useSyncExternalStore(subscribeVolume, () => !isMuted() && getVolume() > 0, () => true);
}

function toggleSound(on: boolean) {
    if (on) { setMuted(true); return; }
    setMuted(false);
    if (getVolume() === 0) setVolume(0.5);
}
