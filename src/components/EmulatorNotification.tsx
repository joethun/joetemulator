'use client';

import { memo, useEffect, useEffectEvent, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { subscribeSaveEvents, type SaveEvent } from '@/lib/savestates';

interface EmulatorNotificationProps {
    autoSaveIcon: boolean;
    autoLoadIcon: boolean;
}

/** A small accent tile, top-left, when the game saves or loads. */
export const EmulatorNotification = memo(({ autoSaveIcon, autoLoadIcon }: EmulatorNotificationProps) => {
    const [notice, setNotice] = useState<{ id: number; type: SaveEvent['type'] } | null>(null);

    const show = useEffectEvent(({ type, source }: SaveEvent) => {
        if (source === 'auto' && !(type === 'save' ? autoSaveIcon : autoLoadIcon)) return;
        setNotice(last => ({ id: (last?.id ?? 0) + 1, type }));
    });
    useEffect(() => subscribeSaveEvents(e => show(e)), []);

    if (!notice) return null;
    const Icon = notice.type === 'save' ? Save : Upload;
    return (
        <div
            key={notice.id}
            className="fixed top-4 left-4 z-[100] pointer-events-none w-10 h-10 flex items-center justify-center bg-accent text-on-accent"
            style={{ animation: 'save-notice 1.8s var(--ease-metro) both' }}
            onAnimationEnd={() => setNotice(null)}
            aria-label={notice.type === 'save' ? 'Saved' : 'Loaded'}
            role="status"
        >
            <Icon className="w-5 h-5" strokeWidth={1.75} />
        </div>
    );
});

EmulatorNotification.displayName = 'EmulatorNotification';
