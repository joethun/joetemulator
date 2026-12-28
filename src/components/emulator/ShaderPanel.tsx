'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { choiceClass, stagger } from '@/components/ui/lists';
import {
    getStoredShader, SHADER_DISABLED, SHADER_OPTIONS,
    type ShaderCategory,
} from '@/lib/ra/video/shaders';

interface ShaderPanelProps {
    libretroCore: string | null;
    onShaderChange: (name: string) => void;
}

const GROUPS: { key: ShaderCategory; title: string }[] = [
    { key: 'crt',     title: 'CRT' },
    { key: 'scaling', title: 'Scaling' },
    { key: 'effects', title: 'Effects' },
];

/** A faint pattern on each tile hinting at what its kind of filter does. */
const PATTERN: Record<ShaderCategory, React.CSSProperties> = {
    crt: { backgroundImage: 'repeating-linear-gradient(0deg, currentColor 0 1px, transparent 1px 4px)' },
    scaling: {
        backgroundImage: 'linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)',
        backgroundSize: '8px 8px',
    },
    effects: { backgroundImage: 'radial-gradient(currentColor 1px, transparent 1.5px)', backgroundSize: '6px 6px' },
};

const GRID = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2';

/** The groups with their tiles, numbered in reading order for the entrance stagger ("no filter" is 0). */
const TILES = GROUPS.map(({ key }) => SHADER_OPTIONS.filter(o => o.category === key));
const SECTIONS = GROUPS.map((group, i) => ({
    ...group, tiles: TILES[i], start: 1 + TILES.slice(0, i).flat().length,
}));

/** Shaders as tiles, grouped by kind. Picking one applies it straight away. */
export function ShaderPanel({ libretroCore, onShaderChange }: ShaderPanelProps) {
    const [selected, setSelected] = useState<string>(
        () => libretroCore ? getStoredShader(libretroCore) : SHADER_DISABLED,
    );

    const handleSelect = (key: string) => {
        if (key === selected) return;
        setSelected(key);
        onShaderChange(key);
    };

    return (
        <div className="start-tile-sm flex flex-col gap-8 min-w-0">
            <div className={GRID}>
                <ShaderTile label="no filter" active={selected === SHADER_DISABLED} idx={0} onClick={() => handleSelect(SHADER_DISABLED)} />
            </div>
            {SECTIONS.map(({ key, title, tiles, start }) => (
                <section key={key}>
                    <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-subtle mb-3">{title}</h4>
                    <div className={GRID}>
                        {tiles.map((opt, i) => (
                            <ShaderTile
                                key={opt.key}
                                label={opt.label}
                                pattern={PATTERN[key]}
                                active={selected === opt.key}
                                idx={start + i}
                                onClick={() => handleSelect(opt.key)}
                            />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

function ShaderTile({ label, pattern, active, idx, onClick }: {
    label: string; pattern?: React.CSSProperties; active: boolean; idx: number; onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`relative h-24 p-3 flex flex-col justify-end text-left overflow-hidden metro-enter ${choiceClass(active)}`}
            style={{ animationDelay: stagger(Math.min(idx, 16), 0.02) }}
        >
            {pattern && <span aria-hidden className="absolute inset-0 opacity-10" style={pattern} />}
            {active && <Check className="absolute top-2.5 right-2.5 w-5 h-5" strokeWidth={2.5} />}
            <span className="relative text-[15px] leading-tight break-words">{label}</span>
        </button>
    );
}
