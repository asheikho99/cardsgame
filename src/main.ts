// Temporary: draws the finished art so it can be checked by eye. Replace this with the game's screens.
import { freshCard } from './paint/render';
import { ANIMALS, portrait } from './ui/animals';
import { PLAYER_COLORS } from './ui/colors';

document.querySelector('#painters')!.innerHTML = ANIMALS.map((_, i) => portrait(i, PLAYER_COLORS[i]!)).join('');
document.querySelector('#cards')!.append(...Array.from({ length: 36 }, (_, i) => freshCard(i * 100 + Math.floor(i / 9) * 10 + (i % 9) + 1)));
