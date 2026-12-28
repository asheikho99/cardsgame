// The Art of Lying, with no screen, network or clock in it. The host runs these functions
// and sends the resulting Match to everyone, so any other front end can reuse them as they are.
import { type Card, type Rng, UNFINISHED, dealHand, drawCard, kindOf, pickKinds, shuffled } from './cards';

/** Goes up whenever a match from an older page would not work with this code. Pages with different numbers do not play together. */
export const RULES = 6;
export const LIVES = 5;
export const HAND = 7;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const COLORS = 8;
export const LIMITS = { paint: { min: 10, max: 120, step: 5, start: 30 }, least: { min: 0, max: 120, step: 5, start: 30 }, doubt: { min: 3, max: 20, step: 1, start: 7 } } as const;
/** How long every card stays hidden after it is played when Squiggly is in the match, whether they use it or not, so that nobody can tell. */
export const DRYING = 10;
const MAX_PICTURE = 60_000;

export type Phase =
  | 'lobby'
  | 'target' // the round's target card is shown
  | 'turn' // one painter picks, paints and plays a card
  | 'dry' // the card is played but hidden, and Squiggly may scribble on it
  | 'doubt' // the others may doubt it
  | 'believed' // nobody did, so what it was stays a secret
  | 'reveal' // somebody did, and the card is wiped clean
  | 'settled' // the life is lost and the cards move
  | 'over';

export interface Player {
  id: string;
  name: string;
  color: number;
  animal: number;
  lives: number;
  hand: Card[];
  out: '' | 'lives' | 'left';
  sneaked: number; // fakes that were not caught
  dry?: number; // turns in a row without a card that matches the target
}
/** look: what Squiggly made of the picture. It changes what everyone sees, and nothing about what the card is. */
export interface Play { by: number; card: Card; picture: string; look?: string }
/** In seconds. No card is shown before `least` has passed, so the wait does not tell whether it was painted. The players' screens see to that. */
export interface Settings {
  paint: number; least: number; doubt: number;
  peek: boolean; // whether one random player gets the Dummy power-up
  squiggly: boolean; // whether one random player is Squiggly
}

/** The Dummy power-up of one random player: once, at any time, they see someone's cards until that player's next card has been voted on. Everyone hears that it was used, but not by whom or on whom. */
export interface Power {
  by: string; // the id of who has it
  at: string; // whose cards they look at, empty until they use it
  later: boolean; // the card on the table had been voted on already, so it is about the one after that
  done: boolean;
}

/** One play, for the match log. `real` and `fake` are who voted for what. When nobody called it a fake, what it was stays a secret and `was` is empty. */
export interface Entry { round: number; by: number; target: Card; real: number[]; fake: number[]; missed: number[]; was: '' | 'fake' | 'real' }

export interface Match {
  rules: number; // RULES of the host's page
  host: string;
  epoch: number; // goes up when another player takes over as host
  v: number; // goes up with every change
  k: number; // goes up with every phase
  phase: Phase;
  ms: number; // how long this phase lasts, 0 for no limit
  settings: Settings;
  power: Power | null;
  squiggly: { by: string; used: boolean } | null; // who may scribble on one card. Only their own screen shows it.
  players: Player[];
  kinds: Card[];
  round: number;
  target: Card;
  first: number;
  turn: number;
  queue: number[];
  play: Play | null;
  passed: number[];
  called: number[]; // who voted that it is a fake, like `passed` for real
  missed: number[]; // who did not vote in time
  back: number[]; // who came back during this vote. They sit it out, because the time may be nearly up
  doubt: { by: number[]; fake: boolean; caught: boolean } | null; // once everyone has voted, if anyone called it a fake. caught: more than half did
  winner: number;
  log: Entry[]; // the oldest first
}

export type Action =
  | { do: 'play'; index: number; card: Card; picture: string }
  | { do: 'doubt' }
  | { do: 'pass' }
  | { do: 'peek'; who: string }
  | { do: 'squiggle'; picture: string };

export function createMatch(host: string): Match {
  return {
    rules: RULES, host, epoch: 1, v: 1, k: 1, phase: 'lobby', ms: 0,
    settings: { paint: LIMITS.paint.start, least: LIMITS.least.start, doubt: LIMITS.doubt.start, peek: false, squiggly: false }, power: null, squiggly: null,
    players: [], kinds: [], round: 0, target: 0, first: -1, turn: -1, queue: [], play: null, passed: [], called: [], missed: [], back: [], doubt: null, winner: -1, log: [],
  };
}

const go = (m: Match, phase: Phase, ms = 0) => { m.k++; m.phase = phase; m.ms = ms; };
export const seatOf = (m: Match, id: string) => m.players.findIndex(p => p.id === id);
export const isIn = (p: Player | undefined): p is Player => !!p && !p.out;
export const inGame = (m: Match) => m.phase !== 'lobby' && m.phase !== 'over';
/** Only a matching card that was played untouched is real. Any paint makes it a fake, even when it ends up looking right. */
export const isFake = (m: Match) => !!m.play && (m.play.picture !== '' || kindOf(m.play.card) !== kindOf(m.target));
/** The right card, but painted on. */
export const isSpoiled = (m: Match) => isFake(m) && kindOf(m.play!.card) === kindOf(m.target);
const alive = (m: Match) => m.players.flatMap((p, i) => (isIn(p) ? [i] : []));

// ---- the lobby --------------------------------------------------------------

const cleanName = (name: unknown) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Painter';

function freeColor(m: Match, wanted: number, self: number) {
  const taken = new Set(m.players.filter((_, i) => i !== self).map(p => p.color));
  for (let i = 0; i < COLORS; i++) {
    const c = (((Math.trunc(wanted) || 0) % COLORS) + COLORS + i) % COLORS;
    if (!taken.has(c)) return c;
  }
  return 0;
}

/** Seats a new player, updates a nickname or color in the lobby, or brings back someone who dropped out. */
export function seat(m: Match, id: string, name: unknown, color: number): boolean {
  const at = seatOf(m, id);
  const p = m.players[at];
  if (p) {
    if (p.out === 'left' && inGame(m)) { p.out = p.lives > 0 ? '' : 'lives'; if (m.phase === 'doubt') m.back.push(at); return true; }
    if (m.phase !== 'lobby') return false;
    const next = { name: cleanName(name), color: freeColor(m, color, at) };
    if (next.name === p.name && next.color === p.color) return false;
    Object.assign(p, next);
    return true;
  }
  if (inGame(m)) { // from a new tab or another device: whoever has the nickname of a player who left gets that seat back
    const gone = m.players.find(q => q.out === 'left' && q.name.toLowerCase() === cleanName(name).toLowerCase());
    if (!gone) return false;
    const old = gone.id;
    gone.id = id;
    if (m.power?.by === old) m.power.by = id;
    if (m.power?.at === old) m.power.at = id;
    if (m.squiggly?.by === old) m.squiggly.by = id;
    return seat(m, id, name, color);
  }
  if (m.phase !== 'lobby' || m.players.length >= MAX_PLAYERS) return false;
  const animals = new Set(m.players.map(q => q.animal));
  const animal = [0, 1, 2, 3, 4, 5].find(a => !animals.has(a)) ?? 0;
  m.players.push({ id, name: cleanName(name), color: freeColor(m, color, -1), animal, lives: LIVES, hand: [], out: '', sneaked: 0 });
  return true;
}

export function leave(m: Match, id: string, rng: Rng): boolean {
  const at = seatOf(m, id);
  const p = m.players[at];
  if (!p || p.out === 'left') return false;
  if (!inGame(m)) {
    if (m.phase === 'lobby') m.players.splice(at, 1);
    else p.out = 'left';
    return true;
  }
  p.out = 'left';
  if (alive(m).length <= 1) finish(m);
  else if (m.phase === 'turn' && m.turn === at) nextTurn(m, rng);
  else if (m.phase === 'doubt') countVotes(m);
  return true;
}

export function setSettings(m: Match, s: Partial<Settings>): boolean {
  if (m.phase !== 'lobby') return false;
  for (const key of ['paint', 'least', 'doubt'] as const) {
    const v = Number(s[key]);
    if (s[key] !== undefined && Number.isFinite(v)) m.settings[key] = Math.min(LIMITS[key].max, Math.max(LIMITS[key].min, Math.round(v)));
  }
  if (typeof s.peek === 'boolean') m.settings.peek = s.peek;
  if (typeof s.squiggly === 'boolean') m.settings.squiggly = s.squiggly;
  // A turn cannot be shorter than its minimum: the one that was not just set gives way.
  if (s.least !== undefined) m.settings.paint = Math.max(m.settings.paint, m.settings.least);
  else m.settings.least = Math.min(m.settings.least, m.settings.paint);
  return true;
}

// ---- the match ----------------------------------------------------------------

export function start(m: Match, rng: Rng): boolean {
  if (m.phase !== 'lobby' || m.players.length < MIN_PLAYERS) return false;
  m.kinds = pickKinds(rng);
  for (const p of m.players) {
    p.lives = LIVES; p.out = ''; p.sneaked = 0;
    p.hand = dealHand(m.kinds, HAND, rng); p.dry = 0;
  }
  const [a, b] = shuffled(m.players, rng); // never both for the same player
  m.power = m.settings.peek ? { by: a!.id, at: '', later: false, done: false } : null;
  m.squiggly = m.settings.squiggly ? { by: b!.id, used: false } : null;
  m.round = 0; m.winner = -1; m.log = [];
  m.first = Math.floor(rng() * m.players.length) - 1;
  nextRound(m, rng);
  return true;
}

/** Back to the lobby with the same players, or without those who left. */
export function reset(m: Match): boolean {
  if (m.phase === 'lobby') return false;
  m.players = m.players.filter(p => p.out !== 'left');
  for (const p of m.players) { p.hand = []; p.out = ''; p.lives = LIVES; p.sneaked = 0; }
  m.play = null; m.doubt = null; m.queue = []; m.passed = []; m.called = []; m.missed = []; m.back = []; m.turn = -1; m.winner = -1; m.round = 0; m.log = []; m.power = null; m.squiggly = null;
  go(m, 'lobby');
  return true;
}

function finish(m: Match) {
  const left = alive(m);
  const empty = left.find(i => m.players[i]!.hand.length === 0);
  m.winner = empty ?? left[0] ?? -1;
  m.play = null; m.doubt = null;
  go(m, 'over');
}

const holds = (p: Player, kind: Card) => p.hand.some(c => kindOf(c) === kind);
/** How often someone should hold the target, by how many turns in a row they did not. */
const LUCK = [0.6, 0.85, 1];
/**
 * Picks the target from what everyone holds. A coin for each player says whether they should have a match, and the card
 * that fits those best is it. The coins are apart from each other, so your own hand says nothing about anyone else's.
 */
function pickTarget(m: Match, rng: Rng): Card {
  const wishes = m.queue.map(i => { const p = m.players[i]!, dry = p.dry ?? 0; return { p, dry, match: rng() < LUCK[Math.min(dry, LUCK.length - 1)]! }; });
  let best = -1, kind = m.kinds[0]!;
  for (const k of shuffled(m.kinds, rng)) {
    if (k === kindOf(m.target)) continue; // never the same one twice in a row
    const score = wishes.reduce((sum, w) => sum + (holds(w.p, k) === w.match ? 1 + w.dry : 0), 0);
    if (score > best) { best = score; kind = k; }
  }
  for (const { p, dry } of wishes) p.dry = holds(p, kind) ? 0 : dry + 1;
  return (UNFINISHED + Math.floor(rng() * (100 - UNFINISHED))) * 100 + kind; // drawn in a new way each round, and always complete
}

function nextRound(m: Match, rng: Rng) {
  const players = alive(m), n = m.players.length;
  m.round++;
  if (m.turn >= 0) m.first = m.turn; // carry on from whoever played last, so that nobody plays twice in a row
  do m.first = (m.first + 1) % n; while (!players.includes(m.first));
  m.queue = Array.from({ length: n }, (_, i) => (m.first + i) % n).filter(i => players.includes(i));
  m.target = pickTarget(m, rng);
  m.play = null; m.doubt = null; m.passed = []; m.called = []; m.missed = []; m.back = []; m.turn = -1;
  go(m, 'target', 2800);
}

function nextTurn(m: Match, rng: Rng) {
  const w = m.power;
  if (w?.at && m.play && m.players[m.play.by]?.id === w.at) { if (w.later) w.later = false; else w.done = true; }
  m.play = null; m.doubt = null; m.passed = []; m.called = []; m.missed = []; m.back = [];
  while (m.queue.length && !isIn(m.players[m.queue[0]!])) m.queue.shift();
  const next = m.queue.shift();
  if (next === undefined) return nextRound(m, rng);
  m.turn = next;
  go(m, 'turn', m.settings.paint * 1000);
}

function afterPlay(m: Match, rng: Rng) {
  const left = alive(m);
  if (left.length <= 1 || left.some(i => m.players[i]!.hand.length === 0)) finish(m);
  else nextTurn(m, rng);
}

/** Who still has to vote. */
export const undecided = (m: Match) => alive(m).filter(i => i !== m.play?.by && !m.passed.includes(i) && !m.called.includes(i) && !m.missed.includes(i) && !m.back.includes(i));

/** A tie is not enough. */
export const mostSaidFake = (fake: readonly number[], real: readonly number[]) => fake.length > real.length;

function countVotes(m: Match) {
  if (undecided(m).length) return;
  if (!m.called.length) { believe(m); return; }
  m.doubt = { by: [...m.called], fake: isFake(m), caught: mostSaidFake(m.called, m.passed) };
  go(m, 'reveal', 3600);
}

function note(m: Match) {
  (m.log ??= []).push({ round: m.round, by: m.play!.by, target: m.target, real: [...m.passed], fake: [...m.called], missed: [...m.missed], was: !m.doubt ? '' : m.doubt.fake ? 'fake' : 'real' });
  if (m.log.length > 60) m.log.shift(); // the whole match is sent after every change
}

function believe(m: Match) {
  note(m);
  if (isFake(m)) m.players[m.play!.by]!.sneaked++;
  go(m, 'believed', 2300);
}

export const maySquiggle = (m: Match, id: string) => m.phase === 'dry' && !!m.play && m.squiggly?.by === id && !m.squiggly.used && m.players[m.play.by]?.id !== id && isIn(m.players[seatOf(m, id)]);

export function act(m: Match, id: string, a: Action): boolean {
  const at = seatOf(m, id);
  const p = m.players[at];
  if (!isIn(p)) return false;
  if (a.do === 'peek') {
    const w = m.power;
    if (!w || w.by !== id || w.at || a.who === id || !isIn(m.players[seatOf(m, a.who)])) return false;
    w.at = a.who;
    w.later = ['reveal', 'settled', 'believed'].includes(m.phase) && m.players[m.play?.by ?? -1]?.id === a.who;
    return true;
  }
  if (a.do === 'play') {
    if (m.phase !== 'turn' || m.turn !== at || p.hand[a.index] !== a.card) return false;
    const picture = typeof a.picture === 'string' && a.picture.length <= MAX_PICTURE ? a.picture : '?'; // unreadable, but still paint
    p.hand.splice(a.index, 1);
    m.play = { by: at, card: a.card, picture };
    m.passed = []; m.called = []; m.missed = []; m.back = []; m.doubt = null;
    if (m.squiggly) go(m, 'dry', DRYING * 1000); else go(m, 'doubt', m.settings.doubt * 1000);
    return true;
  }
  if (a.do === 'squiggle') {
    if (!maySquiggle(m, id) || typeof a.picture !== 'string' || a.picture.length > MAX_PICTURE) return false;
    m.play!.look = a.picture;
    m.squiggly!.used = true; // the wait goes on as always
    return true;
  }
  if (m.phase !== 'doubt' || !m.play || m.play.by === at) return false;
  if (!undecided(m).includes(at)) return false; // a vote is final
  (a.do === 'doubt' ? m.called : m.passed).push(at);
  countVotes(m);
  return true;
}

function settle(m: Match, rng: Rng) {
  const { by, fake, caught } = m.doubt!;
  if (fake && !caught) m.players[m.play!.by]!.sneaked++;
  // Everyone who called a real card a fake pays, also when the others outvoted them.
  for (const i of !fake ? by : caught ? [m.play!.by] : []) {
    const loser = m.players[i]!;
    loser.hand.push(fake ? m.play!.card : drawCard(m.kinds, rng));
    loser.lives--;
    if (loser.lives <= 0 && !loser.out) loser.out = 'lives';
  }
  note(m);
  go(m, 'settled', 4200);
}

/** Call when the current phase has run out of time. */
export function expire(m: Match, rng: Rng): boolean {
  switch (m.phase) {
    case 'target': nextTurn(m, rng); return true;
    case 'turn': { // no card came: one is played as it is
      const p = m.players[m.turn]!, index = Math.floor(rng() * p.hand.length);
      return act(m, p.id, { do: 'play', index, card: p.hand[index]!, picture: '' });
    }
    case 'dry': go(m, 'doubt', m.settings.doubt * 1000); return true;
    case 'doubt': // whoever has not voted loses a life, and the others decide
      m.missed = undecided(m);
      for (const i of m.missed) { const p = m.players[i]!; if (--p.lives <= 0) p.out = 'lives'; }
      countVotes(m);
      return true;
    case 'reveal': settle(m, rng); return true;
    case 'believed': case 'settled': afterPlay(m, rng); return true;
    default: return false;
  }
}

