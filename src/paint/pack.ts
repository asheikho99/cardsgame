// Packs a painted card into a short piece of text. Reading it back trusts nothing: it comes from another player.
import { type Card, SUITS, isCard } from '../game/cards';
import { type Box, H, type Op, W } from './glyphs';

const TYPES = ['b', 'e', 'c', 'x', 'v', 'm', 's'] as const;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

/** Drops points that do not change the shape of a stroke. */
export function simplify(p: number[], tolerance = 0.5): number[] {
  const n = p.length / 2;
  if (n < 3) return p;
  const keep = new Uint8Array(n), stack: [number, number][] = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  for (let span = stack.pop(); span; span = stack.pop()) {
    const [a, b] = span, ax = p[a * 2]!, ay = p[a * 2 + 1]!, dx = p[b * 2]! - ax, dy = p[b * 2 + 1]! - ay, len = Math.hypot(dx, dy);
    let far = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const ex = p[i * 2]! - ax, ey = p[i * 2 + 1]! - ay, d = len ? Math.abs(ex * dy - ey * dx) / len : Math.hypot(ex, ey);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i >> 1]);
}
/** Half-unit steps, so the painter sees exactly what the others will. */
export const snap = (p: number[]) => p.map((v, i) => clamp(Math.round(v * 2) / 2, -40, (i % 2 ? H : W) + 40));

export function pack(card: Card, ops: readonly Op[]): string {
  const b: number[] = [];
  const u16 = (n: number) => b.push((n >> 8) & 255, n & 255), at = (n: number) => u16(Math.round(n * 2) + 100);
  u16(card);
  for (const op of ops) {
    b.push(TYPES.indexOf(op.t));
    if ('p' in op) {
      if (op.t === 'b') b.push((op.c >> 16) & 255, (op.c >> 8) & 255, op.c & 255);
      b.push(op.w);
      const steps: number[] = [], q = op.p.map(v => Math.round(v * 2));
      for (let i = 2; i < q.length; i += 2) {
        const dx = q[i]! - q[i - 2]!, dy = q[i + 1]! - q[i - 1]!, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), 1) / 127);
        for (let k = 1, px = 0, py = 0; k <= n; k++) {
          const x = Math.round((dx * k) / n), y = Math.round((dy * k) / n);
          steps.push(x - px + 128, y - py + 128);
          px = x; py = y;
        }
      }
      u16(steps.length / 2); at(op.p[0]!); at(op.p[1]!);
      for (const s of steps) b.push(s);
    }
    if ('r' in op) op.r.forEach(at);
    if (op.t === 's') b.push(op.k, op.n);
    if (op.t === 'v' || op.t === 'm' || op.t === 's') { at(op.x); at(op.y); u16(op.a); }
  }
  return btoa(b.reduce((s, n) => s + String.fromCharCode(n), ''));
}

export function unpack(text: string): { card: Card; ops: Op[] } | null {
  try {
    const s = atob(text), ops: Op[] = [];
    let i = 0;
    const u8 = () => { if (i >= s.length) throw new Error('short'); return s.charCodeAt(i++); };
    const u16 = () => u8() * 256 + u8(), at = () => clamp((u16() - 100) / 2, -50, 340);
    const box = (): Box => { const x = at(), y = at(), w = at(), h = at(); return [x, y, clamp(w, 1, W), clamp(h, 1, H)]; };
    const card = u16();
    if (!isCard(card)) return null;
    while (i < s.length && ops.length < 4000) {
      const t = TYPES[u8()];
      switch (t) {
        case 'b': case 'e': {
          const c = t === 'b' ? u8() * 65536 + u8() * 256 + u8() : 0, w = clamp(u8(), 1, 60), n = u16(), p = [at(), at()];
          for (let k = 0; k < n; k++) { const L = p.length; p.push(p[L - 2]! + (u8() - 128) / 2, p[L - 1]! + (u8() - 128) / 2); }
          ops.push(t === 'b' ? { t, c, w, p } : { t, w, p });
          break;
        }
        case 'c': case 'x': ops.push({ t, r: box() }); break;
        case 'v': ops.push({ t, x: at(), y: at(), a: u16() % 360 }); break;
        case 'm': { const r = box(); ops.push({ t, r, x: at(), y: at(), a: u16() % 360 }); break; }
        case 's': ops.push({ t, k: u8() % SUITS.length, n: u8(), x: at(), y: at(), a: u16() % 360 }); break;
        default: return null;
      }
    }
    return { card, ops };
  } catch { return null; }
}
