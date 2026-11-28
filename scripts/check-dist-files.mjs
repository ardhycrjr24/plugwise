/**
 * Checks that dist/ holds only static asset files (requirement 36.1): an index.html at the root
 * plus HTML, JavaScript, CSS, font, image and JSON files, and no server entry point or
 * serverless function file.
 *
 * Decisions:
 * - Source maps (.map) are not in the listed categories and are rejected. The build emits none.
 * - Host configuration files without an allowed extension (_headers, _redirects) are rejected.
 *   PlugWise needs no rewrite rules (hash routing, D-8).
 * - Names that are server or function entry points are rejected even when their extension is
 *   allowed: _worker.js, _worker.mjs, _routes.json, _middleware.js, server.js, and any
 *   `functions` directory.
 * - Symbolic links and other non-regular entries are rejected.
 *
 * Environment: PLUGWISE_DIST_DIR points the script at another directory (used by the script
 * tests).
 *
 * Exit code 0 when dist/ is clean; 1 otherwise, including a missing dist/ or index.html.
 */
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_DIST_DIR = 'dist';

const ALLOWED_CATEGORIES = {
  html: ['.html'],
  javascript: ['.js'],
  css: ['.css'],
  fonts: ['.woff', '.woff2', '.ttf', '.otf', '.eot'],
  images: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico'],
  json: ['.json'],
};
const FORBIDDEN_FILE_NAMES = new Set([
  '_worker.js',
  '_worker.mjs',
  '_routes.json',
  '_middleware.js',
  'server.js',
]);
const FORBIDDEN_DIRECTORY_NAMES = new Set(['functions', '_worker.js']);

const overrideDir = process.env.PLUGWISE_DIST_DIR;
const distDir = path.resolve(overrideDir ? overrideDir : DEFAULT_DIST_DIR);

function fail(message) {
  console.error(`FAIL dist files: ${message}`);
  process.exit(1);
}

const categoryByExtension = new Map(
  Object.entries(ALLOWED_CATEGORIES).flatMap(([category, extensions]) =>
    extensions.map((extension) => [extension, category])
  )
);

/** Walks a directory and returns every entry as { relativePath, kind, size }. */
function walk(directory) {
  const entries = [];
  for (const name of readdirSync(directory).sort()) {
    const fullPath = path.join(directory, name);
    const relativePath = path.relative(distDir, fullPath).split(path.sep).join('/');
    const stats = lstatSync(fullPath);
    if (stats.isSymbolicLink()) {
      entries.push({ relativePath, name, kind: 'symlink', size: 0 });
    } else if (stats.isDirectory()) {
      entries.push({ relativePath, name, kind: 'directory', size: 0 });
      entries.push(...walk(fullPath));
    } else if (stats.isFile()) {
      entries.push({ relativePath, name, kind: 'file', size: stats.size });
    } else {
      entries.push({ relativePath, name, kind: 'other', size: 0 });
    }
  }
  return entries;
}

if (overrideDir) console.log(`PLUGWISE_DIST_DIR override: ${distDir}`);
if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
  fail(`${distDir} does not exist; run "npm run build" first`);
}

const entries = walk(distDir);
const violations = [];
const inventory = new Map();

if (!entries.some((entry) => entry.kind === 'file' && entry.relativePath === 'index.html')) {
  violations.push('index.html is missing at the root of dist/');
}

for (const entry of entries) {
  if (entry.kind === 'symlink' || entry.kind === 'other') {
    violations.push(`${entry.relativePath}: not a regular file or directory (${entry.kind})`);
  } else if (entry.kind === 'directory') {
    if (FORBIDDEN_DIRECTORY_NAMES.has(entry.name)) {
      violations.push(`${entry.relativePath}/: server or function directory`);
    }
  } else if (FORBIDDEN_FILE_NAMES.has(entry.name)) {
    violations.push(`${entry.relativePath}: server entry point or function file`);
  } else {
    const category = categoryByExtension.get(path.extname(entry.name).toLowerCase());
    if (category === undefined) {
      violations.push(`${entry.relativePath}: file type is not allowed in dist/`);
    } else {
      const current = inventory.get(category) ?? { count: 0, bytes: 0 };
      inventory.set(category, { count: current.count + 1, bytes: current.bytes + entry.size });
    }
  }
}

console.log('dist/ inventory (allowed files)');
console.log(['category', 'files', 'bytes'].join('\t'));
for (const category of Object.keys(ALLOWED_CATEGORIES)) {
  const { count, bytes } = inventory.get(category) ?? { count: 0, bytes: 0 };
  console.log([category, count, bytes].map(String).join('\t'));
}

if (violations.length > 0) {
  for (const violation of violations) console.error(`  - ${violation}`);
  fail(`${violations.length} violation(s) in ${distDir}`);
}
console.log('PASS dist files: only static HTML, JavaScript, CSS, font, image and JSON files');
