/**
 * Pure logic and small helpers for scripts/check-static-serve.mjs (Task 35.3). Kept in a
 * sibling module without side effects so that tests/unit/scripts can import it.
 *
 * Contents: class-token extraction from `src/` (requirement 36.6), selector extraction from the
 * built CSS, request classification (32.1, 36.2), the build-script chain check (36.7), and a
 * static file server that has no rewrite or fallback rule (36.3).
 */
import { createServer } from 'node:http';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

// ---------------------------------------------------------------------------------------------
// Source scanning: static class names in `className` values
// ---------------------------------------------------------------------------------------------

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[\w$]/;
const COMPARISON_BEFORE = /(?:===|!==|==|!=)\s*$/;
const COMPARISON_AFTER = /^\s*(?:===|!==|==|!=)/;

/** Returns the index after the quoted string that starts at `index`. */
function skipQuoted(text, index) {
  const quote = text[index];
  let i = index + 1;
  while (i < text.length && text[i] !== quote) {
    i += text[i] === '\\' ? 2 : 1;
  }
  return i + 1;
}

/** Parses a template literal at `index`; returns its parts and the index after the closing quote. */
function readTemplate(text, index) {
  const parts = [];
  let current = '';
  let i = index + 1;
  while (i < text.length && text[i] !== '`') {
    if (text[i] === '\\') {
      current += text.slice(i, i + 2);
      i += 2;
    } else if (text[i] === '$' && text[i + 1] === '{') {
      const close = findClosing(text, i + 1);
      if (close === -1) return { parts, end: text.length };
      parts.push({ kind: 'static', value: current });
      parts.push({ kind: 'expression', value: text.slice(i + 2, close) });
      current = '';
      i = close + 1;
    } else {
      current += text[i];
      i += 1;
    }
  }
  parts.push({ kind: 'static', value: current });
  return { parts, end: i + 1 };
}

/** Skips a string, template or comment that starts at `index`; returns `index` if none does. */
function skipLiteralOrComment(text, index) {
  const char = text[index];
  if (char === "'" || char === '"') return skipQuoted(text, index);
  if (char === '`') return readTemplate(text, index).end;
  if (char === '/' && text[index + 1] === '/') {
    const newline = text.indexOf('\n', index);
    return newline === -1 ? text.length : newline + 1;
  }
  if (char === '/' && text[index + 1] === '*') {
    const close = text.indexOf('*/', index + 2);
    return close === -1 ? text.length : close + 2;
  }
  return index;
}

/** Returns the index of the bracket that closes the one at `openIndex`, or -1. */
function findClosing(text, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const skipped = skipLiteralOrComment(text, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const char = text[i];
    if (char === '{' || char === '(' || char === '[') depth += 1;
    if (char === '}' || char === ')' || char === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Walks a code fragment and reports every string literal, template static part and free
 * identifier to `sink`. A literal that is the operand of a comparison (`kind !== 'text'`) is not
 * a class list and is skipped. A template static part that touches an interpolation without
 * whitespace (`bg-${tone}`) is reported as `partial`: its edge token is dynamic.
 */
function walkCode(code, sink) {
  let i = 0;
  while (i < code.length) {
    const skipped = skipLiteralOrComment(code, i);
    const char = code[i];
    if (char === "'" || char === '"') {
      const end = skipped;
      const isComparison =
        COMPARISON_BEFORE.test(code.slice(0, i)) || COMPARISON_AFTER.test(code.slice(end));
      if (!isComparison) sink.literal(code.slice(i + 1, end - 1));
      i = end;
    } else if (char === '`') {
      const { parts, end } = readTemplate(code, i);
      parts.forEach((part, index) => {
        if (part.kind === 'expression') {
          walkCode(part.value, sink);
          return;
        }
        const touchesBefore = index > 0 && !/^\s/.test(part.value) && part.value !== '';
        const touchesAfter =
          index < parts.length - 1 && !/\s$/.test(part.value) && part.value !== '';
        sink.literal(part.value, { dropFirst: touchesBefore, dropLast: touchesAfter });
      });
      i = end;
    } else if (skipped !== i) {
      i = skipped;
    } else if (
      IDENT_START.test(char ?? '') &&
      !IDENT_PART.test(code[i - 1] ?? '') &&
      code[i - 1] !== '.'
    ) {
      let end = i + 1;
      while (end < code.length && IDENT_PART.test(code[end] ?? '')) end += 1;
      sink.identifier(code.slice(i, end));
      i = end;
    } else {
      i += 1;
    }
  }
}

/** Finds the `=` of a declaration, skipping a type annotation; returns -1 when there is none. */
function findInitializerStart(text, from) {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const skipped = skipLiteralOrComment(text, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const char = text[i];
    if ('{(['.includes(char ?? '')) depth += 1;
    else if ('})]'.includes(char ?? '')) depth -= 1;
    else if (char === ';' && depth === 0) return -1;
    else if (
      char === '=' &&
      depth === 0 &&
      text[i + 1] !== '=' &&
      text[i + 1] !== '>' &&
      !'!<>='.includes(text[i - 1] ?? ' ')
    ) {
      return i;
    }
    i += 1;
  }
  return -1;
}

/** Returns the end of a statement that starts at `from`: the next `;` outside brackets. */
function findStatementEnd(text, from) {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const skipped = skipLiteralOrComment(text, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const char = text[i];
    if ('{(['.includes(char ?? '')) depth += 1;
    else if ('})]'.includes(char ?? '')) depth -= 1;
    else if (char === ';' && depth <= 0) return i;
    i += 1;
  }
  return text.length;
}

/** Names a file imports with `import { A, B as C } from '...'` (the local names). */
function indexImportedNames(text) {
  const names = new Set();
  for (const match of text.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}\s*from/g)) {
    for (const entry of (match[1] ?? '').split(',')) {
      const local = entry
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (local) names.add(local);
    }
  }
  return names;
}

/** Indexes `const|let|var NAME = <initializer>` declarations of one file by name. */
function indexDeclarations(text, index) {
  const declaration = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(declaration)) {
    const name = match[1];
    const nameEnd = match.index + match[0].length;
    const equals = findInitializerStart(text, nameEnd);
    if (name === undefined || equals === -1) continue;
    const initializer = text.slice(equals + 1, findStatementEnd(text, equals + 1));
    index.set(name, [...(index.get(name) ?? []), initializer]);
  }
}

/** Maps names destructured from an object (`const { border, text } = styles[tone]`) to that object. */
function indexDestructuring(text) {
  const destructured = new Map();
  const pattern = /\b(?:const|let)\s*\{([^}]*)\}\s*=\s*([A-Za-z_$][\w$]*)/g;
  for (const match of text.matchAll(pattern)) {
    for (const entry of (match[1] ?? '').split(',')) {
      const [key, alias] = entry.split(':').map((part) => part.trim().split('=')[0]?.trim() ?? '');
      const local = alias ?? key;
      if (local && key && match[2]) destructured.set(local, { key, source: match[2] });
    }
  }
  return destructured;
}

/** Returns the string literal that follows `key:` in an object-literal initializer, or null. */
function readPropertyLiteral(initializer, key) {
  const match = new RegExp(`(?:^|[\\s{,])${key}\\s*:\\s*(['"\`])`).exec(initializer);
  if (match === null) return null;
  const quoteIndex = match.index + match[0].length - 1;
  if (match[1] === '`') {
    const { parts } = readTemplate(initializer, quoteIndex);
    return parts.map((part) => (part.kind === 'static' ? part.value : ' ')).join('');
  }
  const end = skipQuoted(initializer, quoteIndex);
  return initializer.slice(quoteIndex + 1, end - 1);
}

/** Finds the code of every `className=` value and `cn(...)` call in a file. */
function findClassRegions(text) {
  const regions = [];
  for (const match of text.matchAll(/\bclassName\s*=(?!=)\s*/g)) {
    const start = match.index + match[0].length;
    const char = text[start];
    if (char === '"' || char === "'") {
      regions.push(text.slice(start, skipQuoted(text, start)));
    } else if (char === '{') {
      const close = findClosing(text, start);
      if (close !== -1) regions.push(text.slice(start + 1, close));
    }
  }
  for (const match of text.matchAll(/(?<![\w$.])cn\(/g)) {
    const open = match.index + match[0].length - 1;
    const close = findClosing(text, open);
    if (close !== -1) regions.push(text.slice(open + 1, close));
  }
  return regions;
}

/**
 * Collects the static class tokens of the given source files (requirement 36.6).
 *
 * A token is collected when it is part of a string literal or template static part that sits
 * (a) in a `className="..."` or `className={...}` value, (b) in a `cn(...)` call, or (c) in the
 * initializer of a constant that such a value references, directly or through a destructuring
 * of a constant object (`const { border } = toneStyles[tone]`). Template parts that touch an
 * interpolation (`bg-${tone}`) are dynamic; their edge token is reported in `partialTokens` and
 * not checked.
 *
 * @param {ReadonlyArray<{ path: string, text: string }>} files
 * @returns {{
 *   tokens: Map<string, string[]>,
 *   partialTokens: Array<{ file: string, text: string }>,
 *   literalCount: number
 * }}
 */
export function collectClassTokens(files) {
  const declarationsByFile = new Map();
  for (const file of files) {
    const index = new Map();
    indexDeclarations(file.text, index);
    declarationsByFile.set(file.path, index);
  }
  // A name resolves to a declaration of the same file, or, when the file imports it, to a
  // declaration of that name in any other file. Unrelated same-named locals elsewhere are ignored.
  const lookup = (file, imported, name) => {
    const own = declarationsByFile.get(file.path)?.get(name);
    if (own !== undefined) return own;
    if (!imported.has(name)) return [];
    return files.flatMap((other) => declarationsByFile.get(other.path)?.get(name) ?? []);
  };

  const tokens = new Map();
  const partialTokens = [];
  let literalCount = 0;

  for (const file of files) {
    const destructured = indexDestructuring(file.text);
    const imported = indexImportedNames(file.text);
    const resolved = new Set();
    const addLiteral = (value, flags = {}) => {
      literalCount += 1;
      const words = value.split(/\s+/).filter((word) => word !== '');
      words.forEach((word, position) => {
        const isDroppedFirst = flags.dropFirst === true && position === 0;
        const isDroppedLast = flags.dropLast === true && position === words.length - 1;
        if (isDroppedFirst || isDroppedLast) {
          partialTokens.push({ file: file.path, text: word });
          return;
        }
        tokens.set(word, [...new Set([...(tokens.get(word) ?? []), file.path])]);
      });
    };
    const sink = {
      literal: addLiteral,
      identifier: (name) => {
        if (resolved.has(name)) return;
        resolved.add(name);
        for (const initializer of lookup(file, imported, name)) walkCode(initializer, sink);
        const source = destructured.get(name);
        if (source !== undefined) {
          for (const initializer of lookup(file, imported, source.source)) {
            const literal = readPropertyLiteral(initializer, source.key);
            if (literal !== null) addLiteral(literal);
          }
        }
      },
    };
    for (const region of findClassRegions(file.text)) walkCode(region, sink);
  }
  return { tokens, partialTokens, literalCount };
}

// ---------------------------------------------------------------------------------------------
// Built CSS: class selectors
// ---------------------------------------------------------------------------------------------

function unescapeCssIdentifier(escaped) {
  return escaped.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/gs, (_whole, hex, char) =>
    hex === undefined ? char : String.fromCodePoint(Number.parseInt(hex, 16))
  );
}

/**
 * Returns the set of class names used as selectors in a CSS text, unescaped (so `.hover\:bg-x`
 * yields `hover:bg-x`). Only rule preludes are read, so decimals in declarations (`.5rem`) are
 * not mistaken for classes. Nested rules and at-rule bodies are handled because every
 * `prelude {` is visited.
 *
 * @param {string} css
 * @returns {Set<string>}
 */
export function extractCssClassNames(css) {
  const cleaned = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  const names = new Set();
  for (const rule of cleaned.matchAll(/([^{};]*)\{/g)) {
    const prelude = (rule[1] ?? '').trim();
    if (prelude.startsWith('@')) continue;
    for (const selector of prelude.matchAll(
      /\.((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+)/gs
    )) {
      names.add(unescapeCssIdentifier(selector[1] ?? ''));
    }
  }
  return names;
}

/**
 * Returns the tokens that match no selector and are not in the allowlist.
 *
 * @param {Iterable<string>} tokens
 * @param {ReadonlySet<string>} selectors
 * @param {ReadonlySet<string>} [allowlist]
 * @returns {string[]}
 */
export function findUnmatchedTokens(tokens, selectors, allowlist = new Set()) {
  return [...tokens].filter((token) => !selectors.has(token) && !allowlist.has(token)).sort();
}

// ---------------------------------------------------------------------------------------------
// Request classification (32.1, 36.2)
// ---------------------------------------------------------------------------------------------

const INLINE_PROTOCOLS = new Set(['data:', 'blob:', 'about:']);

/**
 * Classifies one browser request. `kind` is `same-origin`, `inline` (data:, blob:, about:, which
 * do not reach a network) or `violation`. Cross-origin HTTP(S), any non-GET method and any other
 * protocol (ws:, wss:, ftp:) are violations.
 *
 * @param {{ url: string, method: string }} request
 * @param {string} origin The hosting origin, e.g. `http://127.0.0.1:4173`.
 * @returns {{ kind: 'same-origin' | 'inline' | 'violation', violations: string[] }}
 */
export function classifyRequest(request, origin) {
  const label = `${request.method} ${request.url}`;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return { kind: 'violation', violations: [`unparseable URL: ${label}`] };
  }
  if (INLINE_PROTOCOLS.has(url.protocol)) {
    const violations = request.method === 'GET' ? [] : [`non-GET inline request: ${label}`];
    return { kind: violations.length === 0 ? 'inline' : 'violation', violations };
  }
  const violations = [];
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    violations.push(`protocol ${url.protocol} is not HTTP(S): ${label}`);
  } else if (url.origin !== origin) {
    violations.push(`request to another origin (${url.origin}): ${label}`);
  }
  if (request.method !== 'GET') violations.push(`method is not GET: ${label}`);
  return { kind: violations.length === 0 ? 'same-origin' : 'violation', violations };
}

/** Same-origin paths that may answer 404: an old icon path (`index.html` no longer links it; the build does not ship it). */
export const TOLERATED_NOT_FOUND_PATHS = new Set(['/vite.svg']);

/**
 * Checks one response the static server sent. Only 200 is fine, except a 404 for a tolerated path.
 *
 * @param {{ method: string, pathname: string, status: number }} entry
 * @returns {{ violations: string[], tolerated: boolean }}
 */
export function classifyServedResponse(entry) {
  const label = `${entry.method} ${entry.pathname} -> ${entry.status}`;
  if (entry.method !== 'GET')
    return { violations: [`method is not GET: ${label}`], tolerated: false };
  if (entry.status === 200) return { violations: [], tolerated: false };
  if (entry.status === 404 && TOLERATED_NOT_FOUND_PATHS.has(entry.pathname)) {
    return { violations: [], tolerated: true };
  }
  return { violations: [`unexpected response: ${label}`], tolerated: false };
}

// ---------------------------------------------------------------------------------------------
// Build script chain (36.7)
// ---------------------------------------------------------------------------------------------

/**
 * True when the `build` script runs `tsc` before `vite build` joined by `&&`, so that a type
 * error stops the chain with a non-zero status.
 *
 * @param {string | undefined} buildScript
 */
export function buildScriptChainsTscBeforeVite(buildScript) {
  if (typeof buildScript !== 'string') return false;
  const commands = buildScript.split('&&').map((command) => command.trim());
  const tscIndex = commands.findIndex((command) => /^tsc(?:\s|$)/.test(command));
  const viteIndex = commands.findIndex((command) => /^vite\s+build(?:\s|$)/.test(command));
  return tscIndex !== -1 && viteIndex !== -1 && tscIndex < viteIndex;
}

// ---------------------------------------------------------------------------------------------
// Static file server: no rewrite, no fallback (36.3)
// ---------------------------------------------------------------------------------------------

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

/**
 * Maps a request target to a path inside `rootDir`, or returns null. `/` maps to `index.html`;
 * every other path must name a file exactly. Directories, `..` and `.` segments, backslashes,
 * NUL bytes and invalid percent-encoding are rejected, so nothing outside `rootDir` is reachable.
 *
 * @param {string} rootDir Absolute directory that is served.
 * @param {string} requestTarget The raw request target, e.g. `/assets/a.js?x=1`.
 * @returns {string | null}
 */
export function resolveStaticFilePath(rootDir, requestTarget) {
  const rawPath = requestTarget.split(/[?#]/)[0] ?? '';
  if (!rawPath.startsWith('/')) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (decoded === '/') return path.join(rootDir, 'index.html');
  const segments = decoded.slice(1).split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    return null;
  const resolved = path.join(rootDir, ...segments);
  return resolved.startsWith(rootDir + path.sep) ? resolved : null;
}

/**
 * Creates (but does not start) an HTTP server for the files under `rootDir`. Only GET and HEAD
 * are answered; an unknown path is a plain 404 (no `index.html` fallback). Each answered request
 * is appended to `log` as `{ method, pathname, status }`.
 *
 * @param {string} rootDir
 * @param {Array<{ method: string, pathname: string, status: number }>} log
 */
export function createStaticServer(rootDir, log) {
  const root = path.resolve(rootDir);
  return createServer((request, response) => {
    const method = request.method ?? 'GET';
    const target = request.url ?? '/';
    const pathname = target.split(/[?#]/)[0] ?? '/';
    const finish = (status, headers, body) => {
      log.push({ method, pathname, status });
      response.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
      response.end(method === 'HEAD' ? undefined : body);
    };
    const notFound = () =>
      finish(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found');
    if (method !== 'GET' && method !== 'HEAD') {
      finish(
        405,
        { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' },
        'Method not allowed'
      );
      return;
    }
    const filePath = resolveStaticFilePath(root, target);
    if (filePath === null) {
      notFound();
      return;
    }
    lstat(filePath)
      .then((stats) => {
        if (!stats.isFile()) return notFound();
        return readFile(filePath).then((body) => {
          const type =
            CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
          finish(200, { 'Content-Type': type }, body);
        });
      })
      .catch(notFound);
  });
}
