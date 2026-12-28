'use client';

interface BindingChipProps {
    label: string;
    active: boolean;
    onClick: () => void;
    /** A right-click. */
    onSecondary: () => void;
    /** What that does, named for a controller's X (which does it too). */
    secondaryLabel?: string;
    /** All it can say, to be as wide as the longest: then changing it moves nothing. */
    labels?: readonly string[];
}

/** A binding: a ruled rectangle that fills with the accent while it waits for input. A label it has no room for is cut short. */
export function BindingChip({ label, active, onClick, onSecondary, secondaryLabel = 'clear', labels = [] }: BindingChipProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            onContextMenu={e => { e.preventDefault(); onSecondary(); }}
            data-pad-a="change"
            data-pad-x={secondaryLabel}
            className={`px-3 h-9 min-w-16 border-2 flex items-center justify-center transition-colors ${active ? 'bg-accent border-accent text-on-accent' : 'pad-hover border-line hover:border-fg pad-focus:border-fg'}`}
        >
            <span className="grid grid-cols-[minmax(0,auto)] min-w-0 *:col-start-1 *:row-start-1 *:truncate">
                {labels.map((l, i) => <span key={i} aria-hidden className="invisible">{l}</span>)}
                <span>{label}</span>
            </span>
        </button>
    );
}
