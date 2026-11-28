import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { listFiles } from '../support/source-scan';

// Requirement 36.10 (D-13): lowercase letters, digits, and hyphens, plus extension suffixes.
const KEBAB_CASE_FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)+$/;

function isKebabCaseFileName(fileName: string): boolean {
  return KEBAB_CASE_FILE_NAME.test(fileName);
}

function violations(files: string[]): string[] {
  return files.filter((file) => !isKebabCaseFileName(path.posix.basename(file)));
}

describe('kebab-case file names (36.10)', () => {
  it('src/ has only kebab-case file names', () => {
    const files = listFiles('src');
    expect(files.length).toBeGreaterThan(50);
    expect(violations(files)).toEqual([]);
  });

  it('tests/ has only kebab-case file names', () => {
    const files = listFiles('tests');
    expect(files.length).toBeGreaterThan(50);
    expect(violations(files)).toEqual([]);
  });

  describe('matcher self-test', () => {
    it.each([
      'app-state-provider.tsx',
      'appliance-card.test.tsx',
      'energy.ts',
      'prd-workflow.spec.ts',
      'index.css',
      'v2-import.test.ts',
    ])('accepts %s', (name) => {
      expect(isKebabCaseFileName(name)).toBe(true);
    });

    it.each([
      'AppStateProvider.tsx',
      'app_state.ts',
      'App.tsx',
      'appCard.ts',
      'double--dash.ts',
      '-leading.ts',
      'trailing-.ts',
      'no-extension',
      '.DS_Store',
    ])('rejects %s', (name) => {
      expect(isKebabCaseFileName(name)).toBe(false);
    });

    it('reports a violating path', () => {
      expect(violations(['src/app/contexts/AppStateProvider.tsx', 'src/app/ok.ts'])).toEqual([
        'src/app/contexts/AppStateProvider.tsx',
      ]);
    });
  });
});
