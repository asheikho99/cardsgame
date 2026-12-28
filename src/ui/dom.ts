// Small helpers for building the screens.
import { type Player, LIVES } from '../game/rules';
import { portrait } from './animals';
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
export const face = (p: Pick<Player, 'animal' | 'color'>) => drawing(portrait(Math.abs(Math.trunc(Number(p.animal) || 0)), playerColor(p.color)));

const drop = (full: boolean) => `<svg viewBox="0 0 16 19" class="drop${full ? '' : ' empty'}"><path d="M8 1.5C8 1.5 2 8.6 2 12.2a6 6 0 0 0 12 0C14 8.6 8 1.5 8 1.5Z"/></svg>`;
export function lives(n: number) {
  const left = Math.max(0, Math.min(LIVES, Math.trunc(Number(n)) || 0));
  return drawing(`<span class="lives" role="img" aria-label="${left} ${left === 1 ? 'life' : 'lives'}">${Array.from({ length: LIVES }, (_, i) => drop(i < left)).join('')}</span>`);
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
}
