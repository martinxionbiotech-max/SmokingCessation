#!/usr/bin/env node
/**
 * Post-build internal-link audit.
 *
 * Complements `audit:seo` (which checks metadata and 404s) by looking at the
 * shape of the link graph:
 *   - links from indexable pages to noindex pages or redirect stubs
 *   - indexable pages with no inbound link from another page's <main>
 *   - hub pages that do not link one of their own child routes
 *   - indexable pages missing from the XML sitemap or the HTML sitemap
 *
 * Global header/footer links are ignored for the orphan check so a page cannot
 * look "linked" just because it sits in the navigation. Utility pages that are
 * intentionally linked only from the global chrome are listed in
 * CHROME_ONLY_PAGES.
 *
 * Usage: node scripts/link-audit.mjs [--json]
 * Exit code 1 when any check fails.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('dist');
const jsonOutput = process.argv.includes('--json');

// Pages that are deliberately reachable only through the global footer/nav.
const CHROME_ONLY_PAGES = new Set(['/sitemap/']);

// Hub route prefixes. Children are the indexable pages exactly one level below
// the hub; nested sections (e.g. /withdrawal/timeline/) still count because
// they are one-level children too.
const HUBS = [
  '/methods/',
  '/medications/',
  '/comparisons/',
  '/questions/',
  '/withdrawal/',
  '/triggers/',
  '/relapse/',
  '/populations/',
  '/patterns/',
  '/experiences/',
];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '_astro' ? [] : walk(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

function decode(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function urlPathFor(file) {
  const rel = path.relative(DIST, file).replace(/\\/g, '/');
  if (rel === '404.html') return '/404.html';
  return '/' + rel.replace(/(?:index)?\.html$/, '');
}

function resolveHref(href) {
  const clean = href.split('#')[0].split('?')[0];
  if (!clean) return null;
  const candidates = [
    path.join(DIST, clean),
    path.join(DIST, clean, 'index.html'),
    path.join(DIST, clean + '.html'),
    path.join(DIST, clean.replace(/\/$/, ''), 'index.html'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function linksIn(html, scope) {
  let body = html;
  if (scope === 'main') {
    const match = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    body = match ? match[1] : '';
  }
  const links = [];
  for (const match of body.matchAll(/<a\b[^>]*href="([^"]+)"/gi)) {
    let href = decode(match[1]).trim();
    if (!href || href.startsWith('#') || /^(?:mailto|tel|javascript):/i.test(href)) continue;
    if (/^https?:\/\//i.test(href)) {
      try {
        const url = new URL(href);
        if (url.hostname !== 'smokingcessationhub.com' && url.hostname !== 'www.smokingcessationhub.com') continue;
        href = url.pathname + url.search;
      } catch {
        continue;
      }
    }
    if (!href.startsWith('/')) continue;
    links.push(href.split('#')[0].split('?')[0]);
  }
  return links;
}

const pages = new Map();
for (const file of walk(DIST)) {
  const html = fs.readFileSync(file, 'utf8');
  const url = urlPathFor(file);
  const robots = (html.match(/<meta[^>]+name="robots"[^>]*>/i) || [''])[0];
  const canonical = (html.match(/<link[^>]+rel="canonical"[^>]*>/i) || [''])[0].match(/href="([^"]+)"/)?.[1];
  pages.set(url, {
    url,
    noindex: /noindex/i.test(robots),
    redirect: /http-equiv="refresh"/i.test(html),
    canonical,
    links: linksIn(html, 'all'),
    mainLinks: linksIn(html, 'main'),
  });
}

const inboundMain = new Map([...pages.keys()].map((url) => [url, new Set()]));
const inboundAll = new Map([...pages.keys()].map((url) => [url, new Set()]));
const broken = [];
const linksToNoindex = [];

for (const page of pages.values()) {
  for (const href of page.links) {
    const file = resolveHref(href);
    if (!file) {
      broken.push({ from: page.url, href });
      continue;
    }
    const target = pages.get(urlPathFor(file));
    if (target && target.url !== page.url) inboundAll.get(target.url)?.add(page.url);
  }

  if (page.noindex) continue;

  for (const href of page.mainLinks) {
    const file = resolveHref(href);
    if (!file) continue;
    const target = pages.get(urlPathFor(file));
    if (!target) continue;
    if (target.url !== page.url) inboundMain.get(target.url)?.add(page.url);
    if (target.noindex) {
      linksToNoindex.push({ from: page.url, href, target: target.url, redirect: target.redirect });
    }
  }
}

const indexable = [...pages.values()].filter((page) => !page.noindex && page.url !== '/404.html');
const indexableUrls = new Set(indexable.map((page) => page.url));

const orphansMain = indexable
  .filter((page) => (inboundMain.get(page.url)?.size || 0) === 0 && !CHROME_ONLY_PAGES.has(page.url))
  .map((page) => page.url)
  .sort();
const chromeOnlyOrphans = indexable
  .filter((page) => (inboundMain.get(page.url)?.size || 0) === 0 && CHROME_ONLY_PAGES.has(page.url))
  .map((page) => page.url)
  .sort();
const orphansAll = indexable
  .filter((page) => (inboundAll.get(page.url)?.size || 0) === 0)
  .map((page) => page.url)
  .sort();

const hubProblems = [];
for (const hub of HUBS) {
  if (!pages.has(hub)) {
    hubProblems.push(`${hub}: hub page missing`);
    continue;
  }
  const hubPage = pages.get(hub);
  const linked = new Set(hubPage.mainLinks);
  const prefix = hub;
  const children = indexable.filter((page) => {
    if (!page.url.startsWith(prefix) || page.url === hub) return false;
    const rest = page.url.slice(prefix.length).replace(/\/$/, '');
    return rest.length > 0 && !rest.includes('/');
  });
  const missing = children.filter((child) => !linked.has(child.url)).map((child) => child.url);
  if (missing.length) hubProblems.push(`${hub}: missing ${missing.length}/${children.length} child links — ${missing.join(', ')}`);
}

let sitemapUrls = [];
try {
  const xml = fs.readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  sitemapUrls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => {
    try {
      return new URL(match[1]).pathname;
    } catch {
      return match[1];
    }
  });
} catch {
  hubProblems.push('/sitemap-0.xml: missing');
}

const xmlMissing = [...indexableUrls].filter((url) => !sitemapUrls.includes(url)).sort();
const xmlExtra = sitemapUrls.filter((url) => !indexableUrls.has(url)).sort();

let htmlSitemapLinks = new Set();
if (pages.has('/sitemap/')) {
  htmlSitemapLinks = new Set(pages.get('/sitemap/').mainLinks);
}
const htmlSitemapMissing = [...indexableUrls]
  .filter((url) => url !== '/sitemap/' && !htmlSitemapLinks.has(url))
  .sort();

const problems = [
  ...broken.map((entry) => `broken link: ${entry.from} -> ${entry.href}`),
  ...linksToNoindex.map(
    (entry) => `link to noindex${entry.redirect ? ' redirect stub' : ''}: ${entry.from} -> ${entry.href}`
  ),
  ...orphansMain.map((url) => `orphan page (no inbound <main> link): ${url}`),
  ...orphansAll.map((url) => `orphan page (no inbound link at all): ${url}`),
  ...hubProblems.map((entry) => `hub coverage: ${entry}`),
  ...xmlMissing.map((url) => `missing from XML sitemap: ${url}`),
  ...xmlExtra.map((url) => `XML sitemap entry is not an indexable page: ${url}`),
  ...htmlSitemapMissing.map((url) => `missing from HTML sitemap: ${url}`),
];

const summary = {
  pages: pages.size,
  indexable: indexable.length,
  noindex: pages.size - indexable.length,
  broken: broken.length,
  linksToNoindex: linksToNoindex.length,
  orphansMain: orphansMain.length,
  orphansAll: orphansAll.length,
  chromeOnly: chromeOnlyOrphans,
  hubs: HUBS.length,
  hubProblems: hubProblems.length,
  xmlSitemap: sitemapUrls.length,
  xmlMissing: xmlMissing.length,
  xmlExtra: xmlExtra.length,
  htmlSitemapMissing: htmlSitemapMissing.length,
  problems: problems.length,
};

if (jsonOutput) {
  console.log(JSON.stringify({ summary, problems }, null, 2));
} else {
  console.log('Link audit — dist/');
  console.log(`pages: ${summary.pages} (indexable ${summary.indexable}, noindex ${summary.noindex})`);
  console.log(`broken internal links: ${summary.broken}`);
  console.log(`links to noindex/redirect stubs: ${summary.linksToNoindex}`);
  console.log(`orphans (no inbound <main> link): ${summary.orphansMain}`);
  console.log(`orphans (no inbound link at all): ${summary.orphansAll}`);
  console.log(`hub coverage problems: ${summary.hubProblems}/${summary.hubs} hubs`);
  console.log(`XML sitemap: ${summary.xmlSitemap} URLs, ${summary.xmlMissing} missing, ${summary.xmlExtra} extra`);
  console.log(`HTML sitemap: ${summary.htmlSitemapMissing} indexable pages missing`);
  if (chromeOnlyOrphans.length) {
    console.log(`linked only from global chrome (allowed): ${chromeOnlyOrphans.join(', ')}`);
  }
  console.log(`problems: ${summary.problems}`);
  if (problems.length) {
    console.log('\n' + problems.slice(0, 80).join('\n'));
    if (problems.length > 80) console.log(`… and ${problems.length - 80} more`);
  }
}

process.exit(problems.length ? 1 : 0);
