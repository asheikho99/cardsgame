// Rooms between tabs of one browser, for trying the game before Supabase is set up, and for tests.
import type { Transport } from './transport';

export const tabTransport: Transport = {
  links: true,
  async open(room, me, onMessage) {
    const bc = new BroadcastChannel(`smudge:${room}`), seen = new Map<string, number>();
    const post = (kind: string, message?: unknown) => bc.postMessage({ from: me, kind, message });
    bc.onmessage = ({ data }: MessageEvent<{ from: string; kind: string; message: unknown }>) => {
      if (data.from === me) return;
      if (data.kind === 'bye') { seen.delete(data.from); return; }
      if (!seen.has(data.from)) { seen.set(data.from, Date.now()); post('here'); }
      seen.set(data.from, Date.now());
      if (data.kind === 'message') onMessage(data.from, data.message);
    };
    const beat = setInterval(() => post('here'), 1000);
    const bye = () => post('bye');
    addEventListener('pagehide', bye);
    post('here');
    return {
      send: message => post('message', message),
      present: () => [me, ...[...seen].filter(([, at]) => Date.now() - at < 5000).map(([id]) => id)],
      connected: () => true,
      leave: () => { bye(); clearInterval(beat); removeEventListener('pagehide', bye); bc.close(); },
    };
  },
};
