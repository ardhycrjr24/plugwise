import { describe, expect, it } from 'vitest';

import {
  extractSpecifiers,
  findMatches,
  formatFindings,
  readSourceFiles,
  resolveSrcSpecifier,
  stripComments,
  type Finding,
} from '../support/source-scan';

// Requirements 30.1, 30.2, 30.6 and design 2.1: plain-text scan of the real source tree. ESLint
// enforces the same rules; this test gives a second, independent signal under `npm run test:run`.

const FORBIDDEN_PACKAGES = ['react', 'react-dom', 'fs', 'path', 'process'];
const DOMAIN_DIR = 'src/domain';
const FORBIDDEN_DOMAIN_SRC_DIRS = [
  'src/components',
  'src/pages',
  'src/app',
  'src/hooks',
  'src/repositories',
  'src/services',
];
const PRESENTATION_FORBIDDEN_DIRS = ['src/repositories', 'src/services'];

const BROWSER_GLOBALS = [
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'location',
  'history',
  'indexedDB',
  'fetch',
  'XMLHttpRequest',
];
const NAMES = BROWSER_GLOBALS.join('|');
// A bare reference, or access through globalThis/self (dot, optional chain, or bracket form).
const BARE_GLOBAL = new RegExp(`(?<![\\w$.])(?:${NAMES})\\b`, 'g');
const INDIRECT_GLOBAL = new RegExp(
  `\\b(?:globalThis|self)\\s*(?:\\?\\.|\\.|\\[\\s*['"\`])\\s*(?:${NAMES})\\b`,
  'g'
);

function isInside(target: string, directory: string): boolean {
  return target === directory || target.startsWith(`${directory}/`);
}

/** Describes why a specifier is forbidden for a file in src/domain, or null if allowed. */
function domainImportViolation(importerPath: string, specifier: string): string | null {
  if (
    FORBIDDEN_PACKAGES.some((name) => specifier === name || specifier.startsWith(`${name}/`)) ||
    specifier.startsWith('node:')
  ) {
    return specifier;
  }
  const resolved = resolveSrcSpecifier(importerPath, specifier);
  if (resolved === null) return null;
  if (
    !isInside(resolved, DOMAIN_DIR) ||
    FORBIDDEN_DOMAIN_SRC_DIRS.some((d) => isInside(resolved, d))
  ) {
    return specifier;
  }
  return null;
}

function presentationImportViolation(importerPath: string, specifier: string): string | null {
  const resolved = resolveSrcSpecifier(importerPath, specifier);
  if (resolved !== null && PRESENTATION_FORBIDDEN_DIRS.some((d) => isInside(resolved, d))) {
    return specifier;
  }
  return null;
}

function importFindings(
  files: { relativePath: string; text: string }[],
  violation: (importerPath: string, specifier: string) => string | null
): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const code = stripComments(file.text);
    for (const specifier of extractSpecifiers(code)) {
      if (violation(file.relativePath, specifier) !== null) {
        findings.push(
          ...findMatches(file.relativePath, code, new RegExp(escapeRegex(specifier))).slice(0, 1)
        );
      }
    }
  }
  return findings;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globalFindings(file: string, text: string): Finding[] {
  const code = stripComments(text);
  return [...findMatches(file, code, BARE_GLOBAL), ...findMatches(file, code, INDIRECT_GLOBAL)];
}

const domainFiles = readSourceFiles('src/domain');
const presentationFiles = [...readSourceFiles('src/components'), ...readSourceFiles('src/pages')];

describe('domain layer imports (30.1, 30.6)', () => {
  it('scans a non-trivial set of domain files', () => {
    expect(domainFiles.length).toBeGreaterThan(10);
  });

  it('imports nothing outside src/domain, react, or Node built-ins', () => {
    expect(formatFindings(importFindings(domainFiles, domainImportViolation))).toEqual([]);
  });

  describe('matcher self-test', () => {
    const importer = 'src/domain/calculations/energy.ts';
    const flagged = [
      "import React from 'react';",
      "import type { X } from 'react-dom/client';",
      "import fs from 'fs';",
      "import { join } from 'node:path';",
      "import p from 'process';",
      "import { a } from '@/components/shared';",
      "import { a } from '@/app/hooks';",
      "import { a } from '@/repositories/x';",
      "import { a } from '../../services/x';",
      "export { a } from '../../lib/x';",
      "const m = await import('@/pages/home');",
      "const r = require('node:fs');",
      "import '../../hooks/x';",
    ];
    it.each(flagged)('flags %s', (line) => {
      const specifiers = extractSpecifiers(line);
      expect(specifiers).toHaveLength(1);
      expect(domainImportViolation(importer, specifiers[0] ?? '')).not.toBeNull();
    });

    it('allows imports inside src/domain and ignores commented imports', () => {
      expect(domainImportViolation(importer, '../models/appliance')).toBeNull();
      expect(domainImportViolation(importer, '@/domain/models')).toBeNull();
      expect(extractSpecifiers(stripComments("// import x from 'react';"))).toEqual([]);
    });
  });
});

describe('domain layer browser globals (30.2, 30.6)', () => {
  it('references no browser global in executable code, including via globalThis or self', () => {
    const findings = domainFiles.flatMap((file) => globalFindings(file.relativePath, file.text));
    expect(formatFindings(findings)).toEqual([]);
  });

  describe('matcher self-test', () => {
    const flagged = [
      'const w = window;',
      'document.title = "x";',
      'localStorage.getItem("a");',
      'sessionStorage.clear();',
      'navigator.language;',
      'location.href;',
      'history.back();',
      'indexedDB.open("a");',
      'fetch("/a");',
      'new XMLHttpRequest();',
      'globalThis.window;',
      'globalThis?.localStorage;',
      "self['fetch']('/a');",
      'self.document;',
      'typeof window === "undefined";',
    ];
    it.each(flagged)('flags %s', (code) => {
      expect(globalFindings('sample.ts', code).length).toBeGreaterThan(0);
    });

    it('ignores comments, property names, and unrelated identifiers', () => {
      const safe = [
        '// window document fetch',
        '/* localStorage */ const a = 1;',
        'const x = item.location;',
        'const history2 = [];',
        'const documented = 1;',
      ].join('\n');
      expect(globalFindings('sample.ts', safe)).toEqual([]);
    });
  });
});

describe('presentation layer import rules (design 2.1)', () => {
  it('scans a non-trivial set of component and page files', () => {
    expect(presentationFiles.length).toBeGreaterThan(10);
  });

  it('components and pages import nothing from src/repositories or src/services', () => {
    expect(formatFindings(importFindings(presentationFiles, presentationImportViolation))).toEqual(
      []
    );
  });

  describe('matcher self-test', () => {
    const importer = 'src/components/shared/button.tsx';
    it.each([
      '@/repositories/local-storage',
      '@/services/import-file',
      '../../repositories/x',
      '../../services',
    ])('flags %s', (specifier) => {
      expect(presentationImportViolation(importer, specifier)).not.toBeNull();
    });

    it('allows src/app hooks and src/domain', () => {
      expect(presentationImportViolation(importer, '@/app/hooks')).toBeNull();
      expect(presentationImportViolation(importer, '@/domain/models')).toBeNull();
      expect(presentationImportViolation(importer, 'lucide-react')).toBeNull();
    });
  });
});
