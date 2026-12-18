// A tiny Nostr relay for local development and tests. Passes ephemeral events (kinds 20000–29999)
// to current subscribers, like public relays do, and keeps other events (in memory) for later
// subscribers. Optional chaos: latency, drops, rate limits.
//   node tools/nostr-relay.mjs [port]
import { WebSocketServer } from 'ws';

export function startRelay({ port = 7447, latencyMs = 0, dropRate = 0, rateLimitPerMin = 0, log = false, capture = false } = {}) {
  const wss = new WebSocketServer({ port });
  const clients = new Set();
  /** Stored (non-ephemeral) events, newest last. */
  const stored = [];
  /** Raw event contents seen (when capture is on), for privacy checks in tests. */
  const captured = [];
  const stats = { events: 0, delivered: 0, dropped: 0, limited: 0, bytes: 0, maxEvent: 0, connections: 0 };

  const matches = (f, ev) => {
    if (f.kinds && !f.kinds.includes(ev.kind)) return false;
    for (const [k, vals] of Object.entries(f)) {
      if (!k.startsWith('#')) continue;
      const tag = k.slice(1);
      if (!ev.tags.some((t) => t[0] === tag && vals.includes(t[1]))) return false;
    }
    if (f.authors && !f.authors.includes(ev.pubkey)) return false;
    if (f.since && ev.created_at < f.since) return false;
    return true;
  };

  wss.on('connection', (ws) => {
    const c = { ws, subs: new Map(), sent: [] };
    clients.add(c);
    stats.connections++;
    ws.on('message', (data) => {
      if (c.zombie) return;
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      const [type, a, ...rest] = msg;
      if (type === 'REQ') {
        c.subs.set(a, rest);
        for (const ev of stored) if (rest.some((f) => matches(f, ev))) ws.send(JSON.stringify(['EVENT', a, ev]));
        ws.send(JSON.stringify(['EOSE', a]));
      } else if (type === 'CLOSE') {
        c.subs.delete(a);
      } else if (type === 'EVENT') {
        const ev = a;
        if (!ev || typeof ev.id !== 'string' || typeof ev.content !== 'string') return;
        const now = Date.now();
        if (rateLimitPerMin > 0) {
          c.sent = c.sent.filter((t) => now - t < 60_000);
          if (c.sent.length >= rateLimitPerMin) {
            stats.limited++;
            ws.send(JSON.stringify(['OK', ev.id, false, 'rate-limited: slow down']));
            return;
          }
          c.sent.push(now);
        }
        stats.events++;
        if (capture) captured.push(JSON.stringify(ev));
        const size = JSON.stringify(ev).length;
        stats.bytes += size;
        stats.maxEvent = Math.max(stats.maxEvent, size);
        ws.send(JSON.stringify(['OK', ev.id, true, '']));
        if (!(ev.kind >= 20000 && ev.kind < 30000)) {
          stored.push(ev);
          if (stored.length > 5000) stored.shift();
        }
        if (dropRate > 0 && Math.random() < dropRate) {
          stats.dropped++;
          return;
        }
        const deliver = () => {
          for (const other of clients) {
            if (other.zombie) continue;
            for (const [subId, filters] of other.subs) {
              if (filters.some((f) => matches(f, ev))) {
                if (other.ws.readyState === 1) {
                  other.ws.send(JSON.stringify(['EVENT', subId, ev]));
                  stats.delivered++;
                }
                break;
              }
            }
          }
        };
        if (latencyMs > 0) setTimeout(deliver, latencyMs);
        else deliver();
      }
    });
    ws.on('close', () => clients.delete(c));
  });

  return {
    url: `ws://127.0.0.1:${port}`,
    stats,
    clients,
    captured,
    stored,
    /** Current connections stay open but go silent (a half-open socket after a network change). */
    freezeAll() {
      for (const c of clients) c.zombie = true;
    },
    /** Drop every connection (simulates a relay blip). */
    kickAll() {
      for (const c of clients) c.ws.terminate();
    },
    close: () =>
      new Promise((resolve) => {
        for (const c of clients) c.ws.terminate();
        wss.close(() => resolve());
      }),
    ready: new Promise((resolve) => wss.on('listening', resolve)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 7447);
  const r = startRelay({ port });
  await r.ready;
  console.log(`Tag Quest dev relay on ${r.url}`);
}
