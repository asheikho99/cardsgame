import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_FACE, Session, cleanRoom, randomRoom } from './session';
import { type Channel, type Transport, chunker } from './transport';

// A room in memory that can lose messages, so the tests also cover a bad connection.
// Which ones get lost is the same in every run.
function hub(loss = 0) {
  let seed = 7;
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const rooms = new Map<string, Map<string, (from: string, m: unknown) => void>>();
  const transport: Transport = {
    links: true,
    async open(room, me, onMessage): Promise<Channel> {
      const people = rooms.get(room) ?? new Map();
      rooms.set(room, people);
      people.set(me, onMessage);
      return {
        send: m => {
          const text = JSON.stringify(m);
          for (const [id, fn] of people) if (id !== me && chance() >= loss) setTimeout(() => fn(me, JSON.parse(text)), 20);
        },
        present: () => [...people.keys()],
        connected: () => true,
        leave: () => people.delete(me),
      };
    },
  };
  return { transport, drop: (room: string, id: string) => rooms.get(room)?.delete(id) };
}

const sessions: Session[] = [];
async function join(t: Transport, id: string, create = false) {
  const s = new Session('ROOM1', id, { name: id, color: 0 }, create);
  sessions.push(s);
  await s.open(t);
  return s;
}
let beat: ReturnType<typeof setInterval>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  sessions.length = 0;
  beat = setInterval(() => sessions.forEach(s => s.tick()), 100);
});
afterEach(() => { clearInterval(beat); vi.useRealTimers(); });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('faces that players drew', () => {
  const draw = async (t: Transport, id: string, face: string, create = false) => {
    const s = new Session('ROOM1', id, { name: id, color: 0, face }, create);
    sessions.push(s);
    await s.open(t);
    return s;
  };
  it('reach everyone, also those who join later', async () => {
    const { transport } = hub();
    const a = await draw(transport, 'a', 'FACE-A', true), b = await draw(transport, 'b', '');
    await wait(3000);
    const c = await draw(transport, 'c', 'FACE-C');
    await wait(3000);
    for (const s of [a, b, c]) expect([s.faces.get('a'), s.faces.get('b'), s.faces.get('c')]).toEqual(['FACE-A', '', 'FACE-C']);
    b.setFace('FACE-B');
    await wait(100);
    for (const s of [a, b, c]) expect(s.faces.get('b')).toBe('FACE-B');
  });
  it('get through a bad connection', async () => {
    const { transport } = hub(0.4);
    const a = await draw(transport, 'a', 'FACE-A', true), b = await draw(transport, 'b', 'FACE-B');
    await wait(300_000); // half of the time 8 seconds are enough, but it can take minutes
    expect([a.faces.get('b'), b.faces.get('a')]).toEqual(['FACE-B', 'FACE-A']);
  });
  it('are left out when they are too big', async () => {
    const { transport } = hub();
    const a = await draw(transport, 'a', '', true);
    await draw(transport, 'b', 'x'.repeat(MAX_FACE + 1));
    await wait(3000);
    expect(a.faces.get('b')).toBe('');
  });
});

describe('a room', () => {
  it('seats friends who join by room ID and keeps everyone on the same match', async () => {
    const { transport } = hub();
    const a = await join(transport, 'a', true), b = await join(transport, 'b'), c = await join(transport, 'c');
    await wait(500);
    expect(a.match!.players.map(p => p.name)).toEqual(['a', 'b', 'c']);
    a.configure({ paint: 45 });
    a.start();
    await wait(3500);
    expect(a.match!.phase).toBe('turn');
    expect(b.match).toEqual(a.match);
    expect(c.match).toEqual(a.match);
    expect(b.match!.ms).toBe(45_000);
    expect(Math.abs(a.endsAt - b.endsAt)).toBeLessThan(100);
  });
  it('says so when nobody answers for a room ID', async () => {
    const { transport } = hub();
    const lost = await join(transport, 'x');
    await wait(8000);
    expect(lost.missing).toBe(true);
  });
  it('survives lost messages', async () => {
    const { transport } = hub(0.4);
    const a = await join(transport, 'a', true), b = await join(transport, 'b');
    await wait(9000);
    a.start();
    for (let i = 0; i < 400 && a.match!.round < 3; i++) {
      for (const s of [a, b]) {
        const m = s.match!, me = m.players[s.seat]!;
        if (m.phase === 'turn' && m.turn === s.seat && !s.acted) s.do({ do: 'play', index: 0, card: me.hand[0]!, picture: '' });
        if (m.phase === 'doubt' && m.play!.by !== s.seat && !s.acted) s.do({ do: 'pass' });
      }
      await wait(250);
    }
    expect(a.match!.round).toBeGreaterThanOrEqual(3);
    await wait(9000);
    expect(b.match!.epoch).toBe(1);
  });
  it('carries on with a new host when the host drops out, and lets the old one back in', async () => {
    const { transport, drop } = hub();
    const a = await join(transport, 'a', true), b = await join(transport, 'b'), c = await join(transport, 'c');
    await wait(7000);
    a.start();
    await wait(3500);
    drop('ROOM1', 'a');
    sessions.splice(0, 1);
    await wait(12_000);
    expect(b.isHost).toBe(true);
    expect(c.match!.host).toBe('b');
    expect(c.match!.players[0]!.out).toBe('left');
    const back = await join(transport, 'a');
    await wait(500);
    expect(back.isHost).toBe(false);
    expect(b.match!.players[0]!.out).toBe('');
    expect(back.match).toEqual(b.match);
  });
  it('hands over at once when the host’s page is reloaded', async () => {
    const { transport, drop } = hub();
    const a = await join(transport, 'a', true), b = await join(transport, 'b');
    await wait(500);
    a.start();
    await wait(3000);
    drop('ROOM1', 'a');
    sessions.splice(0, 1);
    const back = await join(transport, 'a');
    await wait(300);
    expect(b.isHost).toBe(true);
    expect(back.match!.players.every(p => !p.out)).toBe(true);
  });
  it('drops a player who is gone too long', async () => {
    const { transport, drop } = hub();
    const a = await join(transport, 'a', true);
    await join(transport, 'b'); await join(transport, 'c');
    await wait(6000);
    a.start();
    drop('ROOM1', 'c');
    sessions.splice(2, 1);
    await wait(12_000);
    expect(a.match!.players[2]!.out).toBe('left');
    expect(a.match!.phase).not.toBe('over');
  });
});

describe('small things', () => {
  it('makes room IDs that survive being typed back in', () => {
    const id = randomRoom();
    expect(id).toMatch(/^[A-Z0-9]{5}$/);
    expect(cleanRoom(` ${id.toLowerCase()} `)).toBe(id);
  });
  it('splits and rejoins long messages in any order', () => {
    const c = chunker(10), message = { text: 'x'.repeat(95) }, pieces = c.split(message).reverse();
    const out = pieces.map(p => c.join('a', p)).filter(Boolean);
    expect(out).toEqual([message]);
  });
});

describe('the power-up', () => {
  it('reaches the host through a bad connection, and leaves the vote open', async () => {
    const { transport } = hub(0.4), a = await join(transport, 'a', true), b = await join(transport, 'b');
    await wait(20_000);
    a.configure({ peek: true });
    a.start();
    a.match!.power!.by = 'b';
    b.peek('a');
    expect(b.acted).toBe(false);
    await wait(30_000);
    expect(a.match!.power!.at).toBe('a');
  });
});
