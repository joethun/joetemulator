import { memo } from 'react';
import { ArrowDownToLine } from 'lucide-react';

/** Full-screen accent panel while files are dragged over the page. */
export const DropOverlay = memo(({ visible }: { visible: boolean }) => (
    <div
        aria-hidden={!visible}
        className="fixed inset-0 z-[45] pointer-events-none bg-accent text-on-accent flex flex-col justify-end p-8 sm:p-14 transition-opacity duration-200"
        style={{ opacity: visible ? 0.94 : 0 }}
    >
        <ArrowDownToLine
            className="w-14 h-14 mb-6 transition-transform duration-500 ease-metro"
            strokeWidth={1.25}
            style={{ transform: visible ? 'none' : 'translateY(-24px)' }}
        />
        <p className="text-5xl sm:text-7xl font-light lowercase tracking-tight">drop to add</p>
        <p className="mt-3 text-lg opacity-80">Games stay on this device, in your browser.</p>
    </div>
));
DropOverlay.displayName = 'DropOverlay';
