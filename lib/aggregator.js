// Feed list, relevance filters and fetch/dedupe logic.
// Shared by server.js (Docker / local dev) and scripts/build.js (static Cloudflare Pages build).
const Parser = require('rss-parser');

const parser = new Parser({
  timeout: 15000,
  headers: {
    'User-Agent': 'K12ITOpsNews/1.0 RSS Aggregator'
  }
});

// ── Categories ────────────────────────────────────────────────────────────
// Every kept article is tagged with one of these (labels are in public/app.js):
//   'platform'  – changes to the platforms districts run: Google Workspace, ChromeOS,
//                 Microsoft 365 / Intune, iPadOS, rostering and SIS/LMS vendors
//   'outage'    – edtech and district outages, and recalls of devices and chargers
//   'devices'   – student devices: purchases, refresh, repair, take-home rules
//   'funding'   – E-Rate, connectivity funding, budgets and purchasing
//   'privacy'   – student data privacy, COPPA / FERPA, app vetting
//   'staffing'  – district IT leadership, staffing and training
//   'edtechirl' – our own posts
//
// Security incidents are NOT covered here: any headline with a core security
// term is dropped (see CYBER_RE), because K12 Cyber Watch covers those.

// ── Feed sources ──────────────────────────────────────────────────────────
// How a feed's articles get their category:
//   cat: 'x'       – single-topic feed: every kept article is tagged 'x'
//   filter: 'topic' – mixed outlet: the headline or lead must contain a topic
//                     keyword, which also decides the category; others are dropped
//   fallback: 'x'  – with filter 'topic': keep articles with no topic keyword too,
//                     tagged 'x' (the feed is already about K12 IT)
// Extra checks, all against the headline (Google News' " - Publisher" removed):
//   titleMust / titleNot – regex the headline must / must not match
//   anyMust   – regex the headline + lead + feed categories must match
//   k12: true – the headline or lead must contain a K12 term (for general feeds)
//   pick      – function run on the feed's kept articles (see newestTwoMajors)
//   backup    – { url, ...overrides } to use when the feed's own URL fails
//
// Google matches a query word anywhere on the page, so every Google News search
// has a titleMust or the 'topic' filter.
const GN = q => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;

const OUTAGE_HEADLINE = /\b(outage|outages|down|disruption|disrupted|offline|crash(es|ed)?)\b/i;
const DEVICE_HEADLINE = /\b(chromebooks?|laptops?|ipads?|devices?|1:1|one-to-one|windows 1[01])\b/i;

const FEEDS = [
  // Our own content. Substack answers 403 to GitHub's build servers, so when the
  // feed fails the posts come from a Google News site search instead. That search
  // lags by a day or so and also lists the blog's section pages.
  { name: 'EdTech IRL', url: 'https://www.edtechirl.com/feed', cat: 'edtechirl', own: true,
    backup: { url: GN('site:edtechirl.com'), titleNot: /\| Substack|^(toolbox|higher ed \/ research|archive|about|presentations|recommendations|sitemap)$|\bNews — /i } },

  // Platform changes. The vendor feeds post far more than a district needs
  // (Workspace Updates: ~3 a day), so each is narrowed to its admin-relevant posts.
  { name: 'Google Workspace Updates', url: 'https://workspaceupdates.googleblog.com/feeds/posts/default', cat: 'platform',
    anyMust: /weekly recap|\beducation\b|\bclassroom\b|admin console/i },
  { name: 'Chrome Releases (ChromeOS stable)', url: 'https://chromereleases.googleblog.com/feeds/posts/default', cat: 'platform',
    titleMust: /chromeos|chrome os/i, titleNot: /\b(beta|dev|canary|candidate)\b/i },
  { name: "Microsoft EDU – What's New", url: 'https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=EducationBlog', cat: 'platform' },
  { name: 'Microsoft Intune – What’s New', url: 'https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=MicrosoftIntuneBlog', cat: 'platform',
    titleMust: /what.s new/i },
  // Apple patches four iPadOS generations at once; keep the two newest
  { name: 'Apple – iPadOS releases', url: 'https://developer.apple.com/news/releases/rss/releases.rss', cat: 'platform',
    titleMust: /\biPadOS\b/, titleNot: /\b(beta|RC|Release Candidate)\b/i, pick: newestTwoMajors },
  { name: 'Google for Education blog', url: 'https://blog.google/outreach-initiatives/education/rss/', filter: 'topic' },
  { name: 'Microsoft Education blog', url: 'https://www.microsoft.com/en-us/education/blog/feed/', filter: 'topic' },
  { name: 'Jamf blog', url: 'https://www.jamf.com/blog/rss/', cat: 'platform', k12: true },
  { name: 'Clever blog', url: 'https://www.clever.com/feed', cat: 'platform' },

  // Outages and recalls
  { name: 'Google News – Edtech outages', url: GN('PowerSchool OR "Infinite Campus" OR Canvas OR Schoology OR Clever OR ClassLink outage OR "down" schools'), cat: 'outage',
    titleMust: OUTAGE_HEADLINE },
  { name: 'Google News – School tech outages', url: GN('"school district" OR "public schools" "internet outage" OR "system outage" OR "technology outage"'), cat: 'outage',
    titleMust: OUTAGE_HEADLINE, k12: true },
  // Consumer recalls of the kinds of hardware schools hand out. No bare "battery":
  // that matches every button-cell toy recall.
  { name: 'CPSC recalls', url: 'https://www.cpsc.gov/Newsroom/CPSC-RSS-Feed/Recalls-RSS', cat: 'outage',
    titleMust: /\b(laptops?|chromebooks?|tablets?|power adapters?|chargers?|power banks?|charging carts?|laptop batter(y|ies))\b/i },

  // Devices and lifecycle
  { name: 'Google News – School Chromebooks', url: GN('Chromebooks "school district" OR "public schools"'), cat: 'devices',
    titleMust: DEVICE_HEADLINE, k12: true },
  { name: 'Google News – School device programs', url: GN('"school district" OR "public schools" "device refresh" OR "1:1 devices" OR "student laptops" OR "student iPads" OR "Windows 10"'), cat: 'devices',
    titleMust: DEVICE_HEADLINE, k12: true },

  // Funding and purchasing
  { name: 'Funds For Learning', url: 'https://www.fundsforlearning.com/news/feed/', cat: 'funding' },
  { name: 'Google News – E-Rate', url: GN('"E-Rate" schools OR libraries FCC OR USAC'), cat: 'funding',
    titleMust: /\be-?rate\b/i },
  // EdWeek Market Brief has no feed
  { name: 'EdWeek Market Brief', url: GN('site:marketbrief.edweek.org'), filter: 'topic' },

  // Apps and student privacy
  { name: 'FTC press releases', url: 'https://www.ftc.gov/feeds/press-release.xml', cat: 'privacy',
    titleMust: /\b(coppa|children.s (online )?privacy|students?|schools?|ed ?tech)\b/i },
  { name: 'Future of Privacy Forum', url: 'https://fpf.org/feed/', cat: 'privacy',
    titleMust: /\b(students?|schools?|education|ed ?tech|ferpa|coppa|k-?12)\b/i },
  { name: 'Google News – Student data privacy', url: GN('"student data privacy" OR "student privacy" OR COPPA OR FERPA edtech OR schools'), cat: 'privacy',
    titleMust: /\b(privacy|coppa|ferpa|student data)\b/i },

  // Leadership and staffing. CoSN blocks automated fetches, so it comes through
  // Google News, which also indexes its "Events" and "Group Registration" pages.
  { name: 'CoSN', url: GN('site:cosn.org'), filter: 'topic', fallback: 'staffing',
    titleMust: /\S+\s+\S+\s+\S+/, titleNot: /^(events?|group registration|membership|about( us)?|home|resources|contact( us)?)\b/i },
  { name: 'Google News – K12 IT staffing', url: GN('"school district" OR "K-12" "technology director" OR "IT staff" OR "technology department" OR "help desk"'), cat: 'staffing',
    titleMust: /\b(technology (director|department|staff|team)|it (staff|department|director|team)|help desk|tech support|cto)\b/i, k12: true },

  // K12 technology trade outlets — keep the IT operations stories
  { name: 'EdTech Magazine K-12', url: 'https://edtechmagazine.com/k12/rss.xml', filter: 'topic' },
  { name: 'THE Journal', url: 'https://thejournal.com/rss-feeds/all-articles.aspx', filter: 'topic' },
  { name: 'Government Technology – K-12', url: 'https://www.govtech.com/education/k-12.rss', filter: 'topic' },
  { name: 'K-12 Dive – Technology', url: 'https://www.k12dive.com/feeds/topic/technology/', filter: 'topic' },
  { name: 'EdWeek – Technology', url: 'https://www.edweek.org/technology.rss', filter: 'topic' },
  { name: 'EdSurge', url: 'https://www.edsurge.com/articles_rss', filter: 'topic' },
  { name: 'eSchool News', url: 'https://eschoolnews.com/feed', filter: 'topic' },
  { name: 'eSchool News – IT Leadership', url: 'https://www.eschoolnews.com/it-leadership/feed/', filter: 'topic' },
  { name: 'Tech & Learning', url: 'https://www.techlearning.com/feeds.xml', filter: 'topic' },
  { name: 'The 74 Million', url: 'https://the74million.org/feed', filter: 'topic' },
  { name: 'District Administration', url: GN('site:districtadministration.com technology'), filter: 'topic' },
  { name: 'EdScoop', url: 'https://edscoop.com/feed/', filter: 'topic', k12: true },
];

// ── Keyword lists ─────────────────────────────────────────────────────────
// Matched on word boundaries (see buildMatcher), against the headline plus the
// first 400 characters of the summary. The first topic to match, in this order,
// is the article's category.
//
// There is deliberately no AI topic: "AI" alone matched a third of all education
// news, nearly all of it about teaching. AI stories get in when they are also
// about privacy, admin controls or one of the other topics.
const TOPIC_KEYWORDS = {
  outage: ['outage', 'outages', 'recall', 'recalls', 'recalled', 'service disruption'],
  funding: [
    'e-rate', 'erate', 'usac', 'universal service fund', 'emergency connectivity fund', 'esser',
    'procurement', 'rfp', 'purchasing', 'tech budget', 'technology budget', 'broadband', 'wi-fi',
    'wifi', 'connectivity', 'hotspots', 'digital divide', 'cybersecurity pilot',
  ],
  privacy: [
    'student privacy', 'student data', 'data privacy', 'privacy', 'ferpa', 'coppa',
    'data privacy agreement', 'app vetting', 'edtech vetting', 'web accessibility', 'wcag',
    'accessibility rule',
  ],
  devices: [
    'chromebook', 'chromebooks', 'laptop', 'laptops', 'ipad', 'ipads', 'tablets', '1:1',
    'one-to-one', 'device refresh', 'right to repair', 'auto update expiration', 'end of support',
    'e-waste', 'windows 10', 'student devices', 'school devices', 'device program',
  ],
  platform: [
    'chromeos', 'google workspace', 'google classroom', 'admin console', 'google admin', 'intune',
    'entra', 'microsoft 365', 'windows 11', 'autopilot', 'apple school manager', 'ipados', 'jamf',
    'mosyle', 'mdm', 'device management', 'clever', 'classlink', 'rostering', 'single sign-on',
    'sso', 'powerschool', 'infinite campus', 'schoology', 'student information system',
    'learning management system', 'interoperability',
  ],
  staffing: [
    'cto', 'ctos', 'chief technology officer', 'technology director', 'technology directors',
    'it staff', 'it staffing', 'it department', 'it departments', 'it team', 'it teams',
    'it leaders', 'it director', 'it directors', 'it talent', 'k-12 it', 'k–12 it', 'k12 it',
    'school it', 'district it', 'help desk', 'helpdesk', 'tech support', 'ticketing',
    'technology leaders', 'edtech leaders', 'edtech leadership', 'technology department',
    'cosn', 'setda',
  ],
};

// K12 signals, for general feeds (vendor blogs, mixed K12 / higher-ed outlets)
const K12_KEYWORDS = [
  'k-12', 'k12', 'k–12', 'school', 'schools', 'school district', 'school districts',
  'public schools', 'school board', 'isd', 'student', 'students', 'teacher', 'teachers',
  'classroom', 'classrooms', 'education', 'educators', 'elementary', 'middle school',
  'high school', 'superintendent', 'edtech', 'ed tech', 'e-rate',
];

// Core security terms. A headline with one of these is a K12 Cyber Watch story.
const CYBER_KEYWORDS = [
  'ransomware', 'cyberattack', 'cyberattacks', 'cyber attack', 'cyber attacks', 'cyber incident',
  'data breach', 'data breaches', 'breach', 'hackers', 'hacked', 'hack', 'phishing', 'malware',
  'cybersecurity',
];

function buildMatcher(keywords) {
  const escaped = keywords.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`\\b(?:${escaped.join('|')})\\b`, 'i');
}
const TOPIC_RE = Object.entries(TOPIC_KEYWORDS).map(([cat, words]) => [cat, buildMatcher(words)]);
const K12_RE   = buildMatcher(K12_KEYWORDS);
const CYBER_RE = buildMatcher(CYBER_KEYWORDS);

const isGoogleNews = feed => feed.url.includes('news.google.com');

// Headline with Google News' " - Publisher" suffix removed
function headline(item, feed) {
  const t = (item.title || '').trim();
  return isGoogleNews(feed) ? t.replace(/\s+-\s+[^-]+$/, '') : t;
}

// Headline plus the start of the summary. Matching only the lead keeps out
// stories that mention a keyword in passing deep in a full-text feed.
// Google News summaries only repeat the headline and publisher, so they're skipped.
function leadText(item, feed) {
  if (isGoogleNews(feed)) return headline(item, feed);
  return `${headline(item, feed)} ${(item.contentSnippet || '').slice(0, 400)}`;
}

function topicOf(text) {
  const hit = TOPIC_RE.find(([, re]) => re.test(text));
  return hit ? hit[0] : null;
}

// Law-firm solicitations ("Attorneys Investigate…", claim sites) aren't news
const SOLICITATION_RE = /\bbreach of contract\b|\b(attorneys|lawyers) investigate\b|data breach investigation|\s-\s(ClassAction\.org|Claim Depot|Top Class Actions|Almeida Law Group|Federman & Sherwood)$/i;

// Returns the article's category, or null to drop it
function classify(item, feed) {
  const h = headline(item, feed);
  const lead = leadText(item, feed);
  if (!h || SOLICITATION_RE.test(item.title || '')) return null;
  if (feed.titleMust && !feed.titleMust.test(h)) return null;
  if (feed.titleNot && feed.titleNot.test(h)) return null;
  if (feed.anyMust) {
    const labels = (item.categories || []).map(c => (typeof c === 'string' ? c : c?._ || '')).join(' ');
    if (!feed.anyMust.test(`${lead} ${labels}`)) return null;
  }
  // Security incidents belong on K12 Cyber Watch. Our own posts are exempt.
  if (!feed.own && CYBER_RE.test(h)) return null;
  if (feed.k12 && !K12_RE.test(lead)) return null;
  if (feed.cat) return feed.cat;
  return topicOf(lead) || feed.fallback || null;
}

// For "iPadOS 27.3.1 (24C101)"-style titles: keep only the two newest major versions
function newestTwoMajors(articles) {
  const major = a => parseInt((a.title.match(/\b(\d+)\.\d/) || [])[1], 10) || 0;
  const top = [...new Set(articles.map(major))].sort((a, b) => b - a).slice(0, 2);
  return articles.filter(a => top.includes(major(a)));
}

// Only pass through http(s) links — a feed could otherwise inject a
// javascript: URL that runs when a reader clicks the card.
function safeLink(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '#';
  } catch {
    return '#';
  }
}

function normalizeItem(item, feed, category) {
  const link = safeLink(item.link || item.guid || '');
  return {
    // A backup search is a Google News feed standing in for the real one, so its
    // " - Publisher" suffix is removed to match the real feed's headlines
    title: (feed.isBackup ? headline(item, feed) : (item.title || '').trim()) || 'Untitled',
    link,
    published: item.isoDate || item.pubDate || new Date().toISOString(),
    summary: item.contentSnippet || item.summary || '',
    source: feed.name,
    category,
    guid: link !== '#' ? link : (item.guid || item.title),
  };
}

// Google News searches return stories years old; drop anything past this age
const MAX_AGE_DAYS = parseInt(process.env.MAX_AGE_DAYS, 10) || 365;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Returns the feed's kept articles, or null if the fetch failed
async function fetchFeed(feed, retries = 0) {
  try {
    const result = await parser.parseURL(feed.url);
    const kept = [];
    for (const item of result.items || []) {
      const category = classify(item, feed);
      if (category) kept.push(normalizeItem(item, feed, category));
    }
    return feed.pick ? feed.pick(kept) : kept;
  } catch (err) {
    // Google News answers 429 when searches arrive too fast; wait and try once more
    if (retries > 0 && /429/.test(err.message)) {
      await sleep(5000);
      return fetchFeed(feed, retries - 1);
    }
    if (feed.backup) {
      console.warn(`[warn] "${feed.name}" failed (${err.message}); using its backup search`);
      return fetchFeed({ ...feed, ...feed.backup, backup: null, isBackup: true }, 1);
    }
    console.warn(`[warn] Failed to fetch "${feed.name}": ${err.message}`);
    return null;
  }
}

// Fetch every feed, filter, drop stale items, dedupe and sort newest first.
// Returns { articles, feedErrors } — feedErrors counts feeds that failed to fetch.
async function fetchAll() {
  let feedErrors = 0;
  const results = new Array(FEEDS.length);
  const record = (i, r) => {
    if (r === null) { feedErrors++; r = []; }
    results[i] = r;
  };

  // Ordinary feeds are fetched together. Google News searches go one at a time
  // with a pause, because a burst of them gets rate-limited (HTTP 429).
  const direct = FEEDS.map((f, i) => (isGoogleNews(f) ? null : fetchFeed(f).then(r => record(i, r))));
  for (let i = 0; i < FEEDS.length; i++) {
    if (!isGoogleNews(FEEDS[i])) continue;
    record(i, await fetchFeed(FEEDS[i], 1));
    await sleep(500);
  }
  await Promise.all(direct);

  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const all = results.flat().filter(a => !(new Date(a.published) < cutoff));

  // Deduplicate by link, then by normalized title — the same story often
  // arrives from several Google News queries plus the outlet's own feed.
  // The first feed in FEEDS wins.
  const seenGuid = new Set();
  const seenTitle = new Set();
  const articles = all.filter(a => {
    const titleKey = a.title.toLowerCase().replace(/\s+-\s+[^-]+$/, '').replace(/\W+/g, ' ').trim();
    if (seenGuid.has(a.guid) || seenTitle.has(titleKey)) return false;
    seenGuid.add(a.guid);
    seenTitle.add(titleKey);
    return true;
  });

  articles.sort((a, b) => new Date(b.published) - new Date(a.published));
  return { articles, feedErrors };
}

const sourceNames = () => FEEDS.map(f => f.name);

module.exports = { FEEDS, fetchAll, sourceNames };
