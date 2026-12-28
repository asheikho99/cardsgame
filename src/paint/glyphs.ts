// Numerals and suit symbols as brush strokes. Real cards and target cards are painted with the
// same strokes a player can make, so a careful fake can pass for the real thing.
import { type Card, SUITS, suitIndex, suitOf, valueOf } from '../game/cards';

export const W = 200;
export const H = 280;
export const PAPER = 0xfbf1da;

export type Box = [x: number, y: number, w: number, h: number];
export type Op =
  | { t: 'b'; c: number; w: number; p: number[] } // brush: color, width, points x,y,x,y...
  | { t: 'e'; w: number; p: number[] } // eraser, down to blank card
  | { t: 'c'; r: Box } // copy
  | { t: 'x'; r: Box } // clear an area
  | { t: 'v'; x: number; y: number } // paste what was last copied
  | { t: 'm'; r: Box; x: number; y: number }; // move an area
export type Stroke = Extract<Op, { t: 'b' }>;

export function rng(seed: number) {
  let a = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIGITS: Record<number, string> = {
  1: 'M30 30L56 8L56 132',
  2: 'M20 38C22 0 82 0 80 42C78 72 34 100 18 130L84 130',
  3: 'M20 22C40 0 84 6 80 38C78 58 56 64 42 64C66 64 88 76 84 102C78 138 28 140 16 114',
  4: 'M64 132L64 8L14 92L90 92',
  5: 'M80 10L30 10L26 60C48 46 86 56 84 92C82 134 30 142 16 114',
  6: 'M74 10C40 20 18 62 20 96C22 142 84 142 84 98C82 60 34 58 21 92',
  7: 'M18 12L84 12C64 48 50 88 44 132',
  8: 'M50 64C14 52 20 8 50 8C80 8 86 52 50 64C8 78 12 132 50 132C88 132 92 78 50 64',
  9: 'M82 46C80 4 20 4 20 46C20 86 76 84 82 46C84 84 70 118 44 132',
};
type Line = [path: string, width: number];
const rays: Line[] = Array.from({ length: 8 }, (_, i) => {
  const c = Math.cos((i * Math.PI) / 4), s = Math.sin((i * Math.PI) / 4);
  return [`M${c * 26} ${s * 26}L${c * 37} ${s * 37}`, 7];
});
const SYMBOLS: Line[][] = [
  [['M0 0L.1 0', 36], ...rays],
  [['M19 -23.4A28 28 0 1 0 19 23.4', 8], ['M-4.4 -20A30 30 0 0 0 -4.4 20', 9], ['M-10 -17C-20 -8 -20 8 -10 17', 9]],
  [['M-17 17C-27 -8 -6 -28 28 -31', 7], ['M-17 17C8 27 28 6 28 -31', 7], ['M-9 9L12 -15', 21], ['M10 -10L21 -23', 12], ['M-15 15L-31 33', 6]],
  [['M-14 2C-10 -16 2 -28 14 -34', 6], ['M18 4C20 -12 18 -26 14 -34', 6], ['M-15 14L-14.9 14', 28], ['M17 18L17.1 18', 28]],
];

const sampled = new Map<string, [number, number][]>();
function sample(d: string) {
  let out = sampled.get(d);
  if (!out) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('d', d);
    const len = el.getTotalLength(), n = Math.max(1, Math.round(len / 6));
    out = Array.from({ length: n + 1 }, (_, i) => { const p = el.getPointAtLength((len * i) / n); return [p.x, p.y]; });
    sampled.set(d, out);
  }
  return out;
}

// shake: how unsteady the hand is
function glyph(lines: Line[], ink: number, cx: number, cy: number, ox: number, oy: number, scale: number, shake: number, r: () => number): Stroke[] {
  const g = () => r() * 2 - 1;
  const size = scale * (1 + g() * 0.018 * shake), turn = (g() * 1.3 * shake * Math.PI) / 180;
  const tx = cx + g() * 1.3 * shake, ty = cy + g() * 1.3 * shake, cos = Math.cos(turn) * size, sin = Math.sin(turn) * size;
  return lines.map(([d, w]) => {
    const f1 = 0.25 + r() * 0.3, f2 = 0.25 + r() * 0.3, a = r() * 6, b = r() * 6, amp = 0.55 * shake;
    const p = sample(d).flatMap(([x, y], i) => {
      const X = x - ox + Math.sin(i * f1 + a) * amp, Y = y - oy + Math.sin(i * f2 + b) * amp;
      return [tx + X * cos - Y * sin, ty + X * sin + Y * cos];
    });
    return { t: 'b', c: ink, w: Math.max(2, Math.round(w * scale * (1 + g() * 0.035 * shake))), p };
  });
}

export function cardArt(card: Card, shake: number, seed: number): Stroke[] {
  const r = rng(seed), ink = suitOf(card).ink, symbol = SYMBOLS[suitIndex(card) % SUITS.length]!;
  return [
    ...glyph([[DIGITS[valueOf(card)]!, 17]], ink, 100, 140, 51, 70, 1, shake, r),
    ...glyph(symbol, ink, 38, 44, 0, 0, 0.78, shake, r),
    ...glyph(symbol, ink, 162, 236, 0, 0, 0.78, shake, r),
  ];
}
