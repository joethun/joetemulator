'use client';

import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/Modal';
import { usePresence } from '@/hooks/usePresence';
import { createListeners } from '@/lib/utils';

interface ConfirmOptions {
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
const { subscribe, emit } = createListeners();

function settle(ok: boolean) {
    const r = request;
    request = null;
    emit();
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
        emit();
    });
}

/** Shows the question confirmAction() asks: a Metro message band over everything else. */
export function ConfirmHost() {
    const { shown, isClosing } = usePresence(useSyncExternalStore(subscribe, () => request, () => null));
    if (!shown) return null;
    const { eyebrow, title, message, danger, confirmLabel } = shown.options;
    return (
        <Modal isClosing={isClosing} onClose={() => settle(false)} labelledBy="confirm-title" variant="band" z={70} backLabel="cancel">
            <ModalHeader eyebrow={eyebrow} title={title} subtitle={message} id="confirm-title" />
            <ModalFooter align="end">
                {/* Focus starts on the safe choice. */}
                <Button onClick={() => settle(false)} disabled={isClosing} data-autofocus>cancel</Button>
                <Button variant={danger ? 'danger' : 'primary'} onClick={() => settle(true)} disabled={isClosing}>
                    {confirmLabel}
                </Button>
            </ModalFooter>
        </Modal>
    );
}
