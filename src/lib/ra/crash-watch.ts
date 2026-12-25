/** What goes in a core's module to follow its main loop. */
export interface LoopHooks {
    /** Asked before each frame. False puts it off. */
    preMainLoop?: () => boolean;
    postMainLoop?: () => void;
}

/**
 * Notices when a core dies. Emscripten doesn't say: the error goes to the page like any other,
 * with all that's in the core's memory left half done. Most main loops stop at that. Those that
 * can wait in the middle of a frame (Asyncify) would go on, so this stops them.
 */
export class CrashWatch {
    private inFrame = false;
    private crashed = false;
    private readonly listening = new AbortController();

    /** `onCrash` is called once at most. */
    constructor(private readonly onCrash: (cause: unknown) => void) {
        window.addEventListener('error', this.onError, { signal: this.listening.signal });
    }

    /** The hooks to make the module with, around those it would have otherwise. */
    wrap({ preMainLoop, postMainLoop }: LoopHooks): Required<LoopHooks> {
        return {
            preMainLoop: () => this.inFrame = !this.crashed && preMainLoop?.() !== false,
            postMainLoop: () => {
                this.inFrame = false;
                postMainLoop?.();
            },
        };
    }

    stop(): void { this.listening.abort(); }

    private readonly onError = ({ error }: ErrorEvent): void => {
        // Whatever the error is, a frame it got out of won't be finished. Outside of one, it's
        // the core's when it's from WebAssembly, or passed on from one of the core's threads.
        if (!this.inFrame && !(error instanceof WebAssembly.RuntimeError) && !(error instanceof ErrorEvent)) return;
        this.stop();
        this.crashed = true;
        this.onCrash(error);
    };
}
