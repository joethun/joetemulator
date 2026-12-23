import { memo, ReactNode } from 'react';
import { Switch } from '@/components/Switch';
import { tilt } from '@/lib/tilt';

interface SettingsCardProps {
    title: string;
    description: string;
    animationDelay?: string;
    checked?: boolean;
    onToggle?: () => void;
    children?: ReactNode;
    isExpanded?: boolean;
}

/**
 * One setting in a Windows Phone settings list: a light title, a subtle line of
 * explanation, an optional toggle, and sub-settings that unfold underneath. The
 * first in a list starts right at its top, so every page of settings does too.
 */
export const SettingsCard = memo(({
    title, description, animationDelay = '0s', checked, onToggle, children, isExpanded = false,
}: SettingsCardProps) => (
    <section className="py-5 first:pt-0 metro-enter" style={{ animationDelay }}>
        <div className="flex items-start justify-between gap-6">
            <div className="min-w-0">
                <h3 className="text-2xl font-light leading-tight lowercase">{title}</h3>
                <p className="text-sm text-subtle mt-1">{description}</p>
            </div>
            {onToggle && (
                <div className="pt-1">
                    <Switch checked={checked ?? false} onChange={onToggle} label={title} />
                </div>
            )}
        </div>

        {children && (
            <div
                className="grid transition-[grid-template-rows,opacity] duration-300 ease-metro"
                style={{ gridTemplateRows: isExpanded ? '1fr' : '0fr', opacity: isExpanded ? 1 : 0 }}
                inert={!isExpanded}
            >
                {/* Clipped to unfold; a little wider than its content, so the ring around a focused switch isn't cut off. */}
                <div className="overflow-hidden -mx-1 px-1">
                    <div className="mt-5 ml-1 pl-5 border-l-2 border-accent space-y-4">
                        {children}
                    </div>
                </div>
            </div>
        )}
    </section>
));

SettingsCard.displayName = 'SettingsCard';

interface SettingRowProps {
    label: string;
    /** More about it, in the subtle colour. */
    detail?: string;
    children: ReactNode;
}

/** A label with a trailing control, inside an unfolded setting. */
export function SettingRow({ label, detail, children }: SettingRowProps) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-9">
            <span className="text-[15px] leading-snug">
                {label}
                {detail && <span className="text-sm text-subtle ml-2">{detail}</span>}
            </span>
            {children}
        </div>
    );
}

interface SettingItemProps {
    label: string;
    checked: boolean;
    onToggle: () => void;
}

/** A toggle row inside an unfolded setting (e.g. "Show save icon"). */
export function SettingItem({ checked, onToggle, label }: SettingItemProps) {
    return (
        <SettingRow label={label}>
            <Switch checked={checked} onChange={onToggle} label={label} />
        </SettingRow>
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
