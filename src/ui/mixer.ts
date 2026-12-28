// The game's own color mixer: a pad for the shade and a strip for the hue.
import { hex } from '../paint/render';
import { h } from './dom';

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Hue 0 to 360, saturation and brightness 0 to 1, as one number: 0xrrggbb. */
export function mix(hue: number, sat: number, bright: number): number {
  const part = (n: number) => { const k = (n + hue / 60) % 6; return Math.round(255 * bright * (1 - sat * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return part(5) * 65536 + part(3) * 256 + part(1);
}

export function createMixer(onMix: (color: number) => void) {
  let hue = 205, sat = 0.65, bright = 0.85;
  const dot = h('i', {});
  const pad = h('div', { class: 'pad', tabindex: 0, role: 'application', 'aria-label': 'Shade. Use the arrow keys.' }, dot);
  const strip = h('input', { type: 'range', class: 'hue', min: 0, max: 359, value: hue, 'aria-label': 'Hue', oninput: () => { hue = Number(strip.value); changed(); } });
  const color = () => mix(hue, sat, bright);
  function show() {
    pad.style.setProperty('--hue', hex(mix(hue, 1, 1)));
    dot.style.cssText = `left:${sat * 100}%;top:${(1 - bright) * 100}%;background:${hex(color())}`;
  }
  function changed() { show(); onMix(color()); }
  function point(e: PointerEvent) {
    const r = pad.getBoundingClientRect();
    sat = clamp((e.clientX - r.left) / r.width);
    bright = clamp(1 - (e.clientY - r.top) / r.height);
    changed();
  }
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); point(e); });
  pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) point(e); });
  pad.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!step) return;
    e.preventDefault();
    sat = clamp(sat + step[0]! * 0.04); bright = clamp(bright + step[1]! * 0.04);
    changed();
  });
  show();
  return { el: h('div', { class: 'mixer' }, pad, strip), color };
}
