/**
 * Verifies that the production build works as plain static files (requirements 36.1-36.3, 36.6,
 * 36.7, 36.8 and 32.1; Task 35.3). Run it with `npm run check:static`.
 *
 * Steps (each prints PASS or FAIL; the exit code is 0 only when every step passes):
 *  1. `npm ci`.
 *     WARNING: `npm ci` deletes and reinstalls `node_modules/`. Set PLUGWISE_STATIC_SKIP_INSTALL=1
 *     to skip it for quick local iteration; the step is then reported as SKIPPED and the run is
 *     labelled partial. The default path always runs it.
 *  2. No `.env*` file in the project root (nothing is deleted: the script fails instead), then
 *     `npm run build` with every `VITE_*` and `NODE_ENV` variable removed from its environment
 *     (36.8, 36.1).
 *  3. `scripts/check-dist-files.mjs`: `index.html` at the root of `dist/` and only static files.
 *  4. A plain Node `http` server on an ephemeral 127.0.0.1 port serves only `dist/`. It has no
 *     rewrite or fallback: an unknown path answers 404, directories are not listed, and `..`
 *     paths are rejected. The step proves this with direct requests (36.3).
 *  5. Real Chromium (the `chromium` API of @playwright/test) loads each hash route directly and
 *     after a reload: `#/dashboard`, `#/appliances`, `#/simulator`, `#/scenarios`, `#/settings`,
 *     no hash, `#`, `#/` (each redirects to `#/dashboard` and keeps `history.length`, 27.8) and
 *     `#/unknown` (page not found, 27.4). Each page is recognised by its level-1 heading, its
 *     document title and its URL hash (36.3, 27.3).
 *  6. Every request of step 5 is recorded. Each must be a GET to the hosting origin (32.1, 36.2).
 *     A request to another origin is blocked and counted as a failure. `data:`, `blob:` and
 *     `about:` requests do not reach a network; they are allowed and reported. The server log
 *     must show only 200 answers, except a 404 for `/vite.svg` (`index.html` no longer links it and the build
 *     does not ship it; the tolerance is kept for an old cached icon request, and is reported). An uncaught page
 *     error also fails this step.
 *  7. Every static class token under `src/` is a selector of the built CSS (36.6). Tokens come
 *     from `className="..."`, `className={...}`, `cn(...)` and the constants those reference
 *     (see collectClassTokens in static-serve-lib.mjs). Template parts that touch an
 *     interpolation are dynamic and not checked; they are reported. The allowlist below is empty
 *     on purpose: add a token only with a written reason, and only for a marker class that has
 *     no CSS by design.
 *  8. A type error or a build error makes `npm run build` exit non-zero (36.7). The script
 *     copies the config and `src/` to a temporary directory outside the repository, links
 *     `node_modules/`, plants a type error (and, in a second copy, a throwing Vite plugin), runs
 *     `npm run build` there and expects a non-zero exit. For the type error it also expects that
 *     `dist/` was never written, which shows that `tsc && vite build` stops at `tsc`. The
 *     temporary directories are removed in `finally` and on SIGINT/SIGTERM; no tracked or
 *     untracked file of the repository is changed. The step also checks that the `build` script
 *     in package.json chains `tsc` before `vite build` with `&&`.
 *  9. `git status` before and after the run is identical (reported as SKIPPED without git).
 *
 * Limits: step 9 compares status lines, so it cannot see a further edit to a file that was
 * already modified before the run. Step 5 needs a Chromium that Playwright can launch
 * (`npx playwright install chromium`).
 *
 * Exit code 0 when every step passes; 1 otherwise.
 */
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildScriptChainsTscBeforeVite,
  classifyRequest,
  classifyServedResponse,
  collectClassTokens,
  createStaticServer,
  extractCssClassNames,
  findUnmatchedTokens,
} from './static-serve-lib.mjs';

/**
 * Marker classes that have no CSS by design, each with the reason. Empty: every class in `src/`
 * has a generated selector.
 * @type {ReadonlyMap<string, string>}
 */
export const CLASS_ALLOWLIST = new Map();

/** The routes of step 5. `heading` and `title` come from src/app/router/routes.ts and the pages. */
export const ROUTE_CASES = [
  {
    load: '/#/dashboard',
    hash: '#/dashboard',
    heading: 'Dashboard',
    title: 'Dashboard — PlugWise',
  },
  {
    load: '/#/appliances',
    hash: '#/appliances',
    heading: 'Appliances',
    title: 'Appliances — PlugWise',
  },
  {
    load: '/#/simulator',
    hash: '#/simulator',
    heading: 'Simulator',
    title: 'Simulator — PlugWise',
  },
  {
    load: '/#/scenarios',
    hash: '#/scenarios',
    heading: 'Scenarios',
    title: 'Scenarios — PlugWise',
  },
  { load: '/#/settings', hash: '#/settings', heading: 'Settings', title: 'Settings — PlugWise' },
  { load: '/', hash: '#/dashboard', heading: 'Dashboard', title: 'Dashboard — PlugWise' },
  { load: '/#', hash: '#/dashboard', heading: 'Dashboard', title: 'Dashboard — PlugWise' },
  { load: '/#/', hash: '#/dashboard', heading: 'Dashboard', title: 'Dashboard — PlugWise' },
  {
    load: '/#/unknown',
    hash: '#/unknown',
    heading: 'Page not found',
    title: 'Page not found — PlugWise',
  },
];

const PAGE_TIMEOUT_MS = 10_000;
const TAIL_LINES = 40;

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(projectRoot, 'dist');

// ---------------------------------------------------------------------------------------------
// Process and cleanup helpers
// ---------------------------------------------------------------------------------------------

const children = new Set();
const temporaryDirectories = [];

function cleanupTemporaryDirectories() {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
}

function installSignalHandlers() {
  const onSignal = (signal) => {
    for (const child of children) child.kill('SIGTERM');
    cleanupTemporaryDirectories();
    console.error(`Interrupted by ${signal}; temporary files removed.`);
    process.exit(130);
  };
  process.on('SIGINT', () => onSignal('SIGINT'));
  process.on('SIGTERM', () => onSignal('SIGTERM'));
  process.on('exit', cleanupTemporaryDirectories);
}

/** Runs a command and resolves with its exit status and combined output; never rejects. */
function runCommand(command, args, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => {
      children.delete(child);
      resolve({ status: null, output: `${output}\n${error.message}` });
    });
    child.on('close', (status) => {
      children.delete(child);
      resolve({ status, output });
    });
  });
}

function tail(output) {
  return output.trimEnd().split('\n').slice(-TAIL_LINES).join('\n');
}

/** The environment of a build: no project-defined variables (36.8). */
function cleanBuildEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('VITE_')) delete env[key];
  }
  delete env.NODE_ENV;
  return env;
}

function listFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

// ---------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------

async function stepInstall() {
  if (process.env.PLUGWISE_STATIC_SKIP_INSTALL === '1') {
    return {
      status: 'skip',
      detail: 'npm ci skipped (PLUGWISE_STATIC_SKIP_INSTALL=1); this is a partial run',
    };
  }
  const env = { ...process.env };
  delete env.NODE_ENV; // NODE_ENV=production would make `npm ci` skip devDependencies.
  const result = await runCommand('npm', ['ci'], { cwd: projectRoot, env });
  if (result.status !== 0) {
    return { status: 'fail', detail: `npm ci exited ${result.status}\n${tail(result.output)}` };
  }
  return { status: 'pass', detail: 'npm ci exited 0 (node_modules was reinstalled)' };
}

async function stepBuild() {
  const envFiles = readdirSync(projectRoot).filter(
    (name) => name === '.env' || name.startsWith('.env.')
  );
  if (envFiles.length > 0) {
    return {
      status: 'fail',
      detail: `${envFiles.join(', ')} present in the project root; remove it and run again (nothing was deleted)`,
    };
  }
  const env = cleanBuildEnvironment();
  const result = await runCommand('npm', ['run', 'build'], { cwd: projectRoot, env });
  if (result.status !== 0) {
    return {
      status: 'fail',
      detail: `npm run build exited ${result.status}\n${tail(result.output)}`,
    };
  }
  return {
    status: 'pass',
    detail: 'no .env* file, no VITE_* or NODE_ENV variable, npm run build exited 0',
  };
}

async function stepDistFiles() {
  const result = await runCommand(
    process.execPath,
    [path.join('scripts', 'check-dist-files.mjs')],
    {
      cwd: projectRoot,
      env: { ...process.env, PLUGWISE_DIST_DIR: distDir },
    }
  );
  if (result.status !== 0 || !existsSync(path.join(distDir, 'index.html'))) {
    return {
      status: 'fail',
      detail: `check-dist-files exited ${result.status}\n${tail(result.output)}`,
    };
  }
  return { status: 'pass', detail: 'index.html at the root of dist/; only static file types' };
}

/** Sends a request with a raw target so that `..` is not normalised by a URL parser. */
function rawRequest(port, rawPath) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { host: '127.0.0.1', port, path: rawPath, method: 'GET' },
      (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode ?? 0));
      }
    );
    request.on('error', reject);
    request.end();
  });
}

async function probeServer(port) {
  const origin = `http://127.0.0.1:${port}`;
  const expectations = [
    ['/', 200],
    ['/index.html', 200],
    ['/dashboard', 404],
    ['/appliances', 404],
    ['/assets/', 404],
    ['/assets', 404],
    ['/no-such-file.html', 404],
    ['/%2e%2e/package.json', 404],
    ['/../package.json', 404],
    ['/assets/../../package.json', 404],
  ];
  const problems = [];
  for (const [rawPath, expected] of expectations) {
    const status = await rawRequest(port, rawPath);
    if (status !== expected) problems.push(`${rawPath} answered ${status}, expected ${expected}`);
  }
  const index = await (await fetch(`${origin}/`)).text();
  if (!index.includes('id="root"')) problems.push('/ did not return index.html');
  return { problems, probed: expectations.length + 1 };
}

async function startServer() {
  const log = [];
  const server = createStaticServer(distDir, log);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return { server, log, port, origin: `http://127.0.0.1:${port}` };
}

async function expectPage(page, expected) {
  await page
    .getByRole('heading', { level: 1, name: expected.heading, exact: true })
    .waitFor({ timeout: PAGE_TIMEOUT_MS });
  await page.waitForFunction((title) => document.title === title, expected.title, {
    timeout: PAGE_TIMEOUT_MS,
  });
  const hash = new URL(page.url()).hash;
  if (hash !== expected.hash) throw new Error(`hash is "${hash}", expected "${expected.hash}"`);
}

/** Steps 4 to 6: serve dist/, drive Chromium through every route, classify every request. */
async function stepServeAndBrowse() {
  const result = {
    serve: { status: 'fail', detail: '' },
    routes: { status: 'fail', detail: '' },
    requests: { status: 'fail', detail: '' },
  };
  let served;
  let browser;
  try {
    served = await startServer();
    const probe = await probeServer(served.port);
    result.serve =
      probe.problems.length === 0
        ? {
            status: 'pass',
            detail: `${served.origin} serves dist/ only; ${probe.probed} probes: unknown paths and ".." paths answer 404, no fallback`,
          }
        : { status: 'fail', detail: probe.problems.join('\n') };
    served.log.length = 0; // The probes are not application traffic.
    if (result.serve.status !== 'pass') return result;

    let chromium;
    try {
      ({ chromium } = await import('@playwright/test'));
      browser = await chromium.launch();
    } catch (error) {
      result.routes.detail = `Chromium could not start (run "npx playwright install chromium"): ${error.message}`;
      return result;
    }
    const context = await browser.newContext();
    const recorded = [];
    const blocked = [];
    const pageErrors = [];
    const failures = [];
    context.on('request', (request) =>
      recorded.push({ url: request.url(), method: request.method(), type: request.resourceType() })
    );
    context.on('weberror', (webError) => pageErrors.push(String(webError.error())));
    await context.route(
      (url) =>
        (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== served.origin,
      (route) => {
        blocked.push(route.request().url());
        return route.abort();
      }
    );

    const lines = [];
    let baselineHistoryLength = null;
    for (const routeCase of ROUTE_CASES) {
      const page = await context.newPage();
      page.on('websocket', (socket) => failures.push(`WebSocket opened: ${socket.url()}`));
      try {
        await page.goto(`${served.origin}${routeCase.load}`);
        await expectPage(page, routeCase);
        const historyLength = await page.evaluate(() => history.length);
        if (routeCase.load === '/#/dashboard') baselineHistoryLength = historyLength;
        else if (routeCase.hash === '#/dashboard' && historyLength !== baselineHistoryLength) {
          failures.push(
            `${routeCase.load}: history.length ${historyLength} differs from the direct #/dashboard load (${baselineHistoryLength})`
          );
        }
        await page.reload();
        await expectPage(page, routeCase);
        lines.push(
          `  ok  ${routeCase.load.padEnd(14)} -> ${routeCase.hash.padEnd(14)} "${routeCase.heading}" (direct + reload)`
        );
      } catch (error) {
        failures.push(`${routeCase.load}: ${error.message.split('\n')[0]}`);
        lines.push(`  BAD ${routeCase.load}`);
      } finally {
        await page.close();
      }
    }
    result.routes =
      failures.length === 0
        ? {
            status: 'pass',
            detail: `${ROUTE_CASES.length} routes, each loaded directly and after reload\n${lines.join('\n')}`,
          }
        : { status: 'fail', detail: `${failures.join('\n')}\n${lines.join('\n')}` };

    // Step 6: the traffic of step 5.
    const violations = [...pageErrors.map((error) => `page error: ${error}`)];
    const originCounts = new Map();
    let inlineCount = 0;
    for (const entry of recorded) {
      const classified = classifyRequest(entry, served.origin);
      violations.push(...classified.violations);
      if (classified.kind === 'inline') inlineCount += 1;
      else
        originCounts.set(
          new URL(entry.url).origin,
          (originCounts.get(new URL(entry.url).origin) ?? 0) + 1
        );
    }
    for (const url of blocked) violations.push(`blocked request to another origin: ${url}`);
    let toleratedCount = 0;
    for (const entry of served.log) {
      const verdict = classifyServedResponse(entry);
      violations.push(...verdict.violations);
      if (verdict.tolerated) toleratedCount += 1;
    }
    const jsAndCss = served.log.filter((entry) =>
      /^\/assets\/.+\.(?:js|css)$/.test(entry.pathname)
    );
    if (recorded.length === 0 || jsAndCss.length === 0) {
      violations.push('no application traffic was recorded; the check would be vacuous');
    }
    const origins = [...originCounts.entries()]
      .map(([origin, count]) => `${origin} x${count}`)
      .join(', ');
    const summary =
      `${recorded.length} browser requests (${origins}${inlineCount ? `; ${inlineCount} data:/blob:/about: not networked` : ''}); ` +
      `${served.log.length} served, ${toleratedCount} tolerated 404 for /vite.svg; ${blocked.length} blocked cross-origin`;
    result.requests =
      violations.length === 0
        ? { status: 'pass', detail: `every request is a GET to the hosting origin: ${summary}` }
        : { status: 'fail', detail: `${violations.join('\n')}\n${summary}` };
    return result;
  } catch (error) {
    const message = `unexpected error: ${error instanceof Error ? error.message : String(error)}`;
    for (const key of ['serve', 'routes', 'requests']) {
      if (result[key].status !== 'pass') result[key].detail ||= message;
    }
    return result;
  } finally {
    if (browser) await browser.close();
    if (served) await new Promise((resolve) => served.server.close(resolve));
  }
}

function stepClassNames() {
  const sourceFiles = listFiles(path.join(projectRoot, 'src'))
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({
      path: path.relative(projectRoot, file).split(path.sep).join('/'),
      text: readFileSync(file, 'utf8'),
    }));
  const cssFiles = listFiles(distDir).filter((file) => file.endsWith('.css'));
  if (cssFiles.length === 0) return { status: 'fail', detail: 'no CSS file in dist/' };
  const selectors = extractCssClassNames(
    cssFiles.map((file) => readFileSync(file, 'utf8')).join('\n')
  );
  const { tokens, partialTokens, literalCount } = collectClassTokens(sourceFiles);
  const unmatched = findUnmatchedTokens(tokens.keys(), selectors, new Set(CLASS_ALLOWLIST.keys()));
  const summary =
    `${tokens.size} static class tokens from ${literalCount} literals in ${sourceFiles.length} files, ` +
    `${selectors.size} selectors in ${cssFiles.length} CSS file(s), ${CLASS_ALLOWLIST.size} allowlisted, ` +
    `${partialTokens.length} dynamic fragments skipped`;
  if (tokens.size === 0) return { status: 'fail', detail: `no class tokens found; ${summary}` };
  if (unmatched.length > 0) {
    const list = unmatched.map((token) => `  ${token}  (${(tokens.get(token) ?? []).join(', ')})`);
    return {
      status: 'fail',
      detail: `${unmatched.length} token(s) with no selector:\n${list.join('\n')}\n${summary}`,
    };
  }
  return { status: 'pass', detail: `every token matches a selector in the built CSS: ${summary}` };
}

/** Copies what `npm run build` needs into a temporary directory and links node_modules. */
function createBuildCopy() {
  const directory = mkdtempSync(path.join(tmpdir(), 'plugwise-static-build-'));
  temporaryDirectories.push(directory);
  for (const name of [
    'package.json',
    'tsconfig.json',
    'tsconfig.node.json',
    'vite.config.ts',
    'postcss.config.js',
    'index.html',
  ]) {
    if (existsSync(path.join(projectRoot, name)))
      cpSync(path.join(projectRoot, name), path.join(directory, name));
  }
  for (const name of ['src', 'public']) {
    if (existsSync(path.join(projectRoot, name))) {
      cpSync(path.join(projectRoot, name), path.join(directory, name), { recursive: true });
    }
  }
  symlinkSync(path.join(projectRoot, 'node_modules'), path.join(directory, 'node_modules'), 'dir');
  return directory;
}

async function stepBuildFailures() {
  const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  if (!buildScriptChainsTscBeforeVite(manifest.scripts?.build)) {
    return {
      status: 'fail',
      detail: `the build script "${manifest.scripts?.build}" does not run tsc before vite build with &&`,
    };
  }
  const env = cleanBuildEnvironment();
  const problems = [];

  const typeCopy = createBuildCopy();
  writeFileSync(
    path.join(typeCopy, 'src', 'static-check-type-error.ts'),
    "export const broken: number = 'text';\n"
  );
  const typeResult = await runCommand('npm', ['run', 'build'], { cwd: typeCopy, env });
  if (typeResult.status === 0 || typeResult.status === null)
    problems.push('a type error did not fail npm run build');
  if (!/error TS2322/.test(typeResult.output))
    problems.push(`the type error was not reported by tsc:\n${tail(typeResult.output)}`);
  if (existsSync(path.join(typeCopy, 'dist'))) problems.push('vite build ran although tsc failed');

  const buildCopy = createBuildCopy();
  writeFileSync(
    path.join(buildCopy, 'vite.config.ts'),
    [
      "import { defineConfig } from 'vite';",
      'export default defineConfig({',
      "  plugins: [{ name: 'planted-failure', buildStart() { throw new Error('planted build failure'); } }],",
      '});',
      '',
    ].join('\n')
  );
  const buildResult = await runCommand('npm', ['run', 'build'], { cwd: buildCopy, env });
  if (buildResult.status === 0 || buildResult.status === null)
    problems.push('a Vite build error did not fail npm run build');
  if (!/planted build failure/.test(buildResult.output))
    problems.push(`the Vite error was not reported:\n${tail(buildResult.output)}`);
  if (/error TS\d+/.test(buildResult.output))
    problems.push('the Vite-only probe also failed type checking, so it proves nothing');

  cleanupTemporaryDirectories();
  if (problems.length > 0) return { status: 'fail', detail: problems.join('\n') };
  return {
    status: 'pass',
    detail:
      `build script chains tsc && vite build; type error -> exit ${typeResult.status} (TS2322, dist/ not written); ` +
      `Vite build error -> exit ${buildResult.status}; temporary copies removed`,
  };
}

async function gitStatus() {
  const result = await runCommand('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: projectRoot,
    env: process.env,
  });
  return result.status === 0 ? result.output : null;
}

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------

const results = [];
function report(name, outcome) {
  results.push({ name, ...outcome });
  const label = { pass: 'PASS', fail: 'FAIL', skip: 'SKIPPED' }[outcome.status];
  const stream = outcome.status === 'fail' ? console.error : console.log;
  stream(`${label} ${name}: ${outcome.detail}`);
}

async function main() {
  installSignalHandlers();
  const gitBefore = await gitStatus();
  let hasDist = false;

  report('1/9 npm ci', await stepInstall());
  const build = await stepBuild();
  report('2/9 build without .env', build);
  hasDist = build.status === 'pass';
  const blocked = { status: 'fail', detail: 'not run: step 2 failed' };
  report('3/9 dist files', hasDist ? await stepDistFiles() : blocked);
  if (hasDist) {
    const browse = await stepServeAndBrowse();
    report('4/9 static server without rewrites', browse.serve);
    report('5/9 hash routes direct and after reload', browse.routes);
    report('6/9 same-origin GET requests only', browse.requests);
    report('7/9 class names match built CSS', stepClassNames());
  } else {
    for (const name of [
      '4/9 static server without rewrites',
      '5/9 hash routes direct and after reload',
      '6/9 same-origin GET requests only',
      '7/9 class names match built CSS',
    ]) {
      report(name, blocked);
    }
  }
  report('8/9 build errors exit non-zero', await stepBuildFailures());
  const gitAfter = await gitStatus();
  report(
    '9/9 repository untouched',
    gitBefore === null || gitAfter === null
      ? { status: 'skip', detail: 'git is not available' }
      : gitBefore === gitAfter
        ? { status: 'pass', detail: 'git status is identical before and after' }
        : {
            status: 'fail',
            detail: `git status changed:\n${gitBefore}\n--- after ---\n${gitAfter}`,
          }
  );

  const failed = results.filter((result) => result.status === 'fail');
  const skipped = results.filter((result) => result.status === 'skip');
  if (failed.length > 0) {
    console.error(`FAIL static serve: ${failed.length} of ${results.length} step(s) failed`);
    process.exit(1);
  }
  console.log(
    skipped.length > 0
      ? `PASS static serve (partial): ${skipped.length} step(s) skipped`
      : 'PASS static serve: all steps passed'
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`FAIL static serve: ${error instanceof Error ? error.stack : String(error)}`);
    process.exit(1);
  });
}
