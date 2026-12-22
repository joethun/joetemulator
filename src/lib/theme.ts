import { ACCENTS, DEFAULT_ACCENT } from '@/types';

/** The red, green and blue (0-255) of a #rrggbb colour. */
function channels(hex: string): number[] {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
}

/** Relative luminance (WCAG) of a #rrggbb colour. */
function luminance(hex: string): number {
    const [r, g, b] = channels(hex).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text colour that reads on a solid fill of `hex`: white, or black on the bright accents. */
export const textOn = (hex: string): string => luminance(hex) > 0.36 ? '#000000' : '#ffffff';

/** `hex` at `by` times the brightness, the same shade CSS brightness() gives. */
function brightness(hex: string, by: number): string {
    const shade = channels(hex).map(v => Math.min(255, Math.round(v * by)));
    return `#${shade.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The :root rule setting the accent tokens. The background palettes live in globals.css.
 * An accent button's hover and press are shades of their own, not a brightness() filter:
 * a filter redraws the label and nudges it as it comes and goes.
 */
export function accentCss(accentName: string): string {
    const accent = ACCENTS[accentName] ?? ACCENTS[DEFAULT_ACCENT];
    return `:root{--accent:${accent};--accent-bright:${brightness(accent, 1.1)};--accent-dim:${brightness(accent, 0.9)};--on-accent:${textOn(accent)}}`;
}
