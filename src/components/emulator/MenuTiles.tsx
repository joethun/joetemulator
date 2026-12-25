'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { LogOut, Maximize, Minimize, Play, Save, Upload, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { useSaveStates } from '@/hooks/useSaveStates';
import { getSlotKeys } from '@/lib/savestates';
import { getVolume, isMuted, setMuted, setVolume, subscribe as subscribeVolume } from '@/lib/ra/audio';
import { playedAgo } from '@/lib/recent';
import { tilt } from '@/lib/tilt';
import { Screenshot } from '@/components/Screenshot';

interface MenuTilesProps {
    gameName: string;
    system: string | null;
    statesEnabled: boolean;
    canLoadState: boolean;
    onResume: () => void;
    onSaveState: () => void;
    onLoadLatest: () => void;
    onExit: () => void;
}

/** What to do with the running game, as tiles: two big ones to go on from, and a row of small ones. */
export function MenuTiles({ gameName, system, statesEnabled, canLoadState, onResume, onSaveState, onLoadLatest, onExit }: MenuTilesProps) {
    const [exiting, setExiting] = useState(false);
    const isFullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null, () => false);
    const sound = useSyncExternalStore(subscribeVolume, () => !isMuted() && getVolume() > 0, () => true);
    const saves = useSaveStates(gameName);
    // The one loading goes by, which isn't always the newest: one can be imported that was made long ago.
    const latest = saves?.find(s => s.key === getSlotKeys(gameName).at(-1));

    return (
        // Room for the ring around the one with the focus, which would be cut off at the edges.
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 -m-1 px-1 pt-1 pb-6 md:pb-8">
            <div className="flex-[2] min-h-24 flex gap-2">
                <Tile big icon={Play} label="resume" onClick={onResume} main />
                {statesEnabled && canLoadState && (
                    <Tile
                        big
                        icon={Upload}
                        label="load last state"
                        detail={latest?.savedAt ? playedAgo(latest.savedAt.getTime()) : saves && !latest ? 'none yet' : undefined}
                        disabled={!!saves && !latest}
                        onClick={onLoadLatest}
                    >
                        {latest?.thumbnail && <Screenshot src={latest.thumbnail} system={system} />}
                    </Tile>
                )}
            </div>
            <div className="flex-1 min-h-20 flex gap-2">
                {statesEnabled && <Tile icon={Save} label="save state" onClick={onSaveState} />}
                <Tile icon={isFullscreen ? Minimize : Maximize} label="full screen" on={isFullscreen} onClick={toggleFullscreen} />
                <Tile icon={sound ? Volume2 : VolumeX} label="sound" on={sound} onClick={() => toggleSound(sound)} />
                <Tile
                    icon={LogOut}
                    label={exiting ? 'exiting…' : 'exit game'}
                    onClick={() => { if (!exiting) { setExiting(true); onExit(); } }}
                />
            </div>
        </div>
    );
}

interface TileProps {
    icon: LucideIcon;
    label: string;
    /** Under the label. */
    detail?: string;
    /** Makes it a switch, which is on or off. */
    on?: boolean;
    big?: boolean;
    /** Filled with the accent. Focus starts here, and a controller's Start presses it. */
    main?: boolean;
    disabled?: boolean;
    onClick: () => void;
    /** A picture that fills it, in place of the icon. */
    children?: ReactNode;
}

function Tile({ icon: Icon, label, detail, on, big, main, disabled, onClick, children }: TileProps) {
    const isSwitch = on !== undefined;
    const under = isSwitch ? (on ? 'on' : 'off') : detail;
    return (
        <button
            type="button"
            role={isSwitch ? 'switch' : undefined}
            aria-checked={on}
            disabled={disabled}
            onClick={onClick}
            data-autofocus={main || undefined}
            data-pad-start={main ? label : undefined}
            {...tilt}
            className={`@container pad-hover tile-frame relative flex-1 min-w-0 flex flex-col text-left lowercase overflow-hidden disabled:opacity-50 disabled:pointer-events-none transition-colors ${main ? 'bg-accent text-on-accent' : 'bg-surface hover:bg-hover pad-focus:bg-hover'}`}
        >
            {children}
            <span className="flex-1 min-h-0 flex items-center justify-center pt-3">
                {!children && <Icon className={big ? 'w-12 h-12 md:w-16 md:h-16' : 'w-6 h-6 md:w-8 md:h-8'} strokeWidth={big ? 1 : 1.25} />}
            </span>
            {big ? (
                <span className={`relative shrink-0 w-full px-3 md:px-4 pb-3 ${children ? 'pt-12 bg-gradient-to-t from-black/90 via-black/60 to-transparent' : ''}`}>
                    <span className="block text-lg md:text-2xl font-light leading-tight">{label}</span>
                    {under && <span className="block text-xs md:text-sm leading-snug opacity-90">{under}</span>}
                </span>
            ) : (
                // One line, or two where that doesn't fit, with or without a second, so the row lines up.
                <span className="shrink-0 w-full px-2 @min-[9rem]:px-3 pb-2 flex flex-col min-h-10 @min-[9rem]:min-h-0 @min-[9rem]:flex-row @min-[9rem]:items-baseline @min-[9rem]:justify-between">
                    <span className="text-xs tracking-tight @min-[9rem]:text-[15px] @min-[9rem]:tracking-normal leading-tight">{label}</span>
                    {under && <span className="text-[11px] @min-[9rem]:text-[13px] leading-snug opacity-80">{under}</span>}
                </span>
            )}
        </button>
    );
}

const subscribeFullscreen = (cb: () => void) => {
    document.addEventListener('fullscreenchange', cb);
    return () => document.removeEventListener('fullscreenchange', cb);
};

type KeyboardLock = { lock?: (keys?: string[]) => Promise<void> };

function toggleFullscreen() {
    if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return;
    }
    // The whole page (like F11), so panels and the menu still show over the game.
    document.documentElement.requestFullscreen()
        // Where supported, a tap of Esc then reaches the page (opening the
        // menu) and holding it leaves full screen.
        .then(() => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(['Escape']))
        .catch(() => {});
}

function toggleSound(on: boolean) {
    if (on) { setMuted(true); return; }
    setMuted(false);
    if (getVolume() === 0) setVolume(0.5);
}
