import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildScriptChainsTscBeforeVite,
  classifyRequest,
  classifyServedResponse,
  collectClassTokens,
  createStaticServer,
  extractCssClassNames,
  findUnmatchedTokens,
  resolveStaticFilePath,
  type ServedRequest,
} from '../../../scripts/static-serve-lib.mjs';

// Task 35.3: the pure logic behind scripts/check-static-serve.mjs (36.2, 36.3, 36.6, 36.7, 32.1).

const ORIGIN = 'http://127.0.0.1:4000';

function tokensOf(...sources: string[]): string[] {
  const files = sources.map((text, index) => ({ path: `src/file-${index}.tsx`, text }));
  return [...collectClassTokens(files).tokens.keys()].sort();
}

describe('collectClassTokens (36.6)', () => {
  it('reads className strings, className expressions and cn() calls', () => {
    const source = `
      const a = <div className="card px-3" />;
      const b = <div className={'flex gap-2'} />;
      const c = <div className={cn('text-sm', isOn ? 'font-bold' : 'font-light', other && 'underline')} />;
    `;
    expect(tokensOf(source)).toEqual(
      ['card', 'font-bold', 'font-light', 'flex', 'gap-2', 'px-3', 'text-sm', 'underline'].sort()
    );
  });

  it('skips comparison operands and ignores strings outside class values', () => {
    const source = `
      const label = 'Not a class';
      const a = <div className={cn(kind !== 'text' && 'text-ink-muted', 'text' === kind && 'x-y')} />;
    `;
    expect(tokensOf(source)).toEqual(['text-ink-muted', 'x-y']);
  });

  it('follows a constant of the same file and an imported constant of another file', () => {
    const styles = `export const FIELD_CLASS = 'rounded-md border-line';`;
    const page = `
      import { FIELD_CLASS } from './styles';
      const LOCAL = 'p-4';
      const a = <input className={cn(FIELD_CLASS, LOCAL)} />;
    `;
    expect(tokensOf(styles, page)).toEqual(['border-line', 'p-4', 'rounded-md']);
  });

  it('does not follow a same-named constant of a file that does not import it', () => {
    const other = `const LOCAL = 'unrelated-token';`;
    const page = `const a = <p className={LOCAL} />;`;
    expect(tokensOf(other, page)).toEqual([]);
  });

  it('follows a record lookup and a destructured property', () => {
    const source = `
      const variants = { primary: 'bg-primary', ghost: 'bg-ghost' };
      const tones = { info: { border: 'border-accent', name: 'Information' } };
      function A() {
        const { border } = tones[tone];
        return <div className={cn(variants[v], border)} />;
      }
    `;
    expect(tokensOf(source)).toEqual(['bg-ghost', 'bg-primary', 'border-accent']);
  });

  it('keeps the static parts of a template and reports tokens that touch an interpolation', () => {
    const source =
      'const a = <p className={`${CELL} text-right bg-${tone} mt-2`} />; const CELL = "px-3";';
    const result = collectClassTokens([{ path: 'src/a.tsx', text: source }]);
    expect([...result.tokens.keys()].sort()).toEqual(['mt-2', 'px-3', 'text-right']);
    expect(result.partialTokens.map((part) => part.text)).toEqual(['bg-']);
  });
});

describe('extractCssClassNames', () => {
  it('unescapes variants, slashes, brackets and hex escapes, including nested rules', () => {
    const css = `
      /* .commented { } */
      @layer utilities {
        .card{padding:.5rem}
        .hover\\:bg-surface-2{&:hover{background:red}}
        .w-1\\/2,.md\\:grid-cols-\\[auto_1fr\\]{width:50%}
        .\\32xl\\:p-4{margin:0}
        .a:is(.b,.c)::before{content:".not-a-class"}
      }
      @media (min-width:48rem){.md\\:block{display:block}}
    `;
    const names = extractCssClassNames(css);
    expect([...names].sort()).toEqual(
      [
        '2xl:p-4',
        'a',
        'b',
        'c',
        'card',
        'hover:bg-surface-2',
        'md:block',
        'md:grid-cols-[auto_1fr]',
        'w-1/2',
      ].sort()
    );
    expect(names.has('5rem')).toBe(false);
    expect(names.has('not-a-class')).toBe(false);
  });
});

describe('findUnmatchedTokens', () => {
  const selectors = new Set(['card', 'hover:bg-x']);

  it('reports a class token that has no selector', () => {
    expect(findUnmatchedTokens(['card', 'bg-missing', 'hover:bg-x'], selectors)).toEqual([
      'bg-missing',
    ]);
  });

  it('accepts a token only when it is allowlisted', () => {
    expect(findUnmatchedTokens(['marker'], selectors, new Set(['marker']))).toEqual([]);
    expect(findUnmatchedTokens(['marker'], selectors)).toEqual(['marker']);
  });
});

describe('classifyRequest (32.1)', () => {
  it('accepts a same-origin GET', () => {
    expect(classifyRequest({ url: `${ORIGIN}/assets/a.js`, method: 'GET' }, ORIGIN)).toEqual({
      kind: 'same-origin',
      violations: [],
    });
  });

  it('flags a request to another origin, including another port and scheme', () => {
    for (const url of [
      'https://example.com/a.js',
      'http://127.0.0.1:4001/a.js',
      'https://127.0.0.1:4000/a.js',
    ]) {
      const result = classifyRequest({ url, method: 'GET' }, ORIGIN);
      expect(result.kind).toBe('violation');
      expect(result.violations[0]).toContain('another origin');
    }
  });

  it('flags a non-GET request to the hosting origin', () => {
    const result = classifyRequest({ url: `${ORIGIN}/api`, method: 'POST' }, ORIGIN);
    expect(result.kind).toBe('violation');
    expect(result.violations).toEqual([`method is not GET: POST ${ORIGIN}/api`]);
  });

  it('flags WebSocket URLs and reports data: URLs as inline', () => {
    expect(classifyRequest({ url: 'ws://127.0.0.1:4000/socket', method: 'GET' }, ORIGIN).kind).toBe(
      'violation'
    );
    expect(classifyRequest({ url: 'data:image/png;base64,AAAA', method: 'GET' }, ORIGIN).kind).toBe(
      'inline'
    );
    expect(classifyRequest({ url: 'not a url', method: 'GET' }, ORIGIN).kind).toBe('violation');
  });
});

describe('classifyServedResponse', () => {
  it('tolerates only a 404 for /vite.svg', () => {
    expect(classifyServedResponse({ method: 'GET', pathname: '/vite.svg', status: 404 })).toEqual({
      violations: [],
      tolerated: true,
    });
    expect(
      classifyServedResponse({ method: 'GET', pathname: '/other.svg', status: 404 }).violations
    ).toHaveLength(1);
    expect(
      classifyServedResponse({ method: 'GET', pathname: '/', status: 200 }).violations
    ).toEqual([]);
    expect(
      classifyServedResponse({ method: 'POST', pathname: '/', status: 200 }).violations
    ).toHaveLength(1);
  });
});

describe('buildScriptChainsTscBeforeVite (36.7)', () => {
  it('requires tsc before vite build joined by &&', () => {
    expect(buildScriptChainsTscBeforeVite('tsc && vite build')).toBe(true);
    expect(buildScriptChainsTscBeforeVite('vite build && tsc')).toBe(false);
    expect(buildScriptChainsTscBeforeVite('tsc ; vite build')).toBe(false);
    expect(buildScriptChainsTscBeforeVite('vite build')).toBe(false);
    expect(buildScriptChainsTscBeforeVite(undefined)).toBe(false);
  });
});

describe('resolveStaticFilePath (36.3)', () => {
  const root = path.resolve('/srv/dist');

  it('maps / to index.html and a file path to that file, ignoring query and hash', () => {
    expect(resolveStaticFilePath(root, '/')).toBe(path.join(root, 'index.html'));
    expect(resolveStaticFilePath(root, '/assets/a.js?x=1')).toBe(path.join(root, 'assets', 'a.js'));
  });

  it('rejects traversal, directories, backslashes, NUL bytes and bad encoding', () => {
    for (const target of [
      '/../package.json',
      '/assets/../../package.json',
      '/%2e%2e/package.json',
      '/%2E%2E%2Fpackage.json',
      '/assets/',
      '/a//b',
      '/a\\b',
      '/a%00b',
      '/%E0%A4%A',
      'relative',
    ]) {
      expect(resolveStaticFilePath(root, target), target).toBeNull();
    }
  });
});

describe('createStaticServer: no rewrite or fallback (36.3)', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  async function start(): Promise<{ port: number; log: ServedRequest[] }> {
    const parent = mkdtempSync(path.join(tmpdir(), 'plugwise-static-lib-test-'));
    const dist = path.join(parent, 'dist');
    mkdirSync(path.join(dist, 'assets'), { recursive: true });
    writeFileSync(path.join(dist, 'index.html'), '<div id="root"></div>');
    writeFileSync(path.join(dist, 'assets', 'a.js'), 'export {}');
    writeFileSync(path.join(parent, 'secret.txt'), 'outside dist');
    const log: ServedRequest[] = [];
    const server: Server = createStaticServer(dist, log);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => {
      server.close();
      rmSync(parent, { recursive: true, force: true });
    });
    return { port: (server.address() as AddressInfo).port, log };
  }

  function raw(
    port: number,
    target: string,
    method = 'GET'
  ): Promise<{ status: number; body: string; type: string }> {
    return new Promise((resolve, reject) => {
      const request = httpRequest({ host: '127.0.0.1', port, path: target, method }, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += String(chunk)));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body,
            type: String(response.headers['content-type']),
          })
        );
      });
      request.on('error', reject);
      request.end();
    });
  }

  it('serves files, answers 404 for every other path and never falls back to index.html', async () => {
    const { port, log } = await start();
    expect(await raw(port, '/')).toMatchObject({ status: 200, body: '<div id="root"></div>' });
    expect(await raw(port, '/assets/a.js')).toMatchObject({
      status: 200,
      type: 'text/javascript; charset=utf-8',
    });
    for (const target of ['/dashboard', '/appliances', '/assets/', '/missing.html']) {
      const result = await raw(port, target);
      expect(result.status, target).toBe(404);
      expect(result.body).not.toContain('id="root"');
    }
    expect(log.map((entry) => `${entry.pathname} ${entry.status}`)).toEqual([
      '/ 200',
      '/assets/a.js 200',
      '/dashboard 404',
      '/appliances 404',
      '/assets/ 404',
      '/missing.html 404',
    ]);
  });

  it('blocks path traversal to a file outside the served directory', async () => {
    const { port } = await start();
    for (const target of [
      '/../secret.txt',
      '/assets/../../secret.txt',
      '/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
    ]) {
      const result = await raw(port, target);
      expect(result.status, target).toBe(404);
      expect(result.body).not.toContain('outside dist');
    }
  });

  it('answers only GET and HEAD', async () => {
    const { port } = await start();
    expect((await raw(port, '/', 'POST')).status).toBe(405);
    expect((await raw(port, '/', 'HEAD')).status).toBe(200);
  });
});
