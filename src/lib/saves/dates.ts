import type { SaveState } from '@/lib/saves/store';
import { groupBy } from '@/lib/utils';

export function fmtTime(d: Date | null): string {
    if (!d) return 'Unknown';
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

const DAY_MS = 86400000;

export function groupByDay(states: SaveState[]): Array<{ label: string; items: SaveState[] }> {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const labelFor = (s: SaveState): string => {
        if (!s.savedAt) return 'Unknown';
        const day = new Date(s.savedAt.getFullYear(), s.savedAt.getMonth(), s.savedAt.getDate()).getTime();
        return day === today ? 'Today'
            : day === today - DAY_MS ? 'Yesterday'
            : s.savedAt.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
    };
    return Array.from(groupBy(states, labelFor), ([label, items]) => ({ label, items }));
}
