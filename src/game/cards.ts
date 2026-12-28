// A card is one number: wobble * 100 + suit * 10 + value.
// The wobble picks one of 100 ways the same card can be drawn by hand; kindOf drops it.
export type Card = number;

export interface Suit { one: string; many: string; ink: number }

export const SUITS: readonly Suit[] = [
  { one: 'heart', many: 'hearts', ink: 0xd3202f },
  { one: 'diamond', many: 'diamonds', ink: 0xd3202f },
  { one: 'club', many: 'clubs', ink: 0x15161a },
  { one: 'spade', many: 'spades', ink: 0x15161a },
];

export const kindOf = (c: Card) => c % 100;
export const suitIndex = (c: Card) => Math.floor(kindOf(c) / 10);
export const suitOf = (c: Card): Suit => SUITS[suitIndex(c)] ?? SUITS[0]!;
export const valueOf = (c: Card) => kindOf(c) % 10;
export const cardName = (c: Card) => `${valueOf(c)} of ${suitOf(c).many}`;
export const isCard = (c: unknown): c is Card =>
  Number.isInteger(c) && (c as number) >= 0 && (c as number) < 10000 && valueOf(c as number) > 0 && suitIndex(c as number) < SUITS.length;

/** The first of the 100 ways to draw a card have symbols that are only begun. It is still the same card, and real as long as nobody finishes it. */
export const UNFINISHED = 35;
export const isUnfinished = (c: Card) => Math.floor(c / 100) < UNFINISHED;

export type Rng = () => number;

export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

// Every match uses 12 of the 36 cards (4 values in 3 suits), so that real matches turn up often enough
// for honesty to be worth something.
export function pickKinds(rng: Rng): Card[] {
  const values = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rng).slice(0, 4);
  const suits = shuffled([0, 1, 2, 3], rng).slice(0, 3);
  return suits.flatMap(s => values.map(v => s * 10 + v));
}

export const drawCard = (kinds: readonly Card[], rng: Rng): Card =>
  Math.floor(rng() * 100) * 100 + kinds[Math.floor(rng() * kinds.length)]!;

/** A first hand has no card twice, so that it covers as many targets as it can. */
export const dealHand = (kinds: readonly Card[], size: number, rng: Rng): Card[] =>
  shuffled(kinds, rng).slice(0, size).map(k => Math.floor(rng() * 100) * 100 + k);
