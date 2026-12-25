'use client';

import { useEffect, useState } from 'react';
import { createListeners } from '@/lib/utils';

const alerts = createListeners<string>();

/** Say something briefly, in the corner of the page. Needs <AlertHost /> mounted. */
export const showAlert = alerts.emit;

/** Shows what showAlert() says: a Metro toast, a solid rectangle that slides in from the right edge. */
export function AlertHost() {
    const [alert, setAlert] = useState<{ id: number; message: string } | null>(null);
    useEffect(() => {
        let id = 0;
        return alerts.subscribe(message => setAlert({ id: ++id, message }));
    }, []);

    if (!alert) return null;
    return (
        <div
            key={alert.id}
            className="fixed top-4 right-4 left-4 sm:left-auto z-[100] sm:w-[22rem] bg-danger text-white px-5 py-4"
            style={{ animation: 'toast-in 0.45s var(--ease-metro) both, fadeOut 0.3s 2.5s forwards' }}
            onAnimationEnd={e => { if (e.animationName === 'fadeOut') setAlert(null); }}
            role="alert"
        >
            <p className="text-xs font-semibold uppercase tracking-[0.08em] opacity-80">Joe T Emulator</p>
            <p className="text-[15px] mt-0.5">{alert.message}</p>
        </div>
    );
}
