// The match itself: the painters, the target card, the played card, the hand, the easel and the doubt.
import { cardName } from '../game/cards';
import { type Match, type Player, isFake, isIn } from '../game/rules';
import type { Session } from '../net/session';
import { unpack } from '../paint/pack';
import { H, type Op, W } from '../paint/glyphs';
import { context, freshCard, paintedCard } from '../paint/render';
import { type Screen, copyCanvas, drawing, face, h, lives, openDialog } from './dom';
import { type Easel, createEasel } from './easel';
import { showRules } from './help';

const WIPE_AT = 900, WIPE_FOR = 1700; // within the 3.6 seconds the rules give the reveal
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The played card as the others see it. The picture comes from another player, so a bad one is simply left out. */
function playedCanvas(m: Match) {
  const play = m.play!, picture = play.picture ? unpack(play.picture) : null;
  return picture ? paintedCard(play.card, picture.ops).canvas : freshCard(play.card);
}

/** Wipes the paint off to show the card underneath. */
function wipe(m: Match) {
  const top = copyCanvas(playedCanvas(m)), x = context(top), cloth = h('div', { class: 'cloth' });
  const el = h('div', { class: 'card wiping' }, copyCanvas(freshCard(m.play!.card)), top, cloth);
  const rows = 9, from = performance.now();
  const point = (t: number) => { const i = Math.min(rows - 1, Math.floor(t)), f = t - i; return [(i % 2 ? 1 - f : f) * W, ((i + f) / rows) * (H + 20) - 5] as const; };
  x.globalCompositeOperation = 'destination-out';
  x.lineWidth = 78; x.lineCap = x.lineJoin = 'round';
  x.setTransform(top.width / W, 0, 0, top.height / H, 0, 0);
  const frame = () => {
    const t = (performance.now() - from - WIPE_AT) / WIPE_FOR;
    if (t >= 1 || calm()) { top.remove(); cloth.remove(); return; }
    if (t > 0) {
      x.beginPath();
      x.moveTo(...point(0));
      for (let s = 0.25; s < t * rows; s += 0.25) x.lineTo(...point(s));
      const [cx, cy] = point(t * rows);
      x.lineTo(cx, cy);
      x.stroke();
      cloth.style.cssText = `opacity:1;left:${(cx / W) * 100}%;top:${(cy / H) * 100}%`;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return el;
}

export function tableScreen(session: Session, quit: () => void): Screen {
  const seats = h('div', { class: 'seats' });
  const target = h('div', { class: 'slot' }), played = h('div', { class: 'slot' });
  const say = h('p', { class: 'say' }), more = h('p', { class: 'more' });
  const choices = h('div', { class: 'choices' });
  const me = h('div', { class: 'me' }), hand = h('div', { class: 'hand' });
  const bar = h('i', {}), seconds = h('b', {}), clock = h('div', { class: 'clock', role: 'timer' }, h('span', { class: 'track' }, bar), seconds);
  const round = h('span', { class: 'round' });
  const center = h('section', { class: 'center' },
    h('div', { class: 'cards' }, h('figure', {}, target, h('figcaption', {}, 'Target')), h('figure', { class: 'theirs' }, played, h('figcaption', {}, 'Played'))),
    h('div', { class: 'words', 'aria-live': 'polite' }, say, more), choices);
  const leave = () => openDialog('Leave this match?', [h('p', {}, 'While the others are still playing, you can come back with the same room ID from this tab.')], [{ text: 'Stay' }, { text: 'Leave', kind: 'red', run: quit }]);
  const el = h('main', { class: 'table' },
    h('header', {}, round, clock, h('div', { class: 'row' }, h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'), h('button', { type: 'button', class: 'link', onclick: leave }, 'Leave'))),
    seats, center, h('footer', {}, me, hand));

  let phase = '', roundShown = '', handShown = '', seatsShown = '', meShown = '', livesShown = 0;
  let sent = ''; // the turn in which this player has already played
  let open: { index: number; easel: Easel; el: HTMLElement } | null = null;
  const drafts = new Map<number, Op[]>(); // paint left on cards that were put back this turn

  const now = () => { const m = session.match!; return `${m.epoch}:${m.k}`; };
  const turnKey = () => { const m = session.match!; return `${m.round}:${m.turn}:${m.queue.length}`; };
  const myTurn = () => { const m = session.match!; return m.phase === 'turn' && m.turn === session.seat && sent !== turnKey(); };

  // ---- playing a card -----------------------------------------------------------

  function putBack() {
    if (!open) return;
    drafts.set(open.index, open.easel.work());
    closeEasel();
  }
  function closeEasel() { open?.easel.stop(); open?.el.remove(); open = null; }
  function play(index: number) {
    const card = session.match!.players[session.seat]?.hand[index];
    if (card === undefined || !myTurn()) return;
    open?.easel.work();
    const picture = open?.easel.picture() ?? '';
    sent = turnKey();
    closeEasel();
    session.do({ do: 'play', index, card, picture });
    update();
  }
  function pick(index: number) {
    const m = session.match!, card = m.players[session.seat]?.hand[index];
    if (card === undefined || !myTurn() || open) return;
    const easel = createEasel(card, drafts.get(index) ?? [], on => session.setBusy(on));
    // The target sits next to the card to look at. It is not part of the easel, so it cannot be copied.
    const box = h('div', { class: 'easel' },
      h('figure', { class: 'model' }, h('div', { class: 'card' }, copyCanvas(freshCard(m.target))), h('figcaption', {}, `Target: ${cardName(m.target)}`)),
      easel.paints, easel.frame, easel.tools,
      h('div', { class: 'choices' }, h('button', { type: 'button', onclick: putBack }, 'Pick another card'), h('button', { type: 'button', class: 'main', onclick: () => play(index) }, 'Play this card')));
    open = { index, easel, el: box };
    el.append(box);
  }

  // ---- what the screen says -------------------------------------------------------

  function words(m: Match): [string, string] {
    const mine = (i: number | undefined) => i === session.seat;
    const name = (i: number | undefined) => m.players[i ?? -1]?.name ?? 'Someone';
    const by = m.play?.by, accuser = m.doubt?.by, watching = !isIn(m.players[session.seat]);
    switch (m.phase) {
      case 'target': return [`Match the ${cardName(m.target)}`, 'Everyone plays one card.'];
      case 'turn':
        if (!mine(m.turn)) return [`${name(m.turn)}’s turn`, watching ? 'You’re out, but you can keep watching.' : 'Watch the brush.'];
        return sent === turnKey() ? ['Playing your card', ''] : ['Your turn: pick a card', 'Play it as it is, or paint it to look like the target.'];
      case 'doubt':
        if (mine(by)) return ['Your card is on the table', 'Waiting to see if anyone doubts it.'];
        return [`Is this really the ${cardName(m.target)}?`, `${name(by)} says it is.`];
      case 'believed': return ['Nobody doubted it', mine(by) && isFake(m) ? 'You got away with a fake.' : 'The card stays on the table.'];
      case 'reveal': return [mine(accuser) ? 'You doubt it!' : `${name(accuser)} doubts it!`, 'Off comes the paint.'];
      case 'settled': {
        if (m.doubt!.fake) return ['It was a fake', mine(by) ? 'You lose a life and take the card back.' : `${name(by)} loses a life and takes the card back.`];
        return ['It was real', mine(accuser) ? 'You lose a life and draw a card.' : `${name(accuser)} loses a life and draws a card.`];
      }
      default: return ['', ''];
    }
  }

  function seatNote(m: Match, i: number, p: Player, t: number) {
    if (p.out) return p.out === 'left' ? 'Left' : 'Out of lives';
    if (m.phase === 'turn' && m.turn === i) return (session.busy.get(p.id) ?? 0) > t ? 'Painting' : 'Thinking';
    if (m.play?.by === i) return 'Played a card';
    if (m.doubt?.by === i) return 'Doubts it!';
    if (m.phase === 'doubt' && m.passed.includes(i)) return 'Lets it pass';
    return '';
  }

  function drawSeats(m: Match, t: number) {
    const n = m.players.length, order = Array.from({ length: n - 1 }, (_, i) => (Math.max(0, session.seat) + 1 + i) % n);
    const state = order.map(i => { const p = m.players[i]!; return [p.name, p.color, p.animal, p.lives, p.hand.length, p.out, seatNote(m, i, p, t)]; });
    const next = JSON.stringify(state);
    if (next === seatsShown) return;
    const old = seatsShown ? JSON.parse(seatsShown) as typeof state : [];
    seatsShown = next;
    order.forEach((i, at) => {
      if (JSON.stringify(old[at]) === JSON.stringify(state[at])) return;
      const p = m.players[i]!, noteText = String(state[at]![6]);
      let box = seats.children[at] as HTMLElement | undefined;
      const same = box && old[at] && old[at]![1] === p.color && old[at]![2] === p.animal;
      if (!box) seats.append(box = h('div', {}));
      const portrait = same ? box.firstElementChild! : face(p); // kept in place, so its animation does not restart
      box.className = ['seat', p.out && 'is-out', m.phase === 'turn' && m.turn === i && 'is-turn', noteText === 'Painting' && 'is-busy'].filter(Boolean).join(' ');
      box.style.setProperty('--arc', String(((at - (order.length - 1) / 2) / Math.max(1, (order.length - 1) / 2)) ** 2));
      const count = p.hand.length;
      const details = [h('b', {}, p.name), lives(p.lives), h('small', {}, `${count} ${count === 1 ? 'card' : 'cards'}`), h('em', {}, noteText)];
      if (same) { while (portrait.nextSibling) portrait.nextSibling.remove(); box.append(...details); } else box.replaceChildren(portrait, ...details);
    });
    while (seats.children.length > order.length) seats.lastElementChild!.remove();
  }

  function drawPhase(m: Match) {
    const roundKey = `${m.round}:${m.target}`;
    if (roundKey !== roundShown) {
      roundShown = roundKey;
      round.textContent = `Round ${m.round}`;
      target.replaceChildren(h('div', { class: 'card dealt' }, copyCanvas(freshCard(m.target))));
    }
    el.dataset.phase = m.phase;
    if (m.phase !== 'turn') closeEasel();
    if (!m.play) played.replaceChildren();
    else if (m.phase === 'reveal') played.replaceChildren(wipe(m));
    else if (m.phase === 'settled') played.replaceChildren(h('div', { class: 'card' }, copyCanvas(freshCard(m.play.card))), drawing(`<span class="stamp ${m.doubt!.fake ? 'fake' : 'real'}">${m.doubt!.fake ? 'Fake' : 'Real'}</span>`));
    else if (m.phase === 'doubt' || !played.firstChild) played.replaceChildren(h('div', { class: m.phase === 'doubt' ? 'card dealt' : 'card' }, copyCanvas(playedCanvas(m))));
  }

  function drawChoices(m: Match) {
    const mayDoubt = m.phase === 'doubt' && m.play!.by !== session.seat && isIn(m.players[session.seat]);
    const answered = mayDoubt && (m.passed.includes(session.seat) || session.acted);
    const want = !mayDoubt ? '' : answered ? 'waiting' : 'ask';
    if (choices.dataset.shows === want) return;
    choices.dataset.shows = want;
    choices.replaceChildren(...(want === 'ask' ? [
      h('button', { type: 'button', class: 'red', onclick: () => { session.do({ do: 'doubt' }); update(); } }, 'Doubt it'),
      h('button', { type: 'button', class: 'green', onclick: () => { session.do({ do: 'pass' }); update(); } }, 'Let it pass'),
    ] : want === 'waiting' ? [h('p', {}, 'Waiting for the others.')] : []));
  }

  function drawMe(p: Player) {
    const cards = `${p.hand.length} ${p.hand.length === 1 ? 'card' : 'cards'}`;
    const left = p.out ? 'You’re out' : p.lives === 1 ? 'Last life!' : `${p.lives} lives`;
    me.replaceChildren(face(p), h('div', { class: 'info' }, h('b', {}, p.name), lives(p.lives), h('p', {}, h('strong', {}, left), h('span', {}, cards))));
    me.classList.toggle('is-out', !!p.out);
    me.classList.toggle('is-last', !p.out && p.lives === 1);
    me.classList.remove('is-hurt');
    if (p.lives < livesShown) { void me.offsetWidth; me.classList.add('is-hurt'); } // the pause restarts the animation
    livesShown = p.lives;
  }

  function drawHand(m: Match) {
    const p = m.players[session.seat];
    if (!p) return;
    const mineNow = myTurn(), key = `${mineNow}|${p.hand.join()}`;
    const meKey = JSON.stringify([p.name, p.color, p.animal, p.lives, p.out, p.hand.length]);
    if (meKey !== meShown) { meShown = meKey; drawMe(p); }
    me.classList.toggle('is-turn', mineNow);
    if (key === handShown) return;
    handShown = key;
    const middle = (p.hand.length - 1) / 2;
    hand.classList.toggle('active', mineNow);
    hand.replaceChildren(...p.hand.map((c, i) => h('button', { type: 'button', class: 'held', disabled: !mineNow, 'aria-label': cardName(c), style: `--i:${i - middle}`, onclick: () => pick(i) }, h('div', { class: 'card' }, copyCanvas(freshCard(c))))));
  }

  function update() {
    const m = session.match;
    if (!m || session.seat < 0) return;
    if (phase !== now()) {
      phase = now();
      if (!(m.phase === 'turn' && m.turn === session.seat)) { drafts.clear(); sent = ''; }
      drawPhase(m);
    }
    const [a, b] = words(m);
    if (say.textContent !== a) say.textContent = a;
    if (more.textContent !== b) more.textContent = b;
    drawSeats(m, performance.now());
    drawChoices(m);
    drawHand(m);
  }

  update();
  return {
    el, update,
    beat(t) {
      const m = session.match;
      if (!m || session.seat < 0) return;
      const timed = m.phase === 'turn' || m.phase === 'doubt', left = Math.max(0, session.endsAt - t);
      clock.classList.toggle('off', !timed);
      if (timed) {
        bar.style.width = `${Math.min(100, (left / Math.max(1, m.ms)) * 100)}%`;
        const s = String(Math.ceil(left / 1000));
        if (seconds.textContent !== s) seconds.textContent = s;
        clock.classList.toggle('hurry', left < 5000);
      }
      // Time is up: the card on the easel goes as it is, or a random one if none was picked.
      if (left <= 0 && myTurn()) play(open?.index ?? Math.floor(Math.random() * m.players[session.seat]!.hand.length));
      drawSeats(m, t); // "Painting" wears off by itself
    },
    close: closeEasel,
  };
}

export function overScreen(session: Session, quit: () => void): Screen {
  const foot = h('div', { class: 'row' });
  const body = h('div', { class: 'results' });
  let shown = '';
  const screen: Screen = {
    el: h('main', { class: 'over' }, body, foot),
    update() {
      const m = session.match!, key = JSON.stringify([m.host, m.winner, m.players.map(p => [p.id, p.out])]);
      if (key === shown) return;
      shown = key;
      const w = m.players[m.winner];
      body.replaceChildren(
        ...(w ? [h('div', { class: 'winner' }, face(w)), h('h1', {}, m.winner === session.seat ? 'You win!' : `${w.name} wins!`), h('p', { class: 'more' }, w.hand.length ? 'The last painter standing.' : 'First to an empty hand.')] : [h('h1', {}, 'The match is over')]),
        h('table', {}, h('thead', {}, h('tr', {}, ...['Painter', 'Lives', 'Cards left', 'Fakes nobody caught'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, ...m.players.map((p, i) => h('tr', { class: i === m.winner ? 'won' : '' }, h('th', { scope: 'row' }, p.name), h('td', {}, String(p.lives)), h('td', {}, String(p.hand.length)), h('td', {}, String(p.sneaked)))))));
      const host = m.players.find(p => p.id === m.host);
      foot.replaceChildren(
        session.isHost ? h('button', { type: 'button', class: 'main', onclick: () => session.toLobby() }, 'Back to the lobby') : h('p', {}, `Waiting for ${host?.name ?? 'the host'} to go back to the lobby.`),
        h('button', { type: 'button', class: 'link', onclick: quit }, 'Leave'));
    },
  };
  screen.update!();
  return screen;
}
