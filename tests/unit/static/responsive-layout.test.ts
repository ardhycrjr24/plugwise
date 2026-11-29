/**
 * Task 30.1: static checks of the responsive and accessibility rules that CSS and class tokens
 * carry (design §11.3, §11.7; requirements 33.4, 34.1–34.5, 34.7). They read source text only.
 * What needs a real layout engine (320 px reflow, pixel target sizes, rendered contrast, axe) is
 * left to the Playwright tasks 33 and 34.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

const css = read('src/styles/index.css');
const componentFiles = [...sourceFiles('src/components'), ...sourceFiles('src/pages')];

describe('stylesheet (design §11.3, §11.7)', () => {
  it('switches the compact layout at 768 px (48rem) and pads scrolling by its height (33.4, 34.2)', () => {
    expect(css).toMatch(/@media \(width < 48rem\)\s*\{\s*:root\s*\{\s*--compact-nav-height: 4rem;/);
    expect(css).toMatch(/--compact-nav-height: 0px;/);
    expect(css).toMatch(/html\s*\{[^}]*scroll-padding-bottom: var\(--compact-nav-height\);/);
  });

  it('draws a visible 2 px focus indicator with the focus token (33.4)', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline: 2px solid var\(--color-focus\);/);
    expect(css).not.toMatch(/outline:\s*(none|0)\b/);
  });

  it('wraps long unbroken text so the page never scrolls horizontally (34.1, design §11.7)', () => {
    expect(css).toMatch(/body\s*\{[^}]*overflow-wrap: anywhere;/);
  });

  it('never hides horizontal overflow at document level (34.1 must be real, not clipped)', () => {
    expect(css).not.toMatch(/overflow-x:\s*hidden/);
  });
});

describe('index.html viewport (34.1, 33.1 reflow)', () => {
  it('does not disable zoom', () => {
    const viewport = /<meta name="viewport" content="([^"]*)"/.exec(read('index.html'))?.[1] ?? '';
    expect(viewport).toContain('width=device-width');
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/);
  });
});

describe('layout class tokens', () => {
  it('keeps the Dashboard in one column below 768 px: no `sm:` multi-column utilities (34.4)', () => {
    const dashboardFiles = [
      ...sourceFiles('src/components/dashboard'),
      'src/pages/dashboard-page.tsx',
    ];
    for (const file of dashboardFiles) {
      expect(read(file), file).not.toMatch(/\bsm:(grid-cols|col-span|flex-row|columns)/);
    }
  });

  it('keeps the modal inside the viewport and scrolls its content (34.7)', () => {
    const modal = read('src/components/shared/modal.tsx');
    // The overlay has p-4 (2 rem in total), so the dialog may use at most 100dvh - 2rem.
    expect(modal).toContain('max-h-[calc(100dvh-2rem)]');
    expect(modal).toContain('overflow-y-auto');
    expect(modal).toContain('w-full');
  });

  it('allows only the compact nav, the skip link and the modal overlay to be fixed (33.4)', () => {
    const allowed = new Set([
      'src/components/layout/compact-nav.tsx',
      'src/components/layout/skip-link.tsx',
      'src/components/shared/modal.tsx',
    ]);
    for (const file of componentFiles) {
      const code = read(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const hasFixedOrSticky = /(^|[\s"'`:])(fixed|sticky)(?=[\s"'`])/.test(code);
      expect(hasFixedOrSticky && !allowed.has(file) ? file : null).toBeNull();
    }
  });

  it('gives main the compact-nav height as bottom padding (33.4, design §11.3)', () => {
    expect(read('src/components/layout/app-shell.tsx')).toContain(
      'pb-[calc(var(--compact-nav-height)+1.5rem)] md:pb-6'
    );
  });

  it('centres every page in one shared container: 1200 px max, 16/24/32 px padding (34.1, §8.1)', () => {
    const container = read('src/components/layout/page-container.tsx');
    expect(container).toContain("'mx-auto w-full max-w-300 px-4 md:px-6 lg:px-8'");
    for (const file of [
      'src/components/layout/app-shell.tsx',
      'src/components/layout/app-header.tsx',
      'src/components/layout/global-banners.tsx',
    ]) {
      expect(read(file), file).toContain('<PageContainer');
    }
  });

  it('lays the Dashboard summary out as 1, 2 and 4 columns from md and lg (34.4)', () => {
    expect(read('src/components/dashboard/summary-cards.tsx')).toContain(
      'grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4'
    );
  });

  it('puts every visible data table inside a ScrollRegion (34.5)', () => {
    for (const file of componentFiles) {
      const text = read(file);
      for (const table of text.matchAll(/<table\b([^>]*)>/g)) {
        if (/sr-only/.test(table[1] ?? '')) continue;
        expect(text, file).toContain('<ScrollRegion');
      }
    }
  });

  it('makes ScrollRegion a labelled, focusable, horizontally scrolling region (34.5)', () => {
    const region = read('src/components/shared/scroll-region.tsx');
    expect(region).toContain('role="region"');
    expect(region).toContain('aria-label={label}');
    expect(region).toContain('tabIndex={0}');
    expect(region).toContain('overflow-x-auto');
  });
});

describe('target sizes (34.3, design §11.7)', () => {
  const tenRem = /\bmin-h-10\b/;

  it.each([
    ['src/components/shared/button.tsx', [tenRem, /\bmin-w-10\b/]],
    ['src/components/shared/icon-button.tsx', [tenRem, /\bmin-w-10\b/]],
    ['src/components/shared/field-styles.ts', [tenRem]],
    ['src/components/shared/checkbox.tsx', [tenRem, /\bh-6 w-6\b/]],
    ['src/components/dashboard/route-links.ts', [tenRem, /\bmin-w-10\b/]],
    ['src/components/layout/primary-nav.tsx', [tenRem]],
    ['src/components/appliances/formula-reveal.tsx', [tenRem]],
  ] as const)('%s declares its minimum target size', (file, patterns) => {
    const text = read(file);
    for (const pattern of patterns) {
      expect(text).toMatch(pattern);
    }
  });

  it('gives each compact-nav link the full 4 rem bar height', () => {
    expect(read('src/components/layout/compact-nav.tsx')).toContain('h-(--compact-nav-height)');
    expect(read('src/components/layout/compact-nav.tsx')).toContain('flex h-full');
  });
});
