import { ACCENTS, DEFAULT_ACCENT } from '@/types';

/** Relative luminance (WCAG) of a #rrggbb colour. */
function luminance(hex: string): number {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text colour that reads on a solid fill of `hex`: white, or black on the bright accents. */
export const textOn = (hex: string): string => luminance(hex) > 0.36 ? '#000000' : '#ffffff';

/** The :root rule setting the accent tokens. The background palettes live in globals.css. */
export function accentCss(accentName: string): string {
    const accent = ACCENTS[accentName] ?? ACCENTS[DEFAULT_ACCENT];
    return `:root{--accent:${accent};--on-accent:${textOn(accent)}}`;
}
