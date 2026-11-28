/**
 * Checks the required test-file inventory of the Task 37 table (Task 35.4; requirements 37.2,
 * 37.9, 29.12, 37.13; design 13.3).
 *
 * Checks, each reported as PASS or FAIL:
 * 1. files: every inventory file exists and is non-empty; every test file holds a test( / it( call.
 * 2. vitest-node and vitest-dom: `vitest list --json --project <name>` collects every file listed
 *    for that project, with at least one test case, and no file is collected by the wrong project.
 * 3. playwright: `playwright test --list --reporter=json --project=chromium` lists every E2E file
 *    with at least one test case. Listing does not start the webServer (no build, no preview).
 * 4. property-tags: Properties 1-48 are each tagged exactly once under tests/unit, the tagged test
 *    uses numRuns of at least 100, and the tag sits in the file of the property traceability table.
 *
 * The inventory, the property-to-file map and every decision are documented in
 * scripts/test-inventory-lib.mjs. The script lists and reads tests; it never runs them.
 *
 * Environment: PLUGWISE_INVENTORY_ROOT points the script at another project root (used by the
 * script tests and by negative proofs against a temp copy). Runners are started in that root.
 *
 * Exit code 0 when every check passes; 1 otherwise (all problems are listed).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  INVENTORY,
  PROPERTY_COUNT,
  PROPERTY_TABLE_DEVIATIONS,
  checkInventoryFiles,
  checkPropertyTags,
  compareWithRunners,
  parsePlaywrightList,
  parseVitestList,
} from './test-inventory-lib.mjs';

const MAX_RUNNER_OUTPUT_BYTES = 256 * 1024 * 1024;
const RUNNER_TIMEOUT_MS = 300_000;
const UNIT_TEST_DIRECTORY = 'tests/unit';

const overrideRoot = process.env.PLUGWISE_INVENTORY_ROOT;
// Runners report real paths (macOS /tmp is a symlink), so the root is resolved the same way.
const rootDir = realpathSync(path.resolve(overrideRoot ? overrideRoot : '.'));
const startedAt = Date.now();
const failures = [];

function readFile(relativePath) {
  const absolute = path.join(rootDir, relativePath);
  try {
    return statSync(absolute).isFile() ? readFileSync(absolute, 'utf8') : null;
  } catch {
    return null;
  }
}

/** All .ts / .tsx files below a directory, as repo-relative POSIX paths. */
function listSourceFiles(relativeDirectory) {
  const absolute = path.join(rootDir, relativeDirectory);
  if (!existsSync(absolute)) return [];
  const files = [];
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const relative = `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) files.push(...listSourceFiles(relative));
    else if (/\.tsx?$/.test(entry.name)) files.push(relative);
  }
  return files.sort();
}

function runRunner(label, args) {
  const executable = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(executable, args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: MAX_RUNNER_OUTPUT_BYTES,
    timeout: RUNNER_TIMEOUT_MS,
    shell: process.platform === 'win32',
  });
  if (result.error || result.status !== 0) {
    const reason = result.error ? result.error.message : `exit code ${result.status}`;
    const detail = `${result.stderr ?? ''}`.trim().split('\n').slice(0, 5).join(' | ');
    throw new Error(`${label} failed (${reason})${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout;
}

function report(name, problems, summary) {
  if (problems.length === 0) {
    console.log(`PASS ${name}: ${summary}`);
    return;
  }
  console.error(`FAIL ${name}: ${problems.length} problem(s)`);
  for (const problem of problems) console.error(`  - ${problem}`);
  failures.push(...problems.map((problem) => `${name}: ${problem}`));
}

function guarded(name, action) {
  try {
    return action();
  } catch (error) {
    report(name, [error instanceof Error ? error.message : String(error)], '');
    return null;
  }
}

// 1. Files exist, are non-empty and hold test calls.
const fileProblems = checkInventoryFiles(INVENTORY, readFile);
const testFileCount = INVENTORY.filter((entry) => entry.kind !== 'file').length;
report(
  'files',
  fileProblems,
  `${INVENTORY.length} listed files exist and are non-empty; ${testFileCount} contain test calls`
);

// 2. Vitest collects the node and dom files.
const collected = { node: new Map(), dom: new Map(), playwright: new Map() };
let vitestListed = true;
for (const project of ['node', 'dom']) {
  const list = guarded(`vitest-${project}`, () =>
    parseVitestList(
      runRunner(`vitest list (${project})`, ['vitest', 'list', '--json', '--project', project]),
      rootDir
    )
  );
  if (list === null) {
    vitestListed = false;
    continue;
  }
  collected[project] = list;
}

// 3. Playwright lists the E2E files for Chromium.
const playwrightList = guarded('playwright', () =>
  parsePlaywrightList(
    runRunner('playwright list', [
      'playwright',
      'test',
      '--list',
      '--reporter=json',
      '--project=chromium',
    ]),
    rootDir
  )
);
if (playwrightList !== null) collected.playwright = playwrightList;

const countCases = (map) =>
  [...map.values()].reduce((sum, value) => sum + (value.tests ?? value), 0);
const inventoryOf = (kind) => INVENTORY.filter((entry) => entry.kind === kind);
if (vitestListed) {
  for (const project of ['node', 'dom']) {
    const listed = inventoryOf(project);
    const problems = compareWithRunners(listed, collected);
    report(
      `vitest-${project}`,
      problems,
      `${listed.length} listed files collected; the ${project} project collects ${collected[project].size} files, ${countCases(collected[project])} test cases`
    );
  }
}
if (playwrightList !== null) {
  const listed = inventoryOf('playwright');
  const problems = compareWithRunners(listed, collected);
  report(
    'playwright',
    problems,
    `${listed.length} listed files collected; chromium lists ${collected.playwright.size} files, ${countCases(collected.playwright)} test cases`
  );
}

// 4. Property tags, run counts and files.
const unitFiles = listSourceFiles(UNIT_TEST_DIRECTORY).map((file) => ({
  path: file,
  text: readFile(file) ?? '',
}));
const propertyResult = checkPropertyTags(unitFiles, readFile);
for (const deviation of PROPERTY_TABLE_DEVIATIONS) {
  console.log(
    `NOTE property-tags: Property ${deviation.property} is expected in ${deviation.actualFile}, not ${deviation.tableFile} of tasks.md (${deviation.reason}); correct the table`
  );
}
report(
  'property-tags',
  propertyResult.problems,
  `Properties 1-${PROPERTY_COUNT} each tagged exactly once, numRuns >= 100, in the traceability files (${propertyResult.found.size} found in ${unitFiles.length} unit files)`
);

const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
if (failures.length > 0) {
  console.error(`FAIL test inventory: ${failures.length} problem(s) in ${seconds}s`);
  process.exit(1);
}
console.log(
  `PASS test inventory: ${INVENTORY.length} files, ${collected.node.size} node + ${collected.dom.size} dom + ${collected.playwright.size} playwright collected, ${propertyResult.found.size} property tags, ${seconds}s`
);
