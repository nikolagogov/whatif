/**
 * HAD IT GONE — Timeline integrity QA.
 *
 * Guards against broken Timeline -> article heading links by generating heading
 * IDs with the same github-slugger algorithm used by Astro's Markdown pipeline.
 * Also guards against duplicate Timeline event IDs, unclassified period labels, and the stale Timeline copy
 * that incorrectly described Content Graph as the runtime source of events.
 *
 * Usage: node scripts/qa-timeline.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import GithubSlugger from 'github-slugger';
import { normalizeTime, timelineSortValue, compareTimelineSortValues, timelineEraFor, timelineCenturyFor } from '../src/lib/timeline/time.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_ROOT = join(ROOT, 'src', 'content');
const ENTITIES_ROOT = join(ROOT, 'src', 'content-entities');
const TIMELINE_PAGE = join(ROOT, 'src', 'pages', 'timeline.astro');
const SECTORS = readdirSync(CONTENT_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && walkMarkdown(join(CONTENT_ROOT, entry.name)).length > 0)
  .map((entry) => entry.name);
const errors = [];
let articleCount = 0;
let eventCount = 0;
let anchoredEventCount = 0;

function walkMarkdown(directory) {
  if (!existsSync(directory)) return [];
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...walkMarkdown(fullPath));
    else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') result.push(fullPath);
  }
  return result;
}

function parseMarkdownFile(filePath) {
  const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const match = raw.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/);
  if (!match) throw new Error(`Missing or malformed YAML frontmatter: ${relative(ROOT, filePath)}`);
  return { frontmatter: parseYaml(match[1]) ?? {}, body: match[2] };
}

function headingPlainText(markdownText) {
  return markdownText
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim();
}


function collectRenderedHeadingIds(markdownBody) {
  // Astro renders each Content Entity as its own Markdown document, so the
  // slugger is reset for each entity, matching the rendered page behavior.
  const slugger = new GithubSlugger();
  const ids = new Set();
  let fence = null;
  const htmlLines = [];

  for (const line of markdownBody.split(/\r?\n/)) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }

    if (fence) continue;

    // Collect explicit HTML IDs outside fenced code blocks.
    htmlLines.push(line);

    // Collect Markdown heading IDs using the same slugger as Astro.
    const headingMatch = line.match(/^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/);
    if (!headingMatch) continue;

    const text = headingPlainText(headingMatch[1]);
    if (text) ids.add(slugger.slug(text));
  }

  // Recognize explicitly assigned IDs on HTML elements.
  const html = htmlLines.join('\n');
  const htmlIdPattern = /<[a-zA-Z][^>]*?\bid\s*=\s*(["'])(.*?)\1[^>]*>/gs;

  for (const match of html.matchAll(htmlIdPattern)) {
    if (match[2]) ids.add(match[2]);
  }

  return ids;
}

function addError(filePath, message) {
  errors.push(`${relative(ROOT, filePath)}: ${message}`);
}

const seenEventIds = new Map();

function assert(condition, message) {
  if (!condition) errors.push(`Timeline time model: ${message}`);
}

// Exercise shared date normalization and ordering independently of current articles.
const bcCentury = normalizeTime('1st century BC');
assert(bcCentury?.startYear === -99 && bcCentury?.endYear === 0, '1st century BC boundaries are incorrect.');
const secondBcCentury = normalizeTime('2nd century BC');
assert(secondBcCentury?.startYear === -199 && secondBcCentury?.endYear === -100, '2nd century BC boundaries are incorrect.');
assert(normalizeTime('Early 2000s')?.precision === 'approximate-decade', 'Approximate decades must be recognized.');
assert(normalizeTime('Medieval period')?.label === 'Medieval period', 'Unknown date labels must be preserved.');
assert(timelineEraFor('Cenozoic era')?.key === 'deep-time', 'Cenozoic era must be grouped under Deep time.');
assert(timelineEraFor('Millions of years later')?.key === 'deep-time', 'Millions of years later must be grouped under Deep time.');
assert(timelineEraFor('Ancient Mars')?.key === 'deep-time', 'Ancient Mars must be grouped under Deep time.');
assert(timelineEraFor('Ancient civilizations')?.key === 'ancient-world', 'Ancient civilizations must be grouped under Ancient world.');
assert(timelineEraFor('Medieval period')?.key === 'middle-ages', 'Medieval period must be grouped under Middle Ages.');
assert(timelineEraFor('Modern era')?.key === 'modern', 'Modern era must be grouped under Modern era.');
assert(timelineEraFor('Present day')?.key === 'contemporary', 'Present day must be grouped under Contemporary era.');
assert(timelineCenturyFor('588')?.label === '6th century AD', 'Year 588 must be grouped under the 6th century AD.');
assert(timelineCenturyFor('323 BC')?.label === '4th century BC', '323 BC must be grouped under the 4th century BC.');
assert(timelineCenturyFor('100 BC')?.label === '1st century BC', '100 BC must be grouped under the 1st century BC.');
assert(timelineCenturyFor('101 BC')?.label === '2nd century BC', '101 BC must be grouped under the 2nd century BC.');
assert(timelineCenturyFor('3rd–2nd centuries BC')?.label === '3rd–2nd centuries BC', 'Multi-century BC ranges must remain grouped across their full span.');
assert(timelineCenturyFor('Medieval period') === null, 'Broad period labels must remain at era level.');
assert(timelineCenturyFor('66 million years ago') === null, 'Deep-time dates must not be forced into calendar centuries.');

const unknownSort = timelineSortValue('Medieval period');
const knownSort = timelineSortValue('1200');
assert(compareTimelineSortValues(unknownSort, knownSort, 1, 2, 1) > 0, 'Unknown dates must follow known dates in ascending order.');
assert(compareTimelineSortValues(unknownSort, knownSort, -1, 2, 1) > 0, 'Unknown dates must follow known dates in descending order.');
assert(compareTimelineSortValues(1200, 1200, 1, 1, 2) < 0, 'Equal dates must preserve source order.');

for (const sector of SECTORS) {
  const sectorRoot = join(CONTENT_ROOT, sector);
  for (const articlePath of walkMarkdown(sectorRoot)) {
    let article;
    try {
      article = parseMarkdownFile(articlePath).frontmatter;
    } catch (error) {
      addError(articlePath, error.message);
      continue;
    }
    articleCount++;

    const timelineEvents = Array.isArray(article.timeline) ? article.timeline : [];
    if (!timelineEvents.length) continue;

    const entityHeadingIds = new Set();
    const articleId = String(article.id ?? basename(articlePath, extname(articlePath)));
    const entityIds = Array.isArray(article.contentEntities) ? article.contentEntities : [];

    for (const entityIdValue of entityIds) {
      const entityId = String(entityIdValue);
      const entityPath = join(ENTITIES_ROOT, articleId, `${entityId}.md`);
      if (!existsSync(entityPath)) {
        addError(articlePath, `contentEntities references missing file: ${relative(ROOT, entityPath)}`);
        continue;
      }
      try {
        const entity = parseMarkdownFile(entityPath);
        const ids = collectRenderedHeadingIds(entity.body);
        for (const id of ids) entityHeadingIds.add(id);
        // Every Content Entity is also rendered inside this stable section wrapper.
        entityHeadingIds.add(`narrative-section-${entityId}`);
      } catch (error) {
        addError(entityPath, error.message);
      }
    }

    for (const [index, event] of timelineEvents.entries()) {
      eventCount++;
      if (!event || typeof event !== 'object' || Array.isArray(event)) {
        addError(articlePath, `timeline[${index}] is not an object.`);
        continue;
      }

      if (typeof event.date !== 'string' || !event.date.trim()) {
        addError(articlePath, `timeline[${index}] is missing a meaningful date label.`);
      } else if (!timelineEraFor(event.date)) {
        addError(articlePath, `Timeline event "${event.id ?? index}" has an unclassified date label "${event.date}". Assign it to a meaningful historical period instead of creating an Other dates bucket.`);
      }

      const eventId = typeof event.id === 'string' ? event.id.trim() : '';
      if (!eventId) {
        addError(articlePath, `timeline[${index}] is missing a stable string ID.`);
      } else if (seenEventIds.has(eventId)) {
        addError(articlePath, `Duplicate Timeline event ID "${eventId}" (also in ${relative(ROOT, seenEventIds.get(eventId))}).`);
      } else {
        seenEventIds.set(eventId, articlePath);
      }

      if (event.headingId === undefined || event.headingId === null || event.headingId === '') {
        addError(articlePath, `Timeline event "${eventId || index}" is missing a headingId. Every event must link to its exact narrative section.`);
        continue;
      }
      if (typeof event.headingId !== 'string') {
        addError(articlePath, `Timeline event "${eventId || index}" has a non-string headingId.`);
        continue;
      }
      anchoredEventCount++;
      if (!entityHeadingIds.has(event.headingId)) {
        addError(articlePath, `Timeline event "${eventId || index}" points to missing headingId "${event.headingId}". Check the Markdown heading in this article's Content Entities.`);
      }
    }
  }
}

// This statement became stale when Timeline's runtime source was clarified as
// article frontmatter. Keep it out of the UI unless the data architecture changes.
if (existsSync(TIMELINE_PAGE)) {
  const pageSource = readFileSync(TIMELINE_PAGE, 'utf8');
  if (/Every event below comes from the existing HAD IT GONE Content Graph\./i.test(pageSource)) {
    addError(TIMELINE_PAGE, 'Timeline copy makes a stale Content Graph source-of-truth claim. Describe the user-facing content without naming an implementation source.');
  }
}

console.log('');
console.log('HAD IT GONE — Timeline QA');
console.log('─────────────────────────');
console.log(`Articles checked:          ${articleCount}`);
console.log(`Timeline events checked:   ${eventCount}`);
console.log(`Heading links checked:     ${anchoredEventCount}`);
console.log(`Errors:                    ${errors.length}`);
console.log('');

if (errors.length) {
  console.log('ERRORS');
  console.log('──────');
  for (const error of errors) console.log(`  ✗ ${error}`);
  console.log('');
  console.log('Timeline QA failed.');
  process.exit(1);
}

console.log('✓ Timeline data and article heading links are valid.');
process.exit(0);
