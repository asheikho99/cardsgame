// The panel at the side: what everyone chose in the current play, and every play before it.
import { SUITS, suitIndex, valueOf } from '../game/cards';
import { type Entry, type Match, mostSaidFake, undecided } from '../game/rules';
import { h } from './dom';

const MARKS = ['♥', '♦', '♣', '♠'];
const JUDGING = ['dry', 'doubt', 'reveal'];

export function createLog() {
  const list = h('ol', {}), el = h('aside', { class: 'log', 'aria-label': 'Match log' }, h('h2', {}, 'Match log'), list);
  let shown = '';

  function row(m: Match, me: number, e: Entry, live: boolean) {
    const name = (i: number) => h('bdi', {}, i === me ? 'You' : m.players[i]?.name ?? 'Someone');
    const chip = (i: number, kind: string, text: string) => h('span', { class: `chip ${kind}` }, name(i), ` ${text}`);
    const voting = live && m.phase === 'doubt'; // until everyone has voted, only that someone did
    const chips = voting ? [...[...e.real, ...e.fake].sort((a, b) => a - b).map(i => chip(i, 'voted', '✓')), ...undecided(m).map(i => chip(i, 'open', '…'))]
      : [...e.real.map(i => chip(i, 'real', 'Real')), ...e.fake.map(i => chip(i, 'fake', 'Fake')), ...e.missed.map(i => chip(i, 'missed', 'no vote −1 ♥'))];
    const losers = (e.was === 'fake' ? [e.by] : e.fake).flatMap((i, k) => [k ? ', ' : '', name(i)]);
    const verdict = live ? [m.phase === 'dry' ? 'The paint is drying' : voting ? 'Fake or real?' : 'Checking the card'] : e.was === 'fake' && !mostSaidFake(e.fake, e.real) ? ['It was a fake. ', name(e.by), ' got away with it'] : e.was ? [e.was === 'fake' ? 'It was a fake. ' : 'It was real. ', ...losers, ' −1 ♥'] : [e.real.length ? 'Nobody called it a fake' : 'Nobody voted'];
    return h('li', { class: live ? 'live' : e.was || 'calm' },
      h('b', {}, name(e.by), ' played ', h('span', { class: 'ink', style: `--ink-c:${SUITS[suitIndex(e.target)]!.many === 'hearts' || SUITS[suitIndex(e.target)]!.many === 'diamonds' ? '#ff7d8e' : '#fff'}` }, `${valueOf(e.target)}${MARKS[suitIndex(e.target)]}`)),
      chips.length > 0 && h('div', { class: 'chips' }, ...chips), h('p', {}, ...verdict));
  }

  return {
    el,
    update(m: Match, me: number) {
      const now: Entry | null = m.play && JUDGING.includes(m.phase) ? { round: m.round, by: m.play.by, target: m.target, real: m.passed, fake: m.called, missed: m.missed, was: '' } : null;
      const past = m.log ?? [], key = JSON.stringify([past, now, m.phase, m.players.map(p => p.out)]);
      if (key === shown) return;
      shown = key;
      const rows: HTMLElement[] = [];
      let round = -1;
      for (const [e, live] of [...(now ? [[now, true] as const] : []), ...[...past].reverse().map(e => [e, false] as const)]) {
        if (e.round !== round) rows.push(h('li', { class: 'head' }, `Round ${round = e.round}`));
        rows.push(row(m, me, e, live));
      }
      list.replaceChildren(...(rows.length ? rows : [h('li', { class: 'calm' }, h('p', {}, 'Every play shows up here.'))]));
      list.scrollTop = 0;
    },
  };
}
