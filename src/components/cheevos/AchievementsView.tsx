'use client';

import { useEffect, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import { RA_BUCKET, type AchievementsSummary, type RAAchievement, type RAAchievementBucket } from '@/lib/cheevos/types';
import { Badge } from '@/components/cheevos/Badge';
import { EmptyState, FlyingDots, ProgressBar, SectionHeader, stagger } from '@/components/emulator/shared';

/**
 * Game summary plus the Unlocked / Locked / Unsupported sections.
 * Shared by the in-game Achievements panel and a game's page in the library.
 */
export function AchievementsView({ summary, buckets, focusId, hardcore, action }: {
    summary: AchievementsSummary;
    buckets: RAAchievementBucket[];
    /** Show hardcore rarity rather than softcore. */
    hardcore: boolean;
    /** Scrolled into view and outlined. */
    focusId?: number | null;
    /** A button to the right of the progress (under it on phones). */
    action?: React.ReactNode;
}) {
    const { title, badgeUrl, unlocked, total, pointsUnlocked, pointsTotal } = summary;
    const pct = total ? Math.round((unlocked / total) * 100) : 0;

    return (
        <div className="flex flex-col gap-8 min-w-0 pt-1">
            <div className="flex flex-wrap items-center gap-4 metro-enter">
                <Badge url={badgeUrl} size={64} />
                <div className="flex-1 min-w-48">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-subtle break-words">{title}</p>
                    <p className="text-4xl font-light leading-tight">
                        {pct}<span className="text-xl">%</span>
                    </p>
                    <p className="text-sm text-subtle">
                        {unlocked} of {total} unlocked · {pointsUnlocked} of {pointsTotal} points
                    </p>
                </div>
                {action}
            </div>
            <ProgressBar value={pct} className="-mt-4" />

            {buckets.map(bucket => bucket.achievements.length > 0 && (
                <div key={`${bucket.bucketType}-${bucket.subsetId}-${bucket.label}`}>
                    <SectionHeader title={bucket.label} detail={String(bucket.achievements.length)} />
                    <div className="flex flex-col">
                        {bucket.achievements.map((a, idx) => (
                            <AchievementRow
                                key={a.id}
                                achievement={a}
                                bucketType={bucket.bucketType}
                                idx={idx}
                                focused={a.id === focusId}
                                hardcore={hardcore}
                            />
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

export type AchievementsEmptyKind = 'logged-out' | 'loading' | 'unsupported' | 'unknown-game' | 'no-achievements' | 'error';

const EMPTY_TITLE: Record<AchievementsEmptyKind, string> = {
    'logged-out': 'not logged in',
    loading: 'loading',
    unsupported: 'unavailable',
    'unknown-game': 'game not recognised',
    'no-achievements': 'no achievements yet',
    error: "couldn't load",
};

export function AchievementsEmptyState({ kind, text }: { kind: AchievementsEmptyKind; text: string }) {
    if (kind === 'loading')
        return (
            <div className="metro-enter">
                <p className="text-3xl font-light lowercase mb-2">loading</p>
                <p className="text-subtle mb-6">{text}</p>
                <FlyingDots className="max-w-sm" />
            </div>
        );
    return <EmptyState icon={Trophy} title={EMPTY_TITLE[kind]} text={text} className="start-tile-sm" />;
}

/** Plain trailing text in a row: points, progress. */
export function Chip({ children }: { children: React.ReactNode }) {
    return <span className="text-sm tabular-nums shrink-0 whitespace-nowrap">{children}</span>;
}

const formatRarity = (pct: number): string =>
    `${pct.toLocaleString(undefined, { maximumFractionDigits: 1 })}% unlock rate`;

const formatUnlockTime = (unixSeconds: number): string =>
    `Unlocked ${new Date(unixSeconds * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}`;

/** How long a focused row keeps its highlight before fading it out. */
const FOCUS_HOLD_MS = 2000;

function AchievementRow({ achievement: a, bucketType, idx, focused, hardcore }: {
    achievement: RAAchievement; bucketType: number; idx: number; focused: boolean; hardcore: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [highlighted, setHighlighted] = useState(focused);
    useEffect(() => {
        if (!focused) return;
        ref.current?.scrollIntoView({ block: 'center' });
        const fade = setTimeout(() => setHighlighted(false), FOCUS_HOLD_MS);
        return () => clearTimeout(fade);
    }, [focused]);

    const isUnlocked = a.unlocked !== 0 || bucketType === RA_BUCKET.UNLOCKED;
    const unsupported = bucketType === RA_BUCKET.UNSUPPORTED;
    const progress = !isUnlocked && a.measuredPercent > 0 ? a.measuredProgress : null;
    const rarity = hardcore ? a.rarityHardcore : a.rarity;
    const meta = unsupported ? [] : [
        rarity != null ? formatRarity(rarity) : null,
        isUnlocked && a.unlockTime > 0 ? formatUnlockTime(a.unlockTime) : null,
    ].filter(Boolean);

    return (
        <div
            ref={ref}
            // Nothing to press, but a controller steps through the list row by row.
            data-pad-stop
            className={`py-3 px-2 -mx-2 flex items-center gap-4 pad-hover metro-enter ${highlighted ? 'bg-accent text-on-accent' : 'pad-focus:bg-surface'} ${focused ? 'transition-colors duration-500' : ''}`}
            style={{ opacity: unsupported ? 0.5 : 1, animationDelay: stagger(idx) }}
        >
            {/* RA serves a greyscale "_lock" variant for locked achievements. */}
            <Badge url={isUnlocked ? a.badgeUrl : (a.badgeLockedUrl ?? a.badgeUrl)} size={56} />
            <div className="flex-1 min-w-0">
                <div className="text-[17px] leading-snug">{a.title}</div>
                <p className={`text-sm leading-snug ${highlighted ? 'opacity-85' : 'text-subtle'}`}>
                    {unsupported ? 'Not supported by this core.' : a.description}
                </p>
                {meta.length > 0 && (
                    <p className={`text-xs mt-1 ${highlighted ? 'opacity-85' : 'text-subtle'}`}>{meta.join(' · ')}</p>
                )}
            </div>
            <div className="flex flex-col items-end gap-0.5 shrink-0">
                <Chip>{a.points} pts</Chip>
                {progress && <span className={`text-xs tabular-nums ${highlighted ? '' : 'text-subtle'}`}>{progress}</span>}
            </div>
        </div>
    );
}
