'use client';

import type { Ref } from 'react';
import { Ellipsis } from 'lucide-react';

interface MenuButtonProps {
    ref: Ref<HTMLButtonElement>;
    visible: boolean;
    /** The key that opens the menu, too, for its tooltip. */
    hotkey: string | null;
    onClick: () => void;
}

/**
 * Opens the menu, shown over a running game when the pointer moves or the
 * screen is tapped: the three dots of a Windows Phone app bar, on a small tab
 * at the edge of the screen. That's the left edge, beside most games' picture,
 * or on an upright screen the bottom one, under it.
 */
export function MenuButton({ ref, visible, hotkey, onClick }: MenuButtonProps) {
    return (
        <button
            ref={ref}
            type="button"
            onClick={onClick}
            data-menu-button
            aria-label="Menu"
            title={hotkey ? `Menu (${hotkey})` : 'Menu'}
            aria-hidden={!visible}
            tabIndex={visible ? 0 : -1}
            // Bigger than the tab it shows, for fingers.
            className={`group fixed z-[55] flex transition-[opacity,translate] duration-300 ease-metro landscape:left-0 landscape:inset-y-0 landscape:my-auto landscape:h-24 landscape:w-14 landscape:items-center landscape:pl-[env(safe-area-inset-left)] portrait:bottom-0 portrait:inset-x-0 portrait:mx-auto portrait:h-14 portrait:w-24 portrait:items-end portrait:justify-center portrait:pb-[env(safe-area-inset-bottom)] ${visible ? '' : 'opacity-0 pointer-events-none landscape:-translate-x-full portrait:translate-y-full'}`}
        >
            <span className="flex items-center justify-center bg-surface text-fg transition-[width,height,background-color,color] duration-200 ease-metro group-hover:bg-accent group-hover:text-on-accent landscape:h-16 landscape:w-7 landscape:group-hover:w-9 portrait:h-7 portrait:w-16 portrait:group-hover:h-9">
                <Ellipsis className="w-5 h-5 landscape:rotate-90" strokeWidth={2.5} />
            </span>
        </button>
    );
}
