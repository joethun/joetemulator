'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { tilt } from '@/lib/tilt';

type Variant = 'default' | 'primary' | 'danger';

/** Each look. pad-focus:… repeats the hover, so a controller shows what the mouse would. */
const VARIANT: Record<Variant, string> = {
    default: 'border-fg/80 text-fg enabled:hover:bg-fg/10 enabled:active:bg-accent enabled:active:border-accent enabled:active:text-on-accent pad-focus:bg-fg/10',
    primary: 'bg-accent border-accent text-on-accent enabled:hover:brightness-110 enabled:active:brightness-90 pad-focus:brightness-110',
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
            className={`pad-hover h-10 min-w-24 px-5 inline-flex items-center justify-center gap-2 border-2 text-[15px] font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color,filter] duration-150 disabled:opacity-40 disabled:cursor-not-allowed ${VARIANT[variant]} ${className}`}
        >
            {children}
        </button>
    );
}

interface RoundButtonProps {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    /** Shows the label under the circle, as in an app bar. */
    showLabel?: boolean;
    variant?: 'default' | 'danger';
    disabled?: boolean;
    pressed?: boolean;
    className?: string;
}

/** The app bar's circled glyph with a lowercase label underneath. */
export function RoundButton({
    icon: Icon, label, onClick, showLabel = true, variant = 'default', disabled, pressed, className = '',
}: RoundButtonProps) {
    // A controller lights the circle as hover does.
    const ring = variant === 'danger'
        ? 'border-danger text-danger group-hover:bg-danger group-hover:text-white group-pad-focus:bg-danger group-pad-focus:text-white'
        : 'border-current group-hover:bg-fg/10 group-active:bg-fg group-active:text-page group-pad-focus:bg-fg/10';
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            aria-pressed={pressed}
            title={showLabel ? undefined : label}
            className={`pad-hover group flex flex-col items-center gap-1 select-none disabled:opacity-40 disabled:pointer-events-none ${showLabel ? 'w-[4.5rem]' : ''} ${className}`}
        >
            <span {...tilt} className={`w-11 h-11 rounded-full border-2 flex items-center justify-center transition-colors duration-150 ${ring}`}>
                <Icon className="w-5 h-5" strokeWidth={1.75} />
            </span>
            {showLabel && (
                <span className={`text-xs leading-tight text-center ${variant === 'danger' ? 'text-danger' : ''}`}>{label}</span>
            )}
        </button>
    );
}
