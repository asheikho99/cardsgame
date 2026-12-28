/** One for each of the eight color numbers a player can pick (COLORS in game/rules.ts). */
export const PLAYER_COLORS = ['#e5484d', '#f08a24', '#f2c230', '#4caf50', '#1fa7a0', '#3b7ddd', '#8a5cd0', '#ec6fb0'] as const;

/** The painting palette, four shades to a hue. The four suit inks and the blank card color are in it exactly. */
export const PALETTE = [
  0x7a1022, 0xc9264a, 0xe8536b, 0xf4a3a8, 0xb4530f, 0xe08600, 0xf5b52e, 0xfbe08a,
  0x1f5a33, 0x2f8f4e, 0x6fbf5a, 0xbfe3a0, 0x1d2f6f, 0x2f55b8, 0x4f93d8, 0xa9d4ee,
  0x5a2f7a, 0x9a62c0, 0x6b4226, 0xb98a5a, 0x15161a, 0x6b6f76, 0xb9bcc0, 0xfbf1da,
] as const;
