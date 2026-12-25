'use client';

import { memo } from 'react';
import { Crown, Info, Medal, Trophy, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RAAchievement } from '@/lib/cheevos/types';
import { dismissCheevosToast, useCheevos, type CheevosToast, type ToastKind } from '@/lib/cheevos/store';
import { usePresence } from '@/hooks/usePresence';
import { Badge } from '@/components/cheevos/Badge';
import { Chip } from '@/components/cheevos/AchievementsView';

const VISIBLE_MS: Record<ToastKind, number> = {
    achievement: 5000, mastery: 6000, leaderboard: 3500, info: 4000, error: 5000,
};
const TOAST_IN = 'toast-in 0.45s var(--ease-metro) both';
const TOAST_OUT_MS = 300;
/** The way out, after `delayMs`. */
const toastOut = (delayMs = 0) => `toast-out ${TOAST_OUT_MS}ms var(--ease-metro) ${delayMs}ms forwards`;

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
    onOpenAchievement: (id: number) => void;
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
                                onClick={() => onOpenAchievement(c.id)}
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
    onOpenAchievement: (id: number) => void;
}) {
    return (
        <ToastCard
            animation={`${TOAST_IN}, ${toastOut(VISIBLE_MS[toast.kind])}`}
            onAnimationEnd={e => { if (e.animationName === 'toast-out') dismissCheevosToast(toast.id); }}
            kind={toast.kind}
            label={toast.label}
            title={toast.title}
            description={toast.description}
            badgeUrl={toast.badgeUrl}
            chip={toast.points ? `${toast.points} pts` : null}
            onClick={toast.achievementId != null ? () => onOpenAchievement(toast.achievementId!) : undefined}
        />
    );
});

/** The achievement's progress ("3/10") as a toast. */
function ProgressToast({ progress, onOpenAchievement }: {
    progress: RAAchievement | null;
    onOpenAchievement: (id: number) => void;
}) {
    const { shown, isClosing } = usePresence(progress, TOAST_OUT_MS);
    if (!shown) return null;
    return (
        <div className="w-[min(18rem,calc(100vw-2rem))]">
            <ToastCard
                compact
                animation={isClosing ? toastOut() : TOAST_IN}
                kind="achievement"
                title={shown.title}
                description={shown.description}
                badgeUrl={shown.badgeUrl}
                chip={shown.measuredProgress}
                onClick={() => onOpenAchievement(shown.id)}
            />
        </div>
    );
}

function ToastCard({ compact = false, animation, onAnimationEnd, kind, label, title, description, badgeUrl, chip, onClick }: {
    /** Smaller card for the progress indicator. */
    compact?: boolean;
    animation: string;
    onAnimationEnd?: (e: React.AnimationEvent) => void;
    kind: ToastKind;
    label?: string;
    title: string;
    description?: string;
    badgeUrl?: string | null;
    chip?: React.ReactNode;
    onClick?: () => void;
}) {
    const Icon = KIND_ICON[kind];
    const isError = kind === 'error';

    // The overlay ignores the pointer; clickable cards opt back in.
    const Root = onClick ? 'button' : 'div';
    return (
        <Root
            role={onClick ? undefined : 'status'}
            aria-live="polite"
            type={onClick ? 'button' : undefined}
            onClick={onClick}
            className={`w-full flex items-center text-left ${isError ? 'bg-danger text-white' : compact ? 'bg-surface text-fg' : 'bg-accent text-on-accent'} ${compact ? 'p-2 gap-3' : 'p-3 gap-4'} ${onClick ? 'pointer-events-auto' : ''}`}
            style={{ animation }}
            onAnimationEnd={onAnimationEnd}
        >
            {badgeUrl ? (
                <Badge url={badgeUrl} size={compact ? 36 : 56} />
            ) : (
                <div className={`${compact ? 'w-9 h-9' : 'w-14 h-14'} flex items-center justify-center shrink-0 bg-black/15`}>
                    <Icon className="w-6 h-6" strokeWidth={1.5} />
                </div>
            )}
            <div className="flex-1 min-w-0">
                {!compact && <p className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">{label ?? KIND_LABEL[kind]}</p>}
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
