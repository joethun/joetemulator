'use client';

import { useState, useSyncExternalStore } from 'react';
import { Modal, ModalFooter, ModalHeader } from '@/components/Modal';
import { Button } from '@/components/Button';
import { useDelayedUnmount } from '@/hooks/useDelayedUnmount';

export interface ConfirmOptions {
    /** Lowercase, as Metro titles are: "delete this game?" */
    title: string;
    /** Small uppercase line above the title (what it's about). */
    eyebrow?: string;
    /** A sentence on what happens. */
    message?: string;
    /** The confirming button's label ("delete"). */
    confirmLabel: string;
    /** The action can't be undone: its button is red. */
    danger?: boolean;
}

interface Request { options: ConfirmOptions; resolve: (ok: boolean) => void }

let request: Request | null = null;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
};

function settle(ok: boolean) {
    const r = request;
    request = null;
    listeners.forEach(l => l());
    r?.resolve(ok);
}

/**
 * Ask before doing something, in the page rather than with window.confirm(),
 * whose browser dialog a controller can't answer (and which freezes the page
 * while it's up). Resolves true when confirmed. Needs <ConfirmHost /> mounted.
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
    return new Promise(resolve => {
        request?.resolve(false);
        request = { options, resolve };
        listeners.forEach(l => l());
    });
}

/** Shows the question confirmAction() asks: a Metro message band over everything else. */
export function ConfirmHost() {
    const current = useSyncExternalStore(subscribe, () => request, () => null);
    // Kept through the close animation, after the request has settled.
    const [shown, setShown] = useState<ConfirmOptions | null>(null);
    if (current && current.options !== shown) setShown(current.options);
    const { shouldRender, isClosing } = useDelayedUnmount(!!current);

    if (!shouldRender || !shown) return null;
    return (
        <Modal isClosing={isClosing} onClose={() => settle(false)} labelledBy="confirm-title" variant="band" z={70} backLabel="cancel">
            <ModalHeader eyebrow={shown.eyebrow} title={shown.title} subtitle={shown.message} id="confirm-title" />
            <ModalFooter align="end">
                {/* Focus starts on the safe choice. */}
                <Button onClick={() => settle(false)} disabled={isClosing} data-autofocus>cancel</Button>
                <Button variant={shown.danger ? 'danger' : 'primary'} onClick={() => settle(true)} disabled={isClosing}>
                    {shown.confirmLabel}
                </Button>
            </ModalFooter>
        </Modal>
    );
}
