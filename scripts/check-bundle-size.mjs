/**
 * Checks the gzip size of the initial JavaScript of the production build (requirement 31.4).
 *
 * Initial JavaScript is every JavaScript file that dist/index.html loads through a
 * `<script src>` or a `<link rel="modulepreload" | rel="preload" as="script">` reference.
 * Chunks that are only loaded on demand (dynamic import) are not referenced by the HTML and
 * are not counted.
 *
 * Budget: 350 KB gzip with 1 KB = 1000 bytes, i.e. 350,000 bytes (Assumptions A-18, A-40; the
 * stricter of the two readings 1000 and 1024).
 *
 * Gzip level: the check uses zlib's default level (6). It is the stricter choice, because level 9
 * never produces a larger result in practice, and it matches the size Vite reports. Level 9 is
 * printed for information only and never decides the result.
 *
 * Environment: PLUGWISE_DIST_DIR points the script at another directory (used by the script
 * tests). The budget cannot be overridden.
 *
 * Exit code 0 when the total is within the budget; 1 otherwise, including a missing dist/, a
 * missing index.html, no script reference, or an unreadable or non-local reference.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 350 * 1000;
const CHECK_GZIP_LEVEL = 6;
const INFO_GZIP_LEVEL = 9;
const DEFAULT_DIST_DIR = 'dist';

const overrideDir = process.env.PLUGWISE_DIST_DIR;
const distDir = path.resolve(overrideDir ? overrideDir : DEFAULT_DIST_DIR);

function fail(message) {
  console.error(`FAIL bundle size: ${message}`);
  process.exit(1);
}

/** Parses the attributes of a start tag into a lower-cased name to value map. */
function parseAttributes(source) {
  const attributes = new Map();
  const attributePattern = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const match of source.matchAll(attributePattern)) {
    attributes.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

/** Returns the references of the HTML document that load JavaScript at start-up. */
function findInitialScriptReferences(html) {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const references = [];
  for (const tag of withoutComments.matchAll(/<(script|link)\b([^>]*)>/gi)) {
    const attributes = parseAttributes(tag[2]);
    if (tag[1].toLowerCase() === 'script') {
      const source = attributes.get('src');
      if (source) references.push(source);
      continue;
    }
    const relation = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
    const isScriptPreload =
      relation.includes('modulepreload') ||
      (relation.includes('preload') && (attributes.get('as') ?? '').toLowerCase() === 'script');
    const href = attributes.get('href');
    if (isScriptPreload && href) references.push(href);
  }
  return references;
}

/** Resolves a reference to a file inside dist/; fails for remote or escaping references. */
function resolveReference(reference) {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(reference)) {
    fail(`"${reference}" is not a local file, so its size cannot be verified`);
  }
  const cleaned = decodeURIComponent(reference.split(/[?#]/)[0]);
  const relativePath = cleaned.startsWith('/') ? cleaned.slice(1) : cleaned;
  const resolved = path.resolve(distDir, relativePath);
  const relation = path.relative(distDir, resolved);
  if (relation === '' || relation.startsWith('..') || path.isAbsolute(relation)) {
    fail(`"${reference}" points outside ${distDir}`);
  }
  return resolved;
}

function formatBytes(value) {
  return value.toLocaleString('en-US');
}

if (overrideDir) console.log(`PLUGWISE_DIST_DIR override: ${distDir}`);
if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
  fail(`${distDir} does not exist; run "npm run build" first`);
}
const indexPath = path.join(distDir, 'index.html');
if (!existsSync(indexPath) || !statSync(indexPath).isFile()) {
  fail(`${indexPath} does not exist; run "npm run build" first`);
}

const references = findInitialScriptReferences(readFileSync(indexPath, 'utf8'));
if (references.length === 0) {
  fail('index.html references no JavaScript file, so there is nothing to measure');
}

const files = [...new Set(references.map(resolveReference))].map((filePath) => {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    fail(`${filePath} is referenced by index.html but does not exist`);
  }
  const content = readFileSync(filePath);
  return {
    name: path.relative(distDir, filePath).split(path.sep).join('/'),
    raw: content.length,
    gzip: gzipSync(content, { level: CHECK_GZIP_LEVEL }).length,
    gzipBest: gzipSync(content, { level: INFO_GZIP_LEVEL }).length,
  };
});

const totalRaw = files.reduce((sum, file) => sum + file.raw, 0);
const totalGzip = files.reduce((sum, file) => sum + file.gzip, 0);
const totalGzipBest = files.reduce((sum, file) => sum + file.gzipBest, 0);

console.log('Initial JavaScript (referenced by index.html)');
console.log(
  ['file', 'raw bytes', `gzip-${CHECK_GZIP_LEVEL}`, `gzip-${INFO_GZIP_LEVEL}`].join('\t')
);
for (const file of files) {
  console.log([file.name, file.raw, file.gzip, file.gzipBest].map(String).join('\t'));
}
console.log(['TOTAL', totalRaw, totalGzip, totalGzipBest].map(String).join('\t'));
console.log(
  `Checked value: ${formatBytes(totalGzip)} bytes (gzip level ${CHECK_GZIP_LEVEL}); ` +
    `budget: ${formatBytes(BUDGET_BYTES)} bytes (350 KB, 1 KB = 1000 bytes)`
);

if (totalGzip > BUDGET_BYTES) {
  fail(
    `initial JavaScript is ${formatBytes(totalGzip)} bytes gzip, ` +
      `${formatBytes(totalGzip - BUDGET_BYTES)} bytes over the ${formatBytes(BUDGET_BYTES)} byte budget`
  );
}
console.log(`PASS bundle size: ${formatBytes(BUDGET_BYTES - totalGzip)} bytes below the budget`);
