'use client';

interface PivotProps<T extends string | number> {
    items: readonly { key: T; label: string }[];
    active: T;
    onSelect: (key: T) => void;
    /** 'hub' is the home screen's title row; 'title' is in the place of a page's title;
     *  'section' heads a page's main column; 'menu' is the in-game menu's;
     *  'panel' is the smaller one inside panels and sections. */
    size?: 'hub' | 'title' | 'section' | 'menu' | 'panel';
    ariaLabel?: string;
    className?: string;
}

/**
 * Windows Phone pivot headers: a row of lowercase words where the current one
 * is solid and the rest are dimmed. A row too wide for the screen wraps, so
 * no tab is hidden off the edge.
 */
export function Pivot<T extends string | number>({
    items, active, onSelect, size = 'panel', ariaLabel, className = '',
}: PivotProps<T>) {
    const text = {
        hub: 'text-[2.5rem] sm:text-6xl lg:text-7xl font-light tracking-tight leading-none',
        title: 'text-[1.75rem] md:text-5xl font-light tracking-tight leading-none',
        section: 'text-[2rem] md:text-5xl font-light tracking-tight leading-none',
        menu: 'text-[1.1875rem] sm:text-2xl md:text-4xl font-light tracking-tight leading-none',
        panel: 'text-2xl font-light leading-none',
    }[size];
    return (
        <div role="tablist" aria-label={ariaLabel} className={`flex flex-wrap items-end ${size === 'menu' ? 'gap-x-4' : 'gap-x-6'} sm:gap-x-8 gap-y-2 ${className}`}>
            {items.map(({ key, label }) => {
                const selected = key === active;
                return (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => onSelect(key)}
                        className={`${text} lowercase whitespace-nowrap pb-1 transition-opacity duration-200 shrink-0 ${selected ? 'opacity-100' : 'opacity-35 hover:opacity-60'}`}
                    >
                        {label}
                    </button>
                );
            })}
        </div>
    );
}
