'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

interface Option {
    value: string;
    label: string;
}

interface Naming {
    'aria-label'?: string;
    'aria-labelledby'?: string;
}

interface SelectProps extends Naming {
    value: string;
    onChange: (value: string) => void;
    options: Option[];
    /** Layout classes: how wide it is. */
    className?: string;
}

/**
 * A dropdown, for a choice among more than fits side by side. Its list works
 * the same by mouse, touch, keyboard and controller, which the browser's own
 * doesn't: a controller can't open that one.
 */
export function Select({ value, onChange, options, className = '', ...naming }: SelectProps) {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const listId = useId();

    const close = () => {
        setOpen(false);
        buttonRef.current?.focus({ preventScroll: true });
    };

    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                {...naming}
                data-pad-a="change"
                onClick={() => setOpen(true)}
                onKeyDown={e => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                    e.preventDefault();
                    setOpen(true);
                }}
                className={`pad-hover h-9 px-3 flex items-center justify-between gap-2 bg-page text-fg border-2 border-line hover:border-fg pad-focus:border-fg aria-expanded:border-accent text-sm font-semibold text-left transition-colors duration-150 ${className}`}
            >
                <span className="min-w-0 truncate">{options.find(o => o.value === value)?.label ?? value}</span>
                <ChevronDown className="w-4 h-4 shrink-0" strokeWidth={2} />
            </button>
            {open && (
                <SelectList
                    {...naming}
                    id={listId}
                    buttonRef={buttonRef}
                    value={value}
                    options={options}
                    onPick={picked => {
                        close();
                        if (picked !== value) onChange(picked);
                    }}
                    onClose={close}
                />
            )}
        </>
    );
}

/** Between the list and its button, and between it and the window's edge. */
const GAP = 4;
const EDGE = 8;
const MAX_HEIGHT = 320;
/** How far Page Up and Page Down go. */
const PAGE = 7;
/** Letters typed this close together look for one word. */
const TYPING_MS = 700;

interface SelectListProps extends Naming {
    id: string;
    buttonRef: React.RefObject<HTMLButtonElement | null>;
    value: string;
    options: Option[];
    onPick: (value: string) => void;
    onClose: () => void;
}

/**
 * The open list. The choice it's on has the focus, whatever moves it there, so
 * a controller gets around in it as it does anywhere: it's a layer of its own
 * (data-pad-layer), where A picks and B, which is Escape, closes.
 */
function SelectList({ id, buttonRef, value, options, onPick, onClose, ...naming }: SelectListProps) {
    const listRef = useRef<HTMLDivElement>(null);
    const typing = useRef({ text: '', at: 0 });

    useLayoutEffect(() => {
        const list = listRef.current!;
        // Under its button, or over it where there's more room, and along with it when the page scrolls.
        const place = () => {
            const button = buttonRef.current;
            if (!button) return;
            // From its middle, as a controller's press makes it a little smaller for a moment (pulse).
            const box = button.getBoundingClientRect();
            const left = (box.left + box.right - button.offsetWidth) / 2;
            const top = (box.top + box.bottom - button.offsetHeight) / 2;
            const bottom = top + button.offsetHeight;
            const below = window.innerHeight - bottom - GAP - EDGE;
            const above = top - GAP - EDGE;
            const over = below < Math.min(MAX_HEIGHT, list.scrollHeight) && above > below;
            Object.assign(list.style, {
                left: `${left}px`,
                width: `${button.offsetWidth}px`,
                top: over ? 'auto' : `${bottom + GAP}px`,
                bottom: over ? `${window.innerHeight - top + GAP}px` : 'auto',
                maxHeight: `${Math.min(MAX_HEIGHT, over ? above : below)}px`,
            });
        };
        place();

        const current = list.querySelector<HTMLElement>('[aria-selected="true"]') ?? list.querySelector('button');
        if (current) {
            current.focus({ preventScroll: true });
            list.scrollTop = current.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
        }

        const listening = new AbortController();
        const how = { capture: true, passive: true, signal: listening.signal };
        window.addEventListener('scroll', e => { if (e.target !== list) place(); }, how);
        window.addEventListener('resize', place, how);
        return () => listening.abort();
    }, [buttonRef]);

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const items = [...e.currentTarget.querySelectorAll('button')];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        const go = (to: number) => items[Math.max(0, Math.min(items.length - 1, to))]?.focus();
        switch (e.key) {
            case 'ArrowDown': go(at + 1); break;
            case 'ArrowUp': go(at - 1); break;
            case 'PageDown': go(at + PAGE); break;
            case 'PageUp': go(at - PAGE); break;
            case 'Home': go(0); break;
            case 'End': go(items.length - 1); break;
            case 'Escape': onClose(); break;
            // On to what's next after the button, which has the focus back by the time the browser moves it.
            case 'Tab': onClose(); return;
            default: {
                if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
                const { text, at: last } = typing.current;
                const word = (e.timeStamp - last < TYPING_MS ? text : '') + e.key.toLowerCase();
                typing.current = { text: word, at: e.timeStamp };
                // One letter goes to the next that starts with it, more keep to where they still fit.
                const from = word.length === 1 ? at + 1 : at;
                const order = [...items.slice(from), ...items.slice(0, from)];
                order.find(item => item.textContent.trim().toLowerCase().startsWith(word))?.focus();
            }
        }
        // It's not for the panel or the game behind.
        e.preventDefault();
        e.stopPropagation();
    };

    // The mouse moves the same highlight. A still one under a list that scrolls doesn't.
    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== 'mouse' || !(e.movementX || e.movementY)) return;
        (e.target as Element).closest('button')?.focus({ preventScroll: true });
    };

    // Over every panel (Modal) and under the controller's button hints. A click beside it only closes it.
    return createPortal(
        <>
            <div className="fixed inset-0 z-[80]" onClick={onClose} />
            <div
                ref={listRef}
                {...naming}
                id={id}
                role="listbox"
                data-pad-layer
                data-pad-back="close"
                onKeyDown={onKeyDown}
                onPointerMove={onPointerMove}
                className="fixed z-[80] overflow-y-auto overscroll-contain bg-surface text-fg border-2 border-line"
                style={{ animation: 'band-in 0.25s var(--ease-metro) both' }}
            >
                {options.map(o => (
                    <button
                        key={o.value}
                        type="button"
                        role="option"
                        aria-selected={o.value === value}
                        data-autofocus={o.value === value || undefined}
                        onClick={() => onPick(o.value)}
                        className="pad-hover w-full min-h-11 px-3 py-2 flex items-center justify-between gap-3 text-left text-sm font-semibold focus:bg-accent focus:text-on-accent pad-focus:bg-accent pad-focus:text-on-accent focus:outline-none"
                    >
                        <span className="min-w-0 break-words">{o.label}</span>
                        {o.value === value && <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />}
                    </button>
                ))}
            </div>
        </>,
        document.body,
    );
}
