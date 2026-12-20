'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface TextInputProps {
    value: string;
    onChange: (value: string) => void;
    onClear?: () => void;
    leftIcon?: ReactNode;
    placeholder?: string;
    ariaLabel?: string;
    id?: string;
    onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
    type?: 'text' | 'password';
    autoComplete?: string;
}

/**
 * Metro text box: a flat field that turns white with black text while it has
 * focus, so the one you're typing in always stands out.
 */
export function TextInput({
    value, onChange, onClear, leftIcon,
    placeholder, ariaLabel, id, onKeyDown, type = 'text', autoComplete,
}: TextInputProps) {
    return (
        <div
            className="group flex items-center h-11 w-full min-w-0 shrink-0 border-2 border-transparent bg-surface text-fg transition-colors duration-150 hover:border-line focus-within:!border-accent focus-within:bg-white focus-within:text-black [--field-bg:var(--surface)] [--field-fg:var(--fg)] focus-within:[--field-bg:#fff] focus-within:[--field-fg:#000]"
        >
            {leftIcon && (
                <div className="w-10 h-full flex items-center justify-center shrink-0 opacity-70">
                    {leftIcon}
                </div>
            )}
            <input
                id={id}
                type={type}
                autoComplete={autoComplete}
                placeholder={placeholder}
                value={value}
                onChange={e => onChange(e.target.value)}
                onKeyDown={onKeyDown}
                aria-label={ariaLabel}
                className={`bg-transparent h-full flex-1 min-w-0 pr-2 focus:outline-none text-[15px] ${leftIcon ? '' : 'pl-3'}`}
            />
            {onClear && value && (
                <button
                    type="button"
                    onClick={onClear}
                    className="w-10 h-full flex items-center justify-center shrink-0 opacity-60 hover:opacity-100"
                    aria-label="Clear"
                >
                    <X className="w-4 h-4" />
                </button>
            )}
        </div>
    );
}
