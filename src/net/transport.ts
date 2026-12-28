// All the game needs from an online service. Swap the service by writing another Transport.
export interface Channel {
  /** Sends to everyone else in the room. Messages can be lost: the session repeats what matters. */
  send(message: unknown): void;
  /** Ids of everyone in the room now, this player included. */
  present(): string[];
  /** False while this player's own connection is down. */
  connected(): boolean;
  leave(): void;
}

export interface Transport {
  /** Whether a room can be joined with a link to this page. */
  links: boolean;
  open(room: string, me: string, onMessage: (from: string, message: unknown) => void): Promise<Channel>;
}

/** Splits long messages for services with a small size limit, and puts them back together. */
export function chunker(limit: number) {
  const parts = new Map<string, { n: number; got: Map<number, string> }>();
  let count = 0;
  return {
    split(message: unknown): unknown[] {
      const text = JSON.stringify(message);
      const n = Math.ceil(text.length / limit), id = `${Date.now().toString(36)}${count++}`;
      return Array.from({ length: n }, (_, i) => ({ id, n, i, d: text.slice(i * limit, (i + 1) * limit) }));
    },
    join(from: string, piece: unknown): unknown {
      const p = piece as { id?: unknown; n?: unknown; i?: unknown; d?: unknown } | null;
      if (!p || typeof p.d !== 'string' || typeof p.n !== 'number' || typeof p.i !== 'number' || p.n > 64) return undefined;
      const key = `${from}/${String(p.id)}`;
      const entry = parts.get(key) ?? { n: p.n, got: new Map<number, string>() };
      entry.got.set(p.i, p.d);
      parts.set(key, entry);
      if (entry.got.size < entry.n) {
        if (parts.size > 40) parts.delete(parts.keys().next().value!);
        return undefined;
      }
      parts.delete(key);
      try { return JSON.parse(Array.from({ length: entry.n }, (_, i) => entry.got.get(i)).join('')); } catch { return undefined; }
    },
  };
}
