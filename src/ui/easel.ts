// The painting tools. Everything done here is kept as a list of operations, which is what the others receive.
import { type Card, SUITS, isUnfinished } from '../game/cards';
import { type Box, H, type Op, STAMP, W, stampArt } from '../paint/glyphs';
import { pack, simplify, snap, unpack } from '../paint/pack';
import { PX, applyOp, blankCanvas, clearBox, context, cutOut, drawStroke, hex, paintedCard, place, stampPiece } from '../paint/render';
import { POTS } from './colors';
import { copyCanvas, h } from './dom';

type Tool = 'b' | 'e' | 's';
type Point = [x: number, y: number];
/** A piece that is being placed, turned by a degrees: cut out of the card (m), pasted (v), or a ready-made symbol (s). It stays loose until something else is done. */
type Floating = { piece: HTMLCanvasElement; x: number; y: number; a: number } & ({ t: 'm'; r: Box } | { t: 'v' } | { t: 's'; k: number; n: number });

const HINT = 'Drag it to move it. Pull the round handle to turn it.';
const SPOILED = 'This was the right card, but with paint on it, it’s a fake. Undo everything to make it real again.';
const FULL = 58_000; // the rules refuse pictures over 60,000 characters
const half = (n: number) => Math.round(n * 2) / 2;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const boxOf = (f: Floating): Box => [f.x, f.y, f.piece.width / PX, f.piece.height / PX];
/** The box to show and to grab: tight around a ready-made symbol, whose piece has room to spare. It has the same middle, so it turns along. */
function grip(f: Floating): Box {
  const box = boxOf(f);
  if (f.t !== 's') return box;
  const [cx, cy] = middle(box);
  let w = 0, h_ = 0;
  for (const s of stampArt(f.k, f.n)) s.p.forEach((v, i) => { if (i % 2) h_ = Math.max(h_, Math.abs(v - STAMP.h / 2) + s.w / 2); else w = Math.max(w, Math.abs(v - STAMP.w / 2) + s.w / 2); });
  w = Math.min(Math.ceil(w) + 1, STAMP.w / 2); h_ = Math.min(Math.ceil(h_) + 1, STAMP.h / 2);
  return [cx - w, cy - h_, w * 2, h_ * 2];
}
/** A little around the piece counts as well, so that it is hard to miss. */
const near = (p: Point, [x, y, w, h_]: Box, a: number) => inside(p, [x - 7, y - 7, w + 14, h_ + 14], a);
const middle = ([x, y, w, h_]: Box): Point => [x + w / 2, y + h_ / 2];
function inside([x, y]: Point, box: Box, a: number) {
  const [cx, cy] = middle(box), t = (-a * Math.PI) / 180, dx = x - cx, dy = y - cy;
  return Math.abs(dx * Math.cos(t) - dy * Math.sin(t)) <= box[2] / 2 && Math.abs(dx * Math.sin(t) + dy * Math.cos(t)) <= box[3] / 2;
}
/** The upright box around a turned one. */
function around(box: Box, a: number): Box {
  const [cx, cy] = middle(box), t = (a * Math.PI) / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  const w = half(box[2] * c + box[3] * s), h_ = half(box[2] * s + box[3] * c);
  return [half(cx - w / 2), half(cy - h_ / 2), w, h_];
}
/** The part of a box that lies on the card, or null when too little is left to grab. */
function onCard([x, y, w, h_]: Box): Box | null {
  const l = clamp(x, 0, W), t = clamp(y, 0, H), r = clamp(x + w, 0, W), b = clamp(y + h_, 0, H);
  return r - l >= 4 && b - t >= 4 ? [l, t, r - l, b - t] : null;
}

/**
 * matches: this is the card that is asked for, so painting on it would spoil it.
 * theirs: the paint is another player's, so there must be no way to get underneath it.
 */
export function createEasel(card: Card, start: Op[], matches: boolean, theirs = false) {
  let ops = start;
  let { canvas: done, clip } = paintedCard(card, ops);
  if (theirs) clip = null; // what they copied may show the card as it was
  const bare = theirs ? start : [];
  const history: Op[][] = [];
  let tool: Tool = 'b', color: number = POTS[0]![1];
  const widths = { b: 17, e: 36 };
  let stroke: number[] | null = null, floating: Floating | null = null, selection: Box | null = null;
  let drag: { from: Point; was: Point | null } | null = null; // was: where the floating piece started, or null for a new selection
  let down = false, corner = 0; // corner: where the next ready-made symbol lands

  const view = blankCanvas(), vx = context(view);
  vx.scale(PX, PX);
  view.setAttribute('aria-label', 'The card you are painting');
  const knob = h('div', { class: 'knob', title: 'Drag to turn' }), marquee = h('div', { class: 'marquee', hidden: true }, knob), ring = h('div', { class: 'ring', hidden: true });
  const frame = h('div', { class: 'sheet' }, view, marquee, ring);
  const note = h('p', { class: 'note', role: 'status' });

  function redraw() {
    vx.drawImage(done, 0, 0, W, H);
    if (floating) {
      if (floating.t === 'm') clearBox(vx, floating.r);
      place(vx, floating.piece, floating.x, floating.y, floating.a);
    }
    if (stroke) drawStroke(vx, currentStroke(snap(stroke)));
    const box = floating ? grip(floating) : selection;
    marquee.hidden = !box;
    if (box) marquee.style.cssText = `left:${(box[0] / W) * 100}%;top:${(box[1] / H) * 100}%;width:${(box[2] / W) * 100}%;height:${(box[3] / H) * 100}%;transform:rotate(${floating?.a ?? 0}deg)`;
    refreshButtons();
  }
  const currentStroke = (p: number[]): Extract<Op, { p: number[] }> => (tool === 'e' ? { t: 'e', w: widths.e, p } : { t: 'b', c: color, w: widths.b, p });

  function commit(painted: Op) {
    const op = unpack(pack(card, [painted]))?.ops[0] ?? painted; // exactly what the others will be sent
    const next = [...ops, op];
    if (pack(card, next).length > FULL) { note.textContent = 'This card can’t hold any more paint. Undo something first.'; return; }
    note.textContent = matches && op.t !== 'c' ? SPOILED : '';
    if (op.t !== 'c') history.push(ops); // copying changes nothing you can see, so undo skips it
    ops = next;
    clip = applyOp(done, op, clip);
  }
  /** Puts a floating piece down for good. */
  function settle() {
    const f = floating;
    if (!f) return;
    floating = null;
    selection = onCard(around(grip(f), f.a));
    if (f.t === 'v') commit({ t: 'v', x: f.x, y: f.y, a: f.a });
    else if (f.t === 's') commit({ t: 's', k: f.k, n: f.n, x: f.x, y: f.y, a: f.a });
    else if (f.x !== f.r[0] || f.y !== f.r[1] || f.a) commit({ t: 'm', r: f.r, x: f.x, y: f.y, a: f.a });
  }
  /** Picks up what is selected, so it can be moved and turned. */
  function lift(): Floating | null {
    if (!floating && selection) floating = { t: 'm', r: selection, piece: cutOut(done, selection), x: selection[0], y: selection[1], a: 0 };
    return floating;
  }
  function turn(f: Floating, a: number) { f.a = ((Math.round(a) % 360) + 360) % 360; }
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
    if (ops.length === bare.length && !floating) return;
    history.push(ops);
    load(bare);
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
    floating = { t: 'v', piece: clip, x: half(clamp(x, 0, W - w)), y: half(clamp(y, 0, H - h_)), a: 0 };
    selection = null;
    note.textContent = HINT;
    redraw();
  }
  /** Its middle stays on the card, so that it can always be grabbed again. */
  function moveTo(f: Floating, x: number, y: number) {
    const [, , w, h_] = boxOf(f);
    f.x = half(clamp(x, Math.max(-50, -w / 2), W - w / 2));
    f.y = half(clamp(y, Math.max(-50, -h_ / 2), H - h_ / 2));
  }
  /** Puts a ready-made symbol where the printed ones go: first the top left corner, then the bottom right. */
  function stamp(k: number) {
    pick('s');
    const [x, y] = STAMP.corners[corner]!, n = Math.floor(Math.random() * 256);
    corner = 1 - corner;
    floating = { t: 's', k, n, piece: stampPiece(k, n), x, y, a: 0 };
    selection = null;
    note.textContent = HINT;
    redraw();
  }
  function clearSelection() {
    const f = floating, area = f ? (f.t === 'm' ? f.r : null) : selection;
    floating = null; selection = null; note.textContent = '';
    if (area) commit({ t: 'x', r: area });
    redraw();
  }
  function quarterTurn() {
    const f = lift();
    if (f) turn(f, f.a + 90);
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
    for (const p of pots) p.setAttribute('aria-pressed', String(Number(p.dataset.c) === c));
    if (tool !== 'b') pick('b');
  }

  const button = (text: string, keys: string, run: () => void) => h('button', { type: 'button', title: keys, onclick: run }, text);
  const toolButtons: Record<Tool, HTMLButtonElement> = {
    b: button('Brush', 'B', () => pick('b')), e: button('Eraser', 'E', () => pick('e')), s: button('Select', 'S', () => pick('s')),
  };
  const sizeText = h('output', {});
  const size = h('input', { type: 'range', min: 2, max: 60, 'aria-label': 'Size', oninput: () => { if (tool !== 's') widths[tool] = Number(size.value); sizeText.textContent = size.value; } });
  const pots = POTS.map(([name, c]) => h('button', { type: 'button', class: 'pot', 'data-c': c, style: `--c:${hex(c)}`, title: name, 'aria-label': name, onclick: () => pickColor(c) }));
  const paints = h('div', { class: 'pots', role: 'group', 'aria-label': 'Paint' }, ...pots);
  /** A symbol button works with a click, and by dragging the symbol onto the card. */
  function symbolButton(k: number, one: string) {
    let from: Point | null = null, dragged = false;
    const over = (e: PointerEvent) => { const [x, y] = spot(e); return x >= 0 && y >= 0 && x <= W && y <= H; };
    const el = h('button', { type: 'button', title: `Add a ${one}`, 'aria-label': `Add a ${one}`, onclick: () => { if (!dragged) stamp(k); dragged = false; } }, copyCanvas(stampPiece(k, 7)));
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || down) return;
      from = [e.clientX, e.clientY]; dragged = false;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (!from || (!dragged && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 6)) return;
      if (!dragged) { const next = corner; dragged = true; stamp(k); corner = next; down = true; }
      if (!down || !floating) return; // time ran out on the way
      const [x, y] = spot(e);
      moveTo(floating, x - STAMP.w / 2, y - STAMP.h / 2);
      frame.classList.toggle('away', !over(e));
      redraw();
    });
    const drop = (e: PointerEvent) => {
      if (!from) return;
      from = null;
      frame.classList.remove('away');
      if (!dragged || !down) return;
      if (!over(e)) { floating = null; note.textContent = ''; } // let go next to the card
      release();
      setTimeout(() => { dragged = false; }); // after the click that may follow
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    return el;
  }
  const symbols = h('div', { class: 'symbols', role: 'group', 'aria-label': 'Ready-made symbols' },
    ...SUITS.map((s, k) => symbolButton(k, s.one)));
  const copyButton = button('Copy', 'Ctrl+C', copy), pasteButton = button('Paste', 'Ctrl+V', paste), clearButton = button('Clear', 'Delete', clearSelection), turnButton = button('Rotate', 'R, a quarter turn', quarterTurn);
  const undoButton = button('Undo', 'Ctrl+Z', undo), overButton = button('Start over', '', startOver);
  const tools = h('div', { class: 'tools' },
    h('div', { class: 'seg' }, toolButtons.b, toolButtons.e, toolButtons.s),
    h('label', { class: 'size' }, 'Size', size, sizeText),
    symbols,
    h('div', { class: 'seg four' }, copyButton, pasteButton, turnButton, clearButton),
    h('div', { class: 'seg' }, undoButton, overButton),
    note);
  function refreshButtons() {
    copyButton.disabled = clearButton.disabled = turnButton.disabled = !selection && !floating;
    pasteButton.disabled = !clip;
    undoButton.disabled = !history.length && !floating;
    overButton.disabled = !ops.length && !floating;
  }

  // ---- the pointer ------------------------------------------------------------

  const spot = (e: PointerEvent): Point => {
    const r = view.getBoundingClientRect();
    return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height];
  };
  function moveRing(e: PointerEvent) {
    const area = floating ? grip(floating) : selection;
    view.style.cursor = tool !== 's' ? '' : drag?.was ? 'grabbing' : !down && area && near(spot(e), area, floating?.a ?? 0) ? 'grab' : '';
    ring.hidden = tool === 's' || e.pointerType === 'touch';
    if (ring.hidden || tool === 's') return;
    const [x, y] = spot(e);
    ring.style.cssText = `left:${(x / W) * 100}%;top:${(y / H) * 100}%;width:${(widths[tool] / W) * 100}%`;
  }
  view.addEventListener('pointerdown', e => {
    if (e.button !== 0 || down) return;
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    down = true;
    const p = spot(e);
    if (tool !== 's') stroke = [...p];
    else {
      const area = floating ? grip(floating) : selection;
      if (area && near(p, area, floating?.a ?? 0)) {
        const f = lift()!;
        drag = { from: p, was: [f.x, f.y] };
      } else {
        settle();
        selection = null;
        drag = { from: p, was: null };
      }
    }
    moveRing(e);
    redraw();
  });
  view.addEventListener('pointermove', e => {
    moveRing(e);
    if (!down) return;
    if (stroke) for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) stroke.push(...spot(c));
    else if (drag) {
      const [x, y] = spot(e), { from, was } = drag;
      if (was && floating) moveTo(floating, was[0] + x - from[0], was[1] + y - from[1]);
      else selection = onCard([half(Math.min(x, from[0])), half(Math.min(y, from[1])), half(Math.abs(x - from[0])), half(Math.abs(y - from[1]))]);
    }
    redraw();
  });
  function release() {
    if (!down) return;
    down = false;
    const s = stroke;
    stroke = null;
    if (s) commit(currentStroke(simplify(snap(s))));
    if (drag && !drag.was && selection) note.textContent = HINT;
    drag = null;
    redraw();
  }
  view.addEventListener('pointerup', e => { release(); moveRing(e); });
  view.addEventListener('pointercancel', release);
  view.addEventListener('pointerleave', () => { ring.hidden = true; });

  // The round handle: drag it around the piece to turn it. Shift goes in steps of 15 degrees.
  knob.addEventListener('pointerdown', e => {
    const f = lift();
    if (e.button !== 0 || down || !f) return;
    e.preventDefault();
    knob.setPointerCapture(e.pointerId);
    const [cx, cy] = middle(boxOf(f)), angle = (q: PointerEvent) => { const [x, y] = spot(q); return (Math.atan2(y - cy, x - cx) * 180) / Math.PI; };
    const from = angle(e), was = f.a;
    down = true;
    knob.onpointermove = q => { const a = was + angle(q) - from; turn(f, q.shiftKey ? Math.round(a / 15) * 15 : a); redraw(); };
    knob.onpointerup = knob.onpointercancel = () => { knob.onpointermove = null; release(); };
    redraw();
  });

  function key(e: KeyboardEvent) {
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    const run = e.ctrlKey || e.metaKey ? { z: undo, c: copy, v: paste }[k]
      : e.altKey ? undefined
      : { b: () => pick('b'), e: () => pick('e'), s: () => pick('s'), r: quarterTurn, delete: clearSelection, backspace: clearSelection }[k];
    if (!run || down) return;
    e.preventDefault();
    run();
  }
  addEventListener('keydown', key);

  pick('b');
  pickColor(color);
  if (matches) note.textContent = ops.some(op => op.t !== 'c') ? SPOILED : isUnfinished(card) ? 'This is the right card, only half drawn. Play it as it is and it’s real. Finish it and it’s a fake.' : 'This is the right card. Play it untouched and it’s real.';

  return {
    frame, paints, tools,
    stop() { release(); removeEventListener('keydown', key); },
    /** What has been painted so far, with anything still in the air put down first. */
    work(): Op[] { release(); settle(); redraw(); return ops; },
    picture(): string { return ops.some(op => op.t !== 'c') ? pack(card, ops) : ''; },
  };
}
export type Easel = ReturnType<typeof createEasel>;
