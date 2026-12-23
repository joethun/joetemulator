'use client';

import { memo, useState } from 'react';
import type { DiscInfo } from '@/lib/ra/runtime';
import { Check } from 'lucide-react';
import { stagger } from '@/components/emulator/shared';

interface DiscsPanelProps {
    getDiscInfo: () => DiscInfo;
    onSetDisc: (index: number) => void;
}

/** The game's discs as big numbered tiles; the one in the drive is lit. */
export const DiscsPanel = memo(({ getDiscInfo, onSetDisc }: DiscsPanelProps) => {
    const [info, setInfo] = useState(getDiscInfo);

    const handleSelect = (index: number) => {
        if (index === info.current) return;
        onSetDisc(index);
        // Show the requested disc as current — the core may apply the swap
        // asynchronously, so reading it back can lag.
        setInfo({ ...getDiscInfo(), current: index });
    };

    return (
        <div className="start-tile-sm grid grid-cols-2 sm:grid-cols-4 gap-2 max-w-[40rem]">
            {Array.from({ length: info.count }, (_, i) => {
                const active = i === info.current;
                return (
                    <button
                        key={i}
                        type="button"
                        onClick={() => handleSelect(i)}
                        aria-pressed={active}
                        aria-label={`Disc ${i + 1}${active ? ', in the drive' : ''}`}
                        className={`relative aspect-square p-3 flex flex-col justify-between text-left transition-colors metro-enter ${active ? 'bg-accent text-on-accent' : 'pad-hover bg-surface hover:bg-hover pad-focus:bg-hover'}`}
                        style={{ animationDelay: stagger(i) }}
                    >
                        <span className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">{active ? 'in the drive' : 'disc'}</span>
                        {active && <Check className="absolute top-3 right-3 w-5 h-5" strokeWidth={2.5} />}
                        <span className="text-6xl font-light leading-none">{i + 1}</span>
                    </button>
                );
            })}
        </div>
    );
});

DiscsPanel.displayName = 'DiscsPanel';
