'use client';

import { Check } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { tilt } from '@/lib/tilt';

/** Two-column grid wrapping a set of {@link OptionButton}s (system picker, shaders, core options). */
export const OPTION_GRID_CLASS = 'grid grid-cols-2 gap-1';

/** Per-item entrance delay for a staggered list, capped so long lists don't drag. */
export const stagger = (idx: number, step = 0.03) => `${Math.min(idx, 14) * step}s`;

interface SectionHeaderProps {
    title: string;
    /** Trailing detail in the subtle colour (a count, say). */
    detail?: string;
}

/** Group header in the Start screen's style: light, large, no rules. */
export function SectionHeader({ title, detail }: SectionHeaderProps) {
    return (
        <h4 className="flex items-baseline gap-3 mb-3 min-w-0">
            <span className="text-xl font-light leading-tight min-w-0 break-words">{title}</span>
            {detail && <span className="text-sm text-subtle shrink-0">{detail}</span>}
        </h4>
    );
}

interface OptionButtonProps {
    label: string;
    active: boolean;
    idx?: number;
    onClick: () => void;
    /** Focus starts here when its panel opens (the current choice). */
    autoFocus?: boolean;
}

/** A selectable cell: the chosen one fills with the accent and gets a check. */
export function OptionButton({ label, active, idx, onClick, autoFocus }: OptionButtonProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            data-autofocus={autoFocus || undefined}
            {...tilt}
            className={`min-h-12 px-4 py-2 text-left flex items-center justify-between gap-2 transition-colors duration-150 ${active ? 'bg-accent text-on-accent' : 'pad-hover bg-surface hover:bg-hover pad-focus:bg-hover'} ${idx !== undefined ? 'metro-enter' : ''}`}
            style={idx !== undefined ? { animationDelay: stagger(idx) } : undefined}
        >
            <span className="text-[15px] leading-snug min-w-0 break-words flex-1">{label}</span>
            {active && <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />}
        </button>
    );
}

interface NavCardProps {
    title: string;
    subtitle: string;
    idx: number;
    /** Optional glyph shown on a small accent tile. */
    leadingIcon?: LucideIcon;
    /** Glyph at the trailing edge (a chevron, an external link). */
    trailingIcon?: LucideIcon;
    /** Render as a button. Mutually exclusive with `href`. */
    onClick?: () => void;
    /** Render as an external link. `null` renders a disabled link. */
    href?: string | null;
    /** A destructive action: the title turns red. */
    danger?: boolean;
    /** Lets controller focus find this item again after its list remounts. */
    padId?: string;
}

/** A Windows Phone list item: big title, subtle line under it, optional small tile. */
export function NavCard({ title, subtitle, idx, leadingIcon: Leading, trailingIcon: Trailing, onClick, href, danger, padId }: NavCardProps) {
    // A controller lights the title as hover does. A destructive item has no hover, so it takes Tab's ring.
    const className = `${danger ? '' : 'pad-hover '}group w-full flex items-center gap-4 py-3 pr-2 text-left metro-enter`;
    const style = { animationDelay: stagger(idx, 0.05) };

    const content = (
        <>
            {Leading && (
                <span className="w-14 h-14 shrink-0 bg-accent text-on-accent flex items-center justify-center">
                    <Leading className="w-6 h-6" strokeWidth={1.75} />
                </span>
            )}
            <span className="flex-1 min-w-0">
                <span className={`block text-2xl font-light leading-tight lowercase transition-colors ${danger ? 'text-danger' : 'group-hover:text-accent group-pad-focus:text-accent'}`}>{title}</span>
                <span className="block text-sm text-subtle mt-0.5 break-words">{subtitle}</span>
            </span>
            {Trailing && <Trailing className="w-5 h-5 shrink-0 text-subtle" strokeWidth={1.75} />}
        </>
    );

    if (onClick) {
        return (
            <button type="button" onClick={onClick} data-pad-id={padId} {...tilt} className={className} style={style}>
                {content}
            </button>
        );
    }

    const enabled = href != null;
    return (
        <a
            href={href ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            data-pad-id={padId}
            aria-disabled={!enabled}
            onClick={enabled ? undefined : (e) => e.preventDefault()}
            {...(enabled ? tilt : {})}
            className={className}
            style={{ ...style, opacity: enabled ? 1 : 0.45, cursor: enabled ? undefined : 'not-allowed' }}
        >
            {content}
        </a>
    );
}

interface EmptyStateProps {
    icon: LucideIcon;
    title: string;
    text: string;
    className?: string;
}

/** Nothing to list: a quiet glyph, a light headline and a line of help. */
export function EmptyState({ icon: Icon, title, text, className = '' }: EmptyStateProps) {
    return (
        <div className={`flex flex-col items-start justify-center metro-enter ${className}`}>
            <Icon className="w-10 h-10 mb-4 text-subtle" strokeWidth={1.25} />
            <h3 className="text-3xl font-light lowercase mb-2">{title}</h3>
            <p className="text-subtle max-w-sm">{text}</p>
        </div>
    );
}

/** Metro's indeterminate progress: five dots flying across. */
export function FlyingDots({ className = '' }: { className?: string }) {
    return (
        <div className={`metro-dots ${className}`} role="progressbar" aria-label="Loading">
            <i /><i /><i /><i /><i />
        </div>
    );
}

/** A thin, flat determinate bar. */
export function ProgressBar({ value, className = '' }: { value: number; className?: string }) {
    return (
        <div className={`h-1 bg-fg/15 ${className}`}>
            <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
        </div>
    );
}
