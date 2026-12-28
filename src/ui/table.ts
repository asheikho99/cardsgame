// The match itself: the painters, the target card, the played card, the hand, the easel, and calling a card fake or real.
import { type Card, cardName, kindOf } from '../game/cards';
import { type Match, type Player, isFake, isIn, isSpoiled, maySquiggle, undecided } from '../game/rules';
import type { Session } from '../net/session';
import { unpack } from '../paint/pack';
import { H, type Op, W } from '../paint/glyphs';
import { context, freshCard, paintedCard } from '../paint/render';
import { type Screen, copyCanvas, drawing, face, h, lives, openDialog } from './dom';
import { type Easel, createEasel } from './easel';
import { showRules } from './help';
import { createLog } from './log';
import { setSound, soundOn, tick } from './sound';

const WIPE_AT = 900, WIPE_FOR = 1700; // within the 3.6 seconds the rules give the reveal
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A card that nobody may see yet. */
const cardBack = () => h('div', { class: 'card dealt back', 'aria-label': 'A hidden card' });

/** The played card as the others see it. The picture comes from another player, so a bad one is simply left out. */
function playedCanvas(play: { card: Card; picture: string; look?: string }) {
  const shown = play.look ?? play.picture, picture = shown ? unpack(shown) : null;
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
  const ask = h('div', { class: 'ask' }), voters = h('ul', { class: 'voters', 'aria-label': 'Votes' }), voteCount = h('p', { class: 'votes', hidden: true }), choices = h('div', { class: 'choices' }, ask, voteCount, voters);
  const me = h('div', { class: 'me' }), hand = h('div', { class: 'hand' });
  const bar = h('i', {}), kind = h('em', {}), seconds = h('b', {}), clock = h('div', { class: 'clock', role: 'timer' }, h('span', { class: 'track' }, bar, kind), seconds);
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
  const log = createLog();
  const queue = h('ol', { class: 'queue', 'aria-label': 'Turn order' });
  let queueShown = '';
  const peek = h('aside', { class: 'peek' });
  let peeking = innerWidth >= 1240, overEasel = false, peekShown = ''; // where there is room next to the table, it starts open
  const notice = h('div', { class: 'notice', role: 'status', hidden: true });
  let noticeEnds = 0, dummyUsed: boolean | null = null, greeted = false;
  const announce = (title: string, text: string) => { notice.replaceChildren(h('b', {}, title), h('span', {}, text)); notice.hidden = false; noticeEnds = performance.now() + 5500; };
  const leave = () => openDialog('Leave this match?', [h('p', {}, session.match!.players.filter(isIn).length > 2 || !isIn(session.match!.players[session.seat]) ? 'You can come back until the match ends. Use the same room ID and nickname.' : 'There are only two of you left, so this ends the match.')], [{ text: 'Stay' }, { text: 'Leave', kind: 'red', run: quit }]);
  const el = h('main', { class: 'table' },
    h('header', {}, queue, round, clock, h('div', { class: 'row' }, h('button', { type: 'button', class: 'link log-button', onclick: () => el.classList.toggle('log-open') }, 'Log'), speaker, h('button', { type: 'button', class: 'link', onclick: showRules }, 'How to play'), h('button', { type: 'button', class: 'link', onclick: leave }, 'Leave'))),
    seats, center, h('footer', {}, me, hand), log.el, news, notice);

  let phase = '', roundShown = '', handShown = '', seatsShown = '', meShown = '', livesShown = 0;
  let sent = ''; // the turn in which this player has already played
  let held: { index: number; card: Card; picture: string } | null = null; // played, but not shown before the minimum time is up
  let open: { index: number; easel: Easel; el: HTMLElement; play: HTMLButtonElement } | null = null;
  let ticked = ''; // the last tick that was planned
  let sabotage: { easel: Easel; el: HTMLElement; was: string } | null = null; // Squiggly at work on someone's card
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
  function squiggle() {
    const m = session.match!, { card, picture } = m.play!, p = m.players[m.play!.by]!;
    if (sabotage || !maySquiggle(m, session.me)) return;
    const easel = createEasel(card, (picture && unpack(picture)?.ops) || [], false, true), was = easel.picture();
    const box = h('div', { class: 'easel' },
      h('figure', { class: 'model' }, h('div', { class: 'card' }, copyCanvas(freshCard(m.target))), h('figcaption', {}, `Target: ${cardName(m.target)}`)),
      easel.paints, easel.frame, easel.tools,
      h('div', { class: 'choices' }, h('button', { type: 'button', onclick: () => { stopSabotage(); update(); } }, 'Leave it alone'), h('button', { type: 'button', class: 'main', onclick: sendSabotage }, `Ruin ${p.name}’s card`)));
    sabotage = { easel, el: box, was };
    notice.hidden = true;
    el.append(box);
    drawPeek(m);
  }
  /** Hands it in, unless nothing was changed. That does not use it up. */
  function sendSabotage() {
    if (!sabotage) return;
    sabotage.easel.work();
    const picture = sabotage.easel.picture(), changed = picture !== sabotage.was;
    stopSabotage();
    if (changed) session.do({ do: 'squiggle', picture });
    update();
  }
  function stopSabotage() { sabotage?.easel.stop(); sabotage?.el.remove(); sabotage = null; overEasel = false; }
  function closeEasel() {
    if (!open) return;
    open.easel.stop();
    open.el.remove();
    open = null;
    overEasel = false;
    if (session.match) drawPeek(session.match);
  }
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
    const easel = createEasel(card, drafts.get(index) ?? [], kindOf(card) === kindOf(m.target));
    const playButton = h('button', { type: 'button', class: 'main', onclick: () => play(index) });
    // The target sits next to the card to look at. It is not part of the easel, so it cannot be copied.
    const box = h('div', { class: 'easel' },
      h('figure', { class: 'model' }, h('div', { class: 'card' }, copyCanvas(freshCard(m.target))), h('figcaption', {}, `Target: ${cardName(m.target)}`)),
      easel.paints, easel.frame, easel.tools,
      h('div', { class: 'choices' }, h('button', { type: 'button', onclick: putBack }, 'Pick another card'), playButton));
    open = { index, easel, el: box, play: playButton };
    drawPlay();
    el.append(box);
    drawPeek(m);
  }

  /** Names in a row, with you first: "You, Ann and Bob". */
  function listed(m: Match, ids: readonly number[]): (Node | string)[] {
    const row = [...ids].sort((a, b) => Number(b === session.seat) - Number(a === session.seat));
    return row.flatMap((i, k) => [k === 0 ? '' : k === row.length - 1 ? ' and ' : ', ', i === session.seat ? 'You' : h('bdi', {}, m.players[i]?.name ?? 'Someone')]);
  }
  const plural = (ids: readonly number[]) => ids.length > 1 || ids[0] === session.seat; // "you lose", but "Ann loses"

  const votes = (m: Match) => `${m.called.length} of ${m.called.length + m.passed.length} said fake`;

  // ---- what the screen says -------------------------------------------------------

  function words(m: Match): [string, string] {
    const mine = (i: number | undefined) => i === session.seat;
    const name = (i: number | undefined) => m.players[i ?? -1]?.name ?? 'Someone';
    const by = m.play?.by, callers = m.doubt?.by ?? [], who = listed(m, callers).map(x => (typeof x === 'string' ? x : x.textContent)).join(''), many = plural(callers), watching = !isIn(m.players[session.seat]);
    switch (m.phase) {
      case 'target': return [`Match the ${cardName(m.target)}`, 'Everyone plays one card.'];
      case 'turn':
        if (!mine(m.turn)) return [`${name(m.turn)} is at the easel`, watching ? 'You’re out, but you can keep watching.' : m.settings.least ? `Every card takes at least ${m.settings.least} seconds, painted or not.` : ''];
        if (held) return ['Your card is ready', `The others see it in ${Math.max(1, Math.ceil((showsAt() - performance.now()) / 1000))} s, so they can’t tell how long you needed.`];
        return sent === turnKey() ? ['Playing your card', ''] : ['Pick a card', 'The right card, untouched, is real. Any paint makes it a fake.'];
      case 'dry':
        if (mine(by)) return ['Your card is drying', 'Everyone sees it in a moment.'];
        if (maySquiggle(m, session.me) && !session.acted) return ['Squiggle on this card?', `Once, you can change how someone’s card looks. ${name(by)} won’t know it was you.`];
        return ['The paint is drying', `You’ll see ${name(by)}’s card in a moment.`];
      case 'doubt':
        if (mine(by)) return ['Your card is on the table', 'Everyone else votes: fake or real?'];
        return [`Is this really the ${cardName(m.target)}?`, watching ? `${name(by)} says it is.` : m.back.includes(session.seat) ? 'Welcome back! You sit this vote out.' : `${name(by)} says it is. Not voting costs a life.`];
      case 'believed': return [m.passed.length ? 'Nobody called it a fake' : 'Nobody voted', mine(by) && isFake(m) ? 'You got away with a fake.' : 'The card stays on the table.'];
      case 'reveal': return [callers.length > 1 ? `${votes(m)}!` : `${who} ${many ? 'say' : 'says'} it’s a fake!`, 'Off comes the paint.'];
      case 'settled': return [m.doubt!.fake ? 'It was a fake' : 'It was real', '']; // the band at the top says who pays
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
    const p = m.play ? m.players[m.play.by] : undefined, callers = m.doubt?.by ?? [], my = (q: Player) => q === m.players[session.seat];
    const show = (tone: string, sign: string, title: (Node | string)[], text: (Node | string)[], losers: readonly number[] = []) => {
      news.className = `news ${tone}`;
      const paying = losers.map(i => { const q = m.players[i]!; return h('div', { class: 'loser is-hurt' }, h('span', { class: 'pic' }, face(q)), losers.length === 1 && lives(q.lives)); });
      news.replaceChildren(h('span', { class: 'sign' }, drawing(`<svg viewBox="0 0 24 24"><path d="${sign}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`)),
        h('div', {}, h('h2', {}, ...title), h('p', {}, ...text)),
        ...(paying.length ? [h('div', { class: 'losers' }, ...paying, paying.length > 1 && h('b', {}, '−1 ♥ each'))] : []));
      news.hidden = false;
      news.getAnimations().forEach(x => { x.cancel(); x.play(); }); // slides in again for each announcement
    };
    const name = (q: Player) => h('bdi', {}, q.name);
    const late = m.missed.length ? [...listed(m, m.missed), ` didn’t vote and ${plural(m.missed) ? 'lose' : 'loses'} a life. `] : [];
    news.hidden = true;
    if (!p) return;
    if (m.phase === 'believed') {
      const left = p.hand.length, count = left ? `${left} ${left === 1 ? 'card' : 'cards'} left` : 'no cards left';
      show('calm', 'M5 13l5 5L19 7', !m.passed.length ? ['Nobody voted'] : my(p) ? ['Everyone believed you'] : ['Everyone believed ', name(p)],
        my(p) ? [...late, `${isFake(m) ? 'You got away with a fake! ' : ''}You have ${count}.`] : [...(late.length ? late : ['Nobody loses a life. ']), name(p), ` has ${count}.`], m.missed);
    } else if (m.doubt && m.phase === 'reveal') {
      show('call', 'M12 4v10M12 19.5v.5', callers.length > 1 ? [`${votes(m)}!`] : [...listed(m, callers), plural(callers) ? ' call it a fake!' : ' calls it a fake!'], my(p) ? [...late, 'Let’s see what is under your paint.'] : [...late, 'Let’s see what is under ', name(p), '’s paint.']);
    } else if (m.doubt?.fake && !m.doubt.caught && m.phase === 'settled') {
      show('fake', 'M6 6l12 12M18 6L6 18', ['It was a fake!'], ['Not more than half said so. ', ...(my(p) ? ['You get'] : [name(p), ' gets']), ' away with it.']);
    } else if (m.doubt && m.phase === 'settled') {
      const fake = m.doubt.fake, losers = fake ? [m.play!.by] : callers, out = losers.filter(i => m.players[i]!.out === 'lives'), many = plural(losers);
      const pays = losers.length === 1 && out.length ? (many ? ' lose your last life and are out!' : ' loses the last life and is out!')
        : fake ? (many ? ' lose a life and take the card back.' : ' loses a life and takes the card back.') : many ? ' lose a life and draw a card.' : ' loses a life and draws a card.';
      const gone = losers.length > 1 && out.length ? [' ', ...listed(m, out), plural(out) ? ' are out!' : ' is out!'] : [];
      show(fake ? 'fake' : 'real', fake ? 'M6 6l12 12M18 6L6 18' : 'M5 13l5 5L19 7', [fake ? 'It was a fake!' : 'It was real!'], [isSpoiled(m) ? 'The right card, but painted. ' : '', ...listed(m, losers), pays, ...gone], losers);
    }
  }

  const VOTED = ['doubt', 'reveal', 'settled', 'believed'];
  type Vote = '' | 'fake' | 'real' | 'voted' | 'missed';
  /** What a player voted. It stays up until the next turn. Until everyone has voted, the others only see that someone did. */
  function choice(m: Match, i: number): Vote {
    if (!m.play || !VOTED.includes(m.phase)) return '';
    const vote = m.called.includes(i) ? 'fake' : m.passed.includes(i) ? 'real' : m.missed.includes(i) ? 'missed' : '';
    return vote && m.phase === 'doubt' && i !== session.seat ? 'voted' : vote;
  }
  const said = { fake: 'Fake', real: 'Real', voted: 'Voted', missed: 'No vote', '': '' };

  function seatNote(m: Match, i: number, p: Player) {
    if (p.out) return p.out === 'left' ? 'Left' : 'Out of lives';
    if (m.phase === 'turn' && m.turn === i) return 'At the easel'; // the same whether they paint or not
    if (m.play?.by === i) return 'Played a card';
    const c = choice(m, i);
    return c ? said[c] : undecided(m).includes(i) && m.phase === 'doubt' ? 'Voting…' : '';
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
      const details = [h('b', {}, p.name), lives(p.lives), h('small', {}, `${count} ${count === 1 ? 'card' : 'cards'}`), h('em', { class: choice(m, i) || (state[at]![6] === 'Voting…' ? 'wait' : '') }, String(state[at]![6])), ...(hurt ? [minusOne()] : [])];
      if (same) { while (portrait.nextSibling) portrait.nextSibling.remove(); box.append(...details); } else box.replaceChildren(portrait, ...details);
    });
    while (seats.children.length > order.length) seats.lastElementChild!.remove();
    seats.classList.toggle('few', order.length <= 3);
  }

  /** Who plays now and who comes after. Turns go around the table, also from one round to the next. */
  function drawQueue(m: Match) {
    const from = m.phase === 'target' ? m.queue[0] ?? 0 : Math.max(0, m.turn), n = m.players.length;
    const order = Array.from({ length: n }, (_, i) => (from + i) % n).filter(i => isIn(m.players[i])), skip = order[0] === from ? 0 : 1; // the last player may just have gone out
    const key = JSON.stringify([skip, session.faceCount, order.map(i => { const p = m.players[i]!; return [p.id, p.name, p.color, p.animal]; })]);
    if (key === queueShown) return;
    queueShown = key;
    queue.replaceChildren(...order.map((i, at) => {
      const p = m.players[i]!, place = at + skip, mine = i === session.seat;
      return h('li', { class: [place === 0 && 'now', place === 1 && 'next', mine && 'mine'].filter(Boolean).join(' ') }, h('span', { class: 'pic' }, face(p)), h('i', {}, place === 0 ? 'Now' : place === 1 ? 'Next' : String(place + 1)), h('b', {}, mine ? 'You' : p.name));
    }));
  }

  /** Whether this player has the power-up, and has not used it up. Nobody else's page shows any of it. */
  const powered = (m: Match) => m.power?.by === session.me && !m.power.done && isIn(m.players[m.power.at ? m.players.findIndex(p => p.id === m.power!.at) : session.seat]);

  /** The power-up: a player to pick, and then that player's cards. */
  function drawPeek(m: Match) {
    const mine = powered(m), p = mine && m.power!.at ? m.players.find(q => q.id === m.power!.at) : undefined;
    if (mine && (open || sabotage ? overEasel : peeking)) { if (!peek.isConnected) log.el.after(peek); } else peek.remove();
    // The card they have just played counts too, as it was before the paint.
    const down = p && ['dry', 'doubt', 'reveal', 'believed'].includes(m.phase) && m.players[m.play?.by ?? -1] === p ? m.play!.card : -1;
    const others = m.players.filter(q => q.id !== session.me && isIn(q));
    const key = !mine ? '' : JSON.stringify(p ? [p.name, down, p.hand] : [session.faceCount, others.map(q => [q.id, q.name, q.color, q.animal])]);
    if (key === peekShown) return;
    peekShown = key;
    const card = (c: Card, on: boolean) => h('div', { class: on ? 'card down' : 'card', role: 'img', 'aria-label': cardName(c) }, copyCanvas(freshCard(c)));
    peek.replaceChildren(...(p ? [h('h2', {}, h('bdi', {}, p.name), '’s cards'), h('p', {}, down < 0 ? 'You see them until their next card has been voted on.' : 'The one with the yellow edge is on the table, before any paint.'),
      h('div', { class: 'peeked' }, down >= 0 && card(down, true), ...p.hand.map(c => card(c, false)))]
      : mine ? [h('h2', {}, 'You have the Dummy'), h('p', {}, 'See someone’s cards until their next card is voted on. Works once. The others hear that it was used, not by whom.'),
        h('div', { class: 'marks' }, ...others.map(q => h('button', { type: 'button', title: `See ${q.name}’s cards`, onclick: () => session.peek(q.id) }, face(q), h('b', {}, q.name))))] : []));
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
    if (m.phase !== 'dry') stopSabotage();
    if (!m.play) { if (!held) played.replaceChildren(); }
    else if (m.phase === 'dry') played.replaceChildren(m.play.by === session.seat || maySquiggle(m, session.me) ? h('div', { class: 'card dealt' }, copyCanvas(playedCanvas(m.play))) : cardBack());
    else if (m.phase === 'reveal') played.replaceChildren(wipe(m));
    else if (m.phase === 'settled') played.replaceChildren(h('div', { class: 'card' }, copyCanvas(freshCard(m.play.card))), drawing(`<span class="stamp ${m.doubt!.fake ? 'fake' : 'real'}">${m.doubt!.fake ? 'Fake' : 'Real'}</span>`));
    else if (m.phase === 'doubt' || !played.firstChild) played.replaceChildren(h('div', { class: m.phase === 'doubt' ? 'card dealt' : 'card' }, copyCanvas(playedCanvas(m.play))));
  }

  function drawChoices(m: Match) {
    const open = m.phase === 'doubt', waiting = open ? undecided(m) : [], want = waiting.includes(session.seat) && !session.acted ? 'ask' : maySquiggle(m, session.me) && !session.acted ? 'squiggle' : '';
    if (ask.dataset.shows !== want) { // apart from the list, so a vote by someone else never swaps a button under the mouse
      ask.dataset.shows = want;
      ask.replaceChildren(...(want === 'squiggle' ? [h('button', { type: 'button', class: 'purple', onclick: squiggle }, 'Squiggle on it')] : want ? [
        h('button', { type: 'button', class: 'red', onclick: () => { session.do({ do: 'doubt' }); update(); } }, 'Fake'),
        h('button', { type: 'button', class: 'green', onclick: () => { session.do({ do: 'pass' }); update(); } }, 'Real'),
      ] : []));
    }
    voteCount.hidden = !open;
    if (!open && VOTED.includes(m.phase)) { // the count, with the names on each side
      const key = JSON.stringify([m.called, m.passed, m.missed]);
      if (voters.dataset.shows === key) return;
      voters.dataset.shows = key;
      voters.replaceChildren(...([['fake', 'Fake', m.called], ['real', 'Real', m.passed], ...(m.missed.length ? [['missed', 'No vote', m.missed] as const] : [])] as const).map(([kind, text, ids]) =>
        h('li', { class: `tally ${kind}` }, h('b', {}, `${text} ${ids.length}`), h('span', {}, ...(ids.length ? listed(m, ids) : ['Nobody'])))));
      return;
    }
    const all = open ? m.players.flatMap((_, i) => (waiting.includes(i) || m.called.includes(i) || m.passed.includes(i) ? [i] : [])) : [];
    const key = JSON.stringify([all.map(i => m.players[i]!.id), session.faceCount]), done = all.length - waiting.length;
    if (voters.dataset.shows !== key) {
      voters.dataset.shows = key;
      voters.replaceChildren(...all.map(i => h('li', {}, h('span', { class: 'pic' }, face(m.players[i]!)), h('b', {}, i === session.seat ? 'You' : h('bdi', {}, m.players[i]!.name)))));
    }
    all.forEach((i, at) => { // the tiles stay, so only a new vote moves
      const li = voters.children[at] as HTMLElement, wait = waiting.includes(i);
      li.className = wait ? 'pending' : 'voted';
      li.title = wait ? 'Still thinking' : 'Has voted';
    });
    const count = `${done} of ${all.length} voted`;
    if (voteCount.textContent !== count) voteCount.textContent = count;
    voteCount.style.setProperty('--done', `${all.length ? (done / all.length) * 100 : 0}%`);
  }

  const SQUIGGLY = 'Once, after someone plays a card and before the others see it, you can scribble on it. Nobody is told.';
  const squiggly = (m: Match) => m.squiggly?.by === session.me && !m.squiggly.used && isIn(m.players[session.seat]);

  function drawMe(p: Player, mine: Vote, power: boolean, squig: boolean) {
    const cards = `${p.hand.length} ${p.hand.length === 1 ? 'card' : 'cards'}`;
    const left = p.out ? 'You’re out' : p.lives === 1 ? 'Last life!' : `${p.lives} lives`;
    me.replaceChildren(face(p), h('div', { class: 'info' }, h('b', {}, p.name), lives(p.lives), h('p', {}, h('strong', {}, left), h('span', {}, cards))), h('em', { class: mine }, said[mine]),
      ...(power ? [h('button', { type: 'button', class: 'peek-tag', title: 'Your power-up. Nobody else can see this.', onclick: () => { if (open || sabotage) overEasel = !overEasel; else peeking = !peeking; drawPeek(session.match!); } }, 'Dummy')] : []),
      ...(squig ? [h('button', { type: 'button', class: 'peek-tag', title: SQUIGGLY, onclick: () => openDialog('You are Squiggly', [h('p', {}, SQUIGGLY)], [{ text: 'Got it', kind: 'main' }]) }, 'Squiggly')] : []));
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
    const meKey = JSON.stringify([p.name, p.color, p.animal, p.lives, p.out, p.hand.length, session.faceCount, choice(m, session.seat), powered(m), squiggly(m)]);
    if (meKey !== meShown) { meShown = meKey; drawMe(p, choice(m, session.seat), powered(m), squiggly(m)); }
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
    log.update(m, session.seat);
    drawPeek(m);
    drawQueue(m);
    const used = !!m.power?.at;
    if (used && dummyUsed === false) announce('The Dummy was used!', 'Someone is looking at another player’s cards.');
    dummyUsed = used;
    if (!greeted && squiggly(m) && m.round === 1 && m.phase === 'target') announce('You are Squiggly!', 'Once, you can scribble on a card after it is played.');
    greeted = true;
  }

  update();
  return {
    el, update,
    beat(t) {
      const m = session.match;
      if (!m || session.seat < 0) return;
      const drying = m.phase === 'dry', timed = m.phase === 'turn' || m.phase === 'doubt' || drying, left = Math.max(0, session.endsAt - t);
      clock.classList.toggle('off', !timed);
      if (timed) {
        const guess = m.phase === 'doubt', text = guess ? (left > 0 ? 'Guess time' : 'Time’s up') : drying ? 'Drying time' : 'Draw time';
        if (kind.textContent !== text) kind.textContent = text;
        clock.classList.toggle('guess', guess);
        clock.classList.toggle('dry', drying);
        bar.style.width = `${Math.min(100, (left / Math.max(1, m.ms)) * 100)}%`;
        const s = String(Math.ceil(left / 1000));
        if (seconds.textContent !== s) {
          seconds.textContent = s;
          if (!calm()) seconds.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], 220);
        }
        if (!drying) drawTick(left);
        clock.classList.toggle('hurry', left < 5000 && !drying);
      }
      if (sabotage && left <= 300) sendSabotage(); // whatever is on the card by now counts
      if (!notice.hidden && t > noticeEnds) notice.hidden = true;
      // Time is up: the card on the easel goes as it is, or a random one if none was picked.
      if (left <= 0 && myTurn()) play(open?.index ?? Math.floor(Math.random() * m.players[session.seat]!.hand.length));
      if (held) { send(); update(); }
      drawPlay();
    },
    close() { closeEasel(); stopSabotage(); },
  };
}
