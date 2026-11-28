/**
 * Pure logic behind scripts/check-test-inventory.mjs (Task 35.4; requirements 37.2, 37.9, 29.12,
 * 37.13; design 13.3). Nothing here touches the file system, the network or a child process, so
 * the unit tests drive it with in-memory fixtures.
 *
 * Decisions:
 * - The inventory is the Task 37 table of tasks.md, expanded row by row (see INVENTORY). A cell
 *   that shares a directory prefix ("tests/integration/a.test.tsx, b.test.tsx") is expanded to full
 *   paths. The "Property-based tests 1-48" row names "the files listed in the property
 *   traceability table"; those files come from PROPERTY_FILE_MAP, which is added to the inventory
 *   automatically. Cells that name a command (npm run build, npm run test:run) are not files and
 *   are not listed. No glob or directory appears in the table, so no glob handling exists.
 * - PROPERTY_TABLE_DEVIATIONS lists where the tests differ from that table. It is empty: the
 *   table matches the tests. If an entry is ever added, it is printed as a NOTE line on every run,
 *   never hidden.
 * - The property traceability table lives in tasks.md ("Property traceability"), not in design
 *   13.7 (which is "Coverage Gates"). PROPERTY_FILE_MAP is copied from that table.
 * - Entry kinds: "node" and "dom" are Vitest files (must contain a test call and be collected by
 *   that exact project), "playwright" files must be listed by Playwright for Chromium, and "file"
 *   entries (scripts, README, docs) only have to exist and be non-empty.
 * - Test calls are found in source with comments, strings, template literals and regular
 *   expression literals blanked out, so `test(` inside a string or comment never counts. Accepted
 *   forms: test(, it(, test.each, it.each. Members such as `re.test(` are rejected.
 * - A property tag is only recognised inside a comment, never inside a string. The tagged test is
 *   the innermost test call that contains the tag, or the first test call after it. Every
 *   fc.assert / fc.asyncAssert in that test must pass `numRuns` of at least 100. A numRuns that
 *   cannot be resolved to a number (a literal, or a constant of the same file or of an imported
 *   file) fails; it never passes silently.
 */
import path from 'node:path';

export const MIN_PROPERTY_RUNS = 100;
export const PROPERTY_COUNT = 48;
const MAX_IMPORT_DEPTH = 4;

/** Property number -> file exactly as the "Property traceability" table of tasks.md states it. */
export const TRACEABILITY_TABLE_MAP = Object.freeze(
  Object.fromEntries(
    Object.entries({
      'tests/unit/domain/energy.test.ts': [1, 2, 3, 4],
      'tests/unit/domain/cost.test.ts': [5, 6, 7, 8],
      'tests/unit/domain/guards.test.ts': [9],
      'tests/unit/domain/formatter.test.ts': [41, 42],
      'tests/unit/domain/validation-properties.test.ts': [10, 11, 12],
      'tests/unit/domain/factories.test.ts': [13],
      'tests/unit/app/app-reducer.test.ts': [14, 15, 16, 17, 33],
      'tests/unit/domain/summary.test.ts': [18, 19, 20],
      'tests/unit/domain/chart-data.test.ts': [21],
      'tests/unit/app/simulator-model.test.ts': [22, 23],
      'tests/unit/domain/overrides.test.ts': [24, 25, 26],
      'tests/unit/domain/comparison.test.ts': [27, 28, 29, 30, 31],
      'tests/unit/domain/change-labels.test.ts': [32],
      'tests/unit/repositories/snapshot-repository.test.ts': [34],
      'tests/unit/services/persistence-controller.test.ts': [35],
      'tests/unit/services/bootstrap.test.ts': [36],
      'tests/unit/domain/data-set.test.ts': [37, 38, 39, 40],
      'tests/unit/domain/exact-decimal.test.ts': [43],
      'tests/unit/domain/determinism.test.ts': [44, 45],
      'tests/unit/app/parse-hash.test.ts': [46],
      'tests/unit/services/persistence-modes.test.ts': [47],
      'tests/unit/domain/decimal-input-property.test.ts': [48],
    }).flatMap(([file, numbers]) => numbers.map((number) => [String(number), file]))
  )
);

/**
 * Places where the tests differ from the traceability table. Empty: the table matches the tests.
 * The mechanism stays so that a future deviation is printed as a NOTE per entry on every run, not
 * hidden. Each property is still pinned to exactly one file.
 */
export const PROPERTY_TABLE_DEVIATIONS = Object.freeze([]);

/** The file each property must be in: the table, with the documented deviations applied. */
export function applyDeviations(
  tableMap = TRACEABILITY_TABLE_MAP,
  deviations = PROPERTY_TABLE_DEVIATIONS
) {
  const effective = { ...tableMap };
  for (const deviation of deviations) effective[String(deviation.property)] = deviation.actualFile;
  return Object.freeze(effective);
}

export const PROPERTY_FILE_MAP = applyDeviations();

/** Task 37 table rows: [category, kind, files]. */
const INVENTORY_ROWS = [
  ['Production build', 'file', ['scripts/check-static-serve.mjs']],
  [
    'Production artifacts and bundle size',
    'file',
    ['scripts/check-dist-files.mjs', 'scripts/check-bundle-size.mjs'],
  ],
  [
    'Static source checks',
    'node',
    [
      'tests/unit/static/node-environment.test.ts',
      'tests/unit/static/domain-boundaries.test.ts',
      'tests/unit/static/unsafe-apis.test.ts',
      'tests/unit/static/file-names.test.ts',
      'tests/unit/static/palette-contrast.test.ts',
    ],
  ],
  [
    'Domain unit tests',
    'node',
    [
      'tests/unit/support/support-helpers.test.ts',
      ...[
        'override-type',
        'factories',
        'decimal-input',
        'validation-boundaries',
        'reference-cases',
        'limits',
        'energy',
        'cost',
        'guards',
        'summary',
        'chart-data',
        'formatter',
        'change-labels',
        'overrides',
        'comparison',
        'performance',
      ].map((name) => `tests/unit/domain/${name}.test.ts`),
      'tests/unit/services/export-file.test.ts',
    ],
  ],
  [
    'State and reducer',
    'node',
    ['app-reducer', 'simulator-model', 'simulator-view', 'parse-hash'].map(
      (name) => `tests/unit/app/${name}.test.ts`
    ),
  ],
  [
    'Persistence and recovery (unit)',
    'node',
    [
      'tests/unit/repositories/snapshot-repository.test.ts',
      'tests/unit/repositories/migrations.test.ts',
      'tests/unit/services/bootstrap.test.ts',
      'tests/unit/services/locked-session.test.ts',
      'tests/unit/services/persistence-controller.test.ts',
    ],
  ],
  [
    'Cross-tab conflict (unit)',
    'node',
    [
      'tests/unit/services/persistence-controller.test.ts',
      'tests/unit/services/persistence-modes.test.ts',
    ],
  ],
  ['UI / component integration (unit)', 'node', ['tests/unit/services/import-file.test.ts']],
  [
    'Persistence and recovery, cross-tab and UI (integration)',
    'dom',
    [
      'persistence-reload',
      'recovery-screen',
      'cross-tab',
      'dialogs-a11y',
      'shared-components',
      'error-boundary',
      'app',
      'dashboard-reference',
      'appliance-crud',
      'tariff-change',
      'simulator',
      'scenarios-comparison',
      'export-import',
      'import-rejections',
      'estimate-labels',
      'text-rendering',
    ].map((name) => `tests/integration/${name}.test.tsx`),
  ],
  [
    'Playwright E2E (preview build)',
    'playwright',
    [
      'prd-workflow',
      'routing',
      'export-import',
      'privacy',
      'responsive',
      'cross-tab',
      'formatter-browser',
      'performance',
    ].map((name) => `tests/e2e/${name}.spec.ts`),
  ],
  ['Automated axe', 'playwright', ['tests/e2e/accessibility.spec.ts']],
  ['Required test-file inventory', 'file', ['scripts/check-test-inventory.mjs']],
  ['MVP documentation', 'file', ['README.md', 'docs/DEPLOYMENT.md']],
];

/** @returns {{ path: string, kind: string, categories: string[] }[]} unique files, in table order */
export function buildInventory(rows = INVENTORY_ROWS, propertyFileMap = PROPERTY_FILE_MAP) {
  const entries = new Map();
  const add = (category, kind, file) => {
    const existing = entries.get(file);
    if (existing === undefined) {
      entries.set(file, { path: file, kind, categories: [category] });
    } else if (!existing.categories.includes(category)) {
      existing.categories.push(category);
    }
  };
  for (const [category, kind, files] of rows) {
    for (const file of files) add(category, kind, file);
  }
  for (const file of new Set(Object.values(propertyFileMap))) {
    add('Property-based tests 1-48', 'node', file);
  }
  return [...entries.values()];
}

export const INVENTORY = Object.freeze(buildInventory());

/** Repo-relative POSIX path of a runner-reported path (absolute or relative to `baseDir`). */
export function toRepoRelative(filePath, rootDir, baseDir = rootDir) {
  const absolute = path.isAbsolute(filePath) ? filePath : path.resolve(baseDir, filePath);
  const relative = path.relative(rootDir, absolute);
  return relative.split(path.sep).join('/');
}

const REGEX_PRECEDING_CHARACTERS = '(,=:[!&|?{};+-*%~^';

/**
 * Blanks comments, string contents, template-literal text and regex literals with spaces (line
 * breaks and offsets are kept) and records every comment.
 * @returns {{ masked: string, noComments: string, comments: { start: number, end: number, text: string }[] }}
 */
export function maskSource(text) {
  const masked = text.split('');
  const noComments = text.split('');
  const comments = [];
  const blank = (target, from, to) => {
    for (let index = from; index < to; index += 1) {
      if (target[index] !== '\n' && target[index] !== '\r') target[index] = ' ';
    }
  };
  let previousSignificant = '';

  const scanString = (start) => {
    const quote = text[start];
    let index = start + 1;
    while (index < text.length && text[index] !== quote && text[index] !== '\n') {
      index += text[index] === '\\' ? 2 : 1;
    }
    blank(masked, start + 1, Math.min(index, text.length));
    return Math.min(index + 1, text.length);
  };

  const scanRegex = (start) => {
    let index = start + 1;
    let inClass = false;
    while (index < text.length && text[index] !== '\n') {
      const character = text[index];
      if (character === '\\') {
        index += 2;
        continue;
      }
      if (character === '[') inClass = true;
      else if (character === ']') inClass = false;
      else if (character === '/' && !inClass) break;
      index += 1;
    }
    blank(masked, start + 1, Math.min(index, text.length));
    return Math.min(index + 1, text.length);
  };

  // Scans a template literal starting at the opening backtick; returns the index after it.
  const scanTemplate = (start) => {
    let index = start + 1;
    let literalStart = index;
    while (index < text.length && text[index] !== '`') {
      if (text[index] === '\\') {
        index += 2;
      } else if (text[index] === '$' && text[index + 1] === '{') {
        blank(masked, literalStart, index);
        index = scanCode(index + 2, true);
        literalStart = index;
      } else {
        index += 1;
      }
    }
    blank(masked, literalStart, Math.min(index, text.length));
    return Math.min(index + 1, text.length);
  };

  function scanCode(start, untilClosingBrace) {
    let index = start;
    let depth = 0;
    while (index < text.length) {
      const character = text[index];
      const next = text[index + 1];
      if (character === '/' && next === '/') {
        let end = text.indexOf('\n', index);
        if (end === -1) end = text.length;
        comments.push({ start: index, end, text: text.slice(index, end) });
        blank(masked, index, end);
        blank(noComments, index, end);
        index = end;
      } else if (character === '/' && next === '*') {
        let end = text.indexOf('*/', index + 2);
        end = end === -1 ? text.length : end + 2;
        comments.push({ start: index, end, text: text.slice(index, end) });
        blank(masked, index, end);
        blank(noComments, index, end);
        index = end;
      } else if (character === '"' || character === "'") {
        index = scanString(index);
        previousSignificant = character;
      } else if (character === '`') {
        index = scanTemplate(index);
        previousSignificant = character;
      } else if (
        character === '/' &&
        (previousSignificant === '' || REGEX_PRECEDING_CHARACTERS.includes(previousSignificant))
      ) {
        index = scanRegex(index);
        previousSignificant = '/';
      } else {
        if (character === '{') depth += 1;
        if (character === '}') {
          if (untilClosingBrace && depth === 0) return index + 1;
          depth -= 1;
        }
        if (!/\s/.test(character)) previousSignificant = character;
        index += 1;
      }
    }
    return index;
  }

  scanCode(0, false);
  return { masked: masked.join(''), noComments: noComments.join(''), comments };
}

/** Source with comments replaced by spaces; strings are kept. */
export function stripComments(text) {
  return maskSource(text).noComments;
}

const TEST_CALL_PATTERN = /(?<![\w$.])(?:test|it)(?:\s*\.\s*each\b)?\s*(?=[(`])/g;

/** Index just after the parenthesis that closes the one at `openIndex` (in masked text). */
export function findClosingParen(masked, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < masked.length; index += 1) {
    const character = masked[index];
    if (character === '(' || character === '[' || character === '{') depth += 1;
    else if (character === ')' || character === ']' || character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return masked.length;
}

/** @returns {{ start: number, end: number }[]} each test(...) / it(...) / .each call in the text */
export function findTestCalls(masked) {
  const calls = [];
  for (const match of masked.matchAll(TEST_CALL_PATTERN)) {
    const afterName = match.index + match[0].length;
    const isEach = /\.\s*each/.test(match[0]);
    // it.each(table)(name, fn): the call ends after the second argument list.
    let end;
    if (masked[afterName] === '`') {
      end = masked.indexOf('`', afterName + 1) + 1;
    } else {
      end = findClosingParen(masked, afterName);
      if (isEach) {
        const rest = /^\s*\(/.exec(masked.slice(end));
        if (rest !== null) end = findClosingParen(masked, end + rest[0].length - 1);
      }
    }
    calls.push({ start: match.index, end });
  }
  return calls;
}

/** True when the text contains at least one real test( / it( / test.each / it.each call. */
export function hasTestCall(text) {
  return findTestCalls(maskSource(text).masked).length > 0;
}

const TAG_PREFIX = /^(?:\/\/|\/\*+)\s*Feature:\s*plugwise,\s*Property\b/;
const TAG_NUMBERED = /^(?:\/\/|\/\*+)\s*Feature:\s*plugwise,\s*Property\s+(\d+)\s*:/;

/**
 * Property tags written as comments: `// Feature: plugwise, Property N: ...`. A comment that
 * starts the same way but has no `N:` is returned with `number: null` (malformed).
 * @returns {{ number: number | null, index: number, line: number, text: string }[]}
 */
export function extractPropertyTags(text) {
  const tags = [];
  for (const comment of maskSource(text).comments) {
    if (!TAG_PREFIX.test(comment.text)) continue;
    const numbered = TAG_NUMBERED.exec(comment.text);
    const line = text.slice(0, comment.start).split('\n').length;
    tags.push({
      number: numbered === null ? null : Number(numbered[1]),
      index: comment.start,
      line,
      text: comment.text.trim().slice(0, 100),
    });
  }
  return tags;
}

/** Splits masked argument text on top-level commas; returns [start, end) offset pairs. */
function splitTopLevelArguments(masked, openIndex, closeIndex) {
  const parts = [];
  let depth = 0;
  let partStart = openIndex + 1;
  for (let index = openIndex + 1; index < closeIndex - 1; index += 1) {
    const character = masked[index];
    if ('([{'.includes(character)) depth += 1;
    else if (')]}'.includes(character)) depth -= 1;
    else if (character === ',' && depth === 0) {
      parts.push([partStart, index]);
      partStart = index + 1;
    }
  }
  parts.push([partStart, closeIndex - 1]);
  return parts.filter(([from, to]) => masked.slice(from, to).trim() !== '');
}

const ASSERT_PATTERN = /(?<![\w$.])fc\s*\.\s*(?:assert|asyncAssert)\s*\(/g;

/**
 * Finds every fc.assert / fc.asyncAssert in [from, to) and reads the `numRuns` expression of its
 * options argument.
 * @returns {{ index: number, expression: string | null }[]}
 */
export function findAssertRunExpressions(text, masked, from, to) {
  const results = [];
  for (const match of masked.slice(from, to).matchAll(ASSERT_PATTERN)) {
    const openIndex = from + match.index + match[0].length - 1;
    const closeIndex = findClosingParen(masked, openIndex);
    const args = splitTopLevelArguments(masked, openIndex, closeIndex);
    let expression = null;
    if (args.length >= 2) {
      const [optionsFrom, optionsTo] = args[1];
      const options = masked.slice(optionsFrom, optionsTo);
      const key = /(?<![\w$])numRuns\s*:\s*/.exec(options);
      if (key !== null) {
        const valueFrom = optionsFrom + key.index + key[0].length;
        let depth = 0;
        let valueTo = valueFrom;
        while (valueTo < optionsTo) {
          const character = masked[valueTo];
          if ('([{'.includes(character)) depth += 1;
          else if (')]}'.includes(character)) {
            if (depth === 0) break;
            depth -= 1;
          } else if (character === ',' && depth === 0) break;
          valueTo += 1;
        }
        expression = text.slice(valueFrom, valueTo).trim();
      }
    }
    results.push({ index: match.index + from, expression });
  }
  return results;
}

const NUMBER_LITERAL = /^\d[\d_]*$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function candidateModulePaths(importerPath, specifier) {
  let base;
  if (specifier.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(importerPath), specifier));
  } else if (specifier.startsWith('@/')) {
    base = `src/${specifier.slice(2)}`;
  } else {
    return [];
  }
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, base];
}

/**
 * Resolves a numeric constant by name: a `const NAME = 100` of the same file, or the same through
 * a relative / `@/` import. `readFile(relativePath)` returns the file text or null.
 * @returns {number | null}
 */
export function resolveNumericConstant(name, text, filePath, readFile, depth = 0) {
  if (depth > MAX_IMPORT_DEPTH) return null;
  const source = stripComments(text);
  const declaration = new RegExp(
    `(?<![\\w$])(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*(\\d[\\d_]*)\\s*(?:as\\s+const\\s*)?(?:[;,\\n]|$)`
  ).exec(source);
  if (declaration !== null) return Number(declaration[1].replace(/_/g, ''));
  for (const imported of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g
  )) {
    for (const specifier of imported[1].split(',')) {
      const [original, local] = specifier
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/);
      if ((local ?? original) !== name || original === '') continue;
      for (const candidate of candidateModulePaths(filePath, imported[3])) {
        const content = readFile(candidate);
        if (content === null) continue;
        const resolved = resolveNumericConstant(original, content, candidate, readFile, depth + 1);
        if (resolved !== null) return resolved;
      }
    }
  }
  return null;
}

/** Resolves a numRuns expression to a number, or null when it cannot be resolved. */
export function resolveRunCount(expression, text, filePath, readFile) {
  if (expression === null) return null;
  if (NUMBER_LITERAL.test(expression)) return Number(expression.replace(/_/g, ''));
  if (IDENTIFIER.test(expression))
    return resolveNumericConstant(expression, text, filePath, readFile);
  return null;
}

/**
 * Inspects the test a property tag belongs to.
 * @returns {{ problem: string | null, runs: number[] }}
 */
export function inspectTaggedTest(text, tagIndex, filePath, readFile) {
  const { masked } = maskSource(text);
  const calls = findTestCalls(masked);
  const enclosing = calls
    .filter((call) => call.start < tagIndex && tagIndex < call.end)
    .sort((a, b) => b.start - a.start)[0];
  const following = calls
    .filter((call) => call.start > tagIndex)
    .sort((a, b) => a.start - b.start)[0];
  const test = enclosing ?? following;
  if (test === undefined) return { problem: 'no test( / it( call belongs to the tag', runs: [] };
  const asserts = findAssertRunExpressions(text, masked, test.start, test.end);
  if (asserts.length === 0) return { problem: 'the tagged test has no fc.assert call', runs: [] };
  const runs = [];
  for (const assertion of asserts) {
    const count = resolveRunCount(assertion.expression, text, filePath, readFile);
    if (count === null) {
      return {
        problem:
          assertion.expression === null
            ? 'fc.assert has no numRuns option'
            : `numRuns "${assertion.expression}" cannot be resolved to a number`,
        runs,
      };
    }
    runs.push(count);
  }
  const low = runs.find((count) => count < MIN_PROPERTY_RUNS);
  return {
    problem: low === undefined ? null : `numRuns ${low} is below ${MIN_PROPERTY_RUNS}`,
    runs,
  };
}

/**
 * Checks Properties 1..48 across the given unit-test sources.
 * @param {{ path: string, text: string }[]} files files under tests/unit (repo-relative paths)
 * @param {(relativePath: string) => string | null} readFile
 * @returns {{ problems: string[], found: Map<number, { file: string, line: number }[]> }}
 */
export function checkPropertyTags(files, readFile, propertyFileMap = PROPERTY_FILE_MAP) {
  const problems = [];
  const found = new Map();
  for (const file of files) {
    for (const tag of extractPropertyTags(file.text)) {
      const where = `${file.path}:${tag.line}`;
      if (tag.number === null) {
        problems.push(`${where}: malformed property tag "${tag.text}" (expected "Property N:")`);
        continue;
      }
      if (tag.number < 1 || tag.number > PROPERTY_COUNT) {
        problems.push(`${where}: Property ${tag.number} is outside 1-${PROPERTY_COUNT}`);
        continue;
      }
      const list = found.get(tag.number) ?? [];
      list.push({ file: file.path, line: tag.line });
      found.set(tag.number, list);
      const expectedFile = propertyFileMap[String(tag.number)];
      if (file.path !== expectedFile) {
        problems.push(
          `${where}: Property ${tag.number} must be in ${expectedFile} (property traceability table)`
        );
      }
      const inspection = inspectTaggedTest(file.text, tag.index, file.path, readFile);
      if (inspection.problem !== null) {
        problems.push(`${where}: Property ${tag.number}: ${inspection.problem}`);
      }
    }
  }
  for (let number = 1; number <= PROPERTY_COUNT; number += 1) {
    const list = found.get(number) ?? [];
    if (list.length === 0) {
      problems.push(
        `Property ${number}: no tag found in tests/unit (expected in ${propertyFileMap[String(number)]})`
      );
    } else if (list.length > 1) {
      problems.push(
        `Property ${number}: tagged ${list.length} times (${list.map((item) => `${item.file}:${item.line}`).join(', ')}), expected exactly once`
      );
    }
  }
  return { problems, found };
}

/**
 * File checks: exists, non-empty and (for runner kinds) contains a test call.
 * @param {{ path: string, kind: string }[]} inventory
 * @param {(relativePath: string) => string | null} readFile null when the file does not exist
 * @returns {string[]} problems
 */
export function checkInventoryFiles(inventory, readFile) {
  const problems = [];
  for (const entry of inventory) {
    const text = readFile(entry.path);
    if (text === null) {
      problems.push(`${entry.path}: file is missing`);
    } else if (text.trim() === '') {
      problems.push(`${entry.path}: file is empty`);
    } else if (entry.kind !== 'file' && !hasTestCall(text)) {
      problems.push(`${entry.path}: no test( / it( call found`);
    }
  }
  return problems;
}

function parseJsonOutput(output, opener, closer) {
  try {
    return JSON.parse(output);
  } catch {
    const from = output.indexOf(opener);
    const to = output.lastIndexOf(closer);
    if (from === -1 || to <= from) throw new Error('runner output holds no JSON');
    return JSON.parse(output.slice(from, to + 1));
  }
}

/**
 * Reads `vitest list --json` output.
 * @returns {Map<string, { projects: Set<string>, tests: number }>} repo-relative file -> info
 */
export function parseVitestList(output, rootDir) {
  const entries = parseJsonOutput(output, '[', ']');
  if (!Array.isArray(entries)) throw new Error('vitest list output is not an array');
  const files = new Map();
  for (const entry of entries) {
    if (typeof entry?.file !== 'string') continue;
    const key = toRepoRelative(entry.file, rootDir);
    const info = files.get(key) ?? { projects: new Set(), tests: 0 };
    if (typeof entry.projectName === 'string') info.projects.add(entry.projectName);
    info.tests += 1;
    files.set(key, info);
  }
  return files;
}

/**
 * Reads `playwright test --list --reporter=json` output.
 * @returns {Map<string, number>} repo-relative file -> number of listed tests
 */
export function parsePlaywrightList(output, rootDir) {
  const report = parseJsonOutput(output, '{', '}');
  if (!Array.isArray(report?.suites)) throw new Error('playwright list output has no suites');
  if (Array.isArray(report.errors) && report.errors.length > 0) {
    throw new Error(`playwright reported ${report.errors.length} error(s) while listing`);
  }
  const testDir = report.config?.rootDir ?? rootDir;
  const files = new Map();
  const countSpecs = (suite) =>
    (suite.specs?.length ?? 0) +
    (suite.suites ?? []).reduce((sum, child) => sum + countSpecs(child), 0);
  for (const suite of report.suites) {
    if (typeof suite.file !== 'string') continue;
    const key = toRepoRelative(suite.file, rootDir, testDir);
    files.set(key, (files.get(key) ?? 0) + countSpecs(suite));
  }
  return files;
}

/**
 * Compares the inventory with what the runners collected.
 * @param {{ path: string, kind: string }[]} inventory
 * @param {{ node: Map<string, { projects: Set<string>, tests: number }>, dom: Map<string, { projects: Set<string>, tests: number }>, playwright: Map<string, number> }} collected
 * @returns {string[]} problems
 */
export function compareWithRunners(inventory, collected) {
  const problems = [];
  const vitestRunners = ['node', 'dom'];
  for (const entry of inventory) {
    if (entry.kind === 'file') continue;
    if (entry.kind === 'playwright') {
      const tests = collected.playwright.get(entry.path);
      if (tests === undefined) {
        problems.push(`${entry.path}: not collected by Playwright (chromium)`);
      } else if (tests === 0) {
        problems.push(`${entry.path}: Playwright lists no test case`);
      }
      continue;
    }
    const wrong = vitestRunners.filter(
      (runner) => runner !== entry.kind && collected[runner].has(entry.path)
    );
    const info = collected[entry.kind].get(entry.path);
    if (info === undefined) {
      const hint =
        wrong.length > 0
          ? `; it is collected by the ${wrong.join(', ')} project instead (wrong runner)`
          : collected.playwright.has(entry.path)
            ? '; it is collected by Playwright instead (wrong runner)'
            : '';
      problems.push(`${entry.path}: not collected by the ${entry.kind} project${hint}`);
    } else if (info.tests === 0) {
      problems.push(`${entry.path}: the ${entry.kind} project collects no test case`);
    } else if (wrong.length > 0) {
      problems.push(
        `${entry.path}: also collected by the ${wrong.join(', ')} project (wrong runner)`
      );
    }
  }
  return problems;
}
