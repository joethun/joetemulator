'use client';

import { useState } from 'react';
import { duration, lastDays, usePlayTime } from '@/lib/library/play-time';

const DAYS = 7;

/** How long was played over the last week, and a bar for each day of it. */
export function WeekTile({ idx, className }: { idx: number; className: string }) {
    const [today] = useState(() => new Date());
    const week = lastDays(DAYS, usePlayTime(), today);
    const total = week.reduce((sum, d) => sum + d.time, 0);
    const longest = Math.max(...week.map(d => d.time));
    const name = (d: Date, style: 'long' | 'narrow') => d.toLocaleDateString(undefined, { weekday: style });

    return (
        <section aria-label={`Last ${DAYS} days: ${duration(total)} played`} className={`@container bg-accent text-on-accent p-3 flex flex-col metro-enter ${className}`} style={{ animationDelay: `${idx * 0.04}s` }}>
            <p className="text-[1.65rem] @min-[11rem]:text-4xl font-light leading-none whitespace-nowrap">{duration(total)}</p>
            <ol className="flex-1 min-h-0 flex items-stretch gap-1 mt-2.5 mb-2">
                {week.map(({ date, time }, i) => (
                    <li key={i} title={`${name(date, 'long')}: ${duration(time)}`} className="flex-1 flex flex-col justify-end gap-1">
                        <span className="sr-only">{name(date, 'long')}: {duration(time)}</span>
                        <span aria-hidden className="flex-1 min-h-0 flex items-end">
                            {/* Today's is solid. A day off is only a line to stand on. */}
                            <span className={`w-full bg-current ${i === DAYS - 1 ? '' : 'opacity-55'}`} style={{ height: time ? `max(3px, ${(time / longest) * 100}%)` : '1px' }} />
                        </span>
                        <span aria-hidden className="text-[10px] leading-none text-center">{name(date, 'narrow')}</span>
                    </li>
                ))}
            </ol>
            <p className="text-[11px] @min-[11rem]:text-xs leading-snug lowercase">last {DAYS} days</p>
        </section>
    );
}
