import Image from 'next/image';
import { Trophy } from 'lucide-react';

interface BadgeProps {
    url: string | null | undefined;
    size: number;
}

/**
 * RA badge art as a square tile. Falls back to a trophy on the accent.
 * media.retroachievements.org sends CORS headers but no
 * Cross-Origin-Resource-Policy, so under this site's COEP: require-corp the
 * image must be fetched in CORS mode (crossOrigin="anonymous") to load.
 */
export function Badge({ url, size }: BadgeProps) {
    if (!url) {
        return (
            <div className="flex items-center justify-center shrink-0 bg-accent text-on-accent" style={{ width: size, height: size }}>
                <Trophy style={{ width: size / 2, height: size / 2 }} strokeWidth={1.5} />
            </div>
        );
    }
    return (
        <Image
            src={url}
            alt=""
            width={size}
            height={size}
            unoptimized
            crossOrigin="anonymous"
            draggable={false}
            className="shrink-0 select-none bg-surface"
            style={{ width: size, height: size }}
        />
    );
}
