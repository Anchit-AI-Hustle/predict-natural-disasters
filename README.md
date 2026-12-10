# Predict Natural Disasters

Live natural disasters worldwide on one map, as official agencies report them,
a check of any place against those reports, and experimental forecast-verification:
our own forecasts are graded in public, misses included. It is not an official
warning service.

## Main pages

| Page | What it does |
| --- | --- |
| `/` | Answers "is a place I care about at risk?" for a searched place (`?place=&lat=&lon=` in the URL), with the global picture below |
| `/live-map` | Every reported event on one map, plus our own forecasts, refreshed every minute |
| `/personal-risk` | My places: saved places and the dangers reported near each |
| `/location-detail` | One place: events within a chosen distance, the same answer the home page gives, and national emergency contacts |
| `/compare-locations` | Two or three places side by side, each with the home page's answer; the places are in the URL |
| `/forecasts`, `/accuracy` | Our experimental forecasts and how they were graded |

`/home`, `/home-v2`, `/home-v3` (old layouts) redirect to `/`, and `/dashboard`
(the old dashboard) redirects to `/live-map`.

## Production

Target domain: `https://predict-natural-disasters.anchit-tandon.com/`

### Read-only local recovery

If production hosting is unavailable, run `node tools/serve-local.js` from a checkout (Node.js 22 or newer), then open `http://127.0.0.1:8080/` on that computer. This uses the actual event, enrichment and verified-support handlers. It reports upstream failures in the usual feed metadata and does not relabel cached or forecast records as live warnings. No new account or hosting is needed.

This is not a public mirror or restoration of the production URL. Production notification delivery and administrative endpoints are intentionally disabled locally. Some providers may restrict the local network; ReliefWeb still requires a legitimately approved appname for API access.

## Live data sources

`/api/events` fetches every provider independently and isolates failures, so one
provider outage degrades coverage instead of emptying the feed:

| Source | Coverage |
| --- | --- |
| GDACS (JSON, app endpoint, RSS fallback) | Multi-hazard global alerts and impact figures |
| USGS Earthquake Hazards Program | Earthquakes, M2.5+ over 7 days |
| EMSC / seismicportal | Independent seismic cross-check, M4.5+ |
| NASA EONET | Satellite-observed open natural events |
| NOAA National Hurricane Center | Active tropical cyclones, Atlantic and eastern/central Pacific basins only |
| NOAA / National Weather Service | Active Extreme and Severe US warnings with mapped geometry |
| ReliefWeb (UN OCHA) | Listed humanitarian disasters, from the v2 API when an approved appname is set (see below) |
| USGS Volcano Hazards Program | Volcanoes at elevated alert level, US observatory network only |

These providers define the coverage. There is no global cell-by-cell scan: a
hazard below a provider's threshold, or outside the region it publishes for, is
not seen here, and an absence of records for a place is not evidence that the
place is quiet. What each run actually evaluated is recorded in
`data/scan-ledger.json`, with a status per provider, and the verification page
reports a disaster whose coverage cannot be established as exactly that rather
than as a forecasting failure.

Per-source status, record counts and failure reasons (including the upstream's
own error body) are returned in `meta.sources`.

### ReliefWeb

ReliefWeb's v2 API needs an appname that ReliefWeb has approved (since
1 November 2025; request one through the form linked from
[apidoc.reliefweb.int](https://apidoc.reliefweb.int/)). Set it in the
**`RELIEFWEB_APPNAME`** environment variable (Vercel project, Production), and
both the disaster list (`/v2/disasters`, status `current`) and the per-event
situation reports (`/v2/reports`) read the API. The appname is never echoed to
the page.

Without it, or when the API fails, both read ReliefWeb's **public RSS feeds**.
Since October 2026 the disasters feeds answer servers with HTTP 406 ("Blocked
due to bot activity"), so without an appname ReliefWeb is reported as offline.
`meta.sources.reliefweb` says which path answered (`via`), the API's error if
it failed (`apiError`), and what to set (`hint`); the event page's ReliefWeb
source carries the same in its `note`.

The disasters feed path is not documented, so the handler tries a short list of
candidate URLs and accepts one only if it parses into feed items - a Drupal miss
can answer 200 with an HTML page, which would otherwise look like "online, no
disasters". `meta.sources.reliefweb.endpoint` records which URL answered.

The disasters feed carries no coordinates, so each record is placed at its
country's location (resolved through Open-Meteo's key-less geocoder) and
flagged `precision: "country"`. These are country-level humanitarian records,
not incident positions, and the detail page says so. A record whose country
cannot be resolved is left off the map rather than placed somewhere plausible.

## Experimental outlooks

Outlooks are derived from **active official signals**, never from a single
provider, and each one carries its evidence, confidence and grading rule:

- **Hazard-continuation outlooks** - a 72-hour outlook for each active
  non-seismic official signal, deduplicated by country and hazard.
- **Aftershock-sequence outlooks** - a 7-day outlook following an observed
  M5.5+ earthquake. This describes the ongoing sequence; the mainshock is never
  presented as having been predicted.
- **ND-001** - the frozen benchmark forecast, retained for verification history.

Outlook IDs are derived from the source record, so a detail link stays valid
across refreshes.

## Per-event detail pages

`/api/event-enrichment` returns everything a detail page shows beyond the raw
feed record, refreshed on a 5-minute cycle:

- when it was reported and when it started, plus the monitored window for outlooks
- where it originated, reverse-geocoded to locality / city / state / country
- affected regions and map links
- distress groups, immediate needs, secondary risks and safety actions per hazard
- live news from Google News and Bing News, deduplicated and attributed, with
  established newsrooms badged
- official situation reports from ReliefWeb (UN OCHA)
- video and field reporting
- verified national emergency helplines, national authorities and contact pages
- national support groups and international relief organisations with real
  donation links on their own domains

Every incident, alert, calamity, outlook, region, hazard and historical archive
page renders this block. A place page (`/location-detail`) is not an event, so
it shows only the contacts part
(emergency numbers, national agencies and support groups, `mode: 'place'` in
`event-enrichment.js`), plus news only when a real reported event is near the
place, and only from the last 30 days. It never shows videos.

### Contact-data policy

Emergency numbers are national numbers published by the relevant public-safety
authority. Where none could be verified, the page says so and links the national
authority instead - a number is never guessed. Email addresses appear only where
the organisation publishes them on its own contact page. Donation links always
point at the organisation's own domain, and are withheld entirely on forecast
records until impact is independently verified.

## Sorting

Every page that lists records carries a sort control. The vocabulary is shared
(`PND.SORT_DEFS` in `portal.js`) so the options, labels and behaviour match
everywhere, and the choice is remembered per page in `localStorage`.

- **Event lists** - severity, last updated (newest/oldest), reported deaths,
  people affected, country/region, hazard type, source, title.
- **Forecast lists** - the above plus window-ends-soonest.
- **Nearby lists** on detail pages - distance first, then the event options.
- **Region and source aggregates** - priority, record count, most recent, name.
- **Historical archive** - date, name, hazard type.

`index.html` carries its own sort table (`SORTS`), because its list renders
from its own inline script; the test suite asserts it stays in step with the
shared vocabulary.

`about.html`, `insights.html` and `methodology.html` are static prose with no
record list, so they have no sort control - and `methodology.html` is a numbered
sequence that reordering would actively break.

## Refresh cycle

- Detail pages re-request enrichment every 5 minutes; list and map pages poll the
  live feed every 60 seconds.
- `.github/workflows/refresh-disaster-data.yml` runs every hour, validates
  the feed's shape, reports offline providers, and pre-warms the enrichment cache
  for every event using the exact query the browser sends. It fails loudly when
  the feed is empty, malformed, or when enrichment does not answer.

## Tests

Offline suite - no network required. Upstream providers are mocked, and the real
handlers and real pages run against them.

```bash
cd test
npm install
node --test --test-concurrency=2
```

Keep the concurrency bounded: each page test runs a whole page in jsdom.

- `api.test.js` - both API handlers across success and total-outage paths,
  outlook generation, ID stability, and the verified support directory.
- `pages.test.js` - renders every page in the repository in jsdom and asserts the
  detail pages populate their fields and the full context block.

`test/` is excluded from the Vercel deployment via `.vercelignore`.

## What every page tells a visitor

`trust.js` is loaded first in every page's `<head>` and adds three things:

- **A short note above the fold** on every page that shows a forecast or a
  risk level: an experimental model, not an official warning, with links to
  IMD and NDMA (India), the NWS and USGS (United States) and GDACS (worldwide).
  The footer repeats it with each agency's address and points everyone else
  to their national weather service through the WMO's list of members.
- **The data sources that page is built from**, named on its own script tag
  (`data-trust="feed models place"` or `"ledger"`), each with a link, what it
  contributes and, for the eight feed providers, whether it answered and the
  time of its newest record. Only sources the code calls are listed;
  `test/trust.test.js` checks each one against the hosts in the code.
- **When the data was last updated**, read from the response the page itself
  rendered (`generatedAt` and `meta.modelRun.at` from `/api/events`, or the
  ledgers' own `updatedAt`), shown in the viewer's time zone with the zone
  named. It never shows the viewer's clock as the data's time: if the feed
  does not answer it says so.

The note is part of each page's HTML, generated from `trust.js` by
`node tools/trust-markup.js` (the test suite fails if a page's copy drifts),
and styled by `trust.css` in `<head>`, so it is in place at first paint and
loading the data does not move the page. The track record page hands the note
its records' time (`PNDTrust.recorded`) instead of the note reading those
files a second time.

It also points each record's canonical link at the record's own address
(`/disasters/<id>`), not at the shared template.

## Scientific / safety note

Experimental forecasts are research signals, not official emergency guidance.
Official alerts and emergency instructions from local authorities,
meteorological agencies, geological surveys and emergency-management agencies
take precedence.

## Deployment

Source repository for the Vercel project `anchit-ai-hustle/predict-natural-disasters`.
