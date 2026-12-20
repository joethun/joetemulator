'use client';

import { memo, useCallback, useState } from 'react';
import {
    getShaderOptions, getStoredShader, SHADER_DISABLED,
    type ShaderCategory,
} from '@/lib/ra/shaders';
import { Check } from 'lucide-react';
import { stagger } from '@/components/emulator/shared';
import { groupBy } from '@/lib/utils';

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

const SHADER_GROUPING = (() => {
    const opts = getShaderOptions();
    return {
        off: opts.find(o => o.category === null),
        byGroup: groupBy(opts.filter(o => o.category !== null), o => o.category!),
    };
})();

/** Shaders as tiles, grouped by kind. Picking one applies it straight away.
 *  Keyed by core where it's used, so switching cores re-reads the stored pick. */
export const ShaderPanel = memo(({ libretroCore, onShaderChange }: ShaderPanelProps) => {
    const [selected, setSelected] = useState<string>(
        () => libretroCore ? getStoredShader(libretroCore) : SHADER_DISABLED,
    );

    const handleSelect = useCallback((key: string) => {
        if (key === selected) return;
        setSelected(key);
        onShaderChange(key);
    }, [onShaderChange, selected]);

    const { off, byGroup } = SHADER_GROUPING;
    let n = 0;

    return (
        <div className="flex flex-col gap-8 min-w-0">
            {off && (
                <div className={GRID}>
                    <ShaderTile label="no filter" active={selected === off.key} idx={n++} onClick={() => handleSelect(off.key)} />
                </div>
            )}
            {GROUPS.map(({ key, title }) => {
                const items = byGroup.get(key);
                if (!items?.length) return null;
                return (
                    <section key={key}>
                        <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-subtle mb-3">{title}</h4>
                        <div className={GRID}>
                            {items.map(opt => (
                                <ShaderTile
                                    key={opt.key}
                                    label={opt.label}
                                    pattern={PATTERN[key]}
                                    active={selected === opt.key}
                                    idx={n++}
                                    onClick={() => handleSelect(opt.key)}
                                />
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
});

ShaderPanel.displayName = 'ShaderPanel';

function ShaderTile({ label, pattern, active, idx, onClick }: {
    label: string; pattern?: React.CSSProperties; active: boolean; idx: number; onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`relative h-24 p-3 flex flex-col justify-end text-left overflow-hidden transition-colors metro-enter ${active ? 'bg-accent text-on-accent' : 'pad-hover bg-surface hover:bg-hover pad-focus:bg-hover'}`}
            style={{ animationDelay: stagger(Math.min(idx, 16), 0.02) }}
        >
            {pattern && <span aria-hidden className="absolute inset-0 opacity-10" style={pattern} />}
            {active && <Check className="absolute top-2.5 right-2.5 w-5 h-5" strokeWidth={2.5} />}
            <span className="relative text-[15px] leading-tight break-words">{label}</span>
        </button>
    );
}
