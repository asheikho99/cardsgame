// The end of a match: who won, how everyone did, and what to do next.
import { type Player, MIN_PLAYERS } from '../game/rules';
import type { Session } from '../net/session';
import { type Screen, drawing, face, h, lives } from './dom';

/** A splash of paint to put behind the winner. */
function splash() {
  const n = 22, points = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, r = i % 2 ? 70 : 92 + 12 * Math.sin(i * 2.7);
    return [120 + Math.cos(a) * r, 120 + Math.sin(a) * r] as const;
  });
  const between = (i: number) => { const p = points[i % n]!, q = points[(i + 1) % n]!; return `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`; };
  const edge = points.map((_, i) => { const q = points[(i + 1) % n]!; return `Q${q[0].toFixed(1)} ${q[1].toFixed(1)} ${between(i + 1)}`; }).join('');
  const drops = [[18, 62, 7], [30, 36, 4], [222, 74, 8], [208, 44, 4], [226, 168, 5], [16, 176, 6], [60, 226, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  return drawing(`<svg viewBox="0 0 240 240" class="splash" aria-hidden="true"><path d="M${between(0)}${edge}Z"/>${drops}</svg>`);
}

/** The winner first, then whoever was closest to winning. */
function standings(players: Player[], winner: number) {
  return players.map((p, i) => ({ p, won: i === winner }))
    .sort((a, b) => Number(b.won) - Number(a.won) || Number(!!a.p.out) - Number(!!b.p.out) || a.p.hand.length - b.p.hand.length || b.p.lives - a.p.lives);
}

export function overScreen(session: Session, quit: () => void): Screen {
  const champion = h('section', { class: 'champion' }), foot = h('div', { class: 'row' }), wait = h('p', { class: 'more' });
  const rows = h('tbody', {});
  let shown = '';
  const screen: Screen = {
    el: h('main', { class: 'over' }, champion,
      h('section', { class: 'results' },
        h('table', {}, h('thead', {}, h('tr', {}, ...['Painter', 'Lives', 'Cards left', 'Fakes nobody caught'].map(t => h('th', { scope: 'col' }, t)))), rows),
        wait, foot)),
    update() {
      const m = session.match!, key = JSON.stringify([m.host, m.winner, session.faceCount, m.players.map(p => [p.id, p.out])]);
      if (key === shown) return;
      shown = key;
      const w = m.players[m.winner], others = m.players.filter(p => p !== w);
      champion.replaceChildren(...(w ? [
        h('div', { class: 'portrait' }, splash(), face(w)),
        h('h1', {}, ...(m.winner === session.seat ? ['You win!'] : [h('bdi', {}, w.name), ' wins!'])),
        h('p', { class: 'more' }, !w.hand.length ? 'First to an empty hand.' : others.every(p => p.out === 'lives') ? 'Everyone else ran out of lives.' : 'The last painter standing.'),
      ] : [h('h1', {}, 'The match is over')]));
      rows.replaceChildren(...standings(m.players, m.winner).map(({ p, won }) => h('tr', { class: won ? 'won' : '' },
        h('th', { scope: 'row' }, h('div', { class: 'who' }, face(p), h('div', {}, h('bdi', {}, p.name), h('small', {}, [p.id === session.me && 'You', p.out === 'left' && 'Left'].filter(Boolean).join(', '))))),
        h('td', {}, lives(p.lives)), h('td', {}, String(p.hand.length)), h('td', {}, String(p.sneaked)))));
      const enough = m.players.filter(p => p.out !== 'left').length >= MIN_PLAYERS;
      const leave = h('button', { type: 'button', class: 'link', onclick: quit }, 'Leave the room');
      wait.textContent = session.isHost ? '' : `Waiting for ${m.players.find(p => p.id === m.host)?.name ?? 'the host'} to start the next match.`;
      foot.replaceChildren(...(!session.isHost ? [leave] : enough ? [
        h('button', { type: 'button', class: 'main', title: 'Starts right away with the same players', onclick: () => session.again() }, 'Play again'),
        h('button', { type: 'button', title: 'Back to the lobby with the same players', onclick: () => session.toLobby() }, 'Change settings'),
        leave,
      ] : [h('button', { type: 'button', class: 'main', onclick: () => session.toLobby() }, 'Wait for more players'), leave]));
    },
  };
  screen.update!();
  return screen;
}
