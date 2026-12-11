'use strict';
/**
 * The alert store, backed by Cloudflare D1.
 *
 * api/_lib/store.js normally talks to Upstash Redis over its REST interface.
 * This module gives the handlers the same cmd()/pipeline() surface on top of a
 * D1 database, so api/alerts.js and api/alerts-run.js are unchanged.
 *
 * Only the commands those two handlers use are implemented:
 *   GET, SET (with NX), MGET, DEL, SADD, SREM, SMEMBERS, EXPIRE, INCR
 *
 * Two tables, created by docs/d1-alerts-schema.sql:
 *   kv   (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)   strings and counters
 *   sets (k TEXT, m TEXT, PRIMARY KEY (k, m))        set members
 *
 * Differences from Redis worth knowing:
 *   - Expiry is enforced on read, not by a background sweeper.
 *   - INCR is a read-modify-write, atomic per row but not a Redis counter;
 *     concurrent increments on one key can race. It only backs the per-address
 *     rate limit, where a rare lost increment is harmless.
 *   - pipeline() runs its commands in order, not in one round trip.
 */

function client(env) {
  const db = env.DB;
  if (!db) return null;
  const now = () => Date.now();

  async function one(sql, ...args) {
    const stmt = db.prepare(sql);
    const bound = args.length ? stmt.bind(...args) : stmt;
    return bound.first();
  }

  async function all(sql, ...args) {
    const stmt = db.prepare(sql);
    const bound = args.length ? stmt.bind(...args) : stmt;
    const res = await bound.all();
    return (res && res.results) || [];
  }

  async function run(sql, ...args) {
    const stmt = db.prepare(sql);
    const bound = args.length ? stmt.bind(...args) : stmt;
    return bound.run();
  }

  async function getKey(k) {
    const row = await one('SELECT v, exp FROM kv WHERE k = ?', String(k));
    if (!row) return null;
    if (row.exp && Number(row.exp) <= now()) {
      await run('DELETE FROM kv WHERE k = ?', String(k));
      return null;
    }
    return row.v === null ? null : String(row.v);
  }

  async function setKey(k, v, opts) {
    const key = String(k);
    const val = String(v);
    const nx = (opts || []).map(String).some((o) => o.toUpperCase() === 'NX');
    if (nx) {
      const existing = await getKey(key);
      if (existing !== null) return null;
    }
    let exp = null;
    const args = (opts || []).map(String);
    for (let i = 0; i < args.length; i++) {
      const a = args[i].toUpperCase();
      if (a === 'EX' && args[i + 1]) exp = now() + Number(args[i + 1]) * 1000;
      if (a === 'PX' && args[i + 1]) exp = now() + Number(args[i + 1]);
    }
    await run(
      'INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp',
      key, val, exp
    );
    return 'OK';
  }

  async function del(k) {
    const row = await one('SELECT 1 AS x FROM kv WHERE k = ?', String(k));
    await run('DELETE FROM kv WHERE k = ?', String(k));
    return row ? 1 : 0;
  }

  async function sadd(k, members) {
    let added = 0;
    for (const m of members) {
      const r = await run('INSERT OR IGNORE INTO sets (k, m) VALUES (?, ?)', String(k), String(m));
      if (r && r.meta && r.meta.changes) added += r.meta.changes;
    }
    return added;
  }

  async function srem(k, members) {
    let removed = 0;
    for (const m of members) {
      const r = await run('DELETE FROM sets WHERE k = ? AND m = ?', String(k), String(m));
      if (r && r.meta && r.meta.changes) removed += r.meta.changes;
    }
    return removed;
  }

  async function smembers(k) {
    const rows = await all('SELECT m FROM sets WHERE k = ? ORDER BY m', String(k));
    return rows.map((r) => String(r.m));
  }

  async function expire(k, seconds) {
    const row = await one('SELECT 1 AS x FROM kv WHERE k = ?', String(k));
    if (!row) return 0;
    await run('UPDATE kv SET exp = ? WHERE k = ?', now() + Number(seconds) * 1000, String(k));
    return 1;
  }

  async function incr(k) {
    const current = Number((await getKey(k)) || 0);
    const next = (Number.isFinite(current) ? current : 0) + 1;
    await run(
      'INSERT INTO kv (k, v, exp) VALUES (?, ?, NULL) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
      String(k), String(next)
    );
    return next;
  }

  async function cmd(...args) {
    const name = String(args[0] || '').toUpperCase();
    const rest = args.slice(1).map(String);
    switch (name) {
      case 'GET': return getKey(rest[0]);
      case 'SET': return setKey(rest[0], rest[1], rest.slice(2));
      case 'MGET': {
        const out = [];
        for (const k of rest) out.push(await getKey(k));
        return out;
      }
      case 'DEL': {
        let n = 0;
        for (const k of rest) n += await del(k);
        return n;
      }
      case 'SADD': return sadd(rest[0], rest.slice(1));
      case 'SREM': return srem(rest[0], rest.slice(1));
      case 'SMEMBERS': return smembers(rest[0]);
      case 'EXPIRE': return expire(rest[0], rest[1]);
      case 'INCR': return incr(rest[0]);
      default: throw new Error('store: unsupported command ' + name);
    }
  }

  async function pipeline(cmds) {
    const out = [];
    for (const c of cmds || []) {
      try { out.push(await cmd.apply(null, c)); }
      catch (e) { out.push({ error: e.message }); }
    }
    return out;
  }

  return { cmd, pipeline };
}

module.exports = { client };
