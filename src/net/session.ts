// One player's seat in one match. The host's session runs the rules and sends the whole match to
// everyone after each change; the others send what they want to do. If the host drops out, the next
// player's session carries on from the last match it received.
import type { Rng } from '../game/cards';
import { type Action, type Match, type Settings, act, createMatch, expire, inGame, leave, reset, seat, seatOf, setSettings, start } from '../game/rules';
import type { Channel, Transport } from './transport';

export interface Profile { name: string; color: number }
type Message =
  | { t: 'hi'; profile: Profile }
  | { t: 'match'; m: Match; left: number }
  | { t: 'act'; k: number; a: Action }
  | { t: 'busy'; on: boolean }
  | { t: 'bye' };

const AWAY = 9000; // how long a player may be gone before the match goes on without them
const TAKEOVER = 5000;
const PLAY_GRACE = 2500; // time for a card played at the last second to arrive

export class Session {
  match: Match | null = null;
  /** When the current phase ends, on this device's clock (performance.now). */
  endsAt = 0;
  missing = false; // no such match answered
  busy = new Map<string, number>(); // whose brush is moving, and until when
  onChange: () => void = () => {};

  private channel: Channel | null = null;
  private pending: { k: number; a: Action; at: number } | null = null;
  private gone = new Map<string, number>();
  private saidHi = 0;
  private sentAt = 0;
  private upSince = 0;
  private openedAt = 0;
  private closed = false;

  constructor(readonly room: string, readonly me: string, private profile: Profile, create: boolean, private rng: Rng = Math.random) {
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
  configure(s: Partial<Settings>) { if (this.isHost) this.host(m => setSettings(m, s)); }
  start() { if (this.isHost) this.host(m => start(m, this.rng)); }
  toLobby() { if (this.isHost) this.host(m => reset(m)); }

  do(a: Action) {
    if (!this.match) return;
    if (this.isHost) { this.host(m => act(m, this.me, a)); return; }
    this.pending = { k: this.match.k, a, at: performance.now() };
    this.send({ t: 'act', k: this.match.k, a });
  }
  /** True once the player has acted in this phase, even before the host has answered. */
  get acted() { return !!this.pending && this.pending.k === this.match?.k; }

  setBusy(on: boolean) { this.markBusy(this.me, on); this.send({ t: 'busy', on }); }

  // ---- the beat: call a few times a second ------------------------------------------

  tick(now = performance.now()) {
    const c = this.channel, m = this.match;
    if (!c) return;
    if (!c.connected()) { this.upSince = now; return; }
    if (!m || (!this.isHost && this.seat < 0)) {
      if (now - this.saidHi > 1500) this.hello();
      if (!m && !this.missing && now - this.openedAt > 7000) { this.missing = true; this.onChange(); }
      if (!m) return;
    }
    if (now - this.upSince > TAKEOVER) this.watch(now, new Set(c.present()));
    if (this.isHost) {
      const grace = m.phase === 'turn' ? PLAY_GRACE : 0;
      if (m.ms && now > this.endsAt + grace) this.host(x => expire(x, this.rng));
      else if (now - this.sentAt > 2000) this.publish(false);
    } else if (this.pending) {
      if (this.pending.k !== m.k || m.passed.includes(this.seat)) this.pending = null;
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
    const m = this.match;
    if (message.t === 'match') {
      const next = message.m;
      if (!next || !Array.isArray(next.players) || !Array.isArray(next.queue) || !next.settings || next.host !== from) return;
      if (m && (next.epoch < m.epoch || (next.epoch === m.epoch && next.v <= m.v))) return;
      const newPhase = !m || m.k !== next.k || m.epoch !== next.epoch;
      this.match = next;
      this.missing = false;
      if (newPhase) this.endsAt = performance.now() + Math.max(0, Number(message.left) || 0);
      const mine = next.players[this.seat];
      if (!mine || mine.out === 'left') this.hello();
      this.onChange();
    } else if (message.t === 'busy') {
      this.markBusy(from, !!message.on);
    } else if (!m) {
      return;
    } else if (!this.isHost) {
      // The host asking to join means its page was reloaded and it lost the match.
      if (from === m.host && (message.t === 'hi' || message.t === 'bye')) this.takeOverIfNext(new Set(this.channel?.present() ?? []), message.t === 'bye');
    } else if (message.t === 'hi') {
      this.gone.delete(from);
      if (!this.host(x => seat(x, from, message.profile?.name, Number(message.profile?.color)))) this.publish(false);
    } else if (message.t === 'act') {
      if (message.k === m.k && message.a) this.host(x => act(x, from, message.a));
    } else if (message.t === 'bye') {
      this.host(x => leave(x, from, this.rng));
    }
  }

  private markBusy(id: string, on: boolean) {
    if (on) this.busy.set(id, performance.now() + 1500); else this.busy.delete(id);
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
  private hello() { this.saidHi = performance.now(); this.send({ t: 'hi', profile: this.profile }); }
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
