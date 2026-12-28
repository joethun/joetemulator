'use client';

import { GameBox } from '@/components/game/GameBox';
import { usePadNav } from '@/components/gamepad/GamepadLayer';
import { PadGlyph } from '@/components/gamepad/PadGlyph';
import { FlyingDots } from '@/components/ui/progress';
import { useBoxAspect } from '@/lib/boxes/kinds';
import type { Cover } from '@/lib/library/custom-art';
import type { Game } from '@/types';

interface SplashScreenProps {
    /** The game's library entry and its cover. */
    game?: Game;
    cover: Cover;
    title: string;
    systemName?: string;
    /** What it's doing: "starting fceumm…" */
    progress: string;
    /** The key that opens the menu, where there's a keyboard to press it on. */
    menuKey: string | null;
}

/** While a game loads: a Windows 8 splash screen, with the accent edge to edge and the game in the middle. */
export function SplashScreen({ game, cover, title, systemName, progress, menuKey }: SplashScreenProps) {
    const aspect = useBoxAspect(game?.genre ?? '');
    return (
        <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-8 px-6 pointer-events-none bg-accent text-on-accent"
            style={{ animation: 'fadeIn 0.2s ease-out both' }}
        >
            {game && cover.src && (
                <div className="relative metro-rise" style={{ aspectRatio: aspect, width: `min(220px, 45vw, calc(40vh * ${aspect}))` }}>
                    <GameBox game={game} cover={cover} sizes="320px" className="absolute inset-0" />
                </div>
            )}
            <div className="text-center max-w-[80vw] metro-rise" style={{ animationDelay: '0.05s' }}>
                {systemName && <p className="text-xs font-semibold uppercase tracking-[0.1em] opacity-80">{systemName}</p>}
                <p className="text-3xl sm:text-4xl font-light leading-tight mt-1">{title}</p>
                <p className="text-sm opacity-80 mt-3 lowercase">{progress}</p>
            </div>
            <FlyingDots className="on-accent w-[min(28rem,80vw)]" />
            <MenuHint menuKey={menuKey} />
        </div>
    );
}

/** How to bring up the menu, while there's time to read it. */
function MenuHint({ menuKey }: { menuKey: string | null }) {
    const pad = usePadNav();
    if (!pad.connected && !menuKey) return null;
    return (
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
    );
}
