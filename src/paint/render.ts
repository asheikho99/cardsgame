// Draws cards and painting operations. The same operations give the same picture on every screen.
import type { Card } from '../game/cards';
import { type Box, H, type Op, PAPER, W, cardArt, rng } from './glyphs';

export const PX = 2; // canvas pixels per card unit
export const hex = (n: number) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');

export function blankCanvas(w = W * PX, h = H * PX) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
export const context = (c: HTMLCanvasElement) => c.getContext('2d')!;

/**
 * Fills long straight parts with points no more than 4 units apart. The smoothing in trace() then only softens
 * a corner. Without this, a stroke stored with few points would bulge away from where it was painted.
 */
export function dense(p: number[]): number[] {
  const out = p.slice(0, 2);
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2]!, ay = p[i - 1]!, dx = p[i]! - ax, dy = p[i + 1]! - ay, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
    for (let k = 1; k <= n; k++) out.push(ax + (dx * k) / n, ay + (dy * k) / n);
  }
  return out;
}

function trace(x: CanvasRenderingContext2D, points: number[]) {
  const p = dense(points);
  x.beginPath();
  x.moveTo(p[0]!, p[1]!);
  if (p.length < 4) { x.lineTo(p[0]! + 0.01, p[1]!); return; }
  for (let i = 2; i < p.length - 2; i += 2) x.quadraticCurveTo(p[i]!, p[i + 1]!, (p[i]! + p[i + 2]!) / 2, (p[i + 1]! + p[i + 3]!) / 2);
  x.lineTo(p[p.length - 2]!, p[p.length - 1]!);
}

export function drawStroke(x: CanvasRenderingContext2D, op: Extract<Op, { p: number[] }>) {
  if (op.p.length < 2) return;
  x.lineCap = x.lineJoin = 'round';
  x.strokeStyle = hex(op.t === 'e' ? PAPER : op.c);
  x.lineWidth = op.w;
  trace(x, op.p);
  x.stroke();
  if (op.t !== 'b' || op.w <= 5 || op.p.length <= 4) return;
  x.strokeStyle = 'rgba(255,255,255,.17)'; // dry bristle marks
  x.lineWidth = Math.max(0.7, op.w * 0.07);
  for (const k of [-0.27, 0.2]) {
    x.save();
    x.translate(op.w * k, op.w * k * 0.4);
    trace(x, op.p);
    x.stroke();
    x.restore();
  }
}

export function cutOut(from: HTMLCanvasElement, [x, y, w, h]: Box) {
  const c = blankCanvas(w * PX, h * PX);
  context(c).drawImage(from, -x * PX, -y * PX);
  return c;
}
export function clearBox(x: CanvasRenderingContext2D, r: Box) { x.fillStyle = hex(PAPER); x.fillRect(...r); }

/** Runs one operation and returns what is on the clipboard after it. */
export function applyOp(canvas: HTMLCanvasElement, op: Op, clip: HTMLCanvasElement | null): HTMLCanvasElement | null {
  const x = context(canvas);
  switch (op.t) {
    case 'b': case 'e': drawStroke(x, op); break;
    case 'c': return cutOut(canvas, op.r);
    case 'x': clearBox(x, op.r); break;
    case 'v': if (clip) x.drawImage(clip, op.x, op.y, clip.width / PX, clip.height / PX); break;
    case 'm': { const piece = cutOut(canvas, op.r); clearBox(x, op.r); x.drawImage(piece, op.x, op.y, op.r[2], op.r[3]); }
  }
  return clip;
}

const cache = new Map<string, HTMLCanvasElement>();
/** A card as dealt. Real cards are a little unsteady too, so a wobbly line proves nothing. */
export function freshCard(card: Card, shake = 1.7) {
  const key = `${card}/${shake}`;
  let c = cache.get(key);
  if (!c) {
    c = blankCanvas();
    const x = context(c), r = rng(card + 7);
    x.scale(PX, PX);
    clearBox(x, [0, 0, W, H]);
    x.fillStyle = 'rgba(122,88,38,.13)'; // flecks in the card, which the eraser takes away
    for (let i = 0; i < 90; i++) x.fillRect(r() * W, r() * H, 1 + r(), 1);
    for (const s of cardArt(card, shake, card + 1)) drawStroke(x, s);
    if (cache.size > 200) cache.clear();
    cache.set(key, c);
  }
  return c;
}

export function paintedCard(card: Card, ops: readonly Op[]) {
  const canvas = blankCanvas(), x = context(canvas);
  x.drawImage(freshCard(card), 0, 0);
  x.scale(PX, PX);
  let clip: HTMLCanvasElement | null = null;
  for (const op of ops) clip = applyOp(canvas, op, clip);
  return { canvas, clip };
}
