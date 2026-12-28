// One player's seat in one match. The host's session runs the rules and sends the whole match to
// everyone after each change; the others send what they want to do. If the host drops out, the next
// player's session carries on from the last match it received.
import type { Rng } from '../game/cards';
import { type Action, type Match, type Settings, RULES, act, createMatch, expire, inGame, isIn, leave, reset, seat, seatOf, setSettings, start } from '../game/rules';
import type { Channel, Transport } from './transport';

/** face: what the player drew as their avatar, packed. Without it they are an animal. */
export interface Profile { name: string; color: number; face?: string }
export const MAX_FACE = 16_000; // characters
type Message =
  | { t: 'hi'; profile: Profile; rules: number }
  | { t: 'match'; m: Match; left: number }
  | { t: 'act'; k: number; a: Action }
  | { t: 'face'; face: string } // what I look like. Not part of the match, which is sent far more often
  | { t: 'look'; of: string[] } // asks these players for their faces
  | { t: 'bye' };

const AWAY = 9000; // how long a player may be gone before the match goes on without them
const TAKEOVER = 5000;
const PLAY_GRACE = 2500; // time for a card played at the last second to arrive

export class Session {
  match: Match | null = null;
  /** When the current phase ends, on this device's clock (performance.now). */
  endsAt = 0;
  missing = false; // no such match answered
  outdated: '' | 'me' | 'host' = ''; // whose page is too old for the two to play together
  /** The faces that players drew, by player. Empty text means that they have none. */
  readonly faces = new Map<string, string>();
  faceCount = 0; // goes up when one of them changes
  onChange: () => void = () => {};

  private channel: Channel | null = null;
  private asking: { who: string; at: number } | null = null; // a peek that the host has not answered yet
  private pending: { k: number; a: Action; at: number } | null = null;
  private gone = new Map<string, number>();
  private saidHi = 0;
  private sentAt = 0;
  private upSince = 0;
  private openedAt = 0;
  private closed = false;
  private wasDown = false;
  private askedAt = 0;
  private askAgain = 1500;
  private shownAt = -5000;

  constructor(readonly room: string, readonly me: string, private profile: Profile, create: boolean, private rng: Rng = Math.random) {
    this.faces.set(me, profile.face ?? '');
    if (create) { this.match = createMatch(me); seat(this.match, me, profile.name, profile.color); }
  }

  get isHost() { return this.match?.host === this.me; }
  get seat() { return this.match ? seatOf(this.match, this.me) : -1; }
  get online() { return this.channel?.connected() ?? false; }

  async open(transport: Transport) {
    const channel = await transport.open(this.room, this.me, (from, message) => this.receive(from, message as Message));
    if (this.closed) { channel.leave(); return; }
    this.channel = channel;
    this.openedAt = this.upSince = performance.now();
    if (this.isHost) this.publish(false); else this.hello();
    this.showFace();
  }

  close() {
    this.closed = true;
    this.send({ t: 'bye' });
    const c = this.channel;
    this.channel = null;
    setTimeout(() => c?.leave(), 150); // lets the goodbye out first
  }

  // ---- what the player does ---------------------------------------------------

  setProfile(profile: Profile) {
    this.profile = profile;
    if (this.isHost) this.host(m => seat(m, this.me, profile.name, profile.color)); else this.hello();
  }
  setFace(face: string) {
    this.profile = { ...this.profile, face };
    this.learnFace(this.me, face);
    this.showFace();
  }
  configure(s: Partial<Settings>) { if (this.isHost) this.host(m => setSettings(m, s)); }
  start() { if (this.isHost) this.host(m => start(m, this.rng)); }
  /** Another match right away, with the same players and settings. */
  again() { if (this.isHost) this.host(m => { const cleared = reset(m); return start(m, this.rng) || cleared; }); }
  toLobby() { if (this.isHost) this.host(m => reset(m)); }

  do(a: Action) {
    if (!this.match) return;
    if (this.isHost) { this.host(m => act(m, this.me, a)); return; }
    this.pending = { k: this.match.k, a, at: performance.now() };
    this.send({ t: 'act', k: this.match.k, a });
  }
  /** Uses the power-up. Apart from do(), because it neither belongs to a phase nor counts as this phase's action. */
  peek(who: string) {
    if (!this.match) return;
    if (this.isHost) { this.host(m => act(m, this.me, { do: 'peek', who })); return; }
    this.asking = { who, at: performance.now() };
    this.send({ t: 'act', k: this.match.k, a: { do: 'peek', who } });
  }
  /** True once the player has acted in this phase, even before the host has answered. */
  get acted() { return !!this.pending && this.pending.k === this.match?.k; }

  // ---- the beat: call a few times a second ------------------------------------------

  tick(now = performance.now()) {
    const c = this.channel, m = this.match;
    if (!c) return;
    if (!c.connected()) { this.upSince = now; this.wasDown = true; return; }
    if (this.wasDown) { // faces may have changed on either side meanwhile
      this.wasDown = false;
      this.showFace();
      this.send({ t: 'look', of: [...this.faces.keys()].filter(id => id !== this.me) });
    }
    if (!m || (!this.isHost && this.seat < 0)) {
      if (now - this.saidHi > 1500) this.hello();
      if (!m && !this.missing && !this.outdated && now - this.openedAt > 7000) { this.missing = true; this.onChange(); }
      if (!m) return;
    }
    const unknown = m.players.filter(p => p.out !== 'left' && !this.faces.has(p.id)).map(p => p.id);
    if (unknown.length && now - this.askedAt > this.askAgain) {
      this.askedAt = now;
      this.askAgain = Math.min(30_000, this.askAgain * 1.5);
      this.send({ t: 'look', of: unknown });
    }
    if (this.asking) {
      const { who, at } = this.asking;
      if (!m.power || m.power.at || !isIn(m.players[seatOf(m, who)])) this.asking = null;
      else if (now - at > 700) this.peek(who);
    }
    if (now - this.upSince > TAKEOVER) this.watch(now, new Set(c.present()));
    if (this.isHost) {
      const grace = m.phase === 'turn' ? PLAY_GRACE : m.phase === 'dry' ? 800 : m.phase === 'doubt' ? 1000 : 0; // for a vote at the last second too
      const moved = m.ms > 0 && now > this.endsAt + grace && this.host(x => expire(x, this.rng));
      if (!moved && now - this.sentAt > 2000) this.publish(false);
    } else if (this.pending) {
      if (this.pending.k !== m.k || m.passed.includes(this.seat) || m.called.includes(this.seat) || (this.pending.a.do === 'squiggle' && m.squiggly?.used)) this.pending = null;
      else if (now - this.pending.at > 700) { this.pending.at = now; this.send({ t: 'act', k: this.pending.k, a: this.pending.a }); }
    }
  }

  private watch(now: number, here: Set<string>) {
    const m = this.match!;
    for (const p of m.players) {
      if (here.has(p.id)) this.gone.delete(p.id);
      else if (!this.gone.has(p.id)) this.gone.set(p.id, now);
    }
    const away = (id: string) => now - (this.gone.get(id) ?? now);
    if (this.isHost) {
      for (const p of [...m.players]) if (p.id !== this.me && p.out !== 'left' && away(p.id) > AWAY) this.host(x => leave(x, p.id, this.rng));
    } else if (away(m.host) > TAKEOVER) this.takeOverIfNext(here);
  }

  private takeOverIfNext(here: Set<string>, saidBye = false) {
    const m = this.match!;
    const next = m.players.find(p => p.id !== m.host && p.out !== 'left' && here.has(p.id));
    if (next?.id !== this.me) return;
    const old = m.host;
    m.host = this.me;
    m.epoch++;
    // Someone who only lost the connection keeps their seat until watch() gives up on them.
    this.host(x => { if (saidBye) leave(x, old, this.rng); return true; });
  }

  // ---- messages -----------------------------------------------------------------------

  private receive(from: string, message: Message) {
    if (!message || typeof message !== 'object' || this.closed) return;
    if (message.t === 'face') { this.learnFace(from, message.face); return; }
    if (message.t === 'look') {
      if (Array.isArray(message.of) && message.of.includes(this.me) && performance.now() - this.shownAt > 1000) this.showFace();
      return;
    }
    const m = this.match;
    if (message.t === 'match') {
      const next = message.m;
      if (!next || !Array.isArray(next.players) || !Array.isArray(next.queue) || !next.settings || next.host !== from) return;
      if (next.rules !== RULES) { this.differs(next.rules); return; }
      this.outdated = '';
      if (m && (next.epoch < m.epoch || (next.epoch === m.epoch && next.v <= m.v))) return;
      const newPhase = !m || m.k !== next.k || m.epoch !== next.epoch;
      this.match = next;
      this.missing = false;
      if (newPhase) this.endsAt = performance.now() + Math.max(0, Number(message.left) || 0);
      const mine = next.players[this.seat];
      if (!mine || mine.out === 'left') this.hello();
      this.onChange();
    } else if (message.t === 'hi' && Number(message.rules) > RULES) {
      if (this.isHost) this.differs(message.rules);
    } else if (!m) {
      return;
    } else if (!this.isHost) {
      // The host asking to join means its page was reloaded and it lost the match.
      if (from === m.host && (message.t === 'hi' || message.t === 'bye')) this.takeOverIfNext(new Set(this.channel?.present() ?? []), message.t === 'bye');
    } else if (message.t === 'hi') {
      this.gone.delete(from);
      if (!this.host(x => seat(x, from, message.profile?.name, Number(message.profile?.color)))) this.publish(false);
    } else if (message.t === 'act') {
      if (message.a && (message.k === m.k || message.a.do === 'peek')) this.host(x => act(x, from, message.a));
    } else if (message.t === 'bye') {
      this.host(x => leave(x, from, this.rng));
    }
  }

  private differs(rules: unknown) {
    const who = Number(rules) > RULES ? 'me' : 'host';
    if (this.outdated === who) return;
    this.outdated = who;
    this.onChange();
  }

  private host(change: (m: Match) => boolean) {
    const m = this.match;
    if (!m) return false;
    const k = m.k;
    if (!change(m)) return false;
    m.v++;
    if (m.k !== k) this.endsAt = performance.now() + m.ms;
    this.publish(true);
    return true;
  }

  private publish(changed: boolean) {
    this.sentAt = performance.now();
    this.send({ t: 'match', m: this.match!, left: Math.max(0, this.endsAt - this.sentAt) });
    if (changed) this.onChange();
  }
  private showFace() { this.shownAt = performance.now(); this.send({ t: 'face', face: this.faces.get(this.me) ?? '' }); }
  private learnFace(id: string, sent: unknown) {
    const face = typeof sent === 'string' && sent.length <= MAX_FACE ? sent : '';
    if (this.faces.get(id) === face || (!this.faces.has(id) && this.faces.size >= 40)) return;
    this.faces.set(id, face);
    this.faceCount++;
    this.askAgain = 1500;
    this.onChange();
  }
  private hello() { this.saidHi = performance.now(); this.send({ t: 'hi', profile: this.profile, rules: RULES }); }
  private send(message: Message) { this.channel?.send(message); }

  get playing() { return !!this.match && inGame(this.match); }
}

/** Timers slow down in a background tab, and the host's tab runs the match, so the beat comes from a worker. */
export function heartbeat(ms: number, fn: () => void) {
  try {
    const worker = new Worker(URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' })));
    worker.onmessage = fn;
    worker.onerror = () => { worker.terminate(); setInterval(fn, ms); };
  } catch { setInterval(fn, ms); }
}

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0 or 1, which look alike
export const randomRoom = () => Array.from(crypto.getRandomValues(new Uint32Array(5)), n => LETTERS[n % LETTERS.length]).join('');
export const cleanRoom = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
