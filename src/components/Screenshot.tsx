'use client';

import { useState } from 'react';

/** Cores whose picture is of both the console's screens, one above the other. */
const TWO_SCREENS = new Set(['melonds', 'n3ds']);

/** A screenshot, filling the tile it's in. With two screens, only the top one: the middle of the picture is where they meet. */
export function Screenshot({ src, system }: { src: string; system: string | null | undefined }) {
    const twoScreens = !!system && TWO_SCREENS.has(system);
    const [shape, setShape] = useState<{ src: string; ratio: number } | null>(null);
    const ratio = shape?.src === src ? shape.ratio : null;
    // Side by side, or with just one showing, it's wider than it is tall, and there's no seam across it.
    const top = twoScreens && ratio !== null && ratio < 1 ? ratio * 2 : null;
    return (
        <div className="absolute inset-0 overflow-hidden bg-black [container-type:size]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={src}
                alt=""
                draggable={false}
                onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) => setShape({ src, ratio: w / h })}
                className={top ? 'absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/4' : `w-full h-full object-cover ${twoScreens && ratio === null ? 'invisible' : ''}`}
                // Its top half covers the tile, and the middle of that, a quarter of the way down, is the tile's.
                style={{ imageRendering: 'pixelated', width: top ? `max(100cqw, calc(100cqh * ${top}))` : undefined }}
            />
        </div>
    );
}
