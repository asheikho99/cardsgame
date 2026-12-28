// The match itself: the painters, the target card, the played card, the hand, the easel, and calling a card fake or real.
import { type Card, cardName } from '../game/cards';
import { type Match, type Player, isFake, isIn } from '../game/rules';
import type { Session } from '../net/session';
import { unpack } from '../paint/pack';
import { H, type Op, W } from '../paint/glyphs';
import { context, freshCard, paintedCard } from '../paint/render';
import { type Screen, copyCanvas, drawing, face, h, lives, openDialog } from './dom';
import { type Easel, createEasel } from './easel';
import { showRules } from './help';
import { setSound, soundOn, tick } from './sound';

const WIPE_AT = 900, WIPE_FOR = 1700; // within the 3.6 seconds the rules give the reveal
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The played card as the others see it. The picture comes from another player, so a bad one is simply left out. */
function playedCanvas(play: { card: Card; picture: string }) {
  const picture = play.picture ? unpack(play.picture) : null;
  return picture ? paintedCard(play.card, picture.ops).canvas : freshCard(play.card);
}

/** Wipes the paint off to show the card underneath. */
function wipe(m: Match) {
  const top = copyCanvas(playedCanvas(m.play!)), x = context(top), cloth = h('div', { class: 'cloth' });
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

/** Floats up from whoever loses a life. */
const minusOne = () => h('span', { class: 'minus', 'aria-hidden': 'true' }, '−1', drawing('<svg viewBox="-1 -1 26 24" class="life"><path d="M12 21C5 15 1 11.3 1 6.9 1 3.6 3.6 1 6.8 1 8.9 1 10.9 2.1 12 3.9 13.1 2.1 15.1 1 17.2 1 20.4 1 23 3.6 23 6.9 23 11.3 19 15 12 21Z"/></svg>'));

export function tableScreen(session: Session, quit: () => void): Screen {
  const seats = h('div', { class: 'seats' });
  const target = h('div', { class: 'slot' }), played = h('div', { class: 'slot' });
  const say = h('p', { class: 'say' }), more = h('p', { class: 'more' });
  const choices = h('div', { class: 'choices' });
  const me = h('div', { class: 'me' }), hand = h('div', { class: 'hand' });
  const bar = h('i', {}), seconds = h('b', {}), clock = h('div', { class: 'clock', role: 'timer' }, h('span', { class: 'track' }, bar), seconds);
  const round = h('span', { class: 'round' });
  const whose = h('div', { class: 'whose', hidden: true }); // whose turn it is, in big letters
  const center = h('section', { class: 'center' }, whose,
    h('div', { class: 'cards' }, h('figure', {}, target, h('figcaption', {}, 'Target')), h('figure', { class: 'theirs' }, played, h('figcaption', {}, 'Played'))),
    h('div', { class: 'words', 'aria-live': 'polite' }, say, more), choices);
  const speaker = h('button', { type: 'button', class: 'link speaker', onclick: () => { setSound(!soundOn()); showSpeaker(); } });
  const showSpeaker = () => {
    const label = soundOn() ? 'Turn the sound off' : 'Turn the sound on';
    speaker.title = label;
    speaker.setAttribute('aria-label', label);
    speaker.replaceChildren(drawing(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l6 5V4L7 9Z" fill="currentColor"/><path d="${soundOn() ? 'M16.5 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13' : 'M17 9.5l5 5M22 9.5l-5 5'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg>`));
  };
  showSpeaker();
  const news = h('div', { class: 'news', 'aria-hidden': 'true', hidden: true }); // the words in the middle say it to screen readers
  const leave = () => openDialog('Leave this match?', [h('p', {}, 'While the others are still playing, you can come back with the same room ID from this tab.')], [{ text: 'Stay' }, { text: 'Leave', kind: 'red', run: quit }]);
  const el = h('main', { class: 'table' },
    h('header', {}, round, clock, h('div', { class: 'row' }, speaker, h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'), h('button', { type: 'button', class: 'link', onclick: leave }, 'Leave'))),
    seats, center, h('footer', {}, me, hand), news);

  let phase = '', roundShown = '', handShown = '', seatsShown = '', meShown = '', livesShown = 0;
  let sent = ''; // the turn in which this player has already played
  let held: { index: number; card: Card; picture: string } | null = null; // played, but not shown before the minimum time is up
  let open: { index: number; easel: Easel; el: HTMLElement; play: HTMLButtonElement } | null = null;
  let ticked = ''; // the last tick that was planned
  const drafts = new Map<number, Op[]>(); // paint left on cards that were put back this turn

  const now = () => { const m = session.match!; return `${m.epoch}:${m.k}`; };
  const turnKey = () => { const m = session.match!; return `${m.round}:${m.turn}:${m.queue.length}`; };
  const myTurn = () => { const m = session.match!; return m.phase === 'turn' && m.turn === session.seat && !held && sent !== turnKey(); };
  const showsAt = () => { const m = session.match!; return session.endsAt - m.ms + m.settings.least * 1000; };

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
    held = { index, card, picture };
    closeEasel();
    played.replaceChildren(h('div', { class: 'card dealt' }, copyCanvas(playedCanvas(held)))); // only this player sees it yet
    send();
    update();
  }
  /** Hands in the held card once the minimum time is up. */
  function send() {
    if (!held || performance.now() < showsAt()) return;
    sent = turnKey();
    session.do({ do: 'play', ...held });
    held = null;
  }
  /** Before the minimum time is up, the button says when the others will see the card. */
  function drawPlay() {
    if (!open) return;
    const s = Math.ceil((showsAt() - performance.now()) / 1000), text = s > 0 ? `Play in ${s} s` : 'Play this card';
    if (open.play.textContent === text) return;
    open.play.textContent = text;
    open.play.title = s > 0 ? 'You can press it now. The others see your card when the minimum turn time is up.' : '';
  }
  /** Plans the next tick: one a second, and two in the last five seconds. */
  function drawTick(left: number) {
    const step = left <= 5000 ? 500 : 1000, k = Math.floor(left / step), wait = left - k * step, key = `${now()}:${k * step}`;
    if (k < 1 || wait > 260 || key === ticked) return;
    ticked = key;
    tick(wait / 1000, k % 2 === 1, step === 500);
  }
  function pick(index: number) {
    const m = session.match!, card = m.players[session.seat]?.hand[index];
    if (card === undefined || !myTurn() || open) return;
    const easel = createEasel(card, drafts.get(index) ?? []);
    const playButton = h('button', { type: 'button', class: 'main', onclick: () => play(index) });
    // The target sits next to the card to look at. It is not part of the easel, so it cannot be copied.
    const box = h('div', { class: 'easel' },
      h('figure', { class: 'model' }, h('div', { class: 'card' }, copyCanvas(freshCard(m.target))), h('figcaption', {}, `Target: ${cardName(m.target)}`)),
      easel.paints, easel.frame, easel.tools,
      h('div', { class: 'choices' }, h('button', { type: 'button', onclick: putBack }, 'Pick another card'), playButton));
    open = { index, easel, el: box, play: playButton };
    drawPlay();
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
        if (!mine(m.turn)) return [`${name(m.turn)} is at the easel`, watching ? 'You’re out, but you can keep watching.' : m.settings.least ? `Every card takes at least ${m.settings.least} seconds, painted or not.` : ''];
        if (held) return ['Your card is ready', `The others see it in ${Math.max(1, Math.ceil((showsAt() - performance.now()) / 1000))} s, so they can’t tell how long you needed.`];
        return sent === turnKey() ? ['Playing your card', ''] : ['Pick a card', 'Play it as it is, or paint it to look like the target.'];
      case 'doubt':
        if (mine(by)) return ['Your card is on the table', 'Waiting for the others to say fake or real.'];
        return [`Is this really the ${cardName(m.target)}?`, `${name(by)} says it is.`];
      case 'believed': return ['Nobody called it a fake', mine(by) && isFake(m) ? 'You got away with a fake.' : 'The card stays on the table.'];
      case 'reveal': return [mine(accuser) ? 'You say it’s a fake!' : `${name(accuser)} says it’s a fake!`, 'Off comes the paint.'];
      case 'settled': {
        if (m.doubt!.fake) return ['It was a fake', mine(by) ? 'You lose a life and take the card back.' : `${name(by)} loses a life and takes the card back.`];
        return ['It was real', mine(accuser) ? 'You lose a life and draw a card.' : `${name(accuser)} loses a life and draws a card.`];
      }
      default: return ['', ''];
    }
  }

  function drawWhose(m: Match) {
    const p = m.phase === 'turn' ? m.players[m.turn] : undefined, mine = m.turn === session.seat;
    whose.hidden = !p;
    if (!p) return;
    whose.className = mine ? 'whose mine' : 'whose';
    whose.replaceChildren(...(mine ? ['Your turn'] : [h('bdi', {}, p.name), '’s turn']));
  }

  /** Tells everyone what just happened, in a band across the top: who called what, what it was, and who pays for it. */
  function drawNews(m: Match) {
    const p = m.play ? m.players[m.play.by] : undefined, a = m.doubt ? m.players[m.doubt.by] : undefined, my = (q: Player) => q === m.players[session.seat];
    const show = (tone: string, sign: string, title: (Node | string)[], text: (Node | string)[], loser?: Player) => {
      news.className = `news ${tone}`;
      news.replaceChildren(h('span', { class: 'sign' }, drawing(`<svg viewBox="0 0 24 24"><path d="${sign}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`)),
        h('div', {}, h('h2', {}, ...title), h('p', {}, ...text)),
        ...(loser ? [h('div', { class: 'loser is-hurt' }, face(loser), lives(loser.lives))] : []));
      news.hidden = false;
      news.getAnimations().forEach(x => { x.cancel(); x.play(); }); // slides in again for each announcement
    };
    const name = (q: Player) => h('bdi', {}, q.name);
    news.hidden = true;
    if (!p) return;
    if (m.phase === 'believed') {
      const left = p.hand.length, count = left ? `${left} ${left === 1 ? 'card' : 'cards'} left` : 'no cards left';
      show('calm', 'M5 13l5 5L19 7', my(p) ? ['Everyone believed you'] : ['Everyone believed ', name(p)],
        my(p) ? [`${isFake(m) ? 'You got away with a fake! ' : ''}You have ${count}.`] : ['Nobody loses a life. ', name(p), ` has ${count}.`]);
    } else if (a && m.phase === 'reveal') {
      show('call', 'M12 4v10M12 19.5v.5', my(a) ? ['You call it a fake!'] : [name(a), ' calls it a fake!'], my(p) ? ['Let’s see what is under your paint.'] : ['Let’s see what is under ', name(p), '’s paint.']);
    } else if (a && m.phase === 'settled') {
      const fake = m.doubt!.fake, loser = fake ? p : a, out = loser.out === 'lives';
      const pays = my(loser) ? `You lose ${out ? 'your last life and are out!' : fake ? 'a life and take the card back.' : 'a life and draw a card.'}` : ` loses ${out ? 'the last life and is out!' : fake ? 'a life and takes the card back.' : 'a life and draws a card.'}`;
      show(fake ? 'fake' : 'real', fake ? 'M6 6l12 12M18 6L6 18' : 'M5 13l5 5L19 7', [fake ? 'It was a fake!' : 'It was real!'], my(loser) ? [pays] : [name(loser), pays], loser);
    }
  }

  function seatNote(m: Match, i: number, p: Player) {
    if (p.out) return p.out === 'left' ? 'Left' : 'Out of lives';
    if (m.phase === 'turn' && m.turn === i) return 'At the easel'; // the same whether they paint or not
    if (m.play?.by === i) return 'Played a card';
    if (m.doubt?.by === i) return 'Says fake!';
    if (m.phase === 'doubt' && m.passed.includes(i)) return 'Says real';
    return '';
  }

  function drawSeats(m: Match) {
    const n = m.players.length, order = Array.from({ length: n - 1 }, (_, i) => (Math.max(0, session.seat) + 1 + i) % n);
    const state = order.map(i => { const p = m.players[i]!; return [p.name, p.color, p.animal, p.lives, p.hand.length, p.out, seatNote(m, i, p), session.faceCount]; });
    const next = JSON.stringify(state);
    if (next === seatsShown) return;
    const old = seatsShown ? JSON.parse(seatsShown) as typeof state : [];
    seatsShown = next;
    order.forEach((i, at) => {
      if (JSON.stringify(old[at]) === JSON.stringify(state[at])) return;
      const p = m.players[i]!, was = old[at];
      let box = seats.children[at] as HTMLElement | undefined;
      const same = box && old[at] && old[at]![1] === p.color && old[at]![2] === p.animal && old[at]![7] === session.faceCount;
      if (!box) seats.append(box = h('div', {}));
      const portrait = same ? box.firstElementChild! : face(p); // kept in place, so its animation does not restart
      const hurt = !!was && was[0] === p.name && was[1] === p.color && p.lives < Number(was[3]);
      box.className = ['seat', p.out && 'is-out', hurt && 'is-hurt', m.phase === 'turn' && m.turn === i && 'is-turn'].filter(Boolean).join(' ');
      box.style.setProperty('--arc', String(((at - (order.length - 1) / 2) / Math.max(1, (order.length - 1) / 2)) ** 2));
      const count = p.hand.length;
      const details = [h('b', {}, p.name), lives(p.lives), h('small', {}, `${count} ${count === 1 ? 'card' : 'cards'}`), h('em', { class: m.doubt?.by === i ? 'fake' : m.phase === 'doubt' && m.passed.includes(i) ? 'real' : '' }, String(state[at]![6])), ...(hurt ? [minusOne()] : [])];
      if (same) { while (portrait.nextSibling) portrait.nextSibling.remove(); box.append(...details); } else box.replaceChildren(portrait, ...details);
    });
    while (seats.children.length > order.length) seats.lastElementChild!.remove();
    seats.classList.toggle('few', order.length <= 3);
  }

  function drawPhase(m: Match) {
    const roundKey = `${m.round}:${m.target}`;
    if (roundKey !== roundShown) {
      roundShown = roundKey;
      round.textContent = `Round ${m.round}`;
      target.replaceChildren(h('div', { class: 'card dealt' }, copyCanvas(freshCard(m.target))));
    }
    el.dataset.phase = m.phase;
    drawNews(m);
    drawWhose(m);
    if (m.phase !== 'turn') closeEasel();
    if (!m.play) { if (!held) played.replaceChildren(); }
    else if (m.phase === 'reveal') played.replaceChildren(wipe(m));
    else if (m.phase === 'settled') played.replaceChildren(h('div', { class: 'card' }, copyCanvas(freshCard(m.play.card))), drawing(`<span class="stamp ${m.doubt!.fake ? 'fake' : 'real'}">${m.doubt!.fake ? 'Fake' : 'Real'}</span>`));
    else if (m.phase === 'doubt' || !played.firstChild) played.replaceChildren(h('div', { class: m.phase === 'doubt' ? 'card dealt' : 'card' }, copyCanvas(playedCanvas(m.play))));
  }

  function drawChoices(m: Match) {
    const mayDoubt = m.phase === 'doubt' && m.play!.by !== session.seat && isIn(m.players[session.seat]);
    const answered = mayDoubt && (m.passed.includes(session.seat) || session.acted);
    const want = !mayDoubt ? '' : answered ? 'waiting' : 'ask';
    if (choices.dataset.shows === want) return;
    choices.dataset.shows = want;
    choices.replaceChildren(...(want === 'ask' ? [
      h('button', { type: 'button', class: 'red', onclick: () => { session.do({ do: 'doubt' }); update(); } }, 'Fake'),
      h('button', { type: 'button', class: 'green', onclick: () => { session.do({ do: 'pass' }); update(); } }, 'Real'),
    ] : want === 'waiting' ? [h('p', {}, 'Waiting for the others.')] : []));
  }

  function drawMe(p: Player) {
    const cards = `${p.hand.length} ${p.hand.length === 1 ? 'card' : 'cards'}`;
    const left = p.out ? 'You’re out' : p.lives === 1 ? 'Last life!' : `${p.lives} lives`;
    me.replaceChildren(face(p), h('div', { class: 'info' }, h('b', {}, p.name), lives(p.lives), h('p', {}, h('strong', {}, left), h('span', {}, cards))));
    me.classList.toggle('is-out', !!p.out);
    me.classList.toggle('is-last', !p.out && p.lives === 1);
    me.classList.remove('is-hurt');
    if (p.lives < livesShown) { me.append(minusOne()); void me.offsetWidth; me.classList.add('is-hurt'); } // the pause restarts the animation
    livesShown = p.lives;
  }

  function drawHand(m: Match) {
    const p = m.players[session.seat];
    if (!p) return;
    const mineNow = myTurn(), key = `${mineNow}|${p.hand.join()}`;
    const meKey = JSON.stringify([p.name, p.color, p.animal, p.lives, p.out, p.hand.length, session.faceCount]);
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
      if (!(m.phase === 'turn' && m.turn === session.seat)) { drafts.clear(); sent = ''; held = null; }
      drawPhase(m);
    }
    const [a, b] = words(m);
    if (say.textContent !== a) say.textContent = a;
    if (more.textContent !== b) more.textContent = b;
    drawSeats(m);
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
        if (seconds.textContent !== s) {
          seconds.textContent = s;
          if (!calm()) seconds.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], 220);
        }
        drawTick(left);
        clock.classList.toggle('hurry', left < 5000);
      }
      // Time is up: the card on the easel goes as it is, or a random one if none was picked.
      if (left <= 0 && myTurn()) play(open?.index ?? Math.floor(Math.random() * m.players[session.seat]!.hand.length));
      if (held) { send(); update(); }
      drawPlay();
    },
    close: closeEasel,
  };
}
