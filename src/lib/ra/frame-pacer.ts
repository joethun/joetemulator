// Decides when to show each picture of a game. They arrive when the emulator is done
// with them, a few milliseconds early or late, and drawn at once the game moves
// unevenly, which shows whenever the camera turns. So each waits a little, for as long
// as pictures have lately been late, and goes up at its own time on the console's clock.

/** Frames a console draws: 59.94 or 50 a second. */
const CONSOLE_FRAME_MS = [1001 / 60, 20];
/** The game keeps up when it's this close to the console's speed. */
const SAME_SPEED = 0.05;
/** How far back to look for the pictures that were on time, and for how late the others were. */
const RECENT_MS = 900;
const LATENESS_COUNT = 300;
/** Pictures to wait for. The rest are too rare to delay all of them for. */
const ON_TIME = 0.97;
const MIN_WAIT_MS = 2;
/** Half a picture of most games. More would be felt in the controls. */
const MAX_WAIT_MS = 17;
/** How much longer or shorter than it should a picture may stay, to get from one wait to another. */
const BEND = 0.05;
/** A gap this long is a pause or a loading screen: start over. */
const GAP_MS = 250;

export class FramePacer {
    private recent: Array<{ at: number; frame: number }> = [];
    private lateness: number[] = [];
    private due = 0;

    /** When to show the picture of the console's `frame`, which arrived now, at `at`. */
    schedule(at: number, frame: number): number {
        const last = this.recent.at(-1);
        if (!last || frame <= last.frame || at - last.at > GAP_MS) {
            this.recent = [{ at, frame }];
            return this.due = at;
        }
        this.recent.push({ at, frame });
        while (at - this.recent[0].at > RECENT_MS) this.recent.shift();

        const frameMs = this.frameMs();
        const onTime = Math.min(...this.recent.map(r => r.at - r.frame * frameMs));
        this.lateness.push(at - frame * frameMs - onTime);
        if (this.lateness.length > LATENESS_COUNT) this.lateness.shift();
        const sorted = [...this.lateness].sort((a, b) => a - b);
        const wait = Math.min(Math.max(sorted[Math.floor((sorted.length - 1) * ON_TIME)] + 1, MIN_WAIT_MS), MAX_WAIT_MS);

        const step = (frame - last.frame) * frameMs;
        const next = this.due + step;
        const bend = step * BEND;
        const goal = Math.min(Math.max(frame * frameMs + onTime + wait, next - bend), next + bend);
        return this.due = Math.min(Math.max(goal, at), at + 1.5 * MAX_WAIT_MS);
    }

    /** How long a frame takes: as on the console, or as it lately did when the game runs slower or faster. */
    private frameMs(): number {
        const first = this.recent[0], last = this.recent[this.recent.length - 1];
        const measured = (last.at - first.at) / (last.frame - first.frame);
        const known = CONSOLE_FRAME_MS.find(ms => Math.abs(measured / ms - 1) < SAME_SPEED);
        return known ?? (this.recent.length < 8 ? CONSOLE_FRAME_MS[0] : measured);
    }
}
