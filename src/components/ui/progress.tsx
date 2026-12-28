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
