'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { choiceClass, stagger } from '@/components/ui/lists';
import type { DiscInfo } from '@/lib/ra/runtime';

interface DiscsPanelProps {
    getDiscInfo: () => DiscInfo;
    onSetDisc: (index: number) => void;
}

/** The game's discs as big numbered tiles; the one in the drive is lit. */
export function DiscsPanel({ getDiscInfo, onSetDisc }: DiscsPanelProps) {
    const [info, setInfo] = useState(getDiscInfo);

    const handleSelect = (index: number) => {
        if (index === info.current) return;
        onSetDisc(index);
        // Show the requested disc as current — the core may apply the swap
        // asynchronously, so reading it back can lag.
        setInfo({ ...getDiscInfo(), current: index });
    };

    return (
        <div className="start-tile-sm grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
            {Array.from({ length: info.count }, (_, i) => {
                const active = i === info.current;
                return (
                    <button
                        key={i}
                        type="button"
                        onClick={() => handleSelect(i)}
                        aria-pressed={active}
                        aria-label={`Disc ${i + 1}${active ? ', in the drive' : ''}`}
                        className={`relative h-40 p-3 flex flex-col text-left metro-enter ${choiceClass(active)}`}
                        style={{ animationDelay: stagger(i) }}
                    >
                        {active && <span className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">in the drive</span>}
                        {active && <Check className="absolute top-3 right-3 w-5 h-5" strokeWidth={2.5} />}
                        <span className="mt-auto text-6xl font-light leading-none">{i + 1}</span>
                    </button>
                );
            })}
        </div>
    );
}
