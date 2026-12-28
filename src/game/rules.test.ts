import { describe, expect, it } from 'vitest';
import { type Card, isUnfinished, kindOf } from './cards';
import { type Match, DRYING, HAND, LIVES, act, createMatch, expire, leave, reset, undecided, seat, setSettings, start } from './rules';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const other = (m: Match): Card => m.kinds.find(k => k !== kindOf(m.target))!;
function match(n = 3, seed = 1) {
  const rng = seeded(seed), m = createMatch('p0');
  for (let i = 0; i < n; i++) seat(m, 'p' + i, 'P' + i, 0);
  start(m, rng);
  expire(m, rng);
  return { m, rng };
}
function play(m: Match, card: Card) {
  const p = m.players[m.turn]!;
  p.hand[0] = card;
  expect(act(m, p.id, { do: 'play', index: 0, card, picture: '' })).toBe(true);
  return p;
}
/** Everyone votes. Those named say that it is a fake. */
function vote(m: Match, ...fake: { id: string }[]) {
  for (const i of undecided(m)) { const { id } = m.players[i]!; act(m, id, { do: fake.some(f => f.id === id) ? 'doubt' : 'pass' }); }
}
const step = (m: Match, rng: () => number) => { if (m.phase === 'doubt') vote(m); else expire(m, rng); };
const someoneElse = (m: Match) => m.players[(m.turn + 1) % m.players.length]!;

describe('lobby', () => {
  it('seats up to six players with different colors and animals', () => {
    const m = createMatch('a');
    for (let i = 0; i < 7; i++) seat(m, 'p' + i, '', 3);
    expect(m.players).toHaveLength(6);
    expect(new Set(m.players.map(p => p.color)).size).toBe(6);
    expect(new Set(m.players.map(p => p.animal)).size).toBe(6);
  });
  it('needs two players to start', () => {
    const m = createMatch('a');
    seat(m, 'a', 'A', 0);
    expect(start(m, Math.random)).toBe(false);
  });
  it('gives 30 seconds to paint unless the host changes it, within limits', () => {
    const m = createMatch('a');
    expect(m.settings.paint).toBe(30);
    setSettings(m, { paint: 45 });
    expect(m.settings.paint).toBe(45);
    setSettings(m, { paint: 9999 });
    expect(m.settings.paint).toBe(120);
  });
});

describe('the minimum turn time', () => {
  it('is 30 seconds, and never longer than the painting time', () => {
    const m = createMatch('a');
    expect(m.settings.least).toBe(30);
    setSettings(m, { paint: 20 });
    expect(m.settings).toMatchObject({ paint: 20, least: 20 });
    setSettings(m, { least: 60 });
    expect(m.settings).toMatchObject({ paint: 60, least: 60 });
    setSettings(m, { least: 0 });
    expect(m.settings).toMatchObject({ paint: 60, least: 0 });
  });
});

describe('unfinished cards', () => {
  it('are dealt now and then, but never as the target', () => {
    let dealt = 0, unfinished = 0;
    for (let g = 1; g <= 60; g++) {
      const { m, rng } = match(4, g);
      for (const c of m.players.flatMap(p => p.hand)) { dealt++; if (isUnfinished(c)) unfinished++; }
      for (let i = 0; i < 30 && m.phase !== 'over'; i++) { expect(isUnfinished(m.target)).toBe(false); step(m, rng); }
    }
    expect(unfinished / dealt).toBeGreaterThan(0.25);
    expect(unfinished / dealt).toBeLessThan(0.45);
  });
  it('count as the real card', () => {
    const { m, rng } = match(2);
    const painter = play(m, kindOf(m.target) + 300), accuser = someoneElse(m);
    vote(m, accuser);
    expire(m, rng);
    expect([painter.lives, accuser.lives]).toEqual([LIVES, LIVES - 1]);
  });
});

describe('a turn', () => {
  it('deals seven cards and five lives', () => {
    const { m } = match();
    expect(m.phase).toBe('turn');
    expect(m.ms).toBe(30_000);
    for (const p of m.players) { expect(p.hand).toHaveLength(HAND); expect(p.lives).toBe(LIVES); }
  });
  it('starts with seven different cards', () => {
    const { m } = match(6);
    for (const p of m.players) expect(new Set(p.hand.map(kindOf)).size).toBe(HAND);
  });
  it('costs a caught faker a life and gives the card back', () => {
    const { m, rng } = match(2);
    const card = other(m), painter = play(m, card), accuser = someoneElse(m);
    expect(painter.hand).toHaveLength(HAND - 1);
    vote(m, accuser);
    expect(m.phase).toBe('reveal');
    expect(painter.lives).toBe(LIVES);
    expire(m, rng);
    expect(painter.lives).toBe(LIVES - 1);
    expect(painter.hand).toHaveLength(HAND);
    expect(painter.hand).toContain(card);
    expect(accuser.lives).toBe(LIVES);
  });
  it('costs a wrong accuser a life and a card', () => {
    const { m, rng } = match(2);
    const drawnDifferently = ((m.target + 4200) % 10000);
    const painter = play(m, drawnDifferently), accuser = someoneElse(m);
    vote(m, accuser);
    expire(m, rng);
    expect(accuser.lives).toBe(LIVES - 1);
    expect(accuser.hand).toHaveLength(HAND + 1);
    expect(painter.hand).toHaveLength(HAND - 1);
    expect(painter.lives).toBe(LIVES);
  });
  it('makes the right card a fake as soon as there is paint on it', () => {
    for (const caught of [true, false]) {
      const { m, rng } = match(2), p = m.players[m.turn]!, accuser = someoneElse(m);
      p.hand[0] = m.target;
      expect(act(m, p.id, { do: 'play', index: 0, card: m.target, picture: 'paint' })).toBe(true);
      if (caught) {
        vote(m, accuser);
        expire(m, rng);
        expect([p.lives, accuser.lives]).toEqual([LIVES - 1, LIVES]);
        expect(p.hand).toHaveLength(HAND);
      } else {
        vote(m);
        expect(p.sneaked).toBe(1);
      }
    }
  });
  it('waits for every vote until the time is up, and never asks the painter', () => {
    const { m } = match(4), painter = play(m, other(m)), [a, b, c] = m.players.filter(p => p !== painter);
    expect(act(m, painter.id, { do: 'doubt' })).toBe(false);
    act(m, a!.id, { do: 'doubt' });
    expect(act(m, a!.id, { do: 'pass' })).toBe(false); // a vote is final
    act(m, b!.id, { do: 'pass' });
    expect(m.phase).toBe('doubt');
    expect(undecided(m)).toEqual([m.players.indexOf(c!)]);
    act(m, c!.id, { do: 'doubt' });
    expect(m.phase).toBe('reveal');
    expect(m.doubt!.by).toEqual([m.players.indexOf(a!), m.players.indexOf(c!)]);
  });
  it('costs whoever does not vote in time a life, and leaves them out of the count', () => {
    const { m, rng } = match(5), painter = play(m, other(m)), [a, b, c, d] = m.players.filter(p => p !== painter);
    act(m, a!.id, { do: 'doubt' });
    expire(m, rng); // one vote out of one is more than half
    expect(m.phase).toBe('reveal');
    expect([a, b, c, d].map(p => p!.lives)).toEqual([LIVES, LIVES - 1, LIVES - 1, LIVES - 1]);
    expect(b!.hand).toHaveLength(HAND);
    expire(m, rng);
    expect(painter.lives).toBe(LIVES - 1);
    expect(m.log[0]!.missed).toHaveLength(3);
    while (m.phase !== 'turn') expire(m, rng);
    expect(m.missed).toEqual([]);
  });
  it('goes on when nobody votes, and ends when that costs the last lives', () => {
    const { m, rng } = match(2), painter = play(m, m.target), late = m.players.find(p => p !== painter)!;
    late.lives = 1;
    expire(m, rng);
    expect([m.phase, late.out]).toEqual(['believed', 'lives']);
    expire(m, rng);
    expect(m.phase).toBe('over');
    expect(m.players[m.winner]).toBe(painter);
  });
  it('makes everyone who called a real card a fake pay for it', () => {
    const { m, rng } = match(4), painter = play(m, m.target), [a, b, c] = m.players.filter(p => p !== painter);
    vote(m, a!, c!);
    expire(m, rng);
    expect([painter, a, b, c].map(p => p!.lives)).toEqual([LIVES, LIVES - 1, LIVES, LIVES - 1]);
    expect([a, b, c].map(p => p!.hand.length)).toEqual([HAND + 1, HAND, HAND + 1]);
  });
  it('costs whoever says fake to a real card a life, also when most say real', () => {
    const { m, rng } = match(5), painter = play(m, m.target), [a, ...rest] = m.players.filter(p => p !== painter);
    vote(m, a!);
    expire(m, rng);
    expect([a!.lives, a!.hand.length]).toEqual([LIVES - 1, HAND + 1]);
    for (const p of [painter, ...rest]) expect(p.lives).toBe(LIVES);
    expect(m.log[0]!.was).toBe('real');
  });
  it('catches a fake only when more than half say fake', () => {
    for (const [players, fakes, caught] of [[6, 3, true], [6, 2, false], [5, 2, false], [5, 3, true], [3, 1, false], [3, 2, true], [2, 1, true]] as const) {
      const { m, rng } = match(players), painter = play(m, other(m));
      vote(m, ...m.players.filter(p => p !== painter).slice(0, fakes));
      expect(m.phase).toBe('reveal');
      expire(m, rng);
      expect([players, fakes, painter.lives, painter.sneaked, painter.hand.length]).toEqual([players, fakes, ...(caught ? [LIVES - 1, 0, HAND] : [LIVES, 1, HAND - 1])]);
      expect(m.players.filter(p => p.lives < LIVES)).toHaveLength(caught ? 1 : 0);
    }
  });
  it('does not wait for someone who left', () => {
    const { m, rng } = match(3), painter = play(m, other(m)), [a, b] = m.players.filter(p => p !== painter);
    act(m, a!.id, { do: 'doubt' });
    leave(m, b!.id, rng);
    expect(m.phase).toBe('reveal');
  });
  it('moves on when everyone says real, and counts the fake', () => {
    const { m } = match();
    const painter = play(m, other(m));
    vote(m);
    expect(m.phase).toBe('believed');
    expect(painter.sneaked).toBe(1);
  });
  it('plays a card for someone who runs out of time', () => {
    const { m, rng } = match();
    const p = m.players[m.turn]!;
    expire(m, rng);
    expect(m.phase).toBe('doubt');
    expect(p.hand).toHaveLength(HAND - 1);
  });
  it('refuses a card out of turn or not in the hand', () => {
    const { m } = match();
    const p = m.players[m.turn]!, q = someoneElse(m);
    expect(act(m, q.id, { do: 'play', index: 0, card: q.hand[0]!, picture: '' })).toBe(false);
    expect(act(m, p.id, { do: 'play', index: 0, card: p.hand[0]! + 100, picture: '' })).toBe(false);
  });
  it('shows a new target after everyone has had a turn', () => {
    const { m, rng } = match();
    const target = m.target;
    for (let i = 0; i < 3; i++) { play(m, m.target); vote(m); expire(m, rng); }
    expect(m.phase).toBe('target');
    expect(m.round).toBe(2);
    expect(m.target).not.toBe(target);
  });
});

describe('the order of turns', () => {
  const order = (n: number, turns: number, seed: number, drop = -1) => {
    const { m, rng } = match(n, seed), seen: number[] = [];
    while (seen.length < turns) {
      if (m.phase === 'turn') { seen.push(m.turn); play(m, m.target); if (seen.length === drop) leave(m, m.players[(m.turn + 1) % n]!.id, rng); } else step(m, rng);
    }
    return seen;
  };
  it('alternates between two players, also from one round to the next', () => {
    for (let seed = 1; seed < 9; seed++) {
      const seen = order(2, 8, seed);
      for (let i = 1; i < seen.length; i++) expect(seen[i]).toBe(1 - seen[i - 1]!);
    }
  });
  it('goes around the table with more players', () => {
    const seen = order(4, 14, 3);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBe((seen[i - 1]! + 1) % 4);
  });
  it('never gives anyone two turns in a row after somebody leaves', () => {
    for (let drop = 1; drop < 7; drop++) {
      const seen = order(3, 12, 5, drop);
      for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    }
  });
});

describe('the power-up', () => {
  const powered = (seed = 1) => {
    const rng = seeded(seed), m = createMatch('p0');
    for (let i = 0; i < 4; i++) seat(m, 'p' + i, 'P' + i, 0);
    setSettings(m, { peek: true });
    start(m, rng);
    expire(m, rng);
    return { m, rng };
  };
  const done = (m: Match, rng: () => number) => { play(m, m.target); vote(m); expire(m, rng); };
  it('goes to one random player, the host too, and only when it is turned on', () => {
    expect(match().m.power).toBeNull();
    expect(new Set(Array.from({ length: 60 }, (_, i) => powered(i).m.power!.by))).toEqual(new Set(['p0', 'p1', 'p2', 'p3']));
  });
  it('works once, on someone else, and for nobody but its owner', () => {
    const { m, rng } = powered(), me = m.power!.by, [a, b] = m.players.filter(p => p.id !== me);
    expect(act(m, a!.id, { do: 'peek', who: b!.id })).toBe(false);
    expect(act(m, me, { do: 'peek', who: me })).toBe(false);
    expect(act(m, me, { do: 'peek', who: 'nobody' })).toBe(false);
    leave(m, b!.id, rng);
    expect(act(m, me, { do: 'peek', who: b!.id })).toBe(false);
    expect(act(m, me, { do: 'peek', who: a!.id })).toBe(true);
    expect(act(m, me, { do: 'peek', who: a!.id })).toBe(false);
    expect(m.power!.at).toBe(a!.id);
  });
  it('lasts until their next card has been voted on, also when it is used after a vote', () => {
    for (const late of [false, true]) {
      const { m, rng } = powered(late ? 3 : 2), who = m.players[m.turn]!;
      m.power!.by = m.players[(m.turn + 1) % 4]!.id;
      if (late) { play(m, m.target); vote(m); }
      expect(act(m, m.power!.by, { do: 'peek', who: who.id })).toBe(true);
      if (late) {
        expire(m, rng);
        expect(m.power!.done).toBe(false);
        while (m.phase !== 'turn' || m.players[m.turn] !== who) { if (m.phase === 'turn') done(m, rng); else expire(m, rng); }
        expect(m.power!.done).toBe(false);
      }
      done(m, rng);
      expect(m.power!.done).toBe(true);
    }
  });
});

describe('Squiggly', () => {
  const game = (seed = 1, peek = false) => {
    const rng = seeded(seed), m = createMatch('p0');
    for (let i = 0; i < 4; i++) seat(m, 'p' + i, 'P' + i, 0);
    setSettings(m, { squiggly: true, peek });
    start(m, rng);
    expire(m, rng);
    return { m, rng };
  };
  it('is one random player, and never the one with the Dummy', () => {
    expect(match().m.squiggly).toBeNull();
    const seen = Array.from({ length: 60 }, (_, i) => game(i, true).m);
    expect(new Set(seen.map(m => m.squiggly!.by)).size).toBe(4);
    for (const m of seen) expect(m.squiggly!.by).not.toBe(m.power!.by);
  });
  it('changes how one card looks, not what it is, and the wait is the same every time', () => {
    const { m, rng } = game(), real = play(m, m.target), at = m.players.indexOf(real), by = m.players[(at + 1) % 4]!.id;
    m.squiggly!.by = by;
    expect([m.phase, m.ms]).toEqual(['dry', DRYING * 1000]);
    expect(act(m, real.id, { do: 'squiggle', picture: 'x' })).toBe(false);
    expect(act(m, by, { do: 'doubt' })).toBe(false); // nobody votes yet
    expect(act(m, by, { do: 'squiggle', picture: 'x' })).toBe(true);
    expect(act(m, by, { do: 'squiggle', picture: 'y' })).toBe(false);
    expect([m.phase, m.play!.look, m.play!.picture]).toEqual(['dry', 'x', '']);
    expire(m, rng);
    expect(m.phase).toBe('doubt');
    const wrong = m.players[(at + 2) % 4]!;
    vote(m, wrong);
    expire(m, rng);
    expect([m.log[0]!.was, real.lives, wrong.lives]).toEqual(['real', LIVES, LIVES - 1]);
    while (m.phase !== 'turn') expire(m, rng);
    play(m, m.target);
    expect([m.phase, m.ms]).toEqual(['dry', DRYING * 1000]);
  });
  it('cannot touch their own card', () => {
    const { m } = game();
    m.squiggly!.by = m.players[m.turn]!.id;
    play(m, m.target);
    expect(act(m, m.squiggly!.by, { do: 'squiggle', picture: 'x' })).toBe(false);
  });
});

describe('the match log', () => {
  it('tells who chose what and how it ended, but keeps an uncaught fake secret', () => {
    const { m, rng } = match(4), fake = play(m, other(m)), by = m.play!.by, [a, b, c] = [0, 1, 2, 3].filter(i => i !== by);
    vote(m, m.players[b!]!, m.players[c!]!);
    expect(m.log).toEqual([]);
    expire(m, rng);
    expect(fake.lives).toBe(LIVES - 1);
    expect(m.log).toEqual([{ round: 1, by, target: m.target, real: [a], fake: [b, c], missed: [], was: 'fake' }]);
    while (m.phase !== 'turn') step(m, rng);
    const next = play(m, other(m)), round = m.round;
    vote(m);
    expect(m.log[1]).toMatchObject({ round, by: m.players.indexOf(next), fake: [], was: '' });
    expect(m.log[1]!.real).toHaveLength(3);
    reset(m);
    expect(m.log).toEqual([]);
  });
});

describe('winning', () => {
  it('goes to the first empty hand, once the last card is safe', () => {
    const { m, rng } = match();
    const p = m.players[m.turn]!;
    p.hand = [m.target];
    play(m, m.target);
    expect(m.phase).toBe('doubt');
    vote(m); expire(m, rng);
    expect(m.phase).toBe('over');
    expect(m.players[m.winner]).toBe(p);
  });
  it('waits when the last card was a fake that got caught', () => {
    const { m, rng } = match(2);
    const p = m.players[m.turn]!;
    p.hand = [other(m)];
    play(m, other(m));
    vote(m, someoneElse(m));
    expire(m, rng); expire(m, rng);
    expect(m.phase).not.toBe('over');
    expect(p.hand).toHaveLength(1);
  });
  it('goes to the last painter with lives', () => {
    const { m, rng } = match(2);
    const painter = play(m, other(m));
    painter.lives = 1;
    vote(m, someoneElse(m));
    expire(m, rng);
    expect(painter.out).toBe('lives');
    expire(m, rng);
    expect(m.phase).toBe('over');
    expect(m.players[m.winner]).not.toBe(painter);
  });
});

describe('leaving', () => {
  it('skips a player who drops out on their turn, and lets them come back', () => {
    const { m, rng } = match(3);
    const p = m.players[m.turn]!;
    leave(m, p.id, rng);
    expect(m.phase).toBe('turn');
    expect(m.players[m.turn]).not.toBe(p);
    seat(m, p.id, 'x', 0);
    expect(p.out).toBe('');
  });
  it('gives whoever comes back their seat, cards and lives, also from a new tab', () => {
    const { m, rng } = match(4), p = m.players[(m.turn + 1) % 4]!, old = p.id, hand = [...p.hand];
    p.lives = 3;
    m.power = { by: old, at: '', later: false, done: false };
    expect(seat(m, 'new', p.name, 0)).toBe(false); // still playing, so nobody can take the seat
    leave(m, old, rng);
    expect(seat(m, 'new', 'Someone else', 0)).toBe(false);
    expect(seat(m, 'new', p.name.toUpperCase(), 0)).toBe(true);
    expect([p.id, p.out, p.lives, p.hand, m.power.by, m.players.length]).toEqual(['new', '', 3, hand, 'new', 4]);
    leave(m, 'new', rng);
    p.lives = 0;
    expect(seat(m, 'new', p.name, 0)).toBe(true);
    expect(p.out).toBe('lives');
  });
  it('lets whoever comes back during a vote sit it out', () => {
    const { m, rng } = match(4), painter = play(m, m.target), [a, b, c] = m.players.filter(p => p !== painter);
    leave(m, a!.id, rng);
    seat(m, a!.id, a!.name, 0);
    expect(undecided(m)).toEqual([b!, c!].map(p => m.players.indexOf(p)));
    act(m, b!.id, { do: 'pass' });
    expire(m, rng);
    expect([a!.lives, c!.lives]).toEqual([LIVES, LIVES - 1]);
    while (m.phase !== 'turn') expire(m, rng);
    play(m, m.target);
    expect(m.back).toEqual([]);
  });
  it('ends the match when one player is left, and a reset drops the leavers', () => {
    const { m, rng } = match(2);
    leave(m, 'p0', rng);
    expect(m.phase).toBe('over');
    expect(m.players[m.winner]!.id).toBe('p1');
    reset(m);
    expect(m.players.map(p => p.id)).toEqual(['p1']);
  });
});

describe('whole matches', () => {
  it('always finish with a winner, and bring a real card on most turns', () => {
    let real = 0, plays = 0, unlucky = 0;
    const games = 400;
    for (let g = 0; g < games; g++) {
      const n = 2 + (g % 5), { m, rng } = match(n, g + 1);
      let steps = 0;
      while (m.phase !== 'over' && steps++ < 5000) {
        if (m.phase === 'turn') {
          const p = m.players[m.turn]!;
          let index = p.hand.findIndex(c => kindOf(c) === kindOf(m.target));
          plays++;
          if (index >= 0) real++;
          else if (p.dry! > 2) unlucky++;
          index = Math.max(0, index);
          act(m, p.id, { do: 'play', index, card: p.hand[index]!, picture: '' });
        } else if (m.phase === 'doubt') vote(m, ...m.players.filter(() => rng() < 0.3));
        else expire(m, rng);
      }
      expect(m.phase).toBe('over');
      expect(m.players[m.winner]).toBeDefined();
    }
    expect(real / plays).toBeGreaterThan(0.55);
    expect(real / plays).toBeLessThan(0.75);
    expect(unlucky / plays).toBeLessThan(0.02); // three turns in a row without one
  });
});
