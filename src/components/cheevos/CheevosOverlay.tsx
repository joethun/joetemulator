'use client';

import { memo, useEffect, useState } from 'react';
import { Crown, Info, Medal, Trophy, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RAAchievement } from '@/lib/cheevos/types';
import { dismissCheevosToast, useCheevos, type CheevosToast, type ToastKind } from '@/lib/cheevos/store';
import { Badge } from '@/components/cheevos/Badge';
import { Chip } from '@/components/cheevos/AchievementsView';

const VISIBLE_MS: Record<ToastKind, number> = {
    achievement: 5000, mastery: 6000, leaderboard: 3500, info: 4000, error: 5000,
};
const FADE_MS = 300;

const KIND_ICON: Record<ToastKind, LucideIcon> = {
    achievement: Trophy, mastery: Crown, leaderboard: Medal, info: Info, error: TriangleAlert,
};

/**
 * In-game RetroAchievements UI. Toasts are Metro toasts: solid accent
 * rectangles that slide in from the right edge, top-right, clear of the
 * save/load tile top-left. The progress indicator is a compact one below
 * them; challenge/tracker indicators are small square tiles, bottom-right.
 */
export const CheevosOverlay = memo(({ onOpenAchievement }: {
    /** Opens the Achievements tab scrolled to (and highlighting) this achievement. */
    onOpenAchievement?: (id: number) => void;
}) => {
    const { toasts, challenges, progress, trackers } = useCheevos();

    return (
        <>
            <div className="fixed top-4 right-4 z-[58] flex flex-col items-end gap-2 pointer-events-none w-[min(24rem,calc(100vw-2rem))]">
                {toasts.map(t => <Toast key={t.id} toast={t} onOpenAchievement={onOpenAchievement} />)}
                <ProgressToast progress={progress} onOpenAchievement={onOpenAchievement} />
            </div>

            <div className="fixed bottom-4 right-4 z-[54] flex flex-col items-end gap-2 pointer-events-none">
                {trackers.map(t => (
                    <Tile key={t.id}>
                        <span className="px-3 text-sm tabular-nums">{t.display}</span>
                    </Tile>
                ))}
                {challenges.length > 0 && (
                    <div className="flex gap-2">
                        {challenges.map(c => (
                            <Tile
                                key={c.id}
                                label={c.title}
                                onClick={onOpenAchievement ? () => onOpenAchievement(c.id) : undefined}
                            >
                                <Badge url={c.badgeUrl} size={40} />
                            </Tile>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
});
CheevosOverlay.displayName = 'CheevosOverlay';

/** Matches EmulatorNotification's save/load tile. */
function Tile({ children, label, onClick }: {
    children: React.ReactNode;
    /** Accessible name / tooltip when clickable. */
    label?: string;
    onClick?: () => void;
}) {
    // The overlay ignores the pointer; clickable tiles opt back in.
    const Root = onClick ? 'button' : 'div';
    return (
        <Root
            type={onClick ? 'button' : undefined}
            onClick={onClick}
            title={onClick ? label : undefined}
            aria-label={onClick ? label : undefined}
            className={`h-10 min-w-10 flex items-center overflow-hidden bg-surface text-fg ${onClick ? 'pointer-events-auto' : ''}`}
            style={{ animation: 'toast-in 0.4s var(--ease-metro) both' }}
        >
            {children}
        </Root>
    );
}

// Memoized: tracker updates (up to once a frame) re-render the overlay.
const Toast = memo(function Toast({ toast, onOpenAchievement }: {
    toast: CheevosToast;
    onOpenAchievement?: (id: number) => void;
}) {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        // Double rAF so the opacity:0 frame commits before the fade-in starts.
        let raf2 = 0;
        const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => setVisible(true)); });
        const hide = setTimeout(() => setVisible(false), VISIBLE_MS[toast.kind]);
        const remove = setTimeout(() => dismissCheevosToast(toast.id), VISIBLE_MS[toast.kind] + FADE_MS);
        return () => {
            cancelAnimationFrame(raf1);
            cancelAnimationFrame(raf2);
            clearTimeout(hide);
            clearTimeout(remove);
        };
    }, [toast.id, toast.kind]);

    return (
        <ToastCard
            visible={visible}
            kind={toast.kind}
            title={toast.title}
            description={toast.description}
            badgeUrl={toast.badgeUrl}
            chip={toast.points ? `${toast.points} pts` : null}
            onClick={onOpenAchievement && toast.achievementId != null
                ? () => onOpenAchievement(toast.achievementId!) : undefined}
        />
    );
});

/** The achievement's progress ("3/10") as a toast; lingers through its fade-out
 *  after the session clears it. */
function ProgressToast({ progress, onOpenAchievement }: {
    progress: RAAchievement | null;
    onOpenAchievement?: (id: number) => void;
}) {
    const [shown, setShown] = useState(progress);
    const [entered, setEntered] = useState(false);
    if (progress && progress !== shown) setShown(progress);
    const active = progress !== null;

    useEffect(() => {
        if (active) {
            // Double rAF so the opacity:0 frame commits before the fade-in starts.
            let raf2 = 0;
            const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => setEntered(true)); });
            return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
        }
        const remove = setTimeout(() => { setEntered(false); setShown(null); }, FADE_MS);
        return () => clearTimeout(remove);
    }, [active]);

    if (!shown) return null;
    return (
        <div className="w-[min(18rem,calc(100vw-2rem))]">
            <ToastCard
                compact
                visible={active && entered}
                kind="achievement"
                title={shown.title}
                description={shown.description}
                badgeUrl={shown.badgeUrl}
                chip={shown.measuredProgress}
                onClick={onOpenAchievement ? () => onOpenAchievement(shown.id) : undefined}
            />
        </div>
    );
}

function ToastCard({ compact = false, visible, kind, title, description, badgeUrl, chip, onClick }: {
    /** Smaller card for the progress indicator. */
    compact?: boolean;
    visible: boolean;
    kind: ToastKind;
    title: string;
    description?: string;
    badgeUrl?: string | null;
    chip?: React.ReactNode;
    onClick?: () => void;
}) {
    const Icon = KIND_ICON[kind];
    const isError = kind === 'error';

    // The overlay ignores the pointer; clickable cards opt back in while shown.
    const Root = onClick ? 'button' : 'div';
    return (
        <Root
            role={onClick ? undefined : 'status'}
            aria-live="polite"
            type={onClick ? 'button' : undefined}
            onClick={onClick}
            className={`w-full flex items-center text-left ${isError ? 'bg-danger text-white' : compact ? 'bg-surface text-fg' : 'bg-accent text-on-accent'} ${compact ? 'p-2 gap-3' : 'p-3 gap-4'} ${onClick && visible ? 'pointer-events-auto' : ''}`}
            style={{
                transform: visible ? 'none' : 'translateX(calc(100% + 1rem))',
                opacity: visible ? 1 : 0,
                transition: 'transform 0.45s cubic-bezier(0.1, 0.9, 0.2, 1), opacity 0.3s',
            }}
        >
            {badgeUrl ? (
                <Badge url={badgeUrl} size={compact ? 36 : 56} />
            ) : (
                <div className={`${compact ? 'w-9 h-9' : 'w-14 h-14'} flex items-center justify-center shrink-0 bg-black/15`}>
                    <Icon className="w-6 h-6" strokeWidth={1.5} />
                </div>
            )}
            <div className="flex-1 min-w-0">
                {!compact && <p className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">{KIND_LABEL[kind]}</p>}
                <h3 className={`leading-tight break-words ${compact ? 'text-sm' : 'text-lg'}`}>
                    {title}
                </h3>
                {description && !compact && (
                    <p className="text-sm leading-snug opacity-85">{description}</p>
                )}
            </div>
            {chip ? <Chip>{chip}</Chip> : null}
        </Root>
    );
}

const KIND_LABEL: Record<ToastKind, string> = {
    achievement: 'Achievement unlocked', mastery: 'Mastered', leaderboard: 'Leaderboard', info: 'RetroAchievements', error: 'RetroAchievements',
};
