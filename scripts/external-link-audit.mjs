#!/usr/bin/env node
/**
 * External source-link audit (N33).
 *
 * Extracts every external <a href> from the built pages, dedupes by URL and
 * checks reachability with bounded concurrency and a short timeout.
 *
 * Classification:
 *   OK                2xx
 *   REDIRECT_OK       3xx that lands on 2xx (final URL is recorded)
 *   DOI_OK            doi.org link whose DOI resolves through the handle API
 *   BLOCKED           401/403/406/429/451/503 or a bot challenge page
 *   NEEDS_VERIFICATION timeout, TLS error, 5xx or any other ambiguous answer
 *   DEAD              404/410 or DNS failure
 *
 * A failed automated check is never a reason to delete a citation; only DEAD
 * URLs that can be replaced by a verified official page should be edited.
 *
 * Usage:
 *   node scripts/external-link-audit.mjs [--json] [--concurrency=5] [--timeout=15000]
 * Exit code 1 when any DEAD link is found.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('dist');
const jsonOutput = process.argv.includes('--json');
const arg = (name, fallback) => {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? Number(hit.split('=')[1]) : fallback;
};
const CONCURRENCY = arg('concurrency', 5);
const TIMEOUT_MS = arg('timeout', 15000);
const RETRIES = arg('retries', 1);
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 SmokingCessationHubLinkAudit/1.0';
const SITE_HOSTS = new Set(['smokingcessationhub.com', 'www.smokingcessationhub.com']);

// Hosts that answer automated requests with a bot wall. Recorded, never treated
// as dead; the link is still checked in a browser during editorial review.
const KNOWN_BOT_WALLS = new Set([
  'www.nejm.org',
  'academic.oup.com',
  'www.sciencedirect.com',
  'link.springer.com',
  'www.bmj.com',
  'jamanetwork.com',
  'www.thelancet.com',
  'www.tandfonline.com',
  'onlinelibrary.wiley.com',
]);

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
    .replace(/&#38;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function routeFor(file) {
  const rel = path.relative(DIST, file).replace(/\\/g, '/');
  return '/' + rel.replace(/(?:index)?\.html$/, '');
}

/** @type {Map<string, {url: string, host: string, pages: Set<string>, anchors: string[]}>} */
const links = new Map();
for (const file of walk(DIST)) {
  const html = fs.readFileSync(file, 'utf8');
  for (const match of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decode(match[1]).trim();
    if (!/^https?:\/\//i.test(href)) continue;
    let url;
    try {
      url = new URL(href);
    } catch {
      continue;
    }
    if (SITE_HOSTS.has(url.hostname)) continue;
    const key = url.origin + url.pathname + url.search;
    if (!links.has(key)) links.set(key, { url: key, host: url.hostname, pages: new Set(), anchors: [] });
    const record = links.get(key);
    record.pages.add(routeFor(file));
    const text = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text && record.anchors.length < 3) record.anchors.push(text.slice(0, 120));
  }
}

function doiFrom(url) {
  const match = url.match(/^https?:\/\/doi\.org\/(10\..+)$/i);
  return match ? decodeURIComponent(match[1]) : null;
}

async function checkDoi(doi) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`https://doi.org/api/handles/${doi}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      redirect: 'follow',
    });
    const body = await response.text();
    const payload = JSON.parse(body);
    if (payload.responseCode === 1) {
      const target = payload.values?.find((entry) => entry.type === 'URL')?.data?.value || null;
      return { status: 200, finalUrl: target, note: 'DOI handle resolves' };
    }
    return { status: 404, note: `DOI handle responseCode ${payload.responseCode}` };
  } catch (error) {
    return { status: 0, note: `DOI handle check failed: ${error.name}` };
  } finally {
    clearTimeout(timer);
  }
}

async function requestOnce(url, method) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-GB,en;q=0.9',
      },
    });
    const text = method === 'GET' ? (await response.text()).slice(0, 4000) : '';
    return {
      status: response.status,
      finalUrl: response.url,
      redirected: response.redirected,
      body: text,
    };
  } catch (error) {
    return { status: 0, error: error.name === 'AbortError' ? 'timeout' : String(error.cause?.code || error.name) };
  } finally {
    clearTimeout(timer);
  }
}

function looksBlocked(result) {
  if ([401, 403, 406, 412, 429, 451, 503].includes(result.status)) return true;
  return /captcha|cf-chl|challenge-platform|access denied|are you a robot|verify you are human/i.test(
    result.body || '',
  );
}

async function checkUrl(url) {
  const doi = doiFrom(url);
  if (doi) {
    const handle = await checkDoi(doi);
    if (handle.status === 200) return { state: 'DOI_OK', ...handle };
    if (handle.status === 404) return { state: 'DEAD', ...handle };
    return { state: 'NEEDS_VERIFICATION', ...handle };
  }

  let last = null;
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    last = await requestOnce(url, 'GET');
    if (last.status !== 0 && last.status !== 429 && last.status < 500) break;
    if (attempt < RETRIES) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }

  if (last.status === 0) {
    return { state: 'NEEDS_VERIFICATION', status: 0, note: last.error };
  }
  if (last.status >= 200 && last.status < 300) {
    return { state: last.redirected ? 'REDIRECT_OK' : 'OK', status: last.status, finalUrl: last.finalUrl };
  }
  if (last.status === 404 || last.status === 410) {
    return { state: 'DEAD', status: last.status, finalUrl: last.finalUrl };
  }
  if (looksBlocked(last)) {
    const note =
      last.status === 412
        ? 'cookie/consent wall'
        : KNOWN_BOT_WALLS.has(new URL(url).hostname)
          ? 'publisher bot wall'
          : undefined;
    return { state: 'BLOCKED', status: last.status, finalUrl: last.finalUrl, note };
  }
  return { state: 'NEEDS_VERIFICATION', status: last.status, finalUrl: last.finalUrl };
}

async function run() {
  const entries = [...links.values()];
  const results = [];
  let cursor = 0;
  let done = 0;

  async function worker() {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      const entry = entries[index];
      const result = await checkUrl(entry.url);
      results.push({ ...entry, pages: [...entry.pages].sort(), ...result });
      done += 1;
      if (!jsonOutput) process.stderr.write(`\rchecked ${done}/${entries.length}`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, entries.length) }, worker));
  if (!jsonOutput) process.stderr.write('\n');

  const order = [
    'DEAD',
    'NEEDS_VERIFICATION',
    'BLOCKED',
    'REDIRECT_OK',
    'DOI_OK',
    'OK',
  ];
  results.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.host.localeCompare(b.host));
  const counts = Object.fromEntries(order.map((state) => [state, results.filter((r) => r.state === state).length]));

  if (jsonOutput) {
    process.stdout.write(JSON.stringify({ checkedAt: new Date().toISOString(), total: results.length, counts, results }, null, 2));
  } else {
    console.log(`External source links: ${results.length} unique URLs across ${walk(DIST).length} HTML files`);
    console.log(Object.entries(counts).map(([state, count]) => `${state}: ${count}`).join('  '));
    for (const state of order) {
      const group = results.filter((result) => result.state === state);
      if (!group.length) continue;
      console.log(`\n## ${state} (${group.length})`);
      for (const result of group) {
        const suffix = result.finalUrl && result.finalUrl !== result.url ? ` -> ${result.finalUrl}` : '';
        const note = result.note ? ` (${result.note})` : '';
        const pages = result.pages.length > 4 ? `${result.pages.slice(0, 4).join(', ')} +${result.pages.length - 4}` : result.pages.join(', ');
        console.log(`- [${result.status}] ${result.url}${suffix}${note}`);
        console.log(`  ${pages}`);
      }
    }
  }

  if (counts.DEAD > 0) process.exitCode = 1;
}

run().catch((error) => {
  console.error(error);
  process.exit(2);
});
