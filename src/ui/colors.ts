/** One for each of the eight color numbers a player can pick (COLORS in game/rules.ts). */
export const PLAYER_COLORS = ['#e5484d', '#f08a24', '#f2c230', '#4caf50', '#1fa7a0', '#3b7ddd', '#8a5cd0', '#ec6fb0'] as const;

/** The paint pots. The black and red are exactly those of the suits, and the white is exactly the blank card. */
export const POTS: readonly (readonly [name: string, color: number])[] = [
  ['Black', 0x15161a], ['White', 0xfbf1da], ['Red', 0xd3202f], ['Orange', 0xf07a1f], ['Yellow', 0xf2c230],
  ['Green', 0x2fae4a], ['Blue', 0x2456c8], ['Purple', 0x7a3fb0], ['Brown', 0x7a4a2a], ['Pink', 0xf288b5],
];
