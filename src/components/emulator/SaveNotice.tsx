'use client';

import { useEffect, useState } from 'react';
import { Save, Upload } from 'lucide-react';
import { subscribeSaveEvents, type SaveEvent } from '@/lib/saves/events';
import { getSettings } from '@/lib/settings';

/** A small accent tile, top-left, when the game saves or loads. */
export function SaveNotice() {
    const [notice, setNotice] = useState<{ id: number; type: SaveEvent['type'] } | null>(null);

    useEffect(() => subscribeSaveEvents(({ type, source }) => {
        const { autoSaveIcon, autoLoadIcon } = getSettings();
        if (source === 'auto' && !(type === 'save' ? autoSaveIcon : autoLoadIcon)) return;
        setNotice(last => ({ id: (last?.id ?? 0) + 1, type }));
    }), []);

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
}
