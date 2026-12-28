interface SwitchProps {
    checked: boolean;
    onChange: () => void;
    /** Accessible name when no visible label is associated. */
    label?: string;
}

/**
 * Metro toggle: a ruled rectangle that fills with the accent, and a solid
 * block thumb that slides across. The On/Off word sits beside it, as on the phone.
 */
export function Switch({ checked, onChange, label }: SwitchProps) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={onChange}
            className="group flex items-center gap-3 shrink-0 select-none"
        >
            <span className="text-sm w-6 text-right text-subtle">{checked ? 'On' : 'Off'}</span>
            <span className="relative block w-[3.25rem] h-6 border-2 border-fg">
                <span
                    className="absolute inset-y-[3px] left-[3px] bg-accent transition-[width] duration-200 ease-metro"
                    style={{ width: checked ? 'calc(100% - 6px)' : 0 }}
                />
                <span
                    className="absolute -inset-y-[2px] w-3 bg-fg transition-[left] duration-200 ease-metro"
                    style={{ left: checked ? 'calc(100% - 10px)' : '-2px' }}
                />
            </span>
        </button>
    );
}
