// Numerals and suit symbols as brush strokes. Real cards and target cards are painted with the
// same strokes a player can make, and as unsteadily, so a fake does not stand out.
import { type Card, SUITS, isUnfinished, suitIndex, suitOf, valueOf } from '../game/cards';

export const W = 200;
export const H = 280;
export const PAPER = 0xfbf1da;

export type Box = [x: number, y: number, w: number, h: number];
export type Op =
  | { t: 'b'; c: number; w: number; p: number[] } // brush: color, width, points x,y,x,y...
  | { t: 'e'; w: number; p: number[] } // eraser, down to blank card
  | { t: 'c'; r: Box } // copy
  | { t: 'x'; r: Box } // clear an area
  | { t: 'v'; x: number; y: number; a: number } // paste what was last copied, turned by a degrees
  | { t: 'm'; r: Box; x: number; y: number; a: number } // move an area and turn it
  | { t: 's'; k: number; n: number; x: number; y: number; a: number }; // a ready-made symbol: suit k, drawn in way n (0 to 255)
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

/** Each number in the ways people write it. */
const DIGITS: Record<number, string[]> = {
  1: ['M30 30L56 8L56 132', 'M50 8L52 132', 'M28 34L54 10L54 130M30 131L80 130'],
  2: ['M20 38C22 0 82 0 80 42C78 72 34 100 18 130L84 130', 'M18 30C34 -2 84 6 78 44C74 74 40 104 16 128C34 116 58 134 86 126'],
  3: ['M20 22C40 0 84 6 80 38C78 58 56 64 42 64C66 64 88 76 84 102C78 138 28 140 16 114', 'M20 12L78 12L44 56C74 54 90 76 84 100C78 136 32 140 16 116'],
  4: ['M64 132L64 8L14 92L90 92', 'M26 10L18 74L86 72M66 34L62 132'],
  5: ['M80 10L30 10L26 60C48 46 86 56 84 92C82 134 30 142 16 114', 'M32 12L26 62C52 44 88 60 82 96C76 132 34 138 16 118M32 12L82 10'],
  6: ['M74 10C40 20 18 62 20 96C22 142 84 142 84 98C82 60 34 58 21 92', 'M62 8C34 34 16 72 20 104C26 140 82 136 82 100C80 68 36 68 22 100'],
  7: ['M18 12L84 12C64 48 50 88 44 132', 'M18 14L82 10L42 132', 'M18 14L84 12L46 132M36 72L76 70'],
  8: ['M50 64C14 52 20 8 50 8C80 8 86 52 50 64C8 78 12 132 50 132C88 132 92 78 50 64', 'M76 24C62 0 22 8 26 36C30 62 84 72 82 104C80 138 20 140 20 106C20 76 74 64 76 24'],
  9: ['M82 46C80 4 20 4 20 46C20 86 76 84 82 46C84 84 70 118 44 132', 'M80 40C70 2 20 8 20 46C22 82 74 80 80 40L78 132'],
};
type Line = [path: string, width: number];
/** Outlined and filled in with the same round brush the players have. */
const SYMBOLS: Line[][] = [
  [['M0 30C-12 18 -31 6 -30 -12C-28 -30 -5 -31 0 -13C5 -31 28 -30 30 -12C31 6 12 18 0 30', 7], ['M-19 -16L-9 -13L-21 -5L20 -7L10 -15L20 -15L18 2L-15 3L-7 12L9 11L0 20', 19]],
  [['M0 -34L23 -1L1 34L-23 1L0 -34', 7], ['M0 -21L-8 -9L9 -8L-14 1L14 2L-8 11L7 11L0 21', 15]],
  [['M-2 -20L2 -15', 25], ['M-17 5L-13 7', 25], ['M14 5L17 7', 25], ['M0 -6L0 30', 8], ['M-10 32L10 32', 6]],
  [['M0 -33C-10 -20 -31 -8 -30 8C-28 24 -6 23 0 10C6 23 28 24 30 8C31 -8 10 -20 0 -33', 7], ['M0 -22L-12 -9L12 -9L-21 0L22 1L-23 10L-10 14L10 14L23 10', 18], ['M0 6L0 31', 7], ['M-10 33L10 33', 6]],
];

const sampled = new Map<string, [number, number][][]>();
/** Points along a path, one list for each time the brush touches the card. */
function sample(d: string) {
  let out = sampled.get(d);
  if (!out) {
    out = d.split(/(?=M)/).map(part => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      el.setAttribute('d', part);
      const len = el.getTotalLength(), n = Math.max(1, Math.round(len / 5));
      return Array.from({ length: n + 1 }, (_, i): [number, number] => { const p = el.getPointAtLength((len * i) / n); return [p.x, p.y]; });
    });
    sampled.set(d, out);
  }
  return out;
}

/**
 * Draws a shape the way someone with a mouse would: a bit off in size, place and angle, bent out of shape as a whole,
 * drifting along each stroke so that loops do not quite close, and with a shaky hand.
 */
function byHand(lines: Line[], ink: number, cx: number, cy: number, ox: number, oy: number, scale: number, loose: number, r: () => number): Stroke[] {
  const g = () => r() * 2 - 1;
  const sx = scale * (1 + g() * 0.09), sy = scale * (1 + g() * 0.08), lean = g() * 0.1, turn = g() * 0.07;
  const tx = cx + g() * 5 * loose, ty = cy + g() * 5 * loose, cos = Math.cos(turn), sin = Math.sin(turn);
  const bend = Array.from({ length: 4 }, () => [0.03 + r() * 0.035, r() * 6.3, (1.5 + r() * 2.2) * loose] as const);
  const wave = (v: number, k: number) => Math.sin(v * bend[k]![0] + bend[k]![1]) * bend[k]![2];
  const thick = 1 + g() * 0.12;
  return lines.flatMap(([d, w]) => sample(d).map((points): Stroke => {
    const dx = g() * 3.4 * loose, dy = g() * 3.4 * loose, f1 = 0.5 + r() * 0.5, f2 = 0.5 + r() * 0.5, a = r() * 6.3, b = r() * 6.3;
    const p = points.flatMap(([x, y], i) => {
      const far = i / points.length, X = (x - ox) * sx + (y - oy) * lean, Y = (y - oy) * sy;
      const bx = X + wave(Y, 0) + wave(X, 1) + dx * far + Math.sin(i * f1 + a) * 0.6 + g() * 0.45;
      const by = Y + wave(X, 2) + wave(Y, 3) + dy * far + Math.sin(i * f2 + b) * 0.6 + g() * 0.45;
      return [tx + bx * cos - by * sin, ty + bx * sin + by * cos];
    });
    return { t: 'b', c: ink, w: Math.max(2, Math.round(w * scale * thick)), p };
  }));
}

const SYMBOL_SIZE = 0.8, SYMBOL_LOOSE = 0.6;
/** The room a ready-made symbol takes up, and where its top left corner goes to sit where the printed ones do. */
export const STAMP = { w: 72, h: 76, corners: [[2, 7], [126, 197]] } as const;
/** A ready-made symbol, drawn just like the printed ones so that it does not stand out. */
export const stampArt = (suit: number, way: number): Stroke[] =>
  byHand(SYMBOLS[suit]!, SUITS[suit]!.ink, STAMP.w / 2, STAMP.h / 2, 0, 0, SYMBOL_SIZE, SYMBOL_LOOSE, rng(500_000 + suit * 256 + way));

/** Only the first part of a drawing, as if someone stopped halfway. */
function begun(art: Stroke[], r: () => number): Stroke[] {
  const amount = art.length * (0.3 + r() * 0.4), whole = Math.floor(amount), next = art[whole];
  const points = next ? Math.floor((next.p.length / 2) * (amount - whole)) : 0;
  return [...art.slice(0, whole), ...(next && points > 1 ? [{ ...next, p: next.p.slice(0, points * 2) }] : [])];
}

export function cardArt(card: Card): Stroke[] {
  const r = rng(card + 1), ink = suitOf(card).ink, symbol = SYMBOLS[suitIndex(card) % SUITS.length]!, ways = DIGITS[valueOf(card)]!;
  const corner = (x: number, y: number) => byHand(symbol, ink, x, y, 0, 0, SYMBOL_SIZE, SYMBOL_LOOSE, r);
  let first = corner(38, 45), second = corner(162, 235);
  if (isUnfinished(card)) {
    const which = Math.floor(r() * 4); // one of the two, or both
    if (which !== 1) first = begun(first, r);
    if (which !== 0) second = begun(second, r);
  }
  return [...byHand([[ways[Math.floor(r() * ways.length)]!, 17]], ink, 100, 140, 51, 70, 1, 1, r), ...first, ...second];
}
