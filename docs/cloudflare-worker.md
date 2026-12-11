# API handlers on Cloudflare Workers

The Vercel handlers in `api/` run on a Cloudflare Worker.

- `worker.js` is the Worker entry: it serves the static site from the `out` directory the build command assembles, and routes `/api/events`, `/api/event-enrichment` and `/api/verified-support` into the existing handlers through a Node-style req/res adapter. `GET /api/health` lists the wired routes.
- `wrangler.jsonc` holds the Worker name, the assets binding pointing at `out` with `run_worker_first` on `/api/*`, and the optional ReliefWeb app name.
- The handlers are unchanged. Their upstream fetches, caching and response shapes are as written.
- Not wired yet: `api/alerts.js`, `api/alerts-run.js`. Those need a key-value store, VAPID push keys and a scheduler; a Cloudflare KV or D1 binding plus a Cron Trigger is the free path.
