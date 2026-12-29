# K12 IT Ops Newsletter

A news aggregator for **the people who run technology in K12 school districts**, sponsored by [SoftwareStudioK12](https://softwarestudiok12.com/). It collects platform changes (Google Workspace, ChromeOS, Microsoft 365, Intune, iPadOS), edtech outages and device recalls, student device news, E-Rate and purchasing, student data privacy, and IT leadership and staffing. It pulls from 35 sources, filters for relevance, deduplicates and shows the results in a searchable web page.

Live site: https://news.softwarestudiok12.com (also https://k12-itops-news.pages.dev)

Companion to [k12-cyber-news](../k12-cyber-news) (K12 security), [hied-news](../hied-news) (higher ed) and [ressec-news](../ResSec-News) (research security). This repo started as a copy of hied-news.

## Categories

Every article is tagged with one category, shown as a badge and filterable with **Show**:

| Category | What it covers |
|---|---|
| Platform changes | Google Workspace, ChromeOS, Microsoft 365 / Intune, iPadOS, rostering and SIS/LMS vendors |
| Outages & recalls | Edtech and district outages; recalls of laptops, tablets, chargers and power banks |
| Devices | Student device purchases, refresh, repair and take-home rules |
| Funding & purchasing | E-Rate, connectivity funding, budgets, procurement |
| Apps & privacy | Student data privacy, COPPA / FERPA, app vetting |
| Leadership & staffing | District IT leadership, staffing, training |
| EdTech IRL | Our own posts (always included) |

**Security incidents are not covered.** Any headline with a core security term (ransomware, cyberattack, data breach, hackers, phishing…) is dropped, because K12 Cyber Watch covers those. EdTech IRL posts are exempt.

**There is no AI category.** "AI" as a keyword matched about a third of all education news, nearly all of it about teaching. AI stories appear when they are also about privacy, admin controls or another topic above.

## How it works

- **Production:** a static site on Cloudflare Pages, built by `.github/workflows/deploy.yml`. The build fetches every feed, writes `dist/data/articles.json` and deploys `dist/`. If the fetch looks unhealthy (fewer than 20 articles, or more than half the feeds failing), the build fails and the last good deploy stays live.
- **Local dev / Docker:** `server.js` serves the same frontend and the same `/data/*.json` paths from an in-memory cache that refreshes every 15 minutes.

Both use the same feed list and filters in `lib/aggregator.js`.

## Sources

| Group | Sources | How articles are chosen |
|---|---|---|
| Own content | EdTech IRL | Everything. Substack blocks GitHub's build servers (403), so in production the posts come from a backup Google News search of edtechirl.com, which lags by a day or so |
| Platform vendors | Google Workspace Updates | Weekly recap, plus posts about education, Classroom or the Admin console |
| | Chrome Releases | ChromeOS stable and long-term-support updates only |
| | Microsoft EDU "What's New" | Everything |
| | Microsoft Intune blog | Monthly "What's new" posts only |
| | Apple releases | Non-beta iPadOS, two newest major versions |
| | Google for Education blog, Microsoft Education blog | Topic keyword required |
| | Jamf blog | K12 term required |
| | Clever blog | Everything |
| Outages & recalls | Google News: edtech outages, school tech outages | Headline must say outage / down / offline |
| | CPSC recalls | Headline must name laptops, tablets, chargers or power banks |
| Devices | Google News: school Chromebooks, school device programs | Headline must name a device; K12 term required |
| Funding | Funds For Learning | Everything |
| | Google News: E-Rate | Headline must say E-Rate |
| | EdWeek Market Brief (via Google News) | Topic keyword required |
| Privacy | FTC press releases, Future of Privacy Forum | Headline must name schools, students, COPPA or children's privacy |
| | Google News: student data privacy | Headline must say privacy, COPPA, FERPA or student data |
| Leadership | CoSN (via Google News) | Everything except its event and registration pages |
| | Google News: K12 IT staffing | Headline must name IT staff, a technology department or a help desk |
| Trade outlets | EdTech Magazine K-12, THE Journal, Government Technology K-12, K-12 Dive Technology, EdWeek Technology, EdSurge, eSchool News (main and IT Leadership), Tech & Learning, The 74, District Administration (via Google News), EdScoop | Topic keyword required; the keyword sets the category |

How filtering works (`lib/aggregator.js`):
- **Topic keywords** (`TOPIC_KEYWORDS`) are matched on whole words against the headline plus the first 400 characters of the summary. The first topic to match, in the order outage, funding, privacy, devices, platform, staffing, is the article's category.
- **Single-topic feeds** set `cat` and skip the keyword check.
- **Headline checks** (`titleMust` / `titleNot`) run against the headline with Google News' " - Publisher" suffix removed. Google matches query words anywhere on the page, so every Google News search has one.
- Articles older than `MAX_AGE_DAYS` are dropped, law-firm solicitations are dropped, and the same story from several feeds is deduplicated by link and headline (the first feed in `FEEDS` wins).
- **Google News searches are fetched one at a time** with a pause and one retry, because a burst of them gets rate-limited (HTTP 429). There are ten.

Sources tried and left out: ClassLink, ISTE, E-Rate Central and USAC publish no working feed; Student Privacy Compass's feed is invalid XML; SETDA's has had nothing since 2022. Competitor blogs (other K12 help desk and device-management vendors) are left out on purpose; trade-press stories about them are kept.

To add a source, add an entry to `FEEDS` in `lib/aggregator.js`.

## Running locally

```bash
npm install
npm run dev      # http://localhost:3000, auto-restarts on change
npm run build    # produce the static site in dist/
```

## Running with Docker

```bash
docker compose up -d --build
```

Available at `http://localhost:30306` (bound to loopback).

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Server port (Docker sets `30306`) |
| `MAX_AGE_DAYS` | `365` | Drop articles older than this. Google News searches otherwise return stories years old |
| `MIN_ARTICLES` | `20` | Static build fails, and skips the deploy, below this many articles |

To preview the built page exactly as it will deploy (with the sponsor card):

```bash
npm run build && python3 -m http.server 30306 --bind 127.0.0.1 --directory dist
```

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Server port (Docker sets `30306`) |
| `MAX_AGE_DAYS` | `365` | Drop articles older than this. Google News searches otherwise return stories years old |
| `MIN_ARTICLES` | `20` | Static build fails, and skips the deploy, below this many articles |

## Deployment (Cloudflare Pages)

- GitHub repo: `BardSec/k12-itops-news` (public). Pages project: `k12-itops-news`, production branch `main`, in the same Cloudflare account as the other news sites.
- GitHub repo secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- The workflow runs on push to `main`, on GitHub's schedule (twice an hour on paper, often hours late), and on manual dispatch (**Actions → Build & deploy → Run workflow**).
- Custom domain: `news.softwarestudiok12.com`, a proxied CNAME to `k12-itops-news.pages.dev` in the softwarestudiok12.com zone, plus a custom domain on the Pages project. The explicit record takes precedence over the zone's `*.softwarestudiok12.com` wildcard, which routes district subdomains to the app.

Still to do:

1. Add this repo to the `edtechirl-news-rebuild-cron` Worker (`TARGETS` in `k12-cyber-news/worker/deploy.sh`) and to the fine-grained GitHub token it uses, so the site rebuilds every 30 minutes. Until then only GitHub's own schedule runs.
2. Add the "K12 IT Ops" link and the `itops` accent to the other three sites (see "Branding").
3. Reserve `news` as a district slug in SoftwareStudioK12 so no tenant can claim it.

- **Keepalive:** GitHub disables scheduled workflows in public repos after 60 days with no commits. When the last commit is 25+ days old, a scheduled or Worker-started run pushes an empty `keepalive` commit as `github-actions[bot]`.
- **Browser cache:** the build stamps JS and CSS URLs with a content hash. Check the softwarestudiok12.com zone's Browser Cache TTL; on edtechirl.com it is 4 hours, which is why the hashes exist.

## API (Docker / local server only)

| Endpoint | Description |
|---|---|
| `GET /data/articles.json` | All cached articles (each has a `category`), plus `lastFetched` |
| `GET /data/sources.json` | Configured source names |
| `GET /api/articles` | Paginated list. Query params: `q`, `source`, `page`, `limit` (max 500) |
| `GET /api/refresh` | Force a refresh (at most once per minute) |

## RSS feed

Each build also writes `feed.xml`, an RSS 2.0 feed of the 50 newest articles, at `<site>/feed.xml`. Pages link to it from a `<link rel="alternate">` tag and from the **Subscribe** card in the sidebar.

- Site name, description and URL for the feed come from `site.json`.
- `lib/feed.js` is identical in all four news repos.
- The feed exists only in the static build (`npm run build`), not in the local Express server.

## Sponsor

This site is sponsored by [SoftwareStudioK12](https://softwarestudiok12.com/), as are the three EdTech IRL news sites. The page shows a sponsor card in the sidebar and a "Sponsored by" line in the footer, both with a disclosure that the sponsor has no say in which articles appear.

- The sponsor's name, logo, link, per-site message, call to action, disclosure and `utm_source` live in the `sponsor` section of `site.json`. Edit that to change the sponsor or its message.
- At build time, `lib/sponsor.js` (identical in all four repos) replaces the `<!-- SPONSOR_CARD -->` and `<!-- SPONSOR_FOOTER -->` placeholders in `index.html`.
- The local Express server serves `public/` unbuilt, so it doesn't show the sponsor block.
- Sponsor links carry UTM tags (`utm_medium=sponsor`, `utm_campaign=edtechirl-news`, `utm_content=sidebar|footer`). Clicks show up in SoftwareStudioK12's analytics. The news sites themselves track nothing.
- The logo is `public/brand/sponsor-softwarestudiok12.svg`, a light-only copy of the mark from softwarestudiok12.com. The original switches its lines to white in dark mode, which would vanish on these white cards.

## Branding (EdTech IRL network)

The page uses the same layout, top bar and footer as the three EdTech IRL news feeds ([K12 Cyber Watch](https://news.edtechirl.com/), [HiEd Security News](https://hied-news.edtechirl.com/), [Research Security News](https://ressec-news.edtechirl.com/)), with a fourth "K12 IT Ops" link.

- Accent: violet `#6D28D9` for text, `#8B5CF6` for highlights, picked with `<html data-site="itops">`.
- `public/brand/brand.css` here has the `itops` accent added. **The other three repos don't have it yet**, and their top bars and footers don't link here. When this site goes live, copy `brand.css` to them and add the link to each `index.html`.
- `public/brand/` also holds the IRL badge (`edtechirl-badge-64.png`, `-180.png`, `favicon-32.png`).

## Tech stack

- Node.js 20 / Express (local server only)
- [rss-parser](https://github.com/rbren/rss-parser)
- Vanilla JS frontend
- GitHub Actions + Cloudflare Pages (production), Docker (local)
