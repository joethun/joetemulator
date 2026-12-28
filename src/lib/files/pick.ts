interface OpenFilePickerWindow extends Window {
    showOpenFilePicker?: (opts: { multiple?: boolean }) => Promise<Array<{ getFile(): Promise<File> }>>;
}

/** Open the browser's file dialog. None when it's cancelled. */
function openFileDialog({ multiple = false, accept = '' }): Promise<File[]> {
    return new Promise(resolve => {
        const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true, multiple, accept });
        const done = () => { input.remove(); resolve(Array.from(input.files ?? [])); };
        input.addEventListener('change', done);
        input.addEventListener('cancel', done);
        // On the page, or Safari can forget about it while its dialog is open.
        document.body.append(input);
        input.click();
    });
}

/** Have the user choose a file. `accept` is as for a file input. Null when they don't. */
export const selectFile = async (accept?: string): Promise<File | null> => (await openFileDialog({ accept }))[0] ?? null;

/** Have the user choose any number of files. */
export async function selectFiles(): Promise<File[]> {
    const { showOpenFilePicker } = window as OpenFilePickerWindow;
    if (!showOpenFilePicker) return openFileDialog({ multiple: true });
    try {
        const handles = await showOpenFilePicker({ multiple: true });
        return await Promise.all(handles.map(h => h.getFile()));
    } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return [];
        throw e;
    }
}
