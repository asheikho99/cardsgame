import { HAND, LIVES } from '../game/rules';
import { h, openDialog } from './dom';

export function showRules() {
  const rules = [
    `Everyone starts with ${HAND} cards and ${LIVES} lives. Empty your hand first, or be the last painter standing.`,
    'Each round shows a target card. On your turn, play one card. It’s real only if it has the same number and suit and you leave it untouched.',
    'No match? Paint over a card until it looks like the target. Any paint makes a card a fake, even the right one.',
    'Some cards come with half-drawn symbols. They look like fakes, but the right one is real if you leave it that way.',
    'Every turn takes a minimum time set by the host, so nobody can tell whether you painted.',
    'After each card, everyone else votes fake or real. A fake is caught when more than half say fake.',
    'Caught faking: you lose a life and take the card back.',
    'Voted fake on a real card: you lose a life and draw a card, even if the others voted real.',
  ];
  openDialog('How to play', [h('ol', { class: 'rules' }, ...rules.map(r => h('li', {}, r)))], [{ text: 'Got it', kind: 'main' }]);
}
