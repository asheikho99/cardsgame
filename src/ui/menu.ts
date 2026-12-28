// The main menu, the lobby, and the short waits in between.
import { type Match, LIMITS, MAX_PLAYERS, MIN_PLAYERS, mayBeDummy } from '../game/rules';
import { type Profile, type Session, cleanRoom } from '../net/session';
import { faceImage, freshCard } from '../paint/render';
import { drawnPortrait } from './animals';
import { openStudio } from './avatar';
import { PLAYER_COLORS } from './colors';
import { type Screen, copyCanvas, drawing, face, h, openDialog, playerColor } from './dom';
import { showRules } from './help';

const COLOR_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink'];

function hero() {
  const cards = [freshCard(4107), freshCard(5236), freshCard(6514), freshCard(7829)];
  return h('div', { class: 'hero', 'aria-hidden': 'true' }, ...cards.map((c, i) => h('div', { class: 'card', style: `--i:${i - 1.5}` }, copyCanvas(c))));
}

export function menuScreen(profile: Profile, room: string, message: string, go: (p: Profile, room: string | null) => void, keepFace: (face: string) => void): Screen {
  const name = h('input', { type: 'text', maxlength: 16, value: profile.name, placeholder: 'Your nickname', autocomplete: 'nickname', 'aria-label': 'Nickname' });
  let color = profile.color, drawn = profile.face ?? '', studio: ReturnType<typeof openStudio> | null = null;
  const tile = h('button', { type: 'button', class: 'tile', onclick: () => { studio = openStudio(drawn, playerColor(color), f => { drawn = f; keepFace(f); showTile(); }); } });
  const showTile = () => {
    const image = faceImage(drawn), label = image ? 'Change your avatar' : 'Draw your avatar';
    tile.title = label;
    tile.setAttribute('aria-label', label);
    tile.replaceChildren(image ? drawing(drawnPortrait(image, playerColor(color))) : label);
  };
  showTile();
  const colors = PLAYER_COLORS.map((c, i) => h('button', {
    type: 'button', class: 'swatch big', style: `--c:${c}`, title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], 'aria-pressed': String(i === color),
    onclick: () => { color = i; colors.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); showTile(); },
  }));
  const code = h('input', { type: 'text', value: room, placeholder: 'Room ID', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', class: 'code', 'aria-label': 'Room ID' });
  const error = h('p', { class: 'error', role: 'alert' }, message);
  const enter = (join: boolean) => {
    const me = { name: name.value.replace(/\s+/g, ' ').trim(), color, face: drawn };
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
      h('div', { class: 'you' }, h('label', { class: 'field' }, 'Nickname', name), tile),
      h('div', { class: 'field', role: 'group', 'aria-label': 'Your color' }, 'Color', h('div', { class: 'colors' }, ...colors)),
      h('button', { type: 'button', class: room ? '' : 'main', onclick: () => enter(false) }, 'Create a match'),
      h('form', { class: 'join', onsubmit: (e: Event) => { e.preventDefault(); enter(true); } }, code, h('button', { type: 'submit', class: room ? 'main' : '' }, 'Join a match')),
      error),
    h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'));
  queueMicrotask(() => { if (!profile.name) name.focus(); });
  return { el, close() { studio?.finish(); } };
}

export function waitScreen(text: () => string, quit: () => void): Screen {
  const say = h('p', { class: 'say', role: 'status' }, text());
  return {
    el: h('main', { class: 'wait' }, say, h('button', { type: 'button', onclick: quit }, 'Back to the menu')),
    update() { if (say.textContent !== text()) say.textContent = text(); },
  };
}

export function lobbyScreen(session: Session, links: boolean, quit: () => void, keepFace: (face: string) => void): Screen {
  const players = h('ul', { class: 'players' });
  const copier = (label: string, text: string) => {
    const b = h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => { b.textContent = label; }, 1500); }
      catch { openDialog(label, [h('p', { class: 'selectable' }, text)], [{ text: 'Close' }]); }
    } }, label);
    return b;
  };
  const setting = (key: keyof typeof LIMITS, label: string, about: string) => {
    const { min, max, step } = LIMITS[key];
    const out = h('output', {});
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label, oninput: () => session.configure({ [key]: Number(input.value) }) });
    return {
      row: h('label', { class: 'setting' }, h('span', {}, label), out, input, h('small', {}, about)),
      update(host: boolean, value: number) {
        input.disabled = !host;
        input.value = String(value);
        input.style.setProperty('--at', String((value - min) / (max - min)));
        out.textContent = `${value} s`;
      },
    };
  };
  const paint = setting('paint', 'Painting time', 'The longest a turn can take'), least = setting('least', 'Minimum turn time', 'Cards that are ready sooner wait'), doubt = setting('doubt', 'Guessing time', 'Then it waits for the last votes');
  const who = h('div', { class: 'row' }), dummy = h('div', { class: 'dummy', role: 'group', 'aria-label': 'Dummy' }, h('b', {}, 'Dummy'), who, h('small', {}, 'Everyone else sees this player’s cards, and they don’t know it. Only you can see this setting.'));
  let dummyShown = '';
  const drawDummy = (m: Match) => {
    const picks = [['', 'Nobody'], ['random', 'Random'], ...m.players.filter(p => mayBeDummy(m).includes(p.id)).map(p => [p.id, p.name])] as [string, string][];
    const chosen = picks.some(([id]) => id === m.settings.dummy) ? m.settings.dummy : '', key = JSON.stringify([picks, chosen]);
    if (key === dummyShown) return;
    dummyShown = key;
    who.replaceChildren(...picks.map(([id, name]) => h('button', { type: 'button', class: id === chosen ? 'pick on' : 'pick', 'aria-pressed': String(id === chosen), onclick: () => session.configure({ dummy: id }) }, name)));
  };
  const invite = links ? copier('Copy invite link', location.href.split('#')[0] + '#' + session.room) : null;
  const start = h('button', { type: 'button', class: 'main start', onclick: () => session.start() });
  const hint = h('p', { class: 'hint', role: 'status' });
  let shown = '', studio: ReturnType<typeof openStudio> | null = null;
  const draw = () => { studio = openStudio(session.faces.get(session.me) ?? '', playerColor(session.match!.players[session.seat]?.color ?? 0), keepFace); };

  const screen: Screen = {
    el: h('main', { class: 'lobby' },
      h('div', { class: 'corner' }, h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'), h('button', { type: 'button', class: 'link', onclick: quit }, 'Leave')),
      h('section', { class: 'room' }, h('span', {}, 'Room ID'), h('strong', { class: 'selectable' }, ...[...session.room].map(letter => h('span', {}, letter))),
        h('div', { class: 'row' }, invite, copier('Copy ID', session.room))),
      players,
      h('section', { class: 'settings' }, paint.row, least.row, doubt.row, dummy),
      h('div', { class: 'go' }, start, hint)),
    update() {
      const m = session.match!, host = session.isHost, enough = m.players.length >= MIN_PLAYERS;
      const now = JSON.stringify([m.host, session.faceCount, m.players.map(p => [p.id, p.name, p.color, p.animal])]);
      if (now !== shown) {
        shown = now;
        players.replaceChildren(...Array.from({ length: MAX_PLAYERS }, (_, i) => {
          const p = m.players[i];
          if (!p) return h('li', { class: 'empty', 'aria-label': 'Empty seat' }, h('div', { class: 'frame' }));
          const mine = p.id === session.me, drawn = !!faceImage(session.faces.get(p.id) ?? ''), art = face(p);
          if (drawn) art.setAttribute('viewBox', '6 26 108 108'); // only the drawing: the frame is here already
          return h('li', { class: mine ? 'mine' : '' },
            h('div', { class: drawn ? 'frame drawn' : 'frame', style: `--c:${playerColor(p.color)}` }, art), h('b', {}, p.name),
            mine ? h('button', { type: 'button', class: 'link', onclick: draw }, drawn ? 'Change your avatar' : 'Draw your avatar') : h('small', {}, p.id === m.host ? 'Host' : ''));
        }));
      }
      paint.update(host, m.settings.paint);
      least.update(host, m.settings.least);
      doubt.update(host, m.settings.doubt);
      if (host) { drawDummy(m); if (!dummy.isConnected) doubt.row.after(dummy); } else dummy.remove(); // not even hidden: the dummy must not find it
      start.hidden = !host;
      start.disabled = !enough;
      start.textContent = enough ? 'Start the match' : 'Waiting for another painter';
      invite?.classList.toggle('main', !enough);
      hint.textContent = !enough ? 'Send a friend the invite link or the room ID.' : host ? '' : `Waiting for ${m.players.find(p => p.id === m.host)?.name ?? 'the host'} to start.`;
    },
    close() { studio?.finish(); }, // the match starts: whatever is on the pad is kept
  };
  screen.update!();
  return screen;
}
