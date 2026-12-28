import { useRef, useState } from 'react';
import { getGames } from '@/lib/library/library';

/** The duck's choice of game. `picked` is the one it chose last, until `done`, or its page (`openId`) is left. */
export function useGamePick(openId: number | undefined) {
    const [picked, setPicked] = useState<number | null>(null);
    const last = useRef<number | null>(null);

    const [wasOpen, setWasOpen] = useState(openId);
    if (openId !== wasOpen) {
        setWasOpen(openId);
        if (openId === undefined) setPicked(null);
    }

    /** Any game but the last one picked, unless it's the only one. */
    const pick = (): number => {
        const games = getGames();
        const others = games.filter(g => g.id !== last.current);
        const choices = others.length ? others : games;
        const { id } = choices[Math.floor(Math.random() * choices.length)];
        last.current = id;
        setPicked(id);
        return id;
    };

    return { picked, pick, done: () => setPicked(null) };
}
