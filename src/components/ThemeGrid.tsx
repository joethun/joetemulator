import { memo } from 'react';
import { Check } from 'lucide-react';
import { ACCENTS } from '@/types';
import { textOn } from '@/lib/theme';
import { tilt } from '@/lib/tilt';
import { stagger } from '@/components/emulator/shared';

interface ThemeGridProps {
    accent: string;
    onSelectAccent: (name: string) => void;
}

/** The phone's theme page: a grid of accent colour tiles (the background is always black). */
export const ThemeGrid = memo(({ accent, onSelectAccent }: ThemeGridProps) => (
    <section aria-labelledby="accent-colour" className="py-5 max-w-4xl metro-enter" style={{ animationDelay: '0.04s' }}>
        <h3 id="accent-colour" className="text-2xl font-light leading-tight lowercase mb-4">Accent colour</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
            {Object.entries(ACCENTS).map(([name, hex], i) => {
                const selected = accent === name;
                return (
                    <button
                        key={name}
                        type="button"
                        onClick={() => onSelectAccent(name)}
                        aria-pressed={selected}
                        aria-label={`${name} accent`}
                        {...tilt}
                        className="relative aspect-square p-2 flex flex-col justify-end text-left metro-enter outline-offset-4"
                        style={{
                            backgroundColor: hex, color: textOn(hex), animationDelay: stagger(i, 0.02),
                            boxShadow: selected ? '0 0 0 3px var(--fg)' : undefined,
                        }}
                    >
                        {selected && <Check className="absolute top-2 right-2 w-5 h-5" strokeWidth={2.5} />}
                        <span className="text-sm">{name}</span>
                    </button>
                );
            })}
        </div>
    </section>
));

ThemeGrid.displayName = 'ThemeGrid';
