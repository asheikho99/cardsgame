// The main menu, the lobby, and the short waits in between.
import { type Settings, LIMITS, MAX_PLAYERS, MIN_PLAYERS } from '../game/rules';
import { type Profile, type Session, cleanRoom } from '../net/session';
import { freshCard, paintedCard } from '../paint/render';
import type { Op } from '../paint/glyphs';
import { PLAYER_COLORS } from './colors';
import { type Screen, copyCanvas, face, h, openDialog } from './dom';
import { showRules } from './help';

const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink'];

/** A 1 of moons on its way to becoming a 4, to show the idea of the game at a glance. */
function hero() {
  const paint: Op[] = [{ t: 'b', c: 0x2f55b8, w: 15, p: [96, 76, 78, 110, 58, 156, 92, 157, 134, 154] }];
  const cards = [freshCard(1), freshCard(3236), paintedCard(1711, paint).canvas, freshCard(2824)];
  return h('div', { class: 'hero', 'aria-hidden': 'true' }, ...cards.map((c, i) => h('div', { class: 'card', style: `--i:${i - 1.5}` }, copyCanvas(c))));
}

export function menuScreen(profile: Profile, room: string, message: string, go: (p: Profile, room: string | null) => void): Screen {
  const name = h('input', { type: 'text', maxlength: 16, value: profile.name, placeholder: 'Your nickname', autocomplete: 'nickname', 'aria-label': 'Nickname' });
  let color = profile.color;
  const colors = PLAYER_COLORS.map((c, i) => h('button', {
    type: 'button', class: 'swatch big', style: `--c:${c}`, title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], 'aria-pressed': String(i === color),
    onclick: () => { color = i; colors.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); },
  }));
  const code = h('input', { type: 'text', value: room, placeholder: 'Room ID', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', class: 'code', 'aria-label': 'Room ID' });
  const error = h('p', { class: 'error', role: 'alert' }, message);
  const enter = (join: boolean) => {
    const me = { name: name.value.replace(/\s+/g, ' ').trim(), color };
    if (!me.name) { error.textContent = 'Choose a nickname first.'; name.focus(); return; }
    // A whole invite link works here too.
    const id = cleanRoom(code.value.includes('#') ? code.value.slice(code.value.lastIndexOf('#')) : code.value);
    if (join && id.length !== 5) { error.textContent = 'A room ID has 5 letters and numbers.'; code.focus(); return; }
    go(me, join ? id : null);
  };
  const el = h('main', { class: 'menu' },
    hero(),
    h('h1', {}, 'Smudge'),
    h('p', { class: 'tag' }, 'Play the card honestly, or paint over it and bluff.'),
    h('section', { class: 'panel' },
      h('label', { class: 'field' }, 'Nickname', name),
      h('div', { class: 'field', role: 'group', 'aria-label': 'Your color' }, 'Color', h('div', { class: 'colors' }, ...colors)),
      h('button', { type: 'button', class: room ? '' : 'main', onclick: () => enter(false) }, 'Create a match'),
      h('form', { class: 'join', onsubmit: (e: Event) => { e.preventDefault(); enter(true); } }, code, h('button', { type: 'submit', class: room ? 'main' : '' }, 'Join a match')),
      error),
    h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'));
  queueMicrotask(() => { if (!profile.name) name.focus(); });
  return { el };
}

export function waitScreen(text: () => string, quit: () => void): Screen {
  const say = h('p', { class: 'say', role: 'status' }, text());
  return {
    el: h('main', { class: 'wait' }, say, h('button', { type: 'button', onclick: quit }, 'Back to the menu')),
    update() { if (say.textContent !== text()) say.textContent = text(); },
  };
}

export function lobbyScreen(session: Session, links: boolean, quit: () => void): Screen {
  const players = h('ul', { class: 'players' });
  const copier = (label: string, text: string) => {
    const b = h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => { b.textContent = label; }, 1500); }
      catch { openDialog(label, [h('p', { class: 'selectable' }, text)], [{ text: 'Close' }]); }
    } }, label);
    return b;
  };
  const setting = (key: keyof Settings, label: string) => {
    const { min, max, step } = LIMITS[key];
    const out = h('output', {});
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => session.configure({ [key]: Number(input.value) }) });
    return { row: h('label', { class: 'setting' }, h('span', {}, label), input, out), update(host: boolean, value: number) { input.disabled = !host; input.value = String(value); out.textContent = `${value} s`; } };
  };
  const paint = setting('paint', 'Painting time'), doubt = setting('doubt', 'Doubting time');
  const start = h('button', { type: 'button', class: 'main', onclick: () => session.start() }, 'Start the match');
  const hint = h('p', { class: 'hint', role: 'status' });
  let shown = '';

  const screen: Screen = {
    el: h('main', { class: 'lobby' },
      h('section', { class: 'room' }, h('span', {}, 'Room ID'), h('strong', { class: 'selectable' }, session.room),
        h('div', { class: 'row' }, copier('Copy ID', session.room), links && copier('Copy invite link', location.href.split('#')[0] + '#' + session.room))),
      players,
      h('section', { class: 'panel' }, paint.row, doubt.row, start, hint),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'), h('button', { type: 'button', class: 'link', onclick: quit }, 'Leave'))),
    update() {
      const m = session.match!, host = session.isHost, enough = m.players.length >= MIN_PLAYERS;
      const now = JSON.stringify([m.host, m.players.map(p => [p.id, p.name, p.color, p.animal])]);
      if (now !== shown) {
        shown = now;
        players.replaceChildren(...Array.from({ length: MAX_PLAYERS }, (_, i) => {
          const p = m.players[i];
          if (!p) return h('li', { class: 'empty' }, h('span', {}, 'Empty seat'));
          return h('li', {}, face(p), h('b', {}, p.name), h('small', {}, [p.id === session.me && 'You', p.id === m.host && 'Host'].filter(Boolean).join(', ')));
        }));
      }
      paint.update(host, m.settings.paint);
      doubt.update(host, m.settings.doubt);
      start.hidden = !host;
      start.disabled = !enough;
      hint.textContent = !enough ? 'You need at least two painters. Send a friend the room ID.' : host ? '' : `Waiting for ${m.players.find(p => p.id === m.host)?.name ?? 'the host'} to start.`;
    },
  };
  screen.update!();
  return screen;
}
