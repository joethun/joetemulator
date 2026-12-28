import { useRef, useState, type DragEvent } from 'react';

function droppedFiles({ items, files }: DataTransfer): File[] {
    if (!items.length) return Array.from(files);
    return Array.from(items).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(f => f !== null);
}

/** Lets files be dropped on an element: `props` go on it, and `dragging` is true while there are files over it. */
export function useFileDrop(onFiles: (files: File[]) => void) {
    const [dragging, setDragging] = useState(false);
    /** The element dragged files were last over. */
    const over = useRef<EventTarget | null>(null);

    // From when files come over the element until they leave it or are dropped.
    // Going from one element inside it to the next, the new one is entered before
    // the old one is left, so leaving the one entered last means leaving it all.
    // (dragover stopping doesn't: some browsers only send it while the pointer moves.)
    const enter = (e: DragEvent) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        over.current = e.target;
        setDragging(true);
    };
    const end = () => {
        over.current = null;
        setDragging(false);
    };

    return {
        dragging,
        props: {
            onDragEnter: enter,
            onDragOver: (e: DragEvent) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                enter(e);
            },
            onDragLeave: (e: DragEvent) => { if (e.target === over.current) end(); },
            onDrop: (e: DragEvent) => {
                e.preventDefault();
                e.stopPropagation();
                end();
                onFiles(droppedFiles(e.dataTransfer));
            },
            // No pointer events come during a drag, so one means it's over, even if its end was missed.
            onPointerMove: dragging ? end : undefined,
        },
    };
}
