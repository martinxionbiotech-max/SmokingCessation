#!/usr/bin/env node
/**
 * Build the evidence map: which site pages cite each research record.
 *
 * A page counts as citing a record when its source contains the record id
 * (R-001) or the record's DOI / source URL. The map is generated rather than
 * hand-maintained so a new page cannot silently disappear from /evidence/.
 *
 * The output carries both directions:
 *   records: R-001 -> [pages]   (used by /evidence/)
 *   pages:   /route/ -> [R-001] (used by the EvidenceBehind block in templates)
 *
 * Usage:
 *   node scripts/evidence-map.mjs --write   # regenerate src/data/evidence-map.json
 *   node scripts/evidence-map.mjs --check   # exit 1 if the file is stale
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const researchDir = path.join(root, 'src/data/research');
const outFile = path.join(root, 'src/data/evidence-map.json');

const staticPages = {
  'src/pages/index.astro': { url: '/', label: 'Home' },
  'src/pages/start.astro': { url: '/start/', label: 'Start here' },
  'src/pages/quit-smoking.astro': { url: '/quit-smoking/', label: 'How to quit smoking' },
  'src/pages/methods/index.astro': { url: '/methods/', label: 'Quit methods' },
  'src/pages/methods/choosing-a-method.astro': { url: '/methods/choosing-a-method/', label: 'How to choose a quit method' },
  'src/pages/medications/index.astro': { url: '/medications/', label: 'Quit smoking medications' },
  'src/pages/comparisons/index.astro': { url: '/comparisons/', label: 'Methods compared' },
  'src/pages/withdrawal/index.astro': { url: '/withdrawal/', label: 'Nicotine withdrawal' },
  'src/pages/withdrawal/timeline.astro': { url: '/withdrawal/timeline/', label: 'Nicotine withdrawal timeline' },
  'src/pages/withdrawal/symptom-checker.astro': { url: '/withdrawal/symptom-checker/', label: 'Withdrawal symptom checker' },
  'src/pages/timeline.astro': { url: '/timeline/', label: 'Quit timeline' },
  'src/pages/cravings.astro': { url: '/cravings/', label: 'Cravings, triggers and relapse prevention' },
  'src/pages/craving-sos.astro': { url: '/craving-sos/', label: 'Craving SOS' },
  'src/pages/triggers/index.astro': { url: '/triggers/', label: 'Smoking triggers' },
  'src/pages/relapse.astro': { url: '/relapse/', label: 'Relapse and recovery' },
  'src/pages/first-72-hours.astro': { url: '/first-72-hours/', label: 'The first 72 hours' },
  'src/pages/first-month.astro': { url: '/first-month/', label: 'The first month' },
  'src/pages/weight-gain.astro': { url: '/weight-gain/', label: 'Weight gain after quitting' },
  'src/pages/populations/index.astro': { url: '/populations/', label: 'Special situations' },
  'src/pages/questions.astro': { url: '/questions/', label: 'Popular questions' },
  'src/pages/tools.astro': { url: '/tools/', label: 'Quit tools' },
  'src/pages/methodology.astro': { url: '/methodology/', label: 'Methodology' },
  'src/pages/about.astro': { url: '/about/', label: 'About us' },
  'src/pages/disclaimer.astro': { url: '/disclaimer/', label: 'Medical disclaimer' },
};

const skip = new Set([
  'src/pages/evidence.astro',
  'src/pages/research.astro',
  'src/pages/editorial-policy.astro',
  'src/pages/sitemap.astro',
]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(p) : [p];
  });
}

function parseFrontmatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match) return {};
  try {
    return JSON.parse(match[1]);
  } catch {
    return {};
  }
}

function dataRoute(rel) {
  const parts = rel.split(path.sep);
  if (parts[0] !== 'src' || parts[1] !== 'data') return null;
  const collection = parts[2];
  const slug = path.basename(parts[parts.length - 1], path.extname(parts[parts.length - 1]));
  const fm = parseFrontmatter(path.join(root, rel));
  const title = fm.title || fm.question || slug;
  if (collection === 'methods') {
    const base = fm.medicationWarning ? '/medications/' : '/methods/';
    return { url: `${base}${slug}/`, label: title };
  }
  if (collection === 'withdrawal') return { url: `/withdrawal/${slug}/`, label: title };
  if (collection === 'comparisons') return { url: `/comparisons/${slug}/`, label: title };
  if (collection === 'populations') return { url: `/populations/${slug}/`, label: title };
  if (collection === 'question-pages') return { url: `/questions/${slug}/`, label: title };
  if (collection === 'triggers') return { url: `/triggers/${slug}/`, label: title };
  if (collection === 'relapse') return { url: `/relapse/${slug}/`, label: title };
  return null; // compact questions and research records have no standalone route
}

function routeFor(rel) {
  if (staticPages[rel]) return staticPages[rel];
  if (rel.endsWith('[slug].astro')) return null;
  if (rel.endsWith('.astro')) return null;
  return dataRoute(rel);
}

const records = fs
  .readdirSync(researchDir)
  .filter((f) => /^R-\d{3}\.md$/.test(f))
  .map((f) => {
    const fm = parseFrontmatter(path.join(researchDir, f));
    return {
      id: fm.researchId,
      title: fm.title,
      doi: fm.doi,
      sourceUrl: fm.sourceUrl,
    };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

const needles = new Map();
for (const r of records) {
  const list = [{ value: r.id, kind: 'id' }];
  if (r.doi) list.push({ value: r.doi, kind: 'doi' });
  if (r.sourceUrl) {
    list.push({ value: r.sourceUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''), kind: 'url' });
  }
  needles.set(r.id, list);
}

function escapeRe(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cites(text, needle) {
  if (needle.kind === 'doi') {
    // A DOI must match in full: CD010216 must not match CD010216.pub10.
    return new RegExp(`${escapeRe(needle.value)}(?![.\\w])`).test(text);
  }
  if (needle.kind === 'id') {
    return new RegExp(`\\b${escapeRe(needle.value)}\\b`).test(text);
  }
  return text.includes(needle.value);
}

const files = [...walk(path.join(root, 'src/pages')), ...walk(path.join(root, 'src/data'))]
  .map((p) => path.relative(root, p))
  .filter((rel) => /\.(md|astro)$/.test(rel))
  .filter((rel) => !rel.startsWith('src/data/research/'))
  .filter((rel) => !skip.has(rel));

const map = {};
for (const r of records) map[r.id] = [];

for (const rel of files) {
  const route = routeFor(rel);
  if (!route) continue;
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  for (const r of records) {
    if (needles.get(r.id).some((n) => cites(text, n))) {
      map[r.id].push(route);
    }
  }
}

for (const id of Object.keys(map)) {
  const seen = new Set();
  map[id] = map[id]
    .filter((p) => (seen.has(p.url) ? false : (seen.add(p.url), true)))
    .sort((a, b) => a.url.localeCompare(b.url));
}

// Invert the map so a template can ask "which records does this route cite?"
// without scanning the whole register at render time.
const pages = {};
for (const [id, list] of Object.entries(map)) {
  for (const p of list) {
    pages[p.url] = pages[p.url] ?? [];
    pages[p.url].push(id);
  }
}
for (const url of Object.keys(pages)) {
  pages[url].sort((a, b) => a.localeCompare(b));
}

const payload = {
  generatedFrom: 'scripts/evidence-map.mjs',
  note: 'Generated file. Run node scripts/evidence-map.mjs --write after adding or moving pages that cite research records.',
  records: map,
  pages,
};

const next = JSON.stringify(payload, null, 2) + '\n';

if (process.argv.includes('--check')) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
  if (current !== next) {
    console.error('evidence-map.json is stale. Run: node scripts/evidence-map.mjs --write');
    process.exit(1);
  }
  console.log('evidence-map.json is current.');
} else {
  fs.writeFileSync(outFile, next);
  const total = Object.values(map).reduce((n, pages) => n + pages.length, 0);
  console.log(
    `Wrote ${path.relative(root, outFile)} — ${records.length} records, ${Object.keys(pages).length} pages, ${total} page-record links.`
  );
}
