import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Shared helpers for the static source checks in tests/unit/static/.

export const PROJECT_ROOT = process.cwd();

export interface SourceFile {
  /** Path relative to the project root, with forward slashes. */
  relativePath: string;
  text: string;
}

/** Recursively lists files under a project-relative directory, sorted for stable reports. */
export function listFiles(directory: string): string[] {
  const absolute = path.join(PROJECT_ROOT, directory);
  const results: string[] = [];
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...listFiles(relative));
    } else if (entry.isFile()) {
      results.push(relative);
    }
  }
  return results.sort();
}

/** Reads every .ts/.tsx file under a project-relative directory. */
export function readSourceFiles(directory: string): SourceFile[] {
  return listFiles(directory)
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((relativePath) => ({
      relativePath,
      text: readFileSync(path.join(PROJECT_ROOT, relativePath), 'utf8'),
    }));
}

/**
 * Removes // and block comments while keeping string and template literal contents, so a word in
 * a comment is not reported but real code (including string timers) is. Removed characters are
 * replaced by spaces/newlines so line numbers stay stable.
 */
export function stripComments(source: string): string {
  let output = '';
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? '';
    const next = source[index + 1] ?? '';
    if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index += 1;
    } else if (char === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end + 2;
      output += source.slice(index, stop).replace(/[^\n]/g, ' ');
      index = stop;
    } else if (char === "'" || char === '"' || char === '`') {
      let end = index + 1;
      while (end < source.length && source[end] !== char) {
        end += source[end] === '\\' ? 2 : 1;
      }
      output += source.slice(index, end + 1);
      index = end + 1;
    } else {
      output += char;
      index += 1;
    }
  }
  return output;
}

/** 1-based line number of a character offset. */
export function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

export interface Finding {
  file: string;
  line: number;
  match: string;
}

/** Runs a global regex over text and reports each match with its line. */
export function findMatches(file: string, text: string, pattern: RegExp): Finding[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  const findings: Finding[] = [];
  for (const match of text.matchAll(regex)) {
    findings.push({ file, line: lineOf(text, match.index ?? 0), match: match[0] });
  }
  return findings;
}

/** One report line per finding: `path:line  match`. */
export function formatFindings(findings: Finding[]): string[] {
  return findings.map((finding) => `${finding.file}:${finding.line}  ${finding.match.trim()}`);
}

/** Every module specifier of static, dynamic, require, side-effect, and re-export forms. */
export function extractSpecifiers(code: string): string[] {
  const patterns = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1/g,
    /\bimport\s*(['"])([^'"]+)\1/g,
    /\bimport\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g,
    /\brequire\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g,
  ];
  const specifiers: string[] = [];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      if (match[2] !== undefined) specifiers.push(match[2]);
    }
  }
  return specifiers;
}

/**
 * Resolves an import specifier to a project-relative path under src/, or null for packages.
 * Handles the `@/` alias and relative specifiers.
 */
export function resolveSrcSpecifier(importerPath: string, specifier: string): string | null {
  if (specifier === '@' || specifier.startsWith('@/')) {
    return path.posix.join('src', specifier.slice(2));
  }
  if (specifier.startsWith('.')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(importerPath), specifier));
  }
  return null;
}
