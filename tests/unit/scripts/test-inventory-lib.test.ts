import { describe, expect, it } from 'vitest';
import {
  INVENTORY,
  PROPERTY_COUNT,
  PROPERTY_FILE_MAP,
  PROPERTY_TABLE_DEVIATIONS,
  TRACEABILITY_TABLE_MAP,
  applyDeviations,
  checkInventoryFiles,
  checkPropertyTags,
  compareWithRunners,
  extractPropertyTags,
  hasTestCall,
  inspectTaggedTest,
  parsePlaywrightList,
  parseVitestList,
  resolveNumericConstant,
  stripComments,
  toRepoRelative,
  type CollectedTests,
  type InventoryKind,
  type ReadFile,
} from '../../../scripts/test-inventory-lib.mjs';

// Task 35.4: the pure logic behind scripts/check-test-inventory.mjs (37.2, 37.9, 29.12, 37.13).
const ROOT = '/repo';
const noFiles: ReadFile = () => null;

function tagLine(number: number): string {
  return `// Feature: plugwise, Property ${number}: Example title`;
}

/** A unit-test source holding one tagged property test. */
function propertySource(number: number, options = '{ numRuns: 100 }', extra = ''): string {
  return [
    "import * as fc from 'fast-check';",
    extra,
    "describe('property', () => {",
    "  it('holds', () => {",
    `    ${tagLine(number)}`,
    `    fc.assert(fc.property(fc.integer(), () => true), ${options});`,
    '  });',
    '});',
  ].join('\n');
}

/** One file per mapped path, each holding the tagged tests of its properties. */
function completeSuite(): Array<{ path: string; text: string }> {
  const byFile = new Map<string, number[]>();
  for (const [property, file] of Object.entries(PROPERTY_FILE_MAP)) {
    byFile.set(file, [...(byFile.get(file) ?? []), Number(property)]);
  }
  return [...byFile.entries()].map(([file, numbers]) => ({
    path: file,
    text: numbers.map((number) => propertySource(number)).join('\n'),
  }));
}

describe('comment stripping and test-call detection', () => {
  it('finds test(, it(, test.each, it.each and a test nested in test.describe', () => {
    expect(hasTestCall("test('a', () => {});")).toBe(true);
    expect(hasTestCall("it('a', () => {});")).toBe(true);
    expect(hasTestCall("it.each([1, 2])('case %s', () => {});")).toBe(true);
    expect(hasTestCall("test.each([1])('case', () => {});")).toBe(true);
    expect(hasTestCall("test.describe('group', () => { test('inner', async () => {}); });")).toBe(
      true
    );
  });

  it('ignores calls in comments, strings, templates, regex literals and member calls', () => {
    expect(hasTestCall("// it('a', () => {});")).toBe(false);
    expect(hasTestCall("/* test('a') */ const x = 1;")).toBe(false);
    expect(hasTestCall('const s = "it(\'a\')";')).toBe(false);
    expect(hasTestCall('const t = `test(${1})`;')).toBe(false);
    expect(hasTestCall('const ok = /test\\(/.test(value);')).toBe(false);
    expect(hasTestCall('const ok = pattern.test(value);')).toBe(false);
    expect(hasTestCall("test.describe('only a group', () => {});")).toBe(false);
    expect(hasTestCall('')).toBe(false);
  });

  it('keeps strings and drops comments in stripComments', () => {
    const blank = ' '.repeat(7);
    expect(stripComments("const a = 'x'; // note\nconst b = 2; /* y */")).toBe(
      `const a = 'x'; ${blank}\nconst b = 2; ${blank}`
    );
  });
});

describe('extractPropertyTags', () => {
  it('reads numbered tags from comments with their line', () => {
    const tags = extractPropertyTags(`const a = 1;\n  ${tagLine(7)}\n`);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatchObject({ number: 7, line: 2 });
  });

  it('accepts the long Property 47 wording and ignores tags inside strings', () => {
    const long =
      '// Feature: plugwise, Property 47: Another tab never silently loses data, and more';
    expect(extractPropertyTags(long)[0]?.number).toBe(47);
    expect(extractPropertyTags(`const s = '${tagLine(3)}';`)).toEqual([]);
    expect(extractPropertyTags('const s = `\n// Feature: plugwise, Property 3: x\n`;')).toEqual([]);
  });

  it('flags a Property tag without "N:" as malformed and ignores unrelated Feature comments', () => {
    const tags = extractPropertyTags(
      '// Feature: plugwise, Property 17 (service level): note\n// Feature: plugwise, locked-session invariant\n'
    );
    expect(tags).toHaveLength(1);
    expect(tags[0]?.number).toBeNull();
  });
});

describe('numRuns resolution', () => {
  const inspect = (source: string, readFile: ReadFile = noFiles) =>
    inspectTaggedTest(
      source,
      source.indexOf('// Feature'),
      'tests/unit/domain/a.test.ts',
      readFile
    );

  it('accepts a literal of at least 100', () => {
    expect(inspect(propertySource(1))).toEqual({ problem: null, runs: [100] });
    expect(inspect(propertySource(1, '{ numRuns: 1_000 }')).runs).toEqual([1000]);
  });

  it('rejects numRuns below 100', () => {
    const result = inspect(propertySource(1, '{ numRuns: 10 }'));
    expect(result.problem).toContain('numRuns 10 is below 100');
  });

  it('resolves a constant of the same file', () => {
    const source = propertySource(1, '{ numRuns: NUM_RUNS }', 'const NUM_RUNS = 120;');
    expect(inspect(source)).toEqual({ problem: null, runs: [120] });
    const low = propertySource(1, '{ numRuns: NUM_RUNS }', 'const NUM_RUNS = 20;');
    expect(inspect(low).problem).toContain('below 100');
  });

  it('resolves an imported constant through relative and alias imports', () => {
    const files: Record<string, string> = {
      'tests/support/arbitraries.ts': 'export const PROPERTY_NUM_RUNS = 100;\n',
      'src/lib/runs.ts': 'export const ALIAS_RUNS = 5;',
    };
    const readFile: ReadFile = (file) => files[file] ?? null;
    const relative = propertySource(
      1,
      '{ numRuns: PROPERTY_NUM_RUNS }',
      "import { PROPERTY_NUM_RUNS } from '../../support/arbitraries';"
    );
    expect(inspect(relative, readFile)).toEqual({ problem: null, runs: [100] });
    expect(
      resolveNumericConstant(
        'RUNS',
        "import { ALIAS_RUNS as RUNS } from '@/lib/runs';",
        'tests/unit/a.test.ts',
        readFile
      )
    ).toBe(5);
  });

  it('fails when numRuns cannot be resolved', () => {
    const unknownIdentifier = propertySource(1, '{ numRuns: MISSING }');
    expect(inspect(unknownIdentifier).problem).toContain('cannot be resolved');
    const importedButUnreadable = propertySource(
      1,
      '{ numRuns: PROPERTY_NUM_RUNS }',
      "import { PROPERTY_NUM_RUNS } from '../../support/arbitraries';"
    );
    expect(inspect(importedButUnreadable).problem).toContain('cannot be resolved');
    expect(inspect(propertySource(1, '{ numRuns: base * 2 }')).problem).toContain(
      'cannot be resolved'
    );
  });

  it('fails when the options carry no numRuns, are a variable, or no fc.assert exists', () => {
    expect(inspect(propertySource(1, '{ seed: 1 }')).problem).toBe(
      'fc.assert has no numRuns option'
    );
    expect(inspect(propertySource(1, 'options')).problem).toBe('fc.assert has no numRuns option');
    const noAssert =
      "it('x', () => {\n // Feature: plugwise, Property 1: t\n expect(1).toBe(1);\n});";
    expect(inspect(noAssert).problem).toBe('the tagged test has no fc.assert call');
    expect(inspect('// Feature: plugwise, Property 1: t\n').problem).toContain('no test(');
  });

  it('uses the test that follows a tag written above it, and checks every assert of that test', () => {
    const above = [
      '// Feature: plugwise, Property 1: t',
      "it('p', () => {",
      '  fc.assert(fc.property(fc.integer(), () => true), { numRuns: 100 });',
      '  fc.assert(fc.property(fc.integer(), () => true), { numRuns: 5 });',
      '});',
      "it('other', () => { fc.assert(fc.property(fc.integer(), () => true), { numRuns: 100 }); });",
    ].join('\n');
    expect(inspect(above)).toEqual({ problem: 'numRuns 5 is below 100', runs: [100, 5] });
  });
});

describe('checkPropertyTags (37.2)', () => {
  it('passes a complete suite where every property is in its mapped file', () => {
    const result = checkPropertyTags(completeSuite(), noFiles);
    expect(result.problems).toEqual([]);
    expect(result.found.size).toBe(PROPERTY_COUNT);
  });

  it('reports a missing tag by property number', () => {
    const suite = completeSuite().map((file) => ({
      ...file,
      text: file.text.replace(tagLine(12), '// removed'),
    }));
    const { problems } = checkPropertyTags(suite, noFiles);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('Property 12: no tag found');
  });

  it('reports a duplicate tag', () => {
    const suite = completeSuite();
    suite.push({ path: 'tests/unit/domain/extra.test.ts', text: propertySource(3) });
    const { problems } = checkPropertyTags(suite, noFiles);
    expect(problems.some((problem) => problem.includes('Property 3: tagged 2 times'))).toBe(true);
    expect(
      problems.some((problem) => problem.includes('extra.test.ts:5: Property 3 must be in'))
    ).toBe(true);
  });

  it('reports a number outside 1-48 and a malformed tag', () => {
    const suite = completeSuite();
    suite.push({ path: 'tests/unit/domain/extra.test.ts', text: propertySource(49) });
    suite.push({
      path: 'tests/unit/domain/other.test.ts',
      text: '// Feature: plugwise, Property 2 (x): y\n',
    });
    const { problems } = checkPropertyTags(suite, noFiles);
    expect(problems.some((problem) => problem.includes('Property 49 is outside 1-48'))).toBe(true);
    expect(problems.some((problem) => problem.includes('malformed property tag'))).toBe(true);
  });

  it('reports numRuns below 100 and an unresolved numRuns', () => {
    const low = completeSuite().map((file) => ({
      ...file,
      text: file.text.replace('{ numRuns: 100 }', '{ numRuns: 10 }'),
    }));
    expect(
      checkPropertyTags(low, noFiles).problems.some((p) => p.includes('numRuns 10 is below'))
    ).toBe(true);
    const unresolved = completeSuite().map((file) => ({
      ...file,
      text: file.text.replace('{ numRuns: 100 }', '{ numRuns: LOST }'),
    }));
    expect(
      checkPropertyTags(unresolved, noFiles).problems.some((p) => p.includes('cannot be resolved'))
    ).toBe(true);
  });

  it('reports a property that sits in the wrong file', () => {
    const suite = completeSuite().map((file) =>
      file.path === 'tests/unit/domain/guards.test.ts'
        ? { ...file, path: 'tests/unit/domain/moved.test.ts' }
        : file
    );
    const { problems } = checkPropertyTags(suite, noFiles);
    expect(problems).toContain(
      'tests/unit/domain/moved.test.ts:5: Property 9 must be in tests/unit/domain/guards.test.ts (property traceability table)'
    );
  });
});

describe('property file map', () => {
  it('names a file for every property 1-48 and mirrors the traceability table', () => {
    expect(Object.keys(TRACEABILITY_TABLE_MAP)).toHaveLength(PROPERTY_COUNT);
    expect(Object.keys(PROPERTY_FILE_MAP)).toHaveLength(PROPERTY_COUNT);
    expect(TRACEABILITY_TABLE_MAP['47']).toBe('tests/unit/services/persistence-modes.test.ts');
    expect(TRACEABILITY_TABLE_MAP['33']).toBe('tests/unit/app/app-reducer.test.ts');
  });

  it('has no deviations: the file map equals the table and pins 5 to cost and 10 to validation', () => {
    expect(PROPERTY_TABLE_DEVIATIONS).toEqual([]);
    expect(PROPERTY_FILE_MAP).toEqual(TRACEABILITY_TABLE_MAP);
    for (let property = 1; property <= PROPERTY_COUNT; property += 1) {
      expect(PROPERTY_FILE_MAP[String(property)]).toBe(TRACEABILITY_TABLE_MAP[String(property)]);
    }
    expect(PROPERTY_FILE_MAP['5']).toBe('tests/unit/domain/cost.test.ts');
    expect(PROPERTY_FILE_MAP['10']).toBe('tests/unit/domain/validation-properties.test.ts');
  });
  it('applies the documented deviations only', () => {
    const changed = Object.keys(PROPERTY_FILE_MAP).filter(
      (key) => PROPERTY_FILE_MAP[key] !== TRACEABILITY_TABLE_MAP[key]
    );
    expect(changed.sort()).toEqual(PROPERTY_TABLE_DEVIATIONS.map((d) => String(d.property)).sort());
    expect(applyDeviations({ '1': 'a.ts' }, [])).toEqual({ '1': 'a.ts' });
  });
});

describe('inventory', () => {
  it('lists unique repo-relative files of the Task 37 table and every property file', () => {
    const paths = INVENTORY.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const file of Object.values(PROPERTY_FILE_MAP)) expect(paths).toContain(file);
    expect(paths).toContain('tests/e2e/accessibility.spec.ts');
    expect(paths).toContain('tests/integration/recovery-screen.test.tsx');
    expect(paths).toContain('scripts/check-test-inventory.mjs');
  });

  it('assigns the runner the table names, including import-file.test.ts to node', () => {
    const kind = (file: string) => INVENTORY.find((entry) => entry.path === file)?.kind;
    expect(kind('tests/unit/services/import-file.test.ts')).toBe('node');
    expect(kind('tests/integration/app.test.tsx')).toBe('dom');
    expect(kind('tests/e2e/cross-tab.spec.ts')).toBe('playwright');
    expect(kind('README.md')).toBe('file');
  });
});

describe('checkInventoryFiles', () => {
  const entries: Array<{ path: string; kind: InventoryKind }> = [
    { path: 'tests/unit/a.test.ts', kind: 'node' },
    { path: 'scripts/s.mjs', kind: 'file' },
  ];

  it('passes existing, non-empty files; a plain file needs no test call', () => {
    const files: Record<string, string> = {
      'tests/unit/a.test.ts': "it('x', () => {});",
      'scripts/s.mjs': 'export {};',
    };
    expect(checkInventoryFiles(entries, (file) => files[file] ?? null)).toEqual([]);
  });

  it('reports a missing file', () => {
    expect(checkInventoryFiles(entries, (file) => (file === 'scripts/s.mjs' ? 'x' : null))).toEqual(
      ['tests/unit/a.test.ts: file is missing']
    );
  });

  it('reports an empty file', () => {
    expect(checkInventoryFiles(entries, () => ' \n')).toEqual([
      'tests/unit/a.test.ts: file is empty',
      'scripts/s.mjs: file is empty',
    ]);
  });

  it('reports a test file without a test call, including one that only mentions it', () => {
    const files: Record<string, string> = {
      'tests/unit/a.test.ts': "// it('x', () => {});\nconst s = \"test('y')\";",
      'scripts/s.mjs': 'x',
    };
    expect(checkInventoryFiles(entries, (file) => files[file] ?? null)).toEqual([
      'tests/unit/a.test.ts: no test( / it( call found',
    ]);
  });
});

describe('runner output parsing', () => {
  it('normalises absolute and relative paths', () => {
    expect(toRepoRelative('/repo/tests/unit/a.test.ts', ROOT)).toBe('tests/unit/a.test.ts');
    expect(toRepoRelative('a.spec.ts', ROOT, '/repo/tests/e2e')).toBe('tests/e2e/a.spec.ts');
  });

  it('counts vitest list entries per file and project', () => {
    const output = JSON.stringify([
      { name: 'a', file: '/repo/tests/unit/a.test.ts', projectName: 'node' },
      { name: 'b', file: '/repo/tests/unit/a.test.ts', projectName: 'node' },
      { name: 'c', file: '/repo/tests/unit/b.test.ts', projectName: 'node' },
    ]);
    const files = parseVitestList(`warning\n${output}\n`, ROOT);
    expect(files.get('tests/unit/a.test.ts')).toEqual({ projects: new Set(['node']), tests: 2 });
    expect(files.get('tests/unit/b.test.ts')?.tests).toBe(1);
    expect(() => parseVitestList('{}', ROOT)).toThrow('not an array');
    expect(() => parseVitestList('no json', ROOT)).toThrow('no JSON');
  });

  it('counts Playwright specs recursively and rejects listing errors', () => {
    const report = {
      config: { rootDir: '/repo/tests/e2e' },
      errors: [],
      suites: [
        {
          file: 'a.spec.ts',
          specs: [{ title: 'one' }],
          suites: [{ specs: [{ title: 'two' }, { title: 'three' }] }],
        },
        { file: 'b.spec.ts', specs: [] },
      ],
    };
    const files = parsePlaywrightList(JSON.stringify(report), ROOT);
    expect(files.get('tests/e2e/a.spec.ts')).toBe(3);
    expect(files.get('tests/e2e/b.spec.ts')).toBe(0);
    expect(() => parsePlaywrightList(JSON.stringify({ ...report, errors: [{}] }), ROOT)).toThrow(
      'error(s)'
    );
    expect(() => parsePlaywrightList('{}', ROOT)).toThrow('no suites');
  });
});

describe('compareWithRunners (37.9)', () => {
  const inventory: Array<{ path: string; kind: InventoryKind }> = [
    { path: 'tests/unit/a.test.ts', kind: 'node' },
    { path: 'tests/integration/b.test.tsx', kind: 'dom' },
    { path: 'tests/e2e/c.spec.ts', kind: 'playwright' },
    { path: 'README.md', kind: 'file' },
  ];
  const info = (project: string, tests = 1) => ({ projects: new Set([project]), tests });
  const complete = (): CollectedTests => ({
    node: new Map([['tests/unit/a.test.ts', info('node')]]),
    dom: new Map([['tests/integration/b.test.tsx', info('dom')]]),
    playwright: new Map([['tests/e2e/c.spec.ts', 2]]),
  });

  it('passes when every listed file is collected by its runner', () => {
    expect(compareWithRunners(inventory, complete())).toEqual([]);
  });

  it('reports a file that no runner collects', () => {
    const collected = complete();
    collected.node.clear();
    collected.playwright.clear();
    expect(compareWithRunners(inventory, collected)).toEqual([
      'tests/unit/a.test.ts: not collected by the node project',
      'tests/e2e/c.spec.ts: not collected by Playwright (chromium)',
    ]);
  });

  it('reports a file collected only by the wrong runner', () => {
    const collected = complete();
    collected.dom.delete('tests/integration/b.test.tsx');
    collected.node.set('tests/integration/b.test.tsx', info('node'));
    expect(compareWithRunners(inventory, collected)).toEqual([
      'tests/integration/b.test.tsx: not collected by the dom project; it is collected by the node project instead (wrong runner)',
    ]);
    const playwrightWrong = complete();
    playwrightWrong.node.delete('tests/unit/a.test.ts');
    playwrightWrong.playwright.set('tests/unit/a.test.ts', 1);
    expect(compareWithRunners(inventory, playwrightWrong)[0]).toContain(
      'collected by Playwright instead'
    );
  });

  it('reports a file collected by both vitest projects and files with no test case', () => {
    const both = complete();
    both.dom.set('tests/unit/a.test.ts', info('dom'));
    expect(compareWithRunners(inventory, both)).toEqual([
      'tests/unit/a.test.ts: also collected by the dom project (wrong runner)',
    ]);
    const empty = complete();
    empty.node.set('tests/unit/a.test.ts', info('node', 0));
    empty.playwright.set('tests/e2e/c.spec.ts', 0);
    expect(compareWithRunners(inventory, empty)).toEqual([
      'tests/unit/a.test.ts: the node project collects no test case',
      'tests/e2e/c.spec.ts: Playwright lists no test case',
    ]);
  });
});
