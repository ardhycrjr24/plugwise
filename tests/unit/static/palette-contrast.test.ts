/**
 * Task 30.2: recomputes the palette contrast table of design §8.6 from the real `@theme` tokens in
 * `src/styles/index.css`, so a palette edit cannot silently break WCAG 2.2 AA (requirements 33.2, 33.4).
 *
 * Scope: this is a token/static check. It reads the CSS custom properties and the Tailwind classes in
 * the sources, and applies the WCAG 2.x relative-luminance formula. It does not render anything, so
 * contrast as painted in a browser (opacity, filters, anti-aliasing) is left to the Playwright axe
 * suite (Task 34.1).
 *
 * Thresholds: normal text 4.5:1 (1.4.3). No text in the app is "large" (>= 24 px, or >= 18.66 px bold)
 * only by virtue of its size being relied on, so no pair uses the 3:1 large-text allowance. Non-text
 * UI components, graphical objects and the focus indicator need 3:1 (1.4.11, 2.4.11/33.4).
 *
 * Color syntax: the stylesheet uses 3- and 6-digit hex tokens only. Any other syntax in a
 * `--color-*` token (rgb(), oklch(), color-mix(), alpha hex) makes the parser throw, so a palette edit
 * to an unsupported syntax fails loudly instead of being skipped.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Rgb = readonly [number, number, number];

const NORMAL_TEXT_MIN = 4.5;
const NON_TEXT_MIN = 3;
/** Tailwind `brightness-110` (the hover state of filled buttons). */
const HOVER_BRIGHTNESS = 1.1;
/** `bg-black/70` on the modal overlay (modal.tsx). */
const OVERLAY_ALPHA = 0.7;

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

function parseHex(value: string): Rgb {
  const hex = value.trim();
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex);
  if (!match?.[1]) throw new Error(`Unsupported color syntax "${value}" (only #rgb and #rrggbb)`);
  const digits =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : match[1];
  return [
    parseInt(digits.slice(0, 2), 16),
    parseInt(digits.slice(2, 4), 16),
    parseInt(digits.slice(4, 6), 16),
  ];
}

function channelLuminance(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([red, green, blue]: Rgb): number {
  return (
    0.2126 * channelLuminance(red) +
    0.7152 * channelLuminance(green) +
    0.0722 * channelLuminance(blue)
  );
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Browsers composite alpha in gamma-encoded sRGB, so blend the 0-255 channels directly. */
function blend(foreground: Rgb, background: Rgb, alpha: number): Rgb {
  return [
    Math.round(foreground[0] * alpha + background[0] * (1 - alpha)),
    Math.round(foreground[1] * alpha + background[1] * (1 - alpha)),
    Math.round(foreground[2] * alpha + background[2] * (1 - alpha)),
  ];
}

/** CSS `filter: brightness(k)` multiplies each sRGB channel and clamps. */
function brighten(color: Rgb, factor: number): Rgb {
  return [
    Math.min(255, Math.round(color[0] * factor)),
    Math.min(255, Math.round(color[1] * factor)),
    Math.min(255, Math.round(color[2] * factor)),
  ];
}

const css = read('src/styles/index.css');
const themeBlock = /@theme\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const tokens = new Map<string, Rgb>();
for (const match of themeBlock.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) {
  const [, name, value] = match;
  if (name && value) tokens.set(name, parseHex(value));
}

function token(name: string): Rgb {
  const color = tokens.get(name);
  if (!color) throw new Error(`Missing --color-${name} in src/styles/index.css`);
  return color;
}

function ratio(foreground: string, background: string): number {
  return contrastRatio(token(foreground), token(background));
}

const sources = [...sourceFiles('src/components'), ...sourceFiles('src/pages')];
const sourceText = sources.map((file) => read(file)).join('\n');

function expectUsage(file: string, snippet: string): void {
  expect(read(file), `${file} should contain "${snippet}"`).toContain(snippet);
}

const SURFACES = ['surface-0', 'surface-1', 'surface-2'] as const;

describe('contrast helper self-check', () => {
  it('gives 21:1 for black on white and 1:1 for identical colors', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([18, 52, 86], [18, 52, 86])).toBeCloseTo(1, 10);
  });

  it('gives about 4.48:1 for #777777 on white (just under 4.5) and 4.6 for #767676', () => {
    expect(contrastRatio(parseHex('#777777'), [255, 255, 255])).toBeCloseTo(4.48, 2);
    expect(contrastRatio(parseHex('#767676'), [255, 255, 255])).toBeCloseTo(4.54, 2);
  });

  it('is symmetric and parses 3-digit hex', () => {
    expect(contrastRatio(parseHex('#fff'), parseHex('#000'))).toBeCloseTo(21, 5);
    expect(contrastRatio(parseHex('#0b1017'), parseHex('#f1f5f9'))).toBe(
      contrastRatio(parseHex('#f1f5f9'), parseHex('#0b1017'))
    );
  });

  it('rejects syntaxes it cannot convert instead of skipping them', () => {
    expect(() => parseHex('oklch(0.7 0.1 80)')).toThrow(/Unsupported color syntax/);
    expect(() => parseHex('#11223344')).toThrow(/Unsupported color syntax/);
  });

  it('blends alpha and brightness as browsers do', () => {
    expect(blend([0, 0, 0], [100, 200, 50], 0.7)).toEqual([30, 60, 15]);
    expect(brighten([200, 100, 0], 1.1)).toEqual([220, 110, 0]);
    expect(brighten([250, 250, 250], 1.1)).toEqual([255, 255, 255]);
  });
});

describe('design §8.6 tokens are read from the stylesheet', () => {
  it('finds every token of the palette', () => {
    expect([...tokens.keys()].sort()).toEqual(
      [
        'accent',
        'danger',
        'focus',
        'ink',
        'ink-muted',
        'line',
        'line-strong',
        'on-primary',
        'primary',
        'success',
        'surface-0',
        'surface-1',
        'surface-2',
      ].sort()
    );
  });

  it('matches the documented values of §8.6 for the ratios that the design table lists', () => {
    expect(ratio('ink', 'surface-0')).toBeCloseTo(17.42, 1);
    expect(ratio('on-primary', 'primary')).toBeCloseTo(9.57, 1);
  });
});

describe('text contrast, normal text >= 4.5:1 (1.4.3, requirement 33.2)', () => {
  const textColors = [
    ['ink', 'src/components/shared/field-styles.ts', 'text-ink'],
    ['ink-muted', 'src/components/shared/field-styles.ts', 'placeholder:text-ink-muted'],
    ['danger', 'src/components/shared/banner.tsx', "text: 'text-danger'"],
    ['success', 'src/components/shared/change-indicator.tsx', 'text-success'],
    ['accent', 'src/pages/not-found-page.tsx', 'text-accent underline'],
    ['primary', 'src/components/shared/banner.tsx', "text: 'text-primary'"],
  ] as const;

  // Page background (surface-0), cards/modal/banners (surface-1), inputs and hover rows (surface-2).
  for (const [color, file, snippet] of textColors) {
    for (const surface of SURFACES) {
      it(`${color} text on ${surface}`, () => {
        expectUsage(file, snippet);
        expect(ratio(color, surface)).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
      });
    }
  }

  it('on-primary on primary: primary Button, skip link and route link', () => {
    expectUsage('src/components/shared/button.tsx', 'bg-primary text-on-primary');
    expectUsage('src/components/layout/skip-link.tsx', 'focus:bg-primary');
    expectUsage(
      'src/components/dashboard/route-links.ts',
      'bg-primary px-4 py-2 font-medium text-on-primary'
    );
    expect(ratio('on-primary', 'primary')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
  });

  it('surface-0 on danger: destructive Button and IconButton', () => {
    expectUsage('src/components/shared/button.tsx', 'bg-danger text-surface-0');
    expectUsage('src/components/shared/icon-button.tsx', 'bg-danger text-surface-0');
    expect(ratio('surface-0', 'danger')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
  });

  it('danger on surface-1 and on the surface-2 hover fill: outlined destructive Button (text and border)', () => {
    expectUsage(
      'src/components/shared/button.tsx',
      'border border-danger bg-surface-1 text-danger hover:bg-surface-2'
    );
    expect(ratio('danger', 'surface-1')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
    expect(ratio('danger', 'surface-2')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
    expect(ratio('danger', 'surface-1')).toBeGreaterThanOrEqual(NON_TEXT_MIN);
  });
  it('hover brightness(1.1) on filled buttons keeps text >= 4.5:1 (filter lightens text and fill)', () => {
    expectUsage(
      'src/components/shared/button.tsx',
      'bg-primary text-on-primary hover:brightness-110'
    );
    expectUsage(
      'src/components/shared/button.tsx',
      'bg-danger text-surface-0 hover:brightness-110'
    );
    expect(
      contrastRatio(
        brighten(token('on-primary'), HOVER_BRIGHTNESS),
        brighten(token('primary'), HOVER_BRIGHTNESS)
      )
    ).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
    expect(
      contrastRatio(
        brighten(token('surface-0'), HOVER_BRIGHTNESS),
        brighten(token('danger'), HOVER_BRIGHTNESS)
      )
    ).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
  });

  it('secondary and ghost variants: ink on surface-2 and on the surface-1 / surface-2 hover fills', () => {
    expectUsage('src/components/shared/button.tsx', 'bg-surface-2 text-ink hover:bg-surface-1');
    expectUsage('src/components/shared/button.tsx', 'text-ink hover:bg-surface-2');
    expect(ratio('ink', 'surface-2')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
    expect(ratio('ink', 'surface-1')).toBeGreaterThanOrEqual(NORMAL_TEXT_MIN);
  });
});

describe('non-text contrast >= 3:1 (1.4.11, requirements 33.2, 33.4)', () => {
  for (const surface of SURFACES) {
    it(`line-strong control and input borders on ${surface}`, () => {
      expectUsage('src/components/shared/field-styles.ts', 'border-line-strong bg-surface-2');
      expectUsage('src/components/shared/button.tsx', 'border-line-strong bg-surface-2');
      expect(ratio('line-strong', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });

    it(`danger invalid-field border and error banner bar on ${surface}`, () => {
      expectUsage('src/components/shared/field-styles.ts', 'aria-invalid:border-danger');
      expect(ratio('danger', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });

    it(`primary current-page bar, warning bar, checkbox and chart bars on ${surface}`, () => {
      expectUsage('src/components/layout/primary-nav.tsx', 'border-primary font-semibold text-ink');
      expectUsage('src/components/layout/compact-nav.tsx', 'border-primary font-semibold text-ink');
      expectUsage('src/components/shared/checkbox.tsx', 'accent-primary');
      expectUsage('src/components/dashboard/cost-distribution-chart.tsx', 'var(--color-primary)');
      expect(ratio('primary', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });

    it(`accent info bar and chart bars on ${surface}`, () => {
      expectUsage('src/components/dashboard/energy-by-appliance-chart.tsx', 'var(--color-accent)');
      expect(ratio('accent', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });

    it(`success success bar and chart bars on ${surface}`, () => {
      expectUsage('src/components/dashboard/category-comparison-chart.tsx', 'var(--color-success)');
      expect(ratio('success', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });

    it(`focus indicator (2 px solid, 2 px offset) on ${surface} (33.4)`, () => {
      expect(css).toMatch(
        /:focus-visible\s*\{\s*outline: 2px solid var\(--color-focus\);\s*outline-offset: 2px;/
      );
      expect(ratio('focus', surface)).toBeGreaterThanOrEqual(NON_TEXT_MIN);
    });
  }

  it('the offset keeps the focus ring off the amber and red fills, so surfaces are the adjacent colors', () => {
    // outline-offset 2px leaves a gap showing the surface behind the control, never the button fill.
    expect(css).toMatch(/outline-offset: 2px;/);
  });

  it('modal overlay (bg-black/70) darkens the page; the modal text sits on solid surface-1, not on the overlay', () => {
    expectUsage('src/components/shared/modal.tsx', 'bg-black/70');
    expectUsage('src/components/shared/modal.tsx', 'border border-line bg-surface-1 p-6 text-ink');
    const overlaid = blend([0, 0, 0], token('surface-0'), OVERLAY_ALPHA);
    // Method: sRGB channel blend 0.7 * black + 0.3 * surface-0. Nothing on the overlay carries meaning.
    expect(relativeLuminance(overlaid)).toBeLessThan(relativeLuminance(token('surface-0')));
  });
});

describe('palette coverage of the sources', () => {
  const colorUtility =
    /(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border|outline|ring|fill|stroke|divide|placeholder|accent|from|via|to|decoration|caret)-([a-z0-9-]+)(?:\/\d+)?(?![\w-])/g;

  // Tokens covered by an asserted pair above, mapped to where they are asserted.
  const assertedTokens = new Set([
    'ink',
    'ink-muted',
    'danger',
    'success',
    'accent',
    'primary',
    'on-primary',
    'surface-0',
    'surface-1',
    'surface-2',
    'line-strong',
    'focus',
  ]);

  // Explicit exemptions (documented in the file header of the report for Task 30.2).
  const exemptTokens: Record<string, string> = {
    line: 'decorative dividers and card/modal/nav outlines only (design §8.6); every control it frames has its own text label, fill or line-strong border',
  };

  const nonPaletteWords = new Set([
    'xs',
    'sm',
    'base',
    'lg',
    'xl',
    '2xl',
    '3xl',
    '4xl',
    'left',
    'right',
    'center',
    'start',
    'end',
    'transparent',
    'current',
    'inherit',
    'balance',
    'wrap',
    'nowrap',
    'pretty',
    'clip',
    'ellipsis',
    'b',
    't',
    'l',
    'r',
    'x',
    'y',
    '0',
    '2',
    '4',
    'solid',
    'dashed',
    'collapse',
    'separate',
    'spacing',
    'black',
  ]);

  it('every color token used in a text/bg/border/fill/accent utility is asserted or exempt', () => {
    const used = new Set<string>();
    for (const match of sourceText.matchAll(colorUtility)) {
      const name = match[1];
      if (name && (tokens.has(name) || !nonPaletteWords.has(name))) used.add(name);
    }
    const unexplained = [...used].filter(
      (name) => tokens.has(name) && !assertedTokens.has(name) && !(name in exemptTokens)
    );
    expect(unexplained).toEqual([]);
    for (const name of assertedTokens) expect(tokens.has(name)).toBe(true);
    for (const name of Object.keys(exemptTokens)) expect(tokens.has(name)).toBe(true);
    // Sanity: the scan really finds the tokens we know are used.
    for (const name of ['ink', 'ink-muted', 'primary', 'line', 'surface-1']) {
      expect(used.has(name)).toBe(true);
    }
  });

  it('uses no color outside the palette: no Tailwind default palette color, no hex literal, one alpha class', () => {
    const defaultPalette =
      /(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border|outline|ring|fill|stroke|divide|placeholder|accent)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white)(?:-\d+)?(?![\w-])/g;
    expect(sourceText.match(defaultPalette) ?? []).toEqual([]);
    expect(sourceText.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    const alphaClasses = new Set(sourceText.match(/(?:text|bg|border)-[a-z0-9-]+\/\d+/g) ?? []);
    expect([...alphaClasses]).toEqual(['bg-black/70']);
  });

  it('disabled controls use opacity-60 and are exempt from 1.4.3 (inactive user interface components)', () => {
    expectUsage('src/components/shared/button.tsx', 'disabled:opacity-60');
    expectUsage('src/components/shared/field-styles.ts', 'disabled:opacity-60');
  });
});
