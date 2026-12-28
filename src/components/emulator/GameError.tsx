'use client';

import { Button } from '@/components/ui/Button';

/** Says why a game couldn't start, or stopped: a Metro message dialog, a band across the middle of the screen. */
export function GameError({ title, message, onExit }: { title: string; message: string; onExit: () => void }) {
    return (
        <div className="absolute inset-0 flex items-center bg-black/60">
            <div role="alertdialog" aria-modal="true" aria-labelledby="emu-error-title" className="w-full bg-surface text-fg py-8" style={{ animation: 'band-in 0.4s var(--ease-metro) both' }}>
                <div className="max-w-xl mx-auto px-6">
                    <h2 id="emu-error-title" className="text-3xl font-light lowercase">{title}</h2>
                    <p className="text-subtle mt-3 break-words">{message}</p>
                    <div className="mt-6 flex justify-end">
                        <Button variant="primary" onClick={onExit} data-autofocus data-pad-start="back to library">back to library</Button>
                    </div>
                </div>
            </div>
        </div>
    );
}
