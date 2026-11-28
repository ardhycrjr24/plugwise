import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';

const BUDGET_BYTES = 350_000;
const GZIP_LEVEL = 6;
const BUNDLE_SCRIPT = path.resolve('scripts/check-bundle-size.mjs');
const DIST_SCRIPT = path.resolve('scripts/check-dist-files.mjs');
const SEED = 20240611;

const INDEX_HTML = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-abc.js">
<link rel="stylesheet" href="/assets/index-abc.css">
</head><body><div id="root"></div></body></html>`;

interface RunResult {
  status: number | null;
  output: string;
}

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Creates a fixture dist directory under the OS temp dir; never touches the real dist/. */
function createDist(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plugwise-dist-test-'));
  temporaryDirectories.push(root);
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function run(script: string, distDir: string): RunResult {
  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, PLUGWISE_DIST_DIR: distDir },
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** Deterministic pseudo-random bytes (mulberry32), practically incompressible. */
function randomBytes(length: number, seed: number): Buffer {
  const buffer = Buffer.alloc(length);
  let state = seed;
  for (let index = 0; index < length; index += 1) {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    buffer[index] = ((mixed ^ (mixed >>> 14)) >>> 0) & 0xff;
  }
  return buffer;
}

function gzipLength(content: Buffer): number {
  return gzipSync(content, { level: GZIP_LEVEL }).length;
}

/** Returns random bytes whose gzip size is exactly `target` bytes. */
function bytesWithGzipSize(target: number): Buffer {
  const pool = randomBytes(target + 1000, SEED);
  let length = target;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const size = gzipLength(pool.subarray(0, length));
    if (size === target) return pool.subarray(0, length);
    length += target - size;
  }
  throw new Error(`Could not build content with a gzip size of ${target} bytes`);
}

function bundleFixture(entryContent: Buffer, extra: Record<string, string | Buffer> = {}) {
  return createDist({
    'index.html': INDEX_HTML,
    'assets/index-abc.js': entryContent,
    'assets/vendor-abc.js': 'export const vendor = 1;\n',
    'assets/index-abc.css': 'body{margin:0}',
    ...extra,
  });
}

describe('check-bundle-size script', () => {
  it('passes for a small bundle and prints per-file sizes', () => {
    const result = run(BUNDLE_SCRIPT, bundleFixture(Buffer.from('console.log(1);\n')));
    expect(result.status).toBe(0);
    expect(result.output).toContain('assets/index-abc.js');
    expect(result.output).toContain('assets/vendor-abc.js');
    expect(result.output).toContain('PASS bundle size');
  });

  it('passes when the total gzip size equals the budget and fails one byte above', () => {
    const vendorGzip = gzipLength(Buffer.from('export const vendor = 1;\n'));
    const atBudget = bytesWithGzipSize(BUDGET_BYTES - vendorGzip);
    const overBudget = bytesWithGzipSize(BUDGET_BYTES - vendorGzip + 1);

    const passing = run(BUNDLE_SCRIPT, bundleFixture(atBudget));
    expect(passing.output).toContain(`${BUDGET_BYTES.toLocaleString('en-US')} bytes`);
    expect(passing.status).toBe(0);

    const failing = run(BUNDLE_SCRIPT, bundleFixture(overBudget));
    expect(failing.status).toBe(1);
    expect(failing.output).toContain('1 bytes over');
  });

  it('does not count a chunk that index.html does not reference', () => {
    const lazyChunk = randomBytes(BUDGET_BYTES * 2, SEED + 1);
    const result = run(
      BUNDLE_SCRIPT,
      bundleFixture(Buffer.from('console.log(1);\n'), { 'assets/lazy-charts.js': lazyChunk })
    );
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('lazy-charts');
  });

  it('fails when dist/ is missing', () => {
    const result = run(BUNDLE_SCRIPT, path.join(tmpdir(), 'plugwise-dist-test-does-not-exist'));
    expect(result.status).toBe(1);
    expect(result.output).toContain('does not exist');
  });

  it('fails when index.html is missing', () => {
    const result = run(BUNDLE_SCRIPT, createDist({ 'assets/index-abc.js': 'x' }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('index.html');
  });

  it('fails when index.html references no script', () => {
    const result = run(BUNDLE_SCRIPT, createDist({ 'index.html': '<html><body></body></html>' }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('references no JavaScript');
  });

  it('fails when a referenced script file is missing', () => {
    const result = run(BUNDLE_SCRIPT, createDist({ 'index.html': INDEX_HTML }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('does not exist');
  });

  it('fails for a script served from another origin', () => {
    const html = '<script type="module" src="https://cdn.example.com/app.js"></script>';
    const result = run(BUNDLE_SCRIPT, createDist({ 'index.html': html }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('not a local file');
  });
});

describe('check-dist-files script', () => {
  it('passes for an inventory of every allowed category, including nested directories', () => {
    const result = run(
      DIST_SCRIPT,
      createDist({
        'index.html': '<html></html>',
        'assets/index.js': 'x',
        'assets/deep/er/style.css': 'x',
        'assets/fonts/a.woff2': 'x',
        'assets/fonts/b.ttf': 'x',
        'assets/img/logo.PNG': 'x',
        'assets/img/icon.svg': 'x',
        'data/manifest.json': '{}',
      })
    );
    expect(result.status).toBe(0);
    expect(result.output).toContain('PASS dist files');
    expect(result.output).toMatch(/fonts\t2\t/);
  });

  it('fails when dist/ is missing', () => {
    const result = run(DIST_SCRIPT, path.join(tmpdir(), 'plugwise-dist-test-does-not-exist'));
    expect(result.status).toBe(1);
    expect(result.output).toContain('does not exist');
  });

  it('fails when index.html is missing at the root', () => {
    const result = run(DIST_SCRIPT, createDist({ 'assets/index.js': 'x' }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('index.html is missing');
  });

  it.each([
    ['functions/api.js', 'functions directory'],
    ['nested/functions/hello.js', 'nested functions directory'],
    ['_worker.js', 'worker entry point'],
    ['_routes.json', 'routes file'],
    ['server.js', 'server entry point'],
    ['api.php', 'PHP file'],
    ['entry.mjs', 'module server entry'],
    ['entry.cjs', 'CommonJS server entry'],
    ['.env', 'environment file'],
    ['assets/index.js.map', 'source map'],
    ['_redirects', 'host redirects file'],
    ['readme.txt', 'text file'],
  ])('fails for %s (%s)', (fileName) => {
    const result = run(DIST_SCRIPT, createDist({ 'index.html': '<html></html>', [fileName]: 'x' }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('FAIL dist files');
  });
});
