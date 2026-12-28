import { describe, expect, it } from 'vitest';
import type { Op } from './glyphs';
import { pack, simplify, snap, unpack } from './pack';
import { dense } from './render';

describe('packed pictures', () => {
  it('come back exactly as they were painted', () => {
    const ops: Op[] = [
      { t: 'b', c: 0xc9264a, w: 17, p: [10, 10, 12.5, 11, 60, 70, 20, 15] },
      { t: 'e', w: 36, p: [100, 100] },
      { t: 'c', r: [10, 20, 60, 50] },
      { t: 'v', x: 120.5, y: 200, a: 0 },
      { t: 'm', r: [0, 0, 200, 280], x: -30, y: 14, a: 287 },
      { t: 'x', r: [5, 5, 10, 10] },
      { t: 's', k: 3, n: 254, x: 126.5, y: -12, a: 45 },
    ];
    expect(unpack(pack(4217, ops))).toEqual({ card: 4217, ops });
  });
  it('keep the ends of a long, fast stroke', () => {
    const out = unpack(pack(4217, [{ t: 'e', w: 9, p: [-20, 5, 190, 270] }]))!.ops[0]!;
    expect('p' in out && [out.p.slice(0, 2), out.p.slice(-2)]).toEqual([[-20, 5], [190, 270]]);
  });
  it('refuse junk instead of failing', () => {
    for (const junk of ['', 'not base64 !!', btoa('\x00\x05\x09'), btoa('\xff\xff\xff\xff'), pack(4217, [{ t: 'e', w: 5, p: [1, 1, 9, 9] }]).slice(0, 8)]) expect(unpack(junk)).toBeNull();
  });
  it('stay small for a busy painter', () => {
    const ops: Op[] = Array.from({ length: 40 }, (_, k) => {
      const p = Array.from({ length: 120 }, (_, i) => (i % 2 ? 140 + 90 * Math.sin(i / 9 + k) : 100 + 80 * Math.cos(i / 11 + k)));
      return { t: 'b', c: k, w: 10, p: simplify(snap(p)) };
    });
    expect(pack(4217, ops).length).toBeLessThan(12_000);
  });
});

describe('a stroke stored with few points', () => {
  it('keeps its corners where they were painted', () => {
    const corner = [40, 60, 160, 60, 90, 240]; // like a 7
    const raw = Array.from({ length: 121 }, (_, i) => (i <= 60 ? [40 + i * 2, 60] : [160 - ((i - 60) * 70) / 60, 60 + (i - 60) * 3])).flat();
    expect(simplify(snap(raw))).toHaveLength(corner.length);
    const p = dense(simplify(snap(raw)));
    for (let i = 2; i < p.length; i += 2) expect(Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!)).toBeLessThanOrEqual(4.001);
    expect(p.some((_, i) => i % 2 === 0 && p[i] === 160 && p[i + 1] === 60)).toBe(true);
  });
});
