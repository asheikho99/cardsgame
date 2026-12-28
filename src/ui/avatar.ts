// The pad for drawing your own face. A face is a list of strokes, packed into text like a painted card.
import { MAX_FACE } from '../net/session';
import type { Op } from '../paint/glyphs';
import { pack, simplify, snap } from '../paint/pack';
import { FACE, context, drawStroke, faceCanvas, hex, strokesOf } from '../paint/render';
import { POTS } from './colors';
import { h, openDialog } from './dom';

type Stroke = Extract<Op, { p: number[] }>;
const SHEET = 1; // the packed format starts with a card, which means nothing here
const write = (strokes: Stroke[]) => (strokes.length ? pack(SHEET, strokes) : '');

/** Opens the pad. `save` gets the packed drawing, or empty text to go back to the animal. */
export function openStudio(face: string, frame: string, save: (face: string) => void) {
  let strokes = strokesOf(face), line: number[] | null = null, eraser = false, color: number = POTS[0]![1];
  const history: Stroke[][] = [], widths = { brush: 12, eraser: 28 };
  const width = () => (eraser ? widths.eraser : widths.brush);

  let done = faceCanvas(strokes);
  const view = faceCanvas([]), x = context(view);
  view.setAttribute('aria-label', 'Your avatar');
  const ring = h('div', { class: 'ring', hidden: true }), note = h('p', { class: 'note', role: 'status' });
  const current = (p: number[]): Stroke => (eraser ? { t: 'e', w: width(), p } : { t: 'b', c: color, w: width(), p });
  function redraw() {
    x.globalCompositeOperation = 'source-over';
    x.drawImage(done, 0, 0, FACE, FACE);
    x.globalCompositeOperation = 'source-atop'; // keeps the corners round
    if (line) drawStroke(x, current(snap(line)));
    undoButton.disabled = !history.length;
    clearButton.disabled = !strokes.length;
  }
  function load(next: Stroke[]) { strokes = next; done = faceCanvas(strokes); note.textContent = ''; redraw(); }
  function undo() { const before = history.pop(); if (before) load(before); }
  function choose(erase: boolean) {
    eraser = erase;
    brushButton.setAttribute('aria-pressed', String(!erase));
    eraserButton.setAttribute('aria-pressed', String(erase));
    size.value = String(width());
  }
  function dip(c: number) {
    color = c;
    for (const p of pots) p.setAttribute('aria-pressed', String(Number(p.dataset.c) === c));
    choose(false);
  }

  const button = (text: string, run: () => void) => h('button', { type: 'button', onclick: run }, text);
  const brushButton = button('Brush', () => choose(false)), eraserButton = button('Eraser', () => choose(true));
  const undoButton = button('Undo', undo), clearButton = button('Clear', () => { history.push(strokes); load([]); });
  const size = h('input', { type: 'range', min: 2, max: 60, 'aria-label': 'Brush size', oninput: () => { widths[eraser ? 'eraser' : 'brush'] = Number(size.value); } });
  const pots = POTS.map(([name, c]) => h('button', { type: 'button', class: 'pot', 'data-c': c, style: `--c:${hex(c)}`, title: name, 'aria-label': name, onclick: () => dip(c) }));

  const spot = (e: PointerEvent) => { const r = view.getBoundingClientRect(); return [((e.clientX - r.left) * FACE) / r.width, ((e.clientY - r.top) * FACE) / r.height] as const; };
  function moveRing(e: PointerEvent) {
    const [cx, cy] = spot(e);
    ring.hidden = e.pointerType === 'touch';
    ring.style.cssText = `left:${(cx / FACE) * 100}%;top:${(cy / FACE) * 100}%;width:${(width() / FACE) * 100}%`;
  }
  view.addEventListener('pointerdown', e => {
    if (e.button !== 0 || line) return;
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    line = [...spot(e)];
    redraw();
  });
  view.addEventListener('pointermove', e => {
    moveRing(e);
    if (!line) return;
    for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) line.push(...spot(c));
    redraw();
  });
  function release() {
    if (!line) return;
    const next = [...strokes, ...strokesOf(write([current(simplify(snap(line)))]))]; // exactly what the others will be sent
    line = null;
    if (write(next).length > MAX_FACE) { note.textContent = 'No room for more paint. Undo something first.'; redraw(); return; }
    history.push(strokes);
    load(next);
  }
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', release);
  view.addEventListener('pointerleave', () => { ring.hidden = true; });

  const keep = () => { release(); save(write(strokes)); };
  const box = openDialog('Draw your avatar', [
    h('div', { class: 'studio' }, h('div', { class: 'pots', role: 'group', 'aria-label': 'Paint' }, ...pots), h('div', { class: 'pad', style: `--c:${frame}` }, view, ring),
      h('div', { class: 'side' }, h('div', { class: 'seg' }, brushButton, eraserButton), h('label', { class: 'field' }, 'Size', size), h('div', { class: 'seg' }, undoButton, clearButton),
        h('p', { class: 'more' }, 'Save it empty to play as an animal.'), note)),
  ], [{ text: 'Cancel' }, { text: 'Save', kind: 'main', run: keep }]);
  box.classList.add('dark');
  box.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); } });
  dip(color);
  redraw();
  return {
    /** Saves and closes, for when the match starts in the middle of a drawing. */
    finish() { if (box.open) { box.close(); keep(); } },
  };
}
