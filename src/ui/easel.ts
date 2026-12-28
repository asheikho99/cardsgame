// The painting tools. Everything done here is kept as a list of operations, which is what the others receive.
import type { Card } from '../game/cards';
import { type Box, H, type Op, W } from '../paint/glyphs';
import { pack, simplify, snap, unpack } from '../paint/pack';
import { PX, applyOp, blankCanvas, clearBox, context, cutOut, drawStroke, hex, paintedCard } from '../paint/render';
import { PALETTE } from './colors';
import { h } from './dom';

export interface Work { ops: Op[]; brush: number } // brush: seconds spent working on the card
type Tool = 'b' | 'e' | 's';
type Point = [x: number, y: number];
/** A piece that is being placed: cut out of the card (m), or pasted (v). */
type Floating = { t: 'm'; r: Box; piece: HTMLCanvasElement; x: number; y: number } | { t: 'v'; piece: HTMLCanvasElement; x: number; y: number };

const FULL = 58_000; // the rules refuse pictures over 60,000 characters
const half = (n: number) => Math.round(n * 2) / 2;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const inside = ([x, y]: Point, [bx, by, bw, bh]: Box) => x >= bx && y >= by && x <= bx + bw && y <= by + bh;
/** The part of a box that lies on the card, or null when too little is left to grab. */
function onCard([x, y, w, h_]: Box): Box | null {
  const l = clamp(x, 0, W), t = clamp(y, 0, H), r = clamp(x + w, 0, W), b = clamp(y + h_, 0, H);
  return r - l >= 4 && b - t >= 4 ? [l, t, r - l, b - t] : null;
}

export function createEasel(card: Card, start: Work, onBusy: (on: boolean) => void) {
  let ops = start.ops, worked = start.brush * 1000;
  let { canvas: done, clip } = paintedCard(card, ops);
  const history: Op[][] = [];
  let tool: Tool = 'b', color: number = PALETTE[20];
  const widths = { b: 17, e: 36 };
  let stroke: number[] | null = null, floating: Floating | null = null, selection: Box | null = null;
  let drag: { from: Point; was: Point | null } | null = null; // was: where the floating piece started, or null for a new selection
  let downAt = 0, toldBusy = 0;

  const view = blankCanvas(), vx = context(view);
  vx.scale(PX, PX);
  view.setAttribute('aria-label', 'The card you are painting');
  const marquee = h('div', { class: 'marquee', hidden: true }), ring = h('div', { class: 'ring', hidden: true });
  const frame = h('div', { class: 'sheet' }, view, marquee, ring);
  const note = h('p', { class: 'note', role: 'status' });

  function redraw() {
    vx.drawImage(done, 0, 0, W, H);
    if (floating) {
      if (floating.t === 'm') clearBox(vx, floating.r);
      vx.drawImage(floating.piece, floating.x, floating.y, floating.piece.width / PX, floating.piece.height / PX);
    }
    if (stroke) drawStroke(vx, currentStroke(snap(stroke)));
    const box: Box | null = floating ? [floating.x, floating.y, floating.piece.width / PX, floating.piece.height / PX] : selection;
    marquee.hidden = !box;
    if (box) marquee.style.cssText = `left:${(box[0] / W) * 100}%;top:${(box[1] / H) * 100}%;width:${(box[2] / W) * 100}%;height:${(box[3] / H) * 100}%`;
    refreshButtons();
  }
  const currentStroke = (p: number[]): Extract<Op, { p: number[] }> => (tool === 'e' ? { t: 'e', w: widths.e, p } : { t: 'b', c: color, w: widths.b, p });

  function commit(painted: Op) {
    const op = unpack(pack(card, [painted]))?.ops[0] ?? painted; // exactly what the others will be sent
    const next = [...ops, op];
    if (pack(card, next).length > FULL) { note.textContent = 'This card can’t hold any more paint. Undo something first.'; return; }
    note.textContent = '';
    if (op.t !== 'c') history.push(ops); // copying changes nothing you can see, so undo skips it
    ops = next;
    clip = applyOp(done, op, clip);
  }
  /** Puts a floating piece down for good. */
  function settle() {
    const f = floating;
    if (!f) return;
    floating = null;
    selection = onCard([f.x, f.y, f.piece.width / PX, f.piece.height / PX]);
    if (f.t === 'v') commit({ t: 'v', x: f.x, y: f.y });
    else if (f.x !== f.r[0] || f.y !== f.r[1]) commit({ t: 'm', r: f.r, x: f.x, y: f.y });
  }
  function load(next: Op[]) {
    ops = next;
    ({ canvas: done, clip } = paintedCard(card, ops));
    floating = null; selection = null; note.textContent = '';
    redraw();
  }

  // ---- the buttons ---------------------------------------------------------

  function undo() {
    if (floating) { floating = null; redraw(); return; }
    const before = history.pop();
    if (before) load(before);
  }
  function startOver() {
    if (!ops.length && !floating) return;
    history.push(ops);
    load([]);
  }
  function copy() {
    settle();
    if (selection) { commit({ t: 'c', r: selection }); note.textContent = 'Copied.'; }
    redraw();
  }
  function paste() {
    settle();
    if (!clip) return;
    pick('s');
    const w = clip.width / PX, h_ = clip.height / PX;
    // Next to where it was copied from, so that it is easy to see and grab.
    const [x, y] = selection ? [selection[0] + 12, selection[1] + 12] : [(W - w) / 2, (H - h_) / 2];
    floating = { t: 'v', piece: clip, x: half(clamp(x, 0, W - w)), y: half(clamp(y, 0, H - h_)) };
    selection = null;
    note.textContent = 'Drag it into place.';
    redraw();
  }
  function clearSelection() {
    if (floating?.t === 'v') floating = null;
    else if (selection) { commit({ t: 'x', r: selection }); selection = null; }
    redraw();
  }
  function pick(t: Tool) {
    settle();
    tool = t;
    if (t !== 's') selection = null;
    ring.hidden = true;
    frame.dataset.tool = t;
    for (const [key, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(key === t));
    if (t !== 's') { size.value = String(widths[t]); sizeText.textContent = size.value; }
    size.disabled = t === 's';
    redraw();
  }
  function pickColor(c: number) {
    color = c;
    for (const s of swatches) s.setAttribute('aria-pressed', String(Number(s.dataset.c) === c));
    custom.parentElement!.classList.toggle('on', !PALETTE.some(p => p === c));
    if (tool !== 'b') pick('b');
  }

  const button = (text: string, keys: string, run: () => void) => h('button', { type: 'button', title: keys, onclick: run }, text);
  const toolButtons: Record<Tool, HTMLButtonElement> = {
    b: button('Brush', 'B', () => pick('b')), e: button('Eraser', 'E', () => pick('e')), s: button('Select', 'S', () => pick('s')),
  };
  const sizeText = h('output', {});
  const size = h('input', { type: 'range', min: 2, max: 60, 'aria-label': 'Size', oninput: () => { if (tool !== 's') widths[tool] = Number(size.value); sizeText.textContent = size.value; } });
  const swatches = PALETTE.map(c => h('button', { type: 'button', class: 'swatch', 'data-c': c, style: `--c:${hex(c)}`, title: hex(c), 'aria-label': `Color ${hex(c)}`, onclick: () => pickColor(c) }));
  const custom = h('input', { type: 'color', value: '#d06a8c', oninput: () => pickColor(parseInt(custom.value.slice(1), 16)) });
  const copyButton = button('Copy', 'Ctrl+C', copy), pasteButton = button('Paste', 'Ctrl+V', paste), clearButton = button('Clear', 'Delete', clearSelection);
  const undoButton = button('Undo', 'Ctrl+Z', undo), overButton = button('Start over', '', startOver);
  const tools = h('div', { class: 'tools' },
    h('div', { class: 'seg' }, toolButtons.b, toolButtons.e, toolButtons.s),
    h('label', { class: 'size' }, 'Size', size, sizeText),
    h('div', { class: 'palette' }, ...swatches),
    h('label', { class: 'custom' }, custom, 'Mix your own color'),
    h('div', { class: 'seg' }, copyButton, pasteButton, clearButton),
    h('div', { class: 'seg' }, undoButton, overButton),
    note);
  function refreshButtons() {
    copyButton.disabled = !selection && !floating;
    clearButton.disabled = !selection && floating?.t !== 'v';
    pasteButton.disabled = !clip;
    undoButton.disabled = !history.length && !floating;
    overButton.disabled = !ops.length && !floating;
  }

  // ---- the pointer ------------------------------------------------------------

  const spot = (e: PointerEvent): Point => {
    const r = view.getBoundingClientRect();
    return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height];
  };
  function busy() {
    const now = performance.now();
    if (now - toldBusy > 600) { toldBusy = now; onBusy(true); }
  }
  function moveRing(e: PointerEvent) {
    ring.hidden = tool === 's' || e.pointerType === 'touch';
    if (ring.hidden || tool === 's') return;
    const [x, y] = spot(e);
    ring.style.cssText = `left:${(x / W) * 100}%;top:${(y / H) * 100}%;width:${(widths[tool] / W) * 100}%`;
  }
  view.addEventListener('pointerdown', e => {
    if (e.button !== 0 || downAt) return;
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    downAt = performance.now();
    busy();
    const p = spot(e);
    if (tool !== 's') stroke = [...p];
    else {
      const f = floating, area: Box | null = f ? [f.x, f.y, f.piece.width / PX, f.piece.height / PX] : selection;
      if (area && inside(p, area)) {
        if (!f) floating = { t: 'm', r: area, piece: cutOut(done, area), x: area[0], y: area[1] };
        drag = { from: p, was: [area[0], area[1]] };
      } else {
        settle();
        selection = null;
        drag = { from: p, was: null };
      }
    }
    redraw();
  });
  view.addEventListener('pointermove', e => {
    moveRing(e);
    if (!downAt) return;
    busy();
    if (stroke) for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) stroke.push(...spot(c));
    else if (drag) {
      const [x, y] = spot(e), { from, was } = drag;
      if (was && floating) {
        floating.x = half(clamp(was[0] + x - from[0], -50, W));
        floating.y = half(clamp(was[1] + y - from[1], -50, H));
      } else selection = onCard([half(Math.min(x, from[0])), half(Math.min(y, from[1])), half(Math.abs(x - from[0])), half(Math.abs(y - from[1]))]);
    }
    redraw();
  });
  function release() {
    if (!downAt) return;
    worked += performance.now() - downAt;
    downAt = 0; toldBusy = 0;
    onBusy(false);
    const s = stroke;
    stroke = null;
    if (s) commit(currentStroke(simplify(snap(s))));
    if (drag?.was && floating?.t === 'm') settle();
    drag = null;
    redraw();
  }
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', release);
  view.addEventListener('pointerleave', () => { ring.hidden = true; });

  function key(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    const run = e.ctrlKey || e.metaKey ? { z: undo, c: copy, v: paste }[k]
      : e.altKey ? undefined
      : { b: () => pick('b'), e: () => pick('e'), s: () => pick('s'), delete: clearSelection, backspace: clearSelection }[k];
    if (!run || downAt) return;
    e.preventDefault();
    run();
  }
  addEventListener('keydown', key);

  pick('b');
  pickColor(color);

  return {
    frame, tools,
    stop() { release(); removeEventListener('keydown', key); },
    /** What has been painted so far, with anything still in the air put down first. */
    work(): Work { release(); settle(); redraw(); return { ops, brush: worked / 1000 }; },
    picture(): string { return ops.some(op => op.t !== 'c') ? pack(card, ops) : ''; },
  };
}
export type Easel = ReturnType<typeof createEasel>;
