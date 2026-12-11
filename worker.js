// Worker entry for predict-natural-disasters.
//
// Serves the static site from the `out` directory built by the existing build
// command, and runs the repo's Vercel-style API handlers on Cloudflare.
// The handlers are unchanged. The new pieces are a Node-style req/res adapter
// around the Workers Request/Response, and a scheduled() handler that fires the
// five-minute alert check Upstash QStash fires on Vercel.

import eventsHandler from './api/events.js';
import enrichmentHandler from './api/event-enrichment.js';
import supportHandler from './api/verified-support.js';
import alertsHandler from './api/alerts.js';
import alertsRunHandler from './api/alerts-run.js';

globalThis.process = globalThis.process || {};
globalThis.process.env = globalThis.process.env || {};

function jsonResponse(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'content-type': 'application/json' }
  });
}

async function runHandler(handler, request) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach(function (v, k) { headers[k.toLowerCase()] = v; });
  const query = {};
  url.searchParams.forEach(function (v, k) { query[k] = v; });

  let bodyText = '';
  if (request.method !== 'GET' && request.method !== 'HEAD') bodyText = await request.text();
  let parsedBody = bodyText;
  if (bodyText) { try { parsedBody = JSON.parse(bodyText); } catch (e) { /* keep string */ } }

  const req = {
    method: request.method,
    headers: headers,
    query: query,
    url: request.url,
    body: parsedBody,
    rawBody: bodyText
  };

  const out = { status: 200, headers: {}, body: '' };
  const res = {
    setHeader: function (k, v) { out.headers[String(k).toLowerCase()] = v; return res; },
    status: function (code) { out.status = code; return res; },
    json: function (obj) {
      if (!out.headers['content-type']) out.headers['content-type'] = 'application/json; charset=utf-8';
      out.body = JSON.stringify(obj);
      return res;
    },
    send: function (data) { out.body = typeof data === 'string' ? data : JSON.stringify(data); return res; },
    end: function (data) { if (data !== undefined && data !== null) out.body = String(data); return res; }
  };

  await handler(req, res);
  return new Response(out.body || '', { status: out.status, headers: out.headers });
}

export default {
  async fetch(request, env) {
    globalThis.process.env = env;

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/api/events') return runHandler(eventsHandler, request);
    if (path === '/api/event-enrichment') return runHandler(enrichmentHandler, request);
    if (path === '/api/verified-support') return runHandler(supportHandler, request);
    if (path === '/api/alerts') return runHandler(alertsHandler, request);
    if (path === '/api/alerts-run') return runHandler(alertsRunHandler, request);
    if (path === '/api/health') {
      return jsonResponse({
        ok: true,
        routes: ['/api/events', '/api/event-enrichment', '/api/verified-support', '/api/alerts', '/api/alerts-run'],
        runtime: 'workers',
        store: env.DB ? 'd1' : 'none',
        schedule: env.CRON_SECRET ? 'cron-trigger' : 'none'
      }, 200);
    }

    return env.ASSETS.fetch(request);
  },

  // The five-minute background alert check. On Vercel this was Upstash QStash
  // calling /api/alerts-run; here the Cron Trigger runs the same handler in
  // process with the CRON_SECRET bearer token the handler already accepts.
  async scheduled(event, env, ctx) {
    globalThis.process.env = env;
    const origin = env.SITE_ORIGIN || 'https://predict-natural-disasters.anchit-tandon.com';
    const req = new Request(origin + '/api/alerts-run', {
      method: 'GET',
      headers: { authorization: 'Bearer ' + (env.CRON_SECRET || '') }
    });
    const res = await runHandler(alertsRunHandler, req);
    const body = await res.text();
    console.log('[cron] alerts-run ' + res.status + ' ' + body.slice(0, 200));
  }
};
