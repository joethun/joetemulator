'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import { tilt } from '@/lib/tilt';

type Variant = 'default' | 'primary' | 'danger';

/** Each look. pad-focus:… repeats the hover, so a controller shows what the mouse would. */
const VARIANT: Record<Variant, string> = {
    default: 'border-fg/80 text-fg enabled:hover:bg-fg/10 enabled:active:bg-accent enabled:active:border-accent enabled:active:text-on-accent pad-focus:bg-fg/10',
    primary: 'bg-accent border-transparent text-on-accent enabled:hover:bg-accent-bright enabled:active:bg-accent-dim pad-focus:bg-accent-bright',
    danger: 'border-danger text-danger enabled:hover:bg-danger enabled:hover:text-white pad-focus:bg-danger pad-focus:text-white',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    children: ReactNode;
}

/** Metro push button: a flat rectangle with a 2px rule; primary fills with the accent. */
export function Button({ variant = 'default', className = '', type = 'button', children, ...rest }: ButtonProps) {
    return (
        <button
            type={type}
            {...tilt}
            {...rest}
            className={`pad-hover h-10 min-w-24 px-5 inline-flex items-center justify-center gap-2 border-2 text-[15px] font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color] duration-150 disabled:opacity-40 disabled:cursor-not-allowed ${VARIANT[variant]} ${className}`}
        >
            {children}
        </button>
    );
}

interface CircleButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
    icon: LucideIcon;
    label: string;
    /** Has to give it a size. */
    className: string;
}

/** A circled glyph on its own. */
export function CircleButton({ icon: Icon, label, className, ...rest }: CircleButtonProps) {
    return (
        <button
            type="button"
            aria-label={label}
            {...tilt}
            {...rest}
            className={`pad-hover shrink-0 rounded-full border-2 border-fg flex items-center justify-center hover:bg-fg/10 pad-focus:bg-fg/10 active:bg-fg active:text-page ${className}`}
        >
            <Icon className="w-5 h-5" strokeWidth={1.75} />
        </button>
    );
}

/** The circled back arrow beside a page or panel title. */
export function BackButton({ label = 'Back', onClick, className }: { label?: string; onClick: () => void; className: string }) {
    // B goes back too, so a controller starts on the page's content.
    return <CircleButton icon={ArrowLeft} label={label} onClick={onClick} data-pad-nodefault className={className} />;
}

/** The app bar's circled glyph with a lowercase label underneath. */
export function RoundButton({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="pad-hover group w-[4.5rem] flex flex-col items-center gap-1 select-none"
        >
            {/* A controller lights the circle as hover does. */}
            <span {...tilt} className="w-11 h-11 rounded-full border-2 border-current flex items-center justify-center transition-colors duration-150 group-hover:bg-fg/10 group-active:bg-fg group-active:text-page group-pad-focus:bg-fg/10">
                <Icon className="w-5 h-5" strokeWidth={1.75} />
            </span>
            <span className="text-xs leading-tight text-center">{label}</span>
        </button>
    );
}

interface ChipButtonProps {
    onClick: () => void;
    /** Highlighted (the selected option, or the primary action). */
    active?: boolean;
    /** Set for toggle-style choices (the save interval options). */
    'aria-pressed'?: boolean;
    /** Set when the text alone doesn't say what it's for. */
    'aria-label'?: string;
    /** Extra layout classes. */
    className?: string;
    children: ReactNode;
}

/** A small ruled rectangle; the selected one fills with the accent. */
export function ChipButton({ onClick, active = false, className = '', children, ...aria }: ChipButtonProps) {
    return (
        <button
            type="button"
            onClick={onClick}
            {...aria}
            {...tilt}
            className={`h-9 px-4 border-2 text-sm font-semibold flex items-center justify-center transition-colors duration-150 ${active ? 'bg-accent border-accent text-on-accent' : 'pad-hover border-line hover:border-fg pad-focus:border-fg'} ${className}`}
        >
            {children}
        </button>
    );
}
