'use client';

import { memo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Save, Upload } from 'lucide-react';
import {
    EMULATOR_NOTIFICATION_EVENT, parseEmulatorNotificationEvent,
    type EmulatorNotificationDetail,
} from '@/lib/savestates';
import { useTimer } from '@/hooks/useTimer';

interface EmulatorNotificationProps {
    autoSaveIcon: boolean;
    autoLoadIcon: boolean;
}

const VISIBLE_MS = 1500;
const FADE_MS = 300;

/** A small accent tile, top-left, when the game saves or loads. */
export const EmulatorNotification = memo(({ autoSaveIcon, autoLoadIcon }: EmulatorNotificationProps) => {
    const [notif, setNotif] = useState<{ type: EmulatorNotificationDetail['type']; visible: boolean } | null>(null);
    const hideTimer = useTimer();
    const unmountTimer = useTimer();

    useEffect(() => {
        const handler = (e: Event) => {
            const detail = parseEmulatorNotificationEvent(e);
            if (!detail) return;
            const { type, source } = detail;
            if (source === 'auto' && ((type === 'save' && !autoSaveIcon) || (type === 'load' && !autoLoadIcon))) return;

            unmountTimer.clear();
            // Mount at visible:false, then double-rAF to guarantee the hidden paint
            // has committed before flipping to true so the full transition runs.
            setNotif({ type, visible: false });
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    setNotif(s => s ? { ...s, visible: true } : null);
                });
            });
            hideTimer.set(() => {
                setNotif(s => s ? { ...s, visible: false } : null);
                unmountTimer.set(() => setNotif(null), FADE_MS);
            }, VISIBLE_MS);
        };

        window.addEventListener(EMULATOR_NOTIFICATION_EVENT, handler);
        return () => window.removeEventListener(EMULATOR_NOTIFICATION_EVENT, handler);
    }, [autoSaveIcon, autoLoadIcon, hideTimer, unmountTimer]);

    if (!notif) return null;

    const emuRoot = document.querySelector<HTMLElement>('[data-emulator-root]');
    const mount = (emuRoot && getComputedStyle(emuRoot).display !== 'none') ? emuRoot : document.body;
    const Icon = notif.type === 'save' ? Save : Upload;

    return createPortal(
        <div
            className="fixed top-4 left-4 z-[100] pointer-events-none"
            style={{
                opacity: notif.visible ? 1 : 0,
                transform: notif.visible ? 'none' : 'translateX(-16px)',
                transition: 'opacity 0.3s, transform 0.35s cubic-bezier(0.1, 0.9, 0.2, 1)',
            }}
        >
            <div className="w-10 h-10 flex items-center justify-center bg-accent text-on-accent" aria-label={notif.type === 'save' ? 'Saved' : 'Loaded'} role="status">
                <Icon className="w-5 h-5" strokeWidth={1.75} />
            </div>
        </div>,
        mount
    );
});

EmulatorNotification.displayName = 'EmulatorNotification';
