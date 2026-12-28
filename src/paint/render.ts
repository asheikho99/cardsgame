// Draws cards and painting operations. The same operations give the same picture on every screen.
import type { Card } from '../game/cards';
import { type Box, H, type Op, PAPER, STAMP, W, cardArt, stampArt } from './glyphs';
import { simplify, snap, unpack } from './pack';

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
}

/** The side of the square that faces are drawn on. */
export const FACE = 200;
/** Reads a packed face. It comes from another player, so anything that is not a stroke is left out. */
export const strokesOf = (face: string) => (face ? unpack(face)?.ops ?? [] : []).filter((op): op is Extract<Op, { p: number[] }> => 'p' in op);
export function faceCanvas(strokes: readonly Extract<Op, { p: number[] }>[]) {
  const c = blankCanvas(FACE * PX, FACE * PX), x = context(c);
  x.scale(PX, PX);
  x.beginPath();
  x.roundRect(0, 0, FACE, FACE, 34);
  x.fillStyle = hex(PAPER);
  x.fill();
  x.globalCompositeOperation = 'source-atop'; // paint stays inside the round corners
  for (const s of strokes) drawStroke(x, s);
  return c;
}
const faceImages = new Map<string, string>();
/** A drawn face as an image address, or empty text when there is none. */
export function faceImage(face: string) {
  let image = faceImages.get(face);
  if (image === undefined) {
    const strokes = strokesOf(face);
    faceImages.set(face, image = strokes.length ? faceCanvas(strokes).toDataURL() : '');
  }
  return image;
}

export function cutOut(from: HTMLCanvasElement, [x, y, w, h]: Box) {
  const c = blankCanvas(w * PX, h * PX);
  context(c).drawImage(from, -x * PX, -y * PX);
  return c;
}
export function clearBox(x: CanvasRenderingContext2D, r: Box) { x.fillStyle = hex(PAPER); x.fillRect(...r); }

/** Draws a cut-out piece with its top left corner at x, y, turned by `a` degrees around its middle. */
export function place(ctx: CanvasRenderingContext2D, piece: HTMLCanvasElement, x: number, y: number, a: number) {
  const w = piece.width / PX, h = piece.height / PX;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((a * Math.PI) / 180);
  ctx.drawImage(piece, -w / 2, -h / 2, w, h);
  ctx.restore();
}

const stamps = new Map<number, HTMLCanvasElement>();
/** A ready-made symbol without any card behind it. */
export function stampPiece(suit: number, way: number) {
  const key = suit * 256 + way;
  let c = stamps.get(key);
  if (!c) {
    c = blankCanvas(STAMP.w * PX, STAMP.h * PX);
    const x = context(c);
    x.scale(PX, PX);
    for (const s of stampArt(suit, way)) drawStroke(x, { ...s, p: simplify(snap(s.p)) });
    stamps.set(key, c);
  }
  return c;
}

/** Runs one operation and returns what is on the clipboard after it. */
export function applyOp(canvas: HTMLCanvasElement, op: Op, clip: HTMLCanvasElement | null): HTMLCanvasElement | null {
  const x = context(canvas);
  switch (op.t) {
    case 'b': case 'e': drawStroke(x, op); break;
    case 'c': return cutOut(canvas, op.r);
    case 'x': clearBox(x, op.r); break;
    case 's': place(x, stampPiece(op.k, op.n), op.x, op.y, op.a); break;
    case 'v': if (clip) place(x, clip, op.x, op.y, op.a); break;
    case 'm': { const piece = cutOut(canvas, op.r); clearBox(x, op.r); place(x, piece, op.x, op.y, op.a); }
  }
  return clip;
}

const cache = new Map<Card, HTMLCanvasElement>();
/** A card as dealt. It goes through the same steps as a player's strokes, and the card under it is as blank as the eraser leaves it. */
export function freshCard(card: Card) {
  let c = cache.get(card);
  if (!c) {
    c = blankCanvas();
    const x = context(c);
    x.scale(PX, PX);
    clearBox(x, [0, 0, W, H]);
    for (const s of cardArt(card)) drawStroke(x, { ...s, p: simplify(snap(s.p)) });
    if (cache.size > 200) cache.clear();
    cache.set(card, c);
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
