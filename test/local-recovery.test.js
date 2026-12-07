'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { listener, assetPath, resolveRoute } = require('../tools/serve-local.js');

test('local recovery follows production page routes without exposing code or configuration', () => {
  assert.deepEqual(resolveRoute(new URL('http://localhost/home?place=Delhi')), { redirect:'/?place=Delhi', status:308 });
  assert.deepEqual(resolveRoute(new URL('http://localhost/disasters/example')), { pathname:'/event-detail' });
  assert.equal(assetPath('/event-detail'), 'event-detail.html');
  assert.equal(assetPath('/data/scan-ledger.json'), 'data/scan-ledger.json');
  assert.equal(assetPath('/.env'), null);
  assert.equal(assetPath('/api/events.js'), null);
  assert.equal(assetPath('/middleware.js'), null);
});

async function send(method, url) {
  let result;
  const headers = new Map();
  const res = {
    statusCode: 200,
    setHeader(k,v) { headers.set(k,v); },
    removeHeader(k) { headers.delete(k); },
    end(body) { result = { status:this.statusCode, body, headers }; },
  };
  await listener({ method, url }, res);
  return result;
}
test('local recovery calls the verified existing service and keeps writes disabled', async () => {
  const supported = await send('GET', '/api/verified-support?country=India');
  assert.equal(supported.status, 200);
  assert.equal(supported.headers.get('Content-Type'), 'application/json; charset=utf-8');
  const body = JSON.parse(supported.body);
  assert.ok(body.countries.includes('India'));
  assert.ok(body.country);
  assert.equal((await send('GET', '/api/alerts-run')).status, 503);
  assert.equal((await send('POST', '/api/events')).status, 405);
  assert.equal((await send('GET', '/api/event-enrichment')).status, 400);
});

test('local recovery preserves source-offline markings even if all upstreams are inaccessible', async () => {
  const original = global.fetch;
  global.fetch = async () => new Response('Unavailable for this test', { status:503 });
  try {
    const { status, body: raw, headers } = await send('GET', '/api/events?summary=1');
    assert.equal(status, 200);
    assert.equal(headers.has('Vercel-CDN-Cache-Control'), false);
    const { meta } = JSON.parse(raw);
    assert.equal(meta.live, false);
    assert.ok(Object.keys(meta.sources).length >= 8);
    assert.ok(Object.values(meta.sources).every(provider => provider.ok === false));
  } finally {
    global.fetch = original;
  }
});
