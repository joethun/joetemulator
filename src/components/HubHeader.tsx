'use client';

import { memo } from 'react';
import { Plus } from 'lucide-react';
import { PixelDuck } from '@/components/PixelDuck';
import { RoundButton } from '@/components/Button';
import { SearchBar } from '@/components/SearchBar';
import { Pivot } from '@/components/Pivot';
import type { HubView } from '@/hooks/useGameRoute';

const VIEWS: { key: HubView; label: string }[] = [
    { key: 'library', label: 'library' },
    { key: 'settings', label: 'settings' },
];

export const LIBRARY_SEARCH_ID = 'library-search';

interface HubHeaderProps {
    view: HubView;
    onView: (view: HubView) => void;
    /** Games in the library (0 hides the search). */
    total: number;
    search: string;
    onSearch: (q: string) => void;
    onAddGame: () => void;
}

/**
 * The home screen's title: the duck, like an app icon, then "library" and
 * "settings" as a Windows Phone pivot, the open one solid. On the library
 * tab, search and the add button sit at the right (search drops under the
 * header on smaller screens, and on phones the add button moves to the
 * bottom app bar).
 */
export const HubHeader = memo(({ view, onView, total, search, onSearch, onAddGame }: HubHeaderProps) => {
    const onLibrary = view === 'library';
    return (
        <header className="px-5 md:px-12 pt-6 md:pt-10 pb-5 md:pb-6 select-none">
            {/* Short of room on wide screens the search narrows, rather than the title wrapping and pushing the page down. */}
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-x-5">
                <div className="min-w-0 md:shrink-0 mr-auto flex items-center gap-3 md:gap-5">
                    <a
                        href="https://github.com/joethun/joetemulator"
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Joe T Emulator on GitHub"
                        title="Joe T Emulator"
                        // Settings › about has the same link; a controller goes straight to the pivot.
                        data-pad-skip
                        className="duck-hover shrink-0"
                    >
                        <span className="block md:hidden"><PixelDuck scale={2} /></span>
                        <span className="hidden md:block"><PixelDuck scale={3} /></span>
                    </a>
                    <Pivot size="hub" items={VIEWS} active={view} onSelect={onView} ariaLabel="Joe T Emulator" className="metro-enter" />
                </div>
                {onLibrary && total > 0 && (
                    <div className="order-last basis-full mt-5 lg:order-none lg:basis-72 min-w-0 lg:mt-0 lg:mb-5">
                        <div className="md:max-w-md">
                            <SearchBar id={LIBRARY_SEARCH_ID} placeholder="Search games" value={search} onChange={onSearch} />
                        </div>
                    </div>
                )}
                {onLibrary && <div className="hidden md:block"><RoundButton icon={Plus} label="add" onClick={onAddGame} /></div>}
            </div>
        </header>
    );
});
HubHeader.displayName = 'HubHeader';

/** Phone-sized app bar docked to the bottom edge, as on Windows Phone. */
export const AppBar = memo(({ onAddGame }: { onAddGame: () => void }) => (
    <div data-pad-bar className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-surface flex justify-center gap-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <RoundButton icon={Plus} label="add" onClick={onAddGame} />
    </div>
));
AppBar.displayName = 'AppBar';
