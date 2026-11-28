import { describe, expect, it } from 'vitest';

import {
  findMatches,
  formatFindings,
  readSourceFiles,
  stripComments,
  type Finding,
} from '../support/source-scan';

// Requirements 32.5 and 36.4: automated search of src/ that reports zero occurrences.

const UNSAFE_API_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: 'dangerouslySetInnerHTML', pattern: /\bdangerouslySetInnerHTML\b/ },
  { name: 'innerHTML', pattern: /\binnerHTML\b/ },
  { name: 'outerHTML', pattern: /\bouterHTML\b/ },
  { name: 'insertAdjacentHTML', pattern: /\binsertAdjacentHTML\b/ },
  { name: 'document.write', pattern: /\bdocument\s*(?:\.|\[\s*['"`])\s*write(?:ln)?\b/ },
  { name: 'eval', pattern: /(?<![\w$])eval\s*\(/ },
  { name: 'new Function', pattern: /\bnew\s+Function\b/ },
  {
    name: 'string timer',
    pattern: /\b(?:setTimeout|setInterval)\s*\(\s*(?:['"`]|String\s*\()/,
  },
];

// Directives are comments, so they are matched against the raw text.
const TS_DIRECTIVE_PATTERN = /@ts-(?:ignore|nocheck)\b/;

function unsafeFindings(file: string, text: string): Finding[] {
  const code = stripComments(text);
  return UNSAFE_API_PATTERNS.flatMap(({ pattern }) => findMatches(file, code, pattern));
}

function directiveFindings(file: string, text: string): Finding[] {
  return findMatches(file, text, TS_DIRECTIVE_PATTERN);
}

const sourceFiles = readSourceFiles('src');

describe('unsafe APIs in src/ (32.5)', () => {
  it('scans a non-trivial set of source files', () => {
    expect(sourceFiles.length).toBeGreaterThan(50);
  });

  it('contains no unsafe HTML, eval, new Function, or string timer', () => {
    const findings = sourceFiles.flatMap((file) => unsafeFindings(file.relativePath, file.text));
    expect(formatFindings(findings)).toEqual([]);
  });

  describe('matcher self-test', () => {
    const flagged = [
      '<div dangerouslySetInnerHTML={{ __html: x }} />',
      'el.innerHTML = x;',
      'el.outerHTML = x;',
      "el.insertAdjacentHTML('beforeend', x);",
      'document.write(x);',
      "document['write'](x);",
      'eval(code);',
      'const f = new Function("return 1");',
      'setTimeout("run()", 10);',
      "setInterval('run()', 10);",
      'setTimeout(`run()`, 10);',
    ];
    it.each(flagged)('flags %s', (code) => {
      expect(unsafeFindings('sample.ts', code).length).toBeGreaterThan(0);
    });

    it('ignores comments, function timers, and similar names', () => {
      const safe = [
        '// el.innerHTML = x; eval(x); new Function()',
        '/* document.write(x) */',
        'setTimeout(() => run(), 10);',
        'setTimeout(run, 10);',
        'const retrieval = 1; medieval(2);',
        'const text = "plain";',
      ].join('\n');
      expect(unsafeFindings('sample.ts', safe)).toEqual([]);
    });
  });
});

describe('TypeScript suppression directives in src/ (36.4)', () => {
  it('contains no @ts-ignore or @ts-nocheck', () => {
    const findings = sourceFiles.flatMap((file) => directiveFindings(file.relativePath, file.text));
    expect(formatFindings(findings)).toEqual([]);
  });

  describe('matcher self-test', () => {
    it.each(['// @ts-ignore', '/* @ts-nocheck */', '// @ts-ignore: reason'])('flags %s', (code) => {
      expect(directiveFindings('sample.ts', code).length).toBeGreaterThan(0);
    });

    it('does not flag @ts-expect-error or plain comments', () => {
      expect(directiveFindings('sample.ts', '// @ts-expect-error\n// ignore this')).toEqual([]);
    });
  });
});
