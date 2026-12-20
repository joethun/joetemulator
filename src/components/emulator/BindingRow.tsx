'use client';

interface BindingChipProps {
    label: string;
    active: boolean;
    onClick: () => void;
    onContextMenu: (e: React.MouseEvent) => void;
    /** What right-click does, named for a controller's X (which does it too). */
    secondaryLabel?: string;
}

/** A binding: a ruled rectangle that fills with the accent while it waits for input. */
export function BindingChip({ label, active, onClick, onContextMenu, secondaryLabel = 'clear' }: BindingChipProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            onContextMenu={onContextMenu}
            data-pad-a="change"
            data-pad-x={secondaryLabel}
            className={`px-3 h-9 min-w-16 border-2 flex items-center justify-center transition-colors ${active ? 'bg-accent border-accent text-on-accent' : 'pad-hover border-line hover:border-fg pad-focus:border-fg'}`}
        >
            {label}
        </button>
    );
}
