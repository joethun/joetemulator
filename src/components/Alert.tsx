import { memo } from 'react';

interface AlertProps {
    message: string;
    isVisible: boolean;
}

/** A Metro toast: a solid rectangle that slides in from the right edge. */
export const Alert = memo(({ message, isVisible }: AlertProps) => (
    <div
        className="fixed top-4 right-4 left-4 sm:left-auto z-[100] sm:w-[22rem] bg-danger text-white px-5 py-4 transition-opacity duration-300"
        style={{
            opacity: isVisible ? 1 : 0,
            pointerEvents: isVisible ? 'auto' : 'none',
            animation: 'toast-in 0.45s var(--ease-metro) both',
        }}
        role="alert"
    >
        <p className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">Joe T Emulator</p>
        <p className="text-[15px] mt-0.5">{message}</p>
    </div>
));

Alert.displayName = 'Alert';
