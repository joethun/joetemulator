'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { tilt } from '@/lib/tilt';

interface ModalProps {
    isClosing: boolean;
    onClose: () => void;
    children: React.ReactNode;
    /** ARIA label for the dialog. Use this OR labelledBy. */
    ariaLabel?: string;
    labelledBy?: string;
    /** z-index. 50 by default; bump to 60 for panels over the emulator overlay. */
    z?: number;
    /**
     * 'flyout' (default) docks a full-height panel to the right edge, leaving
     * the page (or the paused game) in view beside it. 'band' is a Metro
     * message dialog: a full-width strip across the middle, for short forms.
     */
    variant?: 'flyout' | 'band';
    /**
     * A wider flyout, just wide enough for the widest settings page (the
     * controller diagram) to sit at full size. The width animates when this changes.
     */
    wide?: boolean;
    /** What Esc (and a controller's B) does, when it isn't closing: stepping back a page, say. */
    onEscape?: () => void;
    /** What B is called in the controller's button hints. */
    backLabel?: string;
}

export function Modal({
    isClosing, onClose, children,
    ariaLabel, labelledBy, z = 50, variant = 'flyout', wide = false, onEscape, backLabel = 'close',
}: ModalProps) {
    const dialogRef = useRef<HTMLDivElement>(null);

    // Focus moves into the panel: onto a control marked data-autofocus, else the panel itself.
    useEffect(() => {
        const dialog = dialogRef.current;
        (dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog)?.focus();
    }, []);

    const panelAnim = variant === 'flyout'
        ? (isClosing ? 'flyout-out 0.2s ease-in forwards' : 'flyout-in 0.45s var(--ease-metro) both')
        : (isClosing ? 'band-out 0.2s ease-out forwards' : 'band-in 0.4s var(--ease-metro) both');

    const dialogProps = {
        ref: dialogRef,
        tabIndex: 0,
        role: 'dialog' as const,
        'aria-modal': true,
        'aria-label': ariaLabel,
        'aria-labelledby': labelledBy,
        // On its way out the panel no longer takes the controller.
        'data-closing': isClosing || undefined,
        'data-pad-back': backLabel,
        onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); (onEscape ?? onClose)(); }
        },
        style: { animation: panelAnim },
    };

    return createPortal(
        <div className="fixed inset-0 flex items-center overflow-hidden" style={{ zIndex: z }}>
            <div
                className="absolute inset-0 bg-black/60"
                style={{ animation: isClosing ? 'fadeOut 0.2s ease-out forwards' : 'fadeIn 0.25s ease-out both' }}
                onClick={onClose}
            />
            {variant === 'flyout' ? (
                <div
                    {...dialogProps}
                    className={`relative ml-auto h-full w-full ${wide ? 'sm:w-[min(44rem,100vw)]' : 'sm:w-[34rem]'} transition-[width] duration-300 ease-metro flex flex-col bg-page text-fg border-l border-line focus:outline-none`}
                >
                    {children}
                </div>
            ) : (
                <div
                    {...dialogProps}
                    className="relative w-full max-h-[90vh] flex flex-col bg-surface text-fg focus:outline-none"
                >
                    <div className="w-full max-w-xl mx-auto flex flex-col min-h-0">{children}</div>
                </div>
            )}
        </div>,
        document.body,
    );
}

interface ModalHeaderProps {
    title: string;
    /** Small uppercase line above the title (the app or game it belongs to). */
    eyebrow?: string;
    /** A sentence of help under the title. */
    subtitle?: string;
    /** Shows the circled back arrow, for panels inside a panel. */
    onBack?: () => void;
    id?: string;
}

/** Windows Phone page title: a small uppercase eyebrow over a big lowercase title. */
export function ModalHeader({ title, eyebrow, subtitle, onBack, id }: ModalHeaderProps) {
    return (
        <div className="px-6 sm:px-8 pt-6 sm:pt-8 pb-5 shrink-0 flex items-start gap-4">
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back"
                    // B goes back too, so a controller starts on the page's content.
                    data-pad-nodefault
                    {...tilt}
                    className="pad-hover mt-1 w-10 h-10 shrink-0 rounded-full border-2 border-fg flex items-center justify-center hover:bg-fg/10 pad-focus:bg-fg/10 active:bg-fg active:text-page"
                >
                    <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
                </button>
            )}
            <div key={title} className="min-w-0 flex-1 metro-enter">
                {eyebrow && (
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] break-words mb-1">{eyebrow}</p>
                )}
                <h3 id={id} className="text-4xl sm:text-[2.75rem] font-light leading-[1.1] tracking-tight lowercase break-words">
                    {title}
                </h3>
                {subtitle && <p className="text-sm text-subtle mt-2">{subtitle}</p>}
            </div>
        </div>
    );
}

/** The scrolling middle of a panel. */
export function ModalBody({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return (
        <div className={`flex-1 min-h-0 overflow-y-auto px-6 sm:px-8 pb-6 ${className}`}>
            {children}
        </div>
    );
}

interface ModalFooterProps {
    children: React.ReactNode;
    /** 'end' right-aligns the actions; 'between' (default) spreads them apart. */
    align?: 'between' | 'end';
}

/** The panel's command strip: a flat band along the bottom edge. */
export function ModalFooter({ children, align = 'between' }: ModalFooterProps) {
    return (
        <div className={`shrink-0 flex flex-wrap items-center gap-3 px-6 sm:px-8 py-4 bg-surface ${align === 'end' ? 'justify-end' : 'justify-between'}`}>
            {children}
        </div>
    );
}
