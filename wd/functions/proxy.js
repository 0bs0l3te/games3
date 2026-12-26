// Cloudflare Pages Function: serves /proxy for fetching files from the reference site.
// Note: this is an open proxy. Before sharing the URL publicly, add an allowlist or rate limiting.

// Refuse local and private network targets.
const BLOCKED_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|0\.\d+\.\d+\.\d+|\[::1\]|\[f[cd][0-9a-f:]*\])$/i;

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return new Response('Method not allowed', { status: 405 });
  }

  const url = new URL(context.request.url);
  const target = url.searchParams.get('url') || '';
  const dest = url.searchParams.get('dest') || 'empty';
  const accept = url.searchParams.get('accept') || '*/*';

  let t;
  try {
    t = new URL(target);
  } catch {
    return new Response('Bad url', { status: 400 });
  }

  if (!['http:', 'https:'].includes(t.protocol) || BLOCKED_HOST.test(t.hostname)) {
    return new Response('Blocked host', { status: 403 });
  }

  let upstream;
  try {
    upstream = await fetch(t.href, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        Accept: accept,
        'Sec-Fetch-Dest': dest,
        'Sec-Fetch-Mode': 'cors',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
  } catch (err) {
    return new Response('Upstream error: ' + err.message, { status: 502 });
  }

  const headers = new Headers();
  const ct = upstream.headers.get('content-type');
  if (ct) headers.set('Content-Type', ct);
  headers.set('Access-Control-Allow-Origin', '*');

  return new Response(upstream.body, { status: upstream.status, headers });
}
