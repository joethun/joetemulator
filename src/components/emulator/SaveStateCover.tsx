'use client';

import { memo } from 'react';
import { ImageOff } from 'lucide-react';

interface SaveStateCoverProps {
    src: string | null;
    /** Used for the loading placeholder when `src` is missing. */
    fallbackAspect: number;
    /** Show a no-image icon when `src` is missing (not while a thumbnail is still generating). */
    showNoImage: boolean;
}

/** Width-fills the card; height follows the image (or fallback aspect). */
export const SaveStateCover = memo(({
    src, fallbackAspect, showNoImage,
}: SaveStateCoverProps) => {
    if (!src) {
        return (
            <div className="w-full min-w-0 flex items-center justify-center bg-hover" style={{ aspectRatio: fallbackAspect }}>
                {showNoImage && <ImageOff className="w-8 h-8 text-subtle" strokeWidth={1.25} aria-hidden />}
            </div>
        );
    }

    return (
        <div className="w-full min-w-0 bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={src}
                alt=""
                decoding="async"
                draggable={false}
                className="block w-full h-auto max-w-full select-none"
                style={{ imageRendering: 'pixelated' }}
            />
        </div>
    );
});

SaveStateCover.displayName = 'SaveStateCover';
