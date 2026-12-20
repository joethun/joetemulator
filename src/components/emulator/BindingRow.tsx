'use client';

interface BindingChipProps {
    label: string;
    active: boolean;
    onClick: () => void;
    onContextMenu: (e: React.MouseEvent) => void;
}

/** A binding: a ruled rectangle that fills with the accent while it waits for input. */
export function BindingChip({ label, active, onClick, onContextMenu }: BindingChipProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            onContextMenu={onContextMenu}
            className={`px-3 h-9 min-w-16 border-2 flex items-center justify-center transition-colors ${active ? 'bg-accent border-accent text-on-accent' : 'border-line hover:border-fg'}`}
        >
            {label}
        </button>
    );
}
