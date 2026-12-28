// Rooms over Supabase Realtime: Broadcast carries the messages, Presence tells who is here.
// It uses public channels and stores nothing, so the project needs no tables or policies.
import { createClient } from '@supabase/supabase-js';
import type { Transport } from './transport';

export function supabaseTransport(url: string, key: string): Transport {
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { worker: true }, // keeps the connection alive while the tab is in the background
  });
  return {
    links: true,
    open(room, me, onMessage) {
      return new Promise((resolve, reject) => {
        let up = false, opened = false;
        const channel = client.channel(`smudge:${room}`, { config: { broadcast: { self: false }, presence: { key: me } } });
        const giveUp = setTimeout(() => { if (!opened) { void client.removeChannel(channel); reject(new Error('timeout')); } }, 12_000);
        channel
          .on('broadcast', { event: 'm' }, ({ payload }) => {
            const p = payload as { from?: unknown; message?: unknown } | undefined;
            if (typeof p?.from === 'string') onMessage(p.from, p.message);
          })
          .on('presence', { event: 'sync' }, () => {})
          .subscribe(status => {
            up = status === 'SUBSCRIBED';
            if (!up) return;
            void channel.track({ here: true });
            if (opened) return;
            opened = true;
            clearTimeout(giveUp);
            resolve({
              send: message => { if (up) void channel.send({ type: 'broadcast', event: 'm', payload: { from: me, message } }); },
              present: () => [...new Set([me, ...Object.keys(channel.presenceState())])],
              connected: () => up,
              leave: () => { up = false; void client.removeChannel(channel); },
            });
          });
      });
    },
  };
}
