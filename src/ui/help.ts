import { HAND, LIVES } from '../game/rules';
import { h, openDialog } from './dom';

export function showRules() {
  const rules = [
    `Everyone starts with ${HAND} cards and ${LIVES} lives. Empty your hand first, or be the last painter standing.`,
    'Each round shows a target card. On your turn, play one card that matches it: same number, same suit.',
    'No match? Paint over a card until it looks like the target. The ready-made symbols help.',
    'Some cards come with half-drawn symbols. They count as real, but finish them first or they look fake.',
    'Every turn takes a minimum time set by the host, so nobody can tell whether you painted.',
    'After each card, the others have a few seconds to call it fake or real. Only the first “fake” counts.',
    'Caught faking: you lose a life and take the card back.',
    'Called a real card fake: you lose a life and draw a card.',
  ];
  openDialog('How to play', [h('ol', { class: 'rules' }, ...rules.map(r => h('li', {}, r)))], [{ text: 'Got it', kind: 'main' }]);
}
