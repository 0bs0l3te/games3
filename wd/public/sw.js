// Serves imported files under /play/ from Cache Storage and reports requests for files that are not there.

const CACHE = 'inspector-files';
const PREFIX = '/play/';
const APP = new Set(['/', '/index.html', '/sw.js', '/monitor.js']);
const MONITOR = '<script src="/monitor.js"></script>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function keyFor(local) {
  return PREFIX + local.split('/').map(encodeURIComponent).join('/');
}

function localOf(url) {
  if (!url || !url.startsWith(self.location.origin + PREFIX)) return '';
  return safeDecode(new URL(url).pathname.slice(PREFIX.length));
}

// Maps a request to a local path inside the imported folder, or null if it is not ours.
// Absolute paths (e.g. /assets/a.png) requested from a page under /play/ are mapped too,
// because the original site would have resolved them from its root.
function resolve(url, referrer) {
  const u = new URL(url);
  if (u.origin !== self.location.origin) return null;

  if (u.pathname.startsWith(PREFIX)) {
    const local = safeDecode(u.pathname.slice(PREFIX.length));
    return { key: keyFor(local), local, absolute: false };
  }

  if (APP.has(u.pathname) || u.pathname === '/proxy') return null;

  if (referrer && referrer.startsWith(self.location.origin + PREFIX)) {
    const local = safeDecode(u.pathname.slice(1));
    return { key: keyFor(local), local, absolute: true };
  }

  return null;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);

  if (u.origin !== self.location.origin) {
    event.respondWith(crossOrigin(req, u));
    return;
  }

  const r = resolve(req.url, req.referrer);
  if (!r) return;
  event.respondWith(handle(req, r));
});

// Requests the game makes to its original domain (absolute URLs) are served from the folder.
async function crossOrigin(req, u) {
  const cache = await caches.open(CACHE);
  const cfg = await cache.match('/__config');
  const fromPreview = !!req.referrer && req.referrer.startsWith(self.location.origin + PREFIX);

  let refHost = null, refPath = '/';
  if (cfg) {
    const ref = new URL((await cfg.json()).refBase);
    refHost = ref.host;
    refPath = ref.pathname;
  }

  // Only requests from the preview, or to the reference host, are handled here.
  if (!fromPreview && u.host !== refHost) return fetch(req);

  let rel;
  if (u.host === refHost && u.pathname.startsWith(refPath)) rel = u.pathname.slice(refPath.length);
  else if (u.pathname.startsWith(PREFIX)) rel = u.pathname.slice(PREFIX.length);
  else rel = u.pathname.slice(1);
  const local = safeDecode(rel);

  const res = await handle(req, { key: keyFor(local), local, absolute: false });
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  return new Response(res.body, { status: res.status, headers });
}

async function handle(req, r) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(r.key);

  if (!hit) {
    const clients = await self.clients.matchAll({ type: 'window' });
    const msg = {
      type: 'missing',
      local: r.local,
      absolute: r.absolute,
      referrerLocal: localOf(req.referrer),
    };
    clients.forEach((c) => c.postMessage(msg));
    return new Response('Not in imported folder: ' + r.local, {
      status: 404,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  const type = hit.headers.get('Content-Type') || '';

  // Inject the runtime monitor first so errors during initial load are captured.
  if (type.includes('text/html')) {
    let t = await hit.text();
    t = /<head[^>]*>/i.test(t) ? t.replace(/<head[^>]*>/i, (m) => m + MONITOR) : MONITOR + t;
    const h = new Headers(hit.headers);
    h.delete('Content-Length');
    return new Response(t, { status: 200, headers: h });
  }

  // Byte-range support so audio and video can seek.
  const range = req.headers.get('Range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const blob = await hit.blob();
      const size = blob.size;
      let s, e;
      if (m[1] === '') {
        s = Math.max(0, size - parseInt(m[2], 10));
        e = size - 1;
      } else {
        s = parseInt(m[1], 10);
        e = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
      }
      return new Response(blob.slice(s, e + 1), {
        status: 206,
        headers: {
          'Content-Type': type,
          'Content-Range': `bytes ${s}-${e}/${size}`,
          'Content-Length': String(e - s + 1),
          'Accept-Ranges': 'bytes',
        },
      });
    }
  }

  return hit;
}
