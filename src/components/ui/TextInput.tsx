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
    maxLength?: number;
    /** The kind of keyboard a phone shows for it. */
    inputMode?: 'text' | 'numeric';
    autoComplete?: string;
    /** The search box a controller's Y jumps to. */
    padSearch?: boolean;
    /** Focus starts here when the panel around it opens. */
    autoFocus?: boolean;
}

/**
 * Metro text box: a flat field that turns white with black text while it has
 * focus, so the one you're typing in always stands out.
 */
export function TextInput({
    value, onChange, onClear, leftIcon,
    placeholder, ariaLabel, id, onKeyDown, type = 'text', maxLength, inputMode, autoComplete, padSearch, autoFocus,
}: TextInputProps) {
    return (
        <div
            // The field turns white while it has focus, from a controller too
            // (whose focus mark also holds when the window itself isn't focused).
            className="group flex items-center h-11 w-full min-w-0 shrink-0 border-2 border-transparent bg-surface text-fg transition-colors duration-150 hover:border-line focus-within:!border-accent focus-within:bg-white focus-within:text-black [--field-bg:var(--surface)] [--field-fg:var(--fg)] focus-within:[--field-bg:#fff] focus-within:[--field-fg:#000] has-[input[data-pad-focused]]:!border-accent has-[input[data-pad-focused]]:bg-white has-[input[data-pad-focused]]:text-black has-[input[data-pad-focused]]:[--field-bg:#fff] has-[input[data-pad-focused]]:[--field-fg:#000]"
        >
            {leftIcon && (
                <div className="w-10 h-full flex items-center justify-center shrink-0 opacity-70">
                    {leftIcon}
                </div>
            )}
            <input
                id={id}
                type={type}
                maxLength={maxLength}
                inputMode={inputMode}
                autoComplete={autoComplete}
                placeholder={placeholder}
                value={value}
                onChange={e => onChange(e.target.value)}
                onKeyDown={onKeyDown}
                aria-label={ariaLabel}
                data-pad-search={padSearch || undefined}
                data-autofocus={autoFocus || undefined}
                className={`pad-hover bg-transparent h-full flex-1 min-w-0 pr-2 focus:outline-none text-[15px] ${leftIcon ? '' : 'pl-3'}`}
            />
            {onClear && value && (
                <button
                    type="button"
                    onClick={onClear}
                    className="pad-hover w-10 h-full flex items-center justify-center shrink-0 opacity-60 hover:opacity-100 pad-focus:opacity-100"
                    aria-label="Clear"
                >
                    <X className="w-4 h-4" />
                </button>
            )}
        </div>
    );
}
