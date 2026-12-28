import { HAND, LIVES } from '../game/rules';
import { h, openDialog } from './dom';

export function showRules() {
  const rules = [
    `Everyone starts with ${HAND} cards and ${LIVES} lives. Empty your hand first, or be the last painter standing.`,
    'Each round shows a target card. On your turn, play one card that matches it: same number, same suit.',
    'No match? Paint over a card until it looks like the target. If you do have a match, you can still pretend to paint.',
    'After each card, the others have a few seconds to doubt it. Only the first doubt counts.',
    'Caught faking: you lose a life and take the card back.',
    'Doubted a real card: you lose a life and draw a card.',
  ];
  openDialog('How to play', [h('ol', { class: 'rules' }, ...rules.map(r => h('li', {}, r)))], [{ text: 'Got it', kind: 'main' }]);
}
