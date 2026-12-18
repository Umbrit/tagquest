// Cloudflare Worker that serves Tag Quest's world map archive (one PMTiles file in R2) to the app:
// byte-range reads with CORS, cached at Cloudflare's edge. Deployed by .github/workflows/world.yml.
//   GET /<object>.pmtiles   with a Range header
const ALLOWED = ['https://umbrit.github.io', 'capacitor://localhost', 'https://localhost', 'http://localhost'];

function cors(origin) {
  const ok = ALLOWED.some((a) => origin === a || origin?.startsWith(a + ':'));
  return {
    'access-control-allow-origin': ok ? origin : ALLOWED[0],
    'access-control-allow-headers': 'range, if-match',
    'access-control-expose-headers': 'etag, content-range, content-length',
    vary: 'origin',
  };
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('origin');
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...cors(origin), 'access-control-max-age': '86400' } });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method', { status: 405 });
    const key = new URL(req.url).pathname.slice(1);
    if (!/^[\w.-]+\.(pmtiles|json)$/.test(key)) return new Response('not found', { status: 404, headers: cors(origin) });
    const range = req.headers.get('range');
    const m = range && range.match(/bytes=(\d+)-(\d+)/);
    // Edge cache per byte range: the archive never changes under one name (new builds get new names).
    const cacheKey = new Request(`${new URL(req.url).origin}/${key}?r=${m ? m[1] + '-' + m[2] : 'all'}`);
    const cache = caches.default;
    let res = await cache.match(cacheKey);
    if (!res) {
      const obj = m ? await env.TILES.get(key, { range: { offset: +m[1], length: +m[2] - +m[1] + 1 } }) : await env.TILES.get(key);
      if (!obj) return new Response('not found', { status: 404, headers: cors(origin) });
      const headers = { etag: obj.httpEtag, 'cache-control': key.endsWith('.json') ? 'public, max-age=300' : 'public, max-age=31536000, immutable', 'content-type': key.endsWith('.json') ? 'application/json' : 'application/octet-stream' };
      if (m) {
        const end = Math.min(+m[2], obj.size - 1);
        headers['content-range'] = `bytes ${m[1]}-${end}/${obj.size}`;
      }
      res = new Response(obj.body, { status: m ? 206 : 200, headers });
      if (m) {
        // The Cache API won't store 206s: store as 200 under the range key, answer as 206.
        const copy = new Response(res.clone().body, { status: 200, headers });
        ctx.waitUntil(cache.put(cacheKey, copy));
      } else ctx.waitUntil(cache.put(cacheKey, res.clone()));
    } else if (m) res = new Response(res.body, { status: 206, headers: res.headers });
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors(origin))) out.headers.set(k, v);
    return out;
  },
};
