'use strict';
// Local, read-only recovery mode. Does not create a hosted deployment.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { redirects, rewrites } = require('../vercel.json');
const root = path.resolve(__dirname, '..');
const APIs = new Map([
  ['/api/events', () => require('../api/events.js')],
  ['/api/event-enrichment', () => require('../api/event-enrichment.js')],
  ['/api/verified-support', () => require('../api/verified-support.js')],
]);
const mime = { html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8', css:'text/css; charset=utf-8', json:'application/json', webmanifest:'application/manifest+json', txt:'text/plain', xml:'application/xml', svg:'image/svg+xml', png:'image/png', ico:'image/x-icon', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', wasm:'application/wasm', woff2:'font/woff2', ktx2:'image/ktx2' };
function resolveRoute(url) {
  const pathname = url.pathname.replace(/\/$/, '') || '/';
  const redirect = redirects.find(x => x.source === pathname);
  if (redirect) return { redirect: redirect.destination + url.search, status: redirect.permanent ? 308 : 307 };
  for (const r of rewrites) {
    const pattern = r.source.split('/');
    const actual = pathname.split('/');
    if (pattern.length !== actual.length) continue;
    const vars = {};
    if (!pattern.every((p, i) => p.startsWith(':') ? !!(vars[p.slice(1)] = actual[i]) : p === actual[i])) continue;
    const dest = r.destination.replace(/:([a-z]+)/gi, (_, k) => vars[k] || '');
    return { pathname: new URL(dest, url.origin).pathname };
  }
  return { pathname };
}
function assetPath(name) {
  let value;
  try { value = decodeURIComponent(name); } catch { return null; }
  if (value === '/') return 'index.html';
  if (/^\/[A-Za-z0-9][A-Za-z0-9-]*$/.test(value)) return value.slice(1) + '.html';
  const leaf = value.split('/').at(-1);
  if (leaf === 'middleware.js') return null;
  if (/^\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) ||
      /^\/(?:data|icons|vendor)(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/.test(value)) {
    return mime[leaf.split('.').at(-1)] ? value.slice(1) : null;
  }
  return null;
}
function listener(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, msg) => { res.statusCode = status; res.end(req.method === 'HEAD' ? '' : msg); };
  if (!['GET','HEAD'].includes(req.method)) return send(405, 'Only read-only methods are available locally.');
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return send(400, 'Invalid request URL.'); }
  const route = resolveRoute(url);
  if (route.redirect) {
    res.setHeader('Location', route.redirect);
    return send(route.status, '');
  }
  if (APIs.has(route.pathname)) {
    res.status = (n) => { res.statusCode = n; return res; };
    res.json = (data) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.removeHeader('Vercel-CDN-Cache-Control');
      return send(res.statusCode, JSON.stringify(data));
    };
    return Promise.resolve().then(() => APIs.get(route.pathname)()(req, res)).catch(() => {
      if (!res.headersSent) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); send(502, '{"error":"The live source handler could not respond."}'); }
      else res.end();
    });
  }
  if (route.pathname.startsWith('/api/')) return send(503, 'This endpoint is unavailable in read-only local mode.');
  const relative = assetPath(route.pathname);
  if (!relative) return send(404, 'Not found.');
  fs.realpath(path.join(root, relative), (error, absolute) => {
    if (error || !absolute.startsWith(root + path.sep)) return send(404, 'Not found.');
    const stream = fs.createReadStream(absolute);
    stream.once('error', () => {
      if (!res.headersSent) send(404, 'Not found.');
      else res.destroy();
    });
    stream.once('open', () => {
      res.setHeader('Content-Type', mime[relative.split('.').at(-1)] || 'application/octet-stream');
      if (req.method === 'HEAD') { stream.destroy(); res.end(); }
      else stream.pipe(res);
    });
    res.once('close', () => stream.destroy());
  });
}
if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  http.createServer(listener).listen(port, '127.0.0.1', () => {
    console.log('Read-only disaster monitor: http://127.0.0.1:' + port + ' (public site and push notifications are separate).');
  });
}
module.exports = { listener, resolveRoute, assetPath };
