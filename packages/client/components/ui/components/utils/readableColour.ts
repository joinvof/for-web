import { createSignal } from "solid-js";

/**
 * Current theme, set from the app shell (kept here to avoid importing the
 * state store into UI components, which creates an import cycle)
 */
const [themeInfo, setThemeInfo] = createSignal({
  darkMode: true,
  highContrast: false,
});
export { setThemeInfo as setRoleColourTheme };

/**
 * Role colour adjusted for the current theme
 */
export function themedRoleColour(colour?: string) {
  const { darkMode, highContrast } = themeInfo();
  return readableColour(colour, darkMode, highContrast);
}

/**
 * VOF: adjust a role colour so names stay readable on the current theme.
 * Bright colours are darkened in Light mode and dark colours lightened in
 * Dark mode, keeping the hue, until they reach a readable contrast.
 */
export function readableColour(
  colour: string | undefined,
  darkMode: boolean,
  highContrast: boolean,
): string | undefined {
  const rgb = parseHex(colour);
  if (!rgb) return colour;

  // backgrounds the names sit on: white surfaces / darkest navy surfaces
  const background = darkMode
    ? highContrast
      ? [0, 0, 0]
      : [6, 14, 34]
    : [255, 255, 255];
  const target = highContrast ? 7 : 4.5;

  if (contrast(rgb, background) >= target) return colour;

  const [h, s, l0] = toHsl(rgb);
  let l = l0;
  for (let i = 0; i < 50; i++) {
    l = darkMode ? Math.min(1, l + 0.02) : Math.max(0, l - 0.02);
    const next = fromHsl(h, s, l);
    if (contrast(next, background) >= target || l <= 0 || l >= 1) {
      return `rgb(${next.map(Math.round).join(", ")})`;
    }
  }

  return colour;
}

function parseHex(colour?: string): number[] | undefined {
  const m = colour?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return;
  const hex =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function luminance([r, g, b]: number[]) {
  const f = (c: number) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: number[], b: number[]) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function toHsl([r, g, b]: number[]): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): number[] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)].map((v) => v * 255);
}
