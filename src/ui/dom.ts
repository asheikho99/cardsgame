// Small helpers for building the screens.
import { type Player, LIVES } from '../game/rules';
import { faceImage } from '../paint/render';
import { drawnPortrait, portrait } from './animals';
import { PLAYER_COLORS } from './colors';

export interface Screen {
  el: HTMLElement;
  /** The match changed. */
  update?(): void;
  /** Called a few times a second. */
  beat?(now: number): void;
  close?(): void;
}

type Child = Node | string | false | null | undefined;
type Props = Record<string, string | number | boolean | undefined | ((e: never) => void)>;

/** Makes an element. Props that start with "on" are listeners, the rest are attributes. Text is never read as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.slice(2), value as unknown as EventListener);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  el.append(...children.filter((c): c is Node | string => c instanceof Node || (typeof c === 'string' && c !== '')));
  return el;
}

/** For our own drawings only, never for text from another player. */
export function drawing(markup: string): Element {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstElementChild!;
}

export const playerColor = (color: number) => PLAYER_COLORS[color] ?? PLAYER_COLORS[0];
let faces: ReadonlyMap<string, string> = new Map();
/** Tells the screens where to find the faces that players drew themselves. */
export const useFaces = (from: ReadonlyMap<string, string>) => { faces = from; };
/** What the player drew, or otherwise their animal. */
export function face(p: Pick<Player, 'id' | 'animal' | 'color'>) {
  const image = faceImage(faces.get(p.id) ?? ''), color = playerColor(p.color);
  return drawing(image ? drawnPortrait(image, color) : portrait(Math.abs(Math.trunc(Number(p.animal) || 0)), color));
}

const heart = (full: boolean) => `<svg viewBox="-1 -1 26 24" class="life${full ? '' : ' empty'}"><path d="M12 21C5 15 1 11.3 1 6.9 1 3.6 3.6 1 6.8 1 8.9 1 10.9 2.1 12 3.9 13.1 2.1 15.1 1 17.2 1 20.4 1 23 3.6 23 6.9 23 11.3 19 15 12 21Z"/></svg>`;
export function lives(n: number) {
  const left = Math.max(0, Math.min(LIVES, Math.trunc(Number(n)) || 0));
  return drawing(`<span class="lives" role="img" aria-label="${left} ${left === 1 ? 'life' : 'lives'}">${Array.from({ length: LIVES }, (_, i) => heart(i < left)).join('')}</span>`);
}

/** Canvases are cached and shared, and one element can only be in one place, so the page gets copies. */
export function copyCanvas(from: HTMLCanvasElement) {
  const c = document.createElement('canvas');
  c.width = from.width; c.height = from.height;
  c.getContext('2d')!.drawImage(from, 0, 0);
  return c;
}

export function openDialog(title: string, body: Child[], buttons: { text: string; kind?: string; run?: () => void }[]) {
  const box = h('dialog', { class: 'dialog', 'aria-label': title }, h('h2', {}, title), ...body);
  box.append(h('div', { class: 'row end' }, ...buttons.map(b => h('button', { type: 'button', class: b.kind ?? '', onclick: () => { box.close(); b.run?.(); } }, b.text))));
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
  return box;
}
