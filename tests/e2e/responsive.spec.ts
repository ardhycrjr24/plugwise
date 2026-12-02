import { expect, test, type Locator, type Page } from '@playwright/test';
import { addAppliance, openPage, summaryRegion } from './support';

// Requirement 34: responsive layout, checked in Chromium at the widths the criteria name.
const WIDTHS = [320, 375, 767, 768, 1024, 1280, 1920] as const;
const VIEWPORT_HEIGHT = 800;
const COMPACT_WIDTH = 767;
const FULL_WIDTH = 768;
const PRIMARY_PAGES = ['Dashboard', 'Appliances', 'Simulator', 'Scenarios', 'Settings'] as const;
type PrimaryPage = (typeof PRIMARY_PAGES)[number];
const HASH_OF: Record<PrimaryPage, string> = {
  Dashboard: '#/dashboard',
  Appliances: '#/appliances',
  Simulator: '#/simulator',
  Scenarios: '#/scenarios',
  Settings: '#/settings',
};
const NOT_FOUND_HASH = '#/nowhere';
// Sub-pixel layout rounding only; a real two-column layout differs by hundreds of pixels.
const LAYOUT_TOLERANCE_PX = 2;

function compactNav(page: Page): Locator {
  return page.locator('nav[aria-label="Primary (compact)"]');
}

// The full navigation is `hidden md:block`, so it has no accessible role below 768 px; address it
// by its label to assert that it is really not displayed.
function fullNav(page: Page): Locator {
  return page.locator('nav[aria-label="Primary"]');
}

async function resize(page: Page, width: number, height = VIEWPORT_HEIGHT): Promise<void> {
  await page.setViewportSize({ width, height });
}

async function gotoHash(page: Page, hash: string, heading: string): Promise<void> {
  await page.goto(`/${hash}`);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

interface Overflow {
  scrollWidth: number;
  innerWidth: number;
  widest: string[];
}

/** Document scroll width, plus the elements that stick out past the viewport, for the failure message. */
async function measureOverflow(page: Page): Promise<Overflow> {
  return page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const widest = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((element) => element.getBoundingClientRect().right > viewportWidth + 0.5)
      .slice(0, 5)
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`.slice(0, 120));
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: viewportWidth,
      widest,
    };
  });
}

async function expectNoHorizontalScroll(page: Page, context: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const { scrollWidth, innerWidth } = await measureOverflow(page);
        return scrollWidth <= innerWidth;
      },
      { message: `${context}: scrollWidth <= innerWidth`, timeout: 3000 }
    )
    .toBe(true);
  const overflow = await measureOverflow(page);
  expect(overflow.scrollWidth, `${context}: ${overflow.widest.join(' | ')}`).toBeLessThanOrEqual(
    overflow.innerWidth
  );
}

async function visitAllPages(page: Page, width: number, label: string): Promise<void> {
  for (const name of PRIMARY_PAGES) {
    await gotoHash(page, HASH_OF[name], name);
    await expectNoHorizontalScroll(page, `${label}: ${name} at ${width}px`);
  }
  await gotoHash(page, NOT_FOUND_HASH, 'Page not found');
  await expectNoHorizontalScroll(page, `${label}: not-found page at ${width}px`);
}

// 34.1: five pages and the not-found page, Demo_Data, every named width.
for (const width of WIDTHS) {
  test(`no horizontal document scroll at ${width}px on every page with Demo_Data (34.1)`, async ({
    page,
  }) => {
    await resize(page, width);
    await visitAllPages(page, width, 'Demo_Data');
  });
}

// 34.1 / 34.5: unbreakable long names must wrap or scroll inside their own container.
const LONG_NAME = `W${'m'.repeat(88)}`;
const LONG_SCENARIO = `S${'w'.repeat(88)}`;

test('long unbroken Appliance and Scenario names never widen the document at any width (34.1, 34.5)', async ({
  page,
}) => {
  await resize(page, 1280);
  await page.goto('/');
  await addAppliance(page, {
    name: LONG_NAME,
    category: 'Cooling',
    powerWatts: '100',
    hoursPerDay: '2',
    quantity: '1',
  });
  await openPage(page, 'Simulator');
  await page.getByLabel(`Hours per day: ${LONG_NAME}`).fill('1');
  await page.getByRole('button', { name: 'Save as new scenario' }).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save as new scenario' });
  await saveDialog.getByLabel('Scenario name').fill(LONG_SCENARIO);
  await saveDialog.getByRole('button', { name: 'Save scenario' }).click();
  await expect(saveDialog).toBeHidden();
  await openPage(page, 'Scenarios');
  await page.getByRole('checkbox', { name: `Compare ${LONG_SCENARIO}` }).check();
  for (const width of WIDTHS) {
    await resize(page, width);
    // In-app hash changes keep the data in memory (no reload), so the names stay on screen.
    for (const name of PRIMARY_PAGES) {
      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, HASH_OF[name]);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expectNoHorizontalScroll(page, `long names: ${name} at ${width}px`);
    }
  }
});

// 34.6: from 768 px all five links are visible at once and the compact bar is not.
for (const width of [768, 1024, 1280, 1920]) {
  test(`all five primary links are visible without a menu at ${width}px (34.6)`, async ({
    page,
  }) => {
    await resize(page, width);
    await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
    const links = fullNav(page).getByRole('link');
    await expect(links).toHaveText([...PRIMARY_PAGES]);
    for (const link of await links.all()) await expect(link).toBeVisible();
    await expect(compactNav(page)).toBeHidden();
    await expect(page.getByRole('button', { name: /menu/i })).toHaveCount(0);
  });
}

// 34.2: below 768 px, the compact bar replaces the full one.
test('below 768px the compact navigation reaches every page in one activation and marks the current one (34.2)', async ({
  page,
}) => {
  await resize(page, COMPACT_WIDTH);
  await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
  await expect(compactNav(page)).toBeVisible();
  await expect(fullNav(page)).toBeHidden();
  await expect(compactNav(page).getByRole('link')).toHaveText([...PRIMARY_PAGES]);
  // The bar is always-visible links, not a collapsible menu: no disclosure button to expose state for.
  await expect(compactNav(page).getByRole('button')).toHaveCount(0);
  for (const target of [...PRIMARY_PAGES].reverse()) {
    // One pointer activation from wherever the previous iteration ended.
    await compactNav(page).getByRole('link', { name: target }).click();
    await expect(page.getByRole('heading', { level: 1, name: target })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${HASH_OF[target]}$`));
    const current = compactNav(page).locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText(target);
    await expect(compactNav(page).locator('a:not([aria-current])')).toHaveCount(4);
  }
  // Keyboard: one Enter on a focused link navigates (still one activation after focusing).
  await compactNav(page).getByRole('link', { name: 'Scenarios' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Scenarios' })).toBeVisible();
});

test('the compact navigation never covers the last content of a page at 767px (34.2)', async ({
  page,
}) => {
  await resize(page, COMPACT_WIDTH, 600);
  for (const name of PRIMARY_PAGES) {
    await gotoHash(page, HASH_OF[name], name);
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const gap = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Primary (compact)"]');
      const main = document.querySelector('main');
      if (nav === null || main === null) return null;
      const navTop = nav.getBoundingClientRect().top;
      // Rendered, visible content only: a closed <details> body and `sr-only` text have boxes but
      // no visible content, so they are not "the last element of the page".
      const lastContentBottom = Math.max(
        ...[...main.querySelectorAll<HTMLElement>('*')]
          .filter(
            (element) =>
              element.getBoundingClientRect().height > 0 &&
              element.checkVisibility() &&
              element.closest('.sr-only') === null
          )
          .map((element) => element.getBoundingClientRect().bottom)
      );
      return navTop - lastContentBottom;
    });
    expect(gap, `${name}: space between last content and the bar`).not.toBeNull();
    expect(gap, `${name}: last content ends above the bar`).toBeGreaterThanOrEqual(0);
  }
});

// 34.4: single-column Dashboard below 768 px.
interface Box {
  label: string;
  top: number;
  bottom: number;
  left: number;
  width: number;
}

async function dashboardBoxes(page: Page): Promise<{ boxes: Box[]; contentWidth: number }> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (main === null) throw new Error('main landmark missing');
    // The horizontal padding lives on the shared page container inside main.
    const column = main.querySelector<HTMLElement>('[data-page-container]') ?? main;
    const style = getComputedStyle(column);
    const contentWidth =
      column.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const boxes = [...main.querySelectorAll<HTMLElement>('.card, figure')].map((element) => {
      const rect = element.getBoundingClientRect();
      const heading = element.querySelector('h3, figcaption');
      return {
        label: (heading?.textContent ?? element.tagName).trim().slice(0, 40),
        top: rect.top + window.scrollY,
        bottom: rect.bottom + window.scrollY,
        left: rect.left,
        width: rect.width,
      };
    });
    return { boxes, contentWidth };
  });
}

test('below 768px Dashboard cards and charts form one full-width column (34.4)', async ({
  page,
}) => {
  for (const width of [320, 375, COMPACT_WIDTH]) {
    await resize(page, width);
    await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
    await expect(page.getByRole('figure').first()).toBeVisible();
    const { boxes, contentWidth } = await dashboardBoxes(page);
    // Four summary cards and the chart figures must all be present, or the test would be vacuous.
    expect(boxes.length, `boxes at ${width}px`).toBeGreaterThanOrEqual(6);
    for (const box of boxes) {
      expect(
        Math.abs(box.width - contentWidth),
        `${box.label} width at ${width}px`
      ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
    }
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const isStacked =
          a.bottom <= b.top + LAYOUT_TOLERANCE_PX || b.bottom <= a.top + LAYOUT_TOLERANCE_PX;
        expect(isStacked, `"${a.label}" and "${b.label}" share a row at ${width}px`).toBe(true);
      }
    }
  }
});

test('at 1280px the Dashboard summary cards do share a row, so the 767px check can fail (34.4 control)', async ({
  page,
}) => {
  await resize(page, 1280);
  await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
  const { boxes, contentWidth } = await dashboardBoxes(page);
  const widest = Math.max(...boxes.map((box) => box.width));
  expect(boxes.some((box) => box.width < contentWidth - 50)).toBe(true);
  expect(widest).toBeGreaterThan(0);
  const [first, second] = boxes;
  expect(first?.top).toBeCloseTo(second?.top ?? Number.NaN, 0);
});

// ChartFigure keeps `relative overflow-hidden` on its <figure> (it contains the sr-only table), so
// the chart graphic must lie inside the figure's box or it would be cut off (14.6, 34.1).
for (const width of [1280, 375]) {
  test(`every Dashboard chart graphic lies inside its figure and is not clipped at ${width}px (14.6, 34.1)`, async ({
    page,
  }) => {
    await resize(page, width);
    await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
    const figures = page.getByRole('figure');
    await expect(figures.first().locator('svg.recharts-surface')).toBeVisible();
    const report = await page.evaluate(() =>
      [...document.querySelectorAll('figure')].map((figure) => {
        const figureBox = figure.getBoundingClientRect();
        const svg = figure.querySelector('svg.recharts-surface');
        if (svg === null)
          return { label: (figure.textContent ?? 'figure').slice(0, 40), hasGraphic: false };
        const svgBox = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll('text')].map((text) => text.getBoundingClientRect());
        return {
          label: figure.querySelector('figcaption')?.textContent ?? 'figure',
          hasGraphic: true,
          svgWidth: svgBox.width,
          svgHeight: svgBox.height,
          svgOutsideFigure: Math.max(
            figureBox.left - svgBox.left,
            svgBox.right - figureBox.right,
            figureBox.top - svgBox.top,
            svgBox.bottom - figureBox.bottom
          ),
          textCount: texts.length,
          // How far the labels stick out past the figure on any side (axis ticks, value labels).
          textOutsideFigure: Math.max(
            0,
            ...texts.map((box) =>
              Math.max(
                figureBox.left - box.left,
                box.right - figureBox.right,
                figureBox.top - box.top,
                box.bottom - figureBox.bottom
              )
            )
          ),
        };
      })
    );
    expect(report.length, `chart figures at ${width}px`).toBeGreaterThanOrEqual(3);
    for (const figure of report) {
      expect(figure.hasGraphic, `${figure.label} renders a Recharts svg`).toBe(true);
      if (!figure.hasGraphic) continue;
      expect(figure.svgWidth, `${figure.label} svg width`).toBeGreaterThan(0);
      expect(figure.svgHeight, `${figure.label} svg height`).toBeGreaterThan(0);
      expect(figure.textCount, `${figure.label} has labels`).toBeGreaterThan(0);
      expect(
        figure.svgOutsideFigure,
        `${figure.label} svg sticks out of its figure at ${width}px`
      ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
      expect(
        figure.textOutsideFigure,
        `${figure.label} labels stick out of their figure at ${width}px`
      ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
    }
  });
}
// Every <text> of a chart (including the x-axis title with its descenders) must lie inside the
// svg and inside the scroll container that clips the graphic.
const TEXT_CLIP_TOLERANCE_PX = 0.5;
for (const width of [1440, 390]) {
  test(`every chart text lies inside its svg and its scroll container at ${width}px`, async ({
    page,
  }) => {
    await resize(page, width, 900);
    await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
    await expect(page.getByRole('figure').first().locator('svg.recharts-surface')).toBeVisible();
    const report = await page.evaluate(() =>
      [...document.querySelectorAll('figure')].map((figure) => {
        const container = figure.querySelector('[data-chart-graphic]');
        const svg = figure.querySelector('svg.recharts-surface');
        const label = figure.querySelector('figcaption')?.textContent ?? 'figure';
        if (container === null || svg === null) return { label, texts: 0, overshoots: [] };
        const svgBox = svg.getBoundingClientRect();
        const clipBox = container.getBoundingClientRect();
        const overshoots = [...svg.querySelectorAll('text')].flatMap((text) => {
          const box = text.getBoundingClientRect();
          const worst = Math.max(
            svgBox.left - box.left,
            box.right - svgBox.right,
            svgBox.top - box.top,
            box.bottom - svgBox.bottom,
            clipBox.left - box.left,
            box.right - clipBox.right,
            clipBox.top - box.top,
            box.bottom - clipBox.bottom
          );
          return worst > 0 ? [{ text: text.textContent ?? '', worst }] : [];
        });
        return { label, texts: svg.querySelectorAll('text').length, overshoots };
      })
    );
    expect(report.length, `chart figures at ${width}px`).toBe(3);
    for (const chart of report) {
      expect(chart.texts, `${chart.label} has texts`).toBeGreaterThan(0);
      for (const item of chart.overshoots) {
        expect(
          item.worst,
          `${chart.label}: "${item.text}" is clipped at ${width}px`
        ).toBeLessThanOrEqual(TEXT_CLIP_TOLERANCE_PX);
      }
    }
  });
}
// The Simulator header "Power (read-only)" may break between the words, never inside "read-only".
for (const width of [1440, 1280, 390]) {
  test(`the Simulator "(read-only)" header text stays on one line at ${width}px`, async ({
    page,
  }) => {
    await resize(page, width, 900);
    await gotoHash(page, HASH_OF.Simulator, 'Simulator');
    const header = page.getByRole('columnheader', { name: 'Power (read-only)' });
    await expect(header).toBeVisible();
    const rectCount = await header.evaluate((th) => {
      const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
      let count = 0;
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        const start = text.indexOf('(read-only)');
        if (start === -1) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + '(read-only)'.length);
        count = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      }
      return count;
    });
    expect(rectCount, '"(read-only)" occupies one line').toBe(1);
  });
}
// Every Simulator column header is fully readable: its text fits its cell, and scrolling the
// region brings the whole cell into view (the region still scrolls horizontally at small widths).
for (const width of [320, 390]) {
  test(`every Simulator column header is fully readable at ${width}px`, async ({ page }) => {
    await resize(page, width, 900);
    await gotoHash(page, HASH_OF.Simulator, 'Simulator');
    const region = page.getByRole('region', { name: 'Simulator appliances' });
    await expect(region).toBeVisible();
    const report = await region.evaluate((element) => {
      const headers = [...element.querySelectorAll<HTMLElement>('thead th')];
      return headers.map((th) => {
        const cell = th.getBoundingClientRect();
        element.scrollLeft = cell.left - element.getBoundingClientRect().left + element.scrollLeft;
        const after = th.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return {
          text: th.textContent ?? '',
          textClipped: th.scrollWidth > th.clientWidth,
          inView: after.left >= box.left - 1 && after.right <= box.right + 1,
        };
      });
    });
    expect(report).toHaveLength(6);
    for (const header of report) {
      expect(header.textClipped, `"${header.text}" text is clipped inside its cell`).toBe(false);
      expect(header.inView, `"${header.text}" cannot be scrolled fully into view`).toBe(true);
    }
  });
}
// Valid decimal Hours per day values stay readable in the Simulator input: the text does not
// overflow the input box.
for (const width of [320, 390]) {
  test(`Simulator Hours per day shows valid decimals without overflow at ${width}px`, async ({
    page,
  }) => {
    await resize(page, width, 900);
    await gotoHash(page, HASH_OF.Simulator, 'Simulator');
    const input = page.getByRole('textbox', { name: /^Hours per day: / }).first();
    for (const value of ['7,5', '7.5', '0,5', '12,25', '23,75', '24']) {
      await input.fill('');
      await input.pressSequentially(value);
      await expect(input).toHaveValue(value);
      const fits = await input.evaluate((element) => element.scrollWidth <= element.clientWidth);
      expect(fits, `"${value}" overflows the Hours per day input`).toBe(true);
    }
  });
}
// The 2 px focus ring (2 px offset) of each Simulator row control stays inside the scroll region.
const FOCUS_RING_EXTENT_PX = 4;
for (const width of [320, 390]) {
  test(`Simulator row focus rings are not clipped by the scroll region at ${width}px`, async ({
    page,
  }) => {
    await resize(page, width, 900);
    await gotoHash(page, HASH_OF.Simulator, 'Simulator');
    const row = page.locator('tbody tr').first();
    await row.getByRole('textbox').first().focus();
    for (let step = 0; step < 4; step += 1) {
      const gaps = await page.evaluate(() => {
        const control = document.activeElement;
        const region = control?.closest('[role="region"]');
        if (!control || !region) return null;
        const box = control.getBoundingClientRect();
        const bounds = region.getBoundingClientRect();
        return { left: box.left - bounds.left, right: bounds.right - box.right };
      });
      expect(gaps, 'focused control is inside the region').not.toBeNull();
      expect(gaps?.left ?? 0).toBeGreaterThanOrEqual(FOCUS_RING_EXTENT_PX - 1);
      expect(gaps?.right ?? 0).toBeGreaterThanOrEqual(FOCUS_RING_EXTENT_PX - 1);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(100);
    }
  });
}
// 34.7: modals inside the viewport; every field, error and action reachable by scrolling inside.
async function expectModalReachable(dialog: Locator, label: string): Promise<void> {
  const report = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const parts = [
      ...element.querySelectorAll<HTMLElement>(
        'h2, label, input, select, textarea, button, p[id$="-error"], [role="alert"]'
      ),
    ];
    const outside = parts
      .filter((part) => {
        const partRect = part.getBoundingClientRect();
        // Position inside the scrollable content, independent of the current scroll offset.
        const contentTop = partRect.top - rect.top + element.scrollTop;
        const isHorizontallyClipped =
          partRect.left < rect.left - 0.5 || partRect.right > rect.right + 0.5;
        const isBeyondScrollRange =
          contentTop < -0.5 || contentTop + partRect.height > element.scrollHeight + 0.5;
        return isHorizontallyClipped || isBeyondScrollRange;
      })
      .map((part) => `${part.tagName.toLowerCase()}:${(part.textContent ?? '').slice(0, 30)}`);
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      viewportWidth,
      viewportHeight,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      documentScrollWidth: document.documentElement.scrollWidth,
      partCount: parts.length,
      outside,
    };
  });
  expect(report.left, `${label}: left edge`).toBeGreaterThanOrEqual(0);
  expect(report.right, `${label}: right edge`).toBeLessThanOrEqual(report.viewportWidth);
  expect(report.top, `${label}: top edge`).toBeGreaterThanOrEqual(0);
  expect(report.bottom, `${label}: bottom edge`).toBeLessThanOrEqual(report.viewportHeight);
  expect(report.scrollWidth, `${label}: no horizontal scroll inside`).toBeLessThanOrEqual(
    report.clientWidth
  );
  expect(report.documentScrollWidth, `${label}: no document horizontal scroll`).toBeLessThanOrEqual(
    report.viewportWidth
  );
  expect(report.partCount, `${label}: parts inspected`).toBeGreaterThan(2);
  expect(report.outside, `${label}: parts outside the scrollable area`).toEqual([]);
}

/** Scrolls inside the dialog only, then asserts the control is fully visible inside the viewport. */
async function expectReachableByDialogScroll(
  page: Page,
  dialog: Locator,
  control: Locator,
  label: string
): Promise<void> {
  await dialog.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const windowScrollBefore = await page.evaluate(() => window.scrollY);
  const box = await control.boundingBox();
  const dialogBox = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${label}: box`).not.toBeNull();
  expect(dialogBox, `${label}: dialog box`).not.toBeNull();
  expect(viewport, `${label}: viewport`).not.toBeNull();
  if (box === null || dialogBox === null || viewport === null) return;
  expect(box.y, `${label}: top inside dialog`).toBeGreaterThanOrEqual(dialogBox.y - 0.5);
  expect(box.y + box.height, `${label}: bottom inside dialog`).toBeLessThanOrEqual(
    dialogBox.y + dialogBox.height + 0.5
  );
  expect(box.y + box.height, `${label}: bottom inside viewport`).toBeLessThanOrEqual(
    viewport.height
  );
  expect(await page.evaluate(() => window.scrollY), `${label}: page did not need to scroll`).toBe(
    windowScrollBefore
  );
}

for (const [width, height] of [
  [320, 480],
  [COMPACT_WIDTH, 600],
] as const) {
  test(`modals fit the ${width}x${height} viewport and every control is reachable by scrolling inside (34.7)`, async ({
    page,
  }) => {
    await resize(page, width, height);
    await gotoHash(page, HASH_OF.Appliances, 'Appliances');
    // Appliance_Form with its errors showing: submit it empty, which adds the longest content.
    await page.getByRole('button', { name: 'Add appliance' }).first().click();
    const form = page.getByRole('dialog', { name: 'Add appliance' });
    await expect(form).toBeVisible();
    await expectModalReachable(form, 'Appliance_Form');
    await form.getByRole('button', { name: 'Save appliance' }).click();
    await expect(form.locator('p[id$="-error"]').first()).toBeVisible();
    await expectModalReachable(form, 'Appliance_Form with errors');
    await expectReachableByDialogScroll(
      page,
      form,
      form.getByRole('button', { name: 'Save appliance' }),
      'Appliance_Form submit'
    );
    // At 480 px tall the form must really need to scroll, otherwise this proves nothing.
    if (height === 480) {
      expect(await form.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
        true
      );
    }
    // First field reachable again by scrolling back up.
    await form.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(form.getByLabel('Name')).toBeInViewport();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toBeHidden();

    // Confirmation_Dialog.
    await page
      .getByRole('button', { name: /^Delete / })
      .first()
      .click();
    const confirm = page.getByRole('dialog', { name: 'Delete appliance' });
    await expect(confirm).toBeVisible();
    await expectModalReachable(confirm, 'Confirmation_Dialog');
    await expectReachableByDialogScroll(
      page,
      confirm,
      confirm.getByRole('button', { name: 'Delete appliance' }),
      'Confirmation_Dialog confirm'
    );
  });
}

// 34.8: crossing 768 px keeps the page, the open modal, unsaved input and the Working_Scenario.
async function markDocument(page: Page): Promise<string> {
  const marker = `pw-${Date.now().toString(36)}`;
  await page.evaluate((value) => {
    Reflect.set(window, '__pwMarker', value);
  }, marker);
  return marker;
}

async function expectSameDocument(
  page: Page,
  marker: string,
  historyLength: number
): Promise<void> {
  const state = await page.evaluate(() => ({
    marker: Reflect.get(window, '__pwMarker') as unknown,
    historyLength: window.history.length,
    navigationEntries: performance.getEntriesByType('navigation').length,
  }));
  // The marker lives only in this document's JavaScript heap: a reload would drop it.
  expect(state.marker).toBe(marker);
  expect(state.historyLength).toBe(historyLength);
  expect(state.navigationEntries).toBe(1);
}

test('resizing across 768px keeps the open Appliance_Form and its unsaved input (34.8)', async ({
  page,
}) => {
  await resize(page, 1024);
  await gotoHash(page, HASH_OF.Appliances, 'Appliances');
  await page.getByRole('button', { name: 'Add appliance' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add appliance' });
  await dialog.getByLabel('Name').fill('Unsaved heater');
  await dialog.getByLabel('Category').selectOption('Other');
  await dialog.getByLabel('Power (W)').fill('1500');
  await dialog.getByLabel('Description (optional)').fill('typed before resize');
  await dialog.getByLabel('Hours per day').focus();
  const marker = await markDocument(page);
  const historyLength = await page.evaluate(() => window.history.length);
  const expectUnchanged = async (layout: 'compact' | 'full'): Promise<void> => {
    await expect(page.getByRole('heading', { level: 1, name: 'Appliances' })).toBeAttached();
    await expect(page).toHaveURL(/#\/appliances$/);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Name')).toHaveValue('Unsaved heater');
    await expect(dialog.getByLabel('Power (W)')).toHaveValue('1500');
    await expect(dialog.getByLabel('Description (optional)')).toHaveValue('typed before resize');
    await expect(dialog.getByLabel('Hours per day')).toBeFocused();
    // The layout really switched (the open dialog makes the page inert, so check rendering only).
    if (layout === 'compact') {
      await expect(compactNav(page)).toBeVisible();
      await expect(fullNav(page)).toBeHidden();
    } else {
      await expect(fullNav(page)).toBeVisible();
      await expect(compactNav(page)).toBeHidden();
    }
    await expectSameDocument(page, marker, historyLength);
  };
  await resize(page, COMPACT_WIDTH);
  await expectUnchanged('compact');
  await resize(page, FULL_WIDTH);
  await expectUnchanged('full');
  await resize(page, COMPACT_WIDTH);
  await resize(page, 1024);
  await expectUnchanged('full');
  // The modal is still the live one: saving it adds the appliance exactly once.
  await dialog.getByLabel('Hours per day').fill('2');
  await dialog.getByLabel('Quantity').fill('1');
  await dialog.getByRole('button', { name: 'Save appliance' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('rowheader', { name: 'Unsaved heater', exact: true })).toHaveCount(1);
});

test('resizing across 768px keeps the page and the Working_Scenario edit (34.8)', async ({
  page,
}) => {
  await resize(page, 1024);
  await gotoHash(page, HASH_OF.Simulator, 'Simulator');
  const hours = page.getByLabel('Hours per day: AC');
  await hours.fill('4');
  await hours.blur();
  const comparison = page.getByRole('region', { name: 'Estimated comparison' });
  await expect(comparison).toContainText('Rp117.900');
  // textContent, the same source `toHaveText` compares against; innerText adds layout line breaks.
  const comparisonText = (await comparison.textContent()) ?? '';
  expect(comparisonText).toContain('Rp117.900');
  const marker = await markDocument(page);
  const historyLength = await page.evaluate(() => window.history.length);
  for (const width of [COMPACT_WIDTH, FULL_WIDTH, COMPACT_WIDTH, 1024]) {
    await resize(page, width);
    await expect(page).toHaveURL(/#\/simulator$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Simulator' })).toBeVisible();
    await expect(page.getByLabel('Hours per day: AC')).toHaveValue('4');
    await expect(comparison).toHaveText(comparisonText);
    await expectSameDocument(page, marker, historyLength);
    // The layout really switched.
    if (width < FULL_WIDTH) await expect(compactNav(page)).toBeVisible();
    else await expect(fullNav(page)).toBeVisible();
  }
  // Saving after the resizes still saves the edit (Working_Scenario intact, not only the input text).
  await page.getByRole('button', { name: 'Save as new scenario' }).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save as new scenario' });
  await saveDialog.getByLabel('Scenario name').fill('After resize');
  await saveDialog.getByRole('button', { name: 'Save scenario' }).click();
  await expect(saveDialog).toBeHidden();
  await openPage(page, 'Scenarios');
  await expect(page.getByRole('article', { name: 'After resize' })).toContainText('Rp117.900');
});

// 30.1 / 33.4 in the browser: a keyboard-focused control is not hidden behind the fixed bar.
interface FocusSample {
  label: string;
  top: number;
  bottom: number;
  navTop: number;
  isInNav: boolean;
}

/** Resolves once the window and every element scroll offset stayed unchanged for three frames. */
async function waitForScrollToSettle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const offsets = (): string =>
          [document.scrollingElement, ...document.querySelectorAll('*')]
            .filter((element): element is Element => element !== null)
            .map((element) => `${element.scrollTop},${element.scrollLeft}`)
            .join(';');
        let previous = '';
        let stableFrames = 0;
        const tick = (): void => {
          const current = offsets();
          stableFrames = current === previous ? stableFrames + 1 : 0;
          previous = current;
          if (stableFrames >= 3) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })
  );
}
async function tabThroughPage(page: Page, nextKey: string): Promise<FocusSample[]> {
  const samples: FocusSample[] = [];
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press(nextKey);
    // Sample where focus settles, not mid-scroll: WebKit applies its focus scroll (and the app's
    // follow-up scroll for the compact bar) in a later frame than the key press returns.
    await waitForScrollToSettle(page);
    const sample = await page.evaluate(() => {
      const active = document.activeElement;
      const nav = document.querySelector('nav[aria-label="Primary (compact)"]');
      if (!(active instanceof HTMLElement) || nav === null || active === document.body) return null;
      const rect = active.getBoundingClientRect();
      const label =
        active.getAttribute('aria-label') ??
        active.textContent?.trim().slice(0, 30) ??
        active.tagName;
      return {
        label: `${active.tagName.toLowerCase()} "${label}"`,
        top: rect.top,
        bottom: rect.bottom,
        navTop: nav.getBoundingClientRect().top,
        isInNav: nav.contains(active),
      };
    });
    if (sample === null) continue;
    samples.push(sample);
    if (sample.isInNav) break;
  }
  return samples;
}

for (const name of ['Appliances', 'Settings'] as const) {
  test(`Tab focus is not hidden behind the compact bar on ${name} at 320px (33.4, 34.2)`, async ({
    page,
    browserName,
  }, testInfo) => {
    await resize(page, 320, 568);
    await gotoHash(page, HASH_OF[name], name);
    // On macOS, WebKit's plain Tab skips links and buttons by default (Safari's "Press Tab to
    // highlight each item" is off); Playwright documents Alt+Tab to visit every focusable element.
    const samples = await tabThroughPage(page, browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    const content = samples.filter((sample) => !sample.isInNav);
    // The walk must have reached the bar (so every content control was visited) and seen content.
    expect(
      samples[samples.length - 1]?.isInNav,
      'Tab order reaches the compact bar after the content'
    ).toBe(true);
    expect(content.length).toBeGreaterThan(3);
    const entirelyHidden = content.filter((sample) => sample.top >= sample.navTop);
    const partlyCovered = content.filter(
      (sample) => sample.bottom > sample.navTop && sample.top < sample.navTop
    );
    // A control that fits above the bar must be fully clear of it. A taller one (the scrollable
    // table region) cannot fit, so only its top edge, where the focus ring starts, must be clear.
    const coveredAlthoughItFits = partlyCovered.filter(
      (sample) => sample.bottom - sample.top <= sample.navTop
    );
    const last = content
      .slice(-3)
      .map(
        (sample) =>
          `${sample.label}: bottom ${sample.bottom.toFixed(1)} vs bar top ${sample.navTop.toFixed(1)}`
      );
    testInfo.annotations.push({
      type: 'focus-vs-bar',
      description: `${name}: ${content.length} content controls focused; entirely hidden ${entirelyHidden.length}; partly covered ${partlyCovered.length} (${partlyCovered.map((sample) => `${sample.label} ${(sample.bottom - sample.top).toFixed(0)}px tall`).join(', ')}); last three: ${last.join('; ')}`,
    });
    expect(entirelyHidden.map((sample) => sample.label)).toEqual([]);
    expect(coveredAlthoughItFits.map((sample) => sample.label)).toEqual([]);
  });
}

// 34.1 / A-1: at 320 px no compact-bar label is truncated, whichever page is current (the current
// label is bold, hence wider), and every link keeps a 24 x 24 px target (34.3).
const MIN_TARGET_PX = 24;
test('compact bar labels are not truncated and links stay 24x24 on every page at 320px (34.1, 34.3)', async ({
  page,
}) => {
  await resize(page, 320, 568);
  for (const name of PRIMARY_PAGES) {
    await gotoHash(page, HASH_OF[name], name);
    const report = await compactNav(page).evaluate((nav) =>
      [...nav.querySelectorAll('a')].map((link) => {
        const label = link.querySelector('span');
        const rect = link.getBoundingClientRect();
        return {
          text: label?.textContent ?? '',
          isClipped: label === null ? true : label.scrollWidth > label.clientWidth,
          width: rect.width,
          height: rect.height,
        };
      })
    );
    expect(
      report.map((item) => item.text),
      `${name}: labels`
    ).toEqual([...PRIMARY_PAGES]);
    expect(
      report.filter((item) => item.isClipped).map((item) => item.text),
      `${name}: truncated labels`
    ).toEqual([]);
    for (const item of report) {
      expect(item.width, `${name}: ${item.text} width`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
      expect(item.height, `${name}: ${item.text} height`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
    }
  }
});

// 34.3 / A-2: WebKit ignores min-height on a native-appearance select (23 px). SelectInput drops the
// native appearance and draws its own chevron, so both selects are at least 40 px high everywhere.
const MIN_FIELD_HEIGHT_PX = 40;
const SELECT_WIDTHS = [320, 1280] as const;
interface SelectReport {
  height: number;
  width: number;
  appearance: string;
  contentRight: number;
  chevronLeft: number;
  isChevronHidden: boolean;
}
async function measureSelect(select: Locator): Promise<SelectReport> {
  return select.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const chevron = element.nextElementSibling;
    return {
      height: rect.height,
      width: rect.width,
      appearance: style.appearance,
      contentRight:
        rect.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth),
      chevronLeft: chevron?.getBoundingClientRect().left ?? Number.NaN,
      isChevronHidden: chevron?.getAttribute('aria-hidden') === 'true',
    };
  });
}
function expectSelectReport(report: SelectReport, label: string): void {
  expect(report.height, `${label}: height`).toBeGreaterThanOrEqual(MIN_FIELD_HEIGHT_PX);
  expect(report.width, `${label}: width`).toBeGreaterThanOrEqual(MIN_TARGET_PX);
  expect(report.appearance, `${label}: appearance`).toBe('none');
  expect(report.isChevronHidden, `${label}: chevron aria-hidden`).toBe(true);
  expect(report.chevronLeft, `${label}: chevron clear of the text`).toBeGreaterThanOrEqual(
    report.contentRight
  );
}
for (const width of SELECT_WIDTHS) {
  test(`native selects are at least 40px high with a chevron clear of the text at ${String(width)}px (34.3)`, async ({
    page,
  }) => {
    await resize(page, width, width === 320 ? 568 : VIEWPORT_HEIGHT);
    await gotoHash(page, HASH_OF.Settings, 'Settings');
    expectSelectReport(
      await measureSelect(page.getByLabel('Currency')),
      `${String(width)} Currency`
    );
    await gotoHash(page, HASH_OF.Appliances, 'Appliances');
    await page.getByRole('button', { name: 'Add appliance' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add appliance' });
    expectSelectReport(
      await measureSelect(dialog.getByLabel('Category')),
      `${String(width)} Category`
    );
    expect((await measureOverflow(page)).scrollWidth).toBeLessThanOrEqual(width);
  });
}

// 34.1 / 34.5: table words must not be split mid-word; the Name cell and narrow scrolling still work.
const SPLIT_CHECK_VIEWPORTS = [
  [1280, 800],
  [768, 1024],
] as const;

/** Words (whitespace-separated) of the header cells and the Category column that render on 2+ lines. */
async function splitWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cells = [
      ...document.querySelectorAll<HTMLElement>(
        '[role="region"][aria-label="Appliance list"] thead th, [role="region"][aria-label="Appliance list"] tbody tr > td:nth-of-type(1)'
      ),
    ];
    const split: string[] = [];
    let wordCount = 0;
    for (const cell of cells) {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (const match of text.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          wordCount += 1;
          if (range.getClientRects().length !== 1) split.push(match[0]);
        }
      }
    }
    return wordCount > 0 ? split : ['<no words inspected>'];
  });
}

for (const [width, height] of SPLIT_CHECK_VIEWPORTS) {
  test(`Appliances table header and Category words are not split mid-word at ${width}x${height} (34.1)`, async ({
    page,
  }) => {
    await resize(page, width, height);
    await gotoHash(page, HASH_OF.Appliances, 'Appliances');
    await expect(page.getByRole('columnheader', { name: 'Quantity' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Computing' }).first()).toBeVisible();
    expect(await splitWords(page)).toEqual([]);
  });
}

test('at 320px the Appliances table scrolls inside its region and a long name stays inside it (34.1, 34.5)', async ({
  page,
}) => {
  const longName = 'x'.repeat(60);
  await resize(page, 1280);
  await page.goto('/');
  await addAppliance(page, {
    name: longName,
    category: 'Cooling',
    powerWatts: '100',
    hoursPerDay: '2',
    quantity: '1',
  });
  await openPage(page, 'Appliances');
  await resize(page, 320, 568);
  await expectNoHorizontalScroll(page, 'Appliances at 320px with a 60-character name');
  const region = page.getByRole('region', { name: 'Appliance list' });
  const metrics = await region.evaluate((element) => {
    const name = [...element.querySelectorAll('tbody th')].find((cell) =>
      (cell.textContent ?? '').startsWith('xxxx')
    );
    const regionBox = element.getBoundingClientRect();
    const nameBox = name?.getBoundingClientRect();
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      nameWidth: nameBox?.width ?? Number.NaN,
      nameScrollWidth: name?.scrollWidth ?? Number.NaN,
      nameClientWidth: name?.clientWidth ?? Number.NaN,
      nameRight: nameBox?.right ?? Number.NaN,
      regionRight: regionBox.right,
      tableWidth: element.querySelector('table')?.getBoundingClientRect().width ?? Number.NaN,
    };
  });
  expect(metrics.scrollWidth, 'region scrolls horizontally').toBeGreaterThan(metrics.clientWidth);
  expect(metrics.nameScrollWidth, 'name fits its own cell').toBeLessThanOrEqual(
    metrics.nameClientWidth
  );
  // The cell is inside the table, which is inside the scrollable content of the region.
  expect(metrics.nameRight, 'name cell starts within the table').toBeLessThanOrEqual(
    metrics.tableWidth + metrics.regionRight
  );
});

// Global layout: one centred content column, shared page header rhythm, tables scroll inside regions.
const LAYOUT_SIZES = [
  { width: 1440, height: 900, padding: 32 },
  { width: 1280, height: 800, padding: 32 },
  { width: 768, height: 1024, padding: 24 },
  { width: 390, height: 844, padding: 16 },
  { width: 320, height: 568, padding: 16 },
] as const;
const MAX_CONTAINER_WIDTH = 1200;
const ONE_PIXEL = 1;
const PAGE_CONTAINER = 'main [data-page-container]';
const HEADER_CONTAINER = 'header [data-page-container]';
for (const { width, height, padding } of LAYOUT_SIZES) {
  test(`content column, header alignment and table scrolling on every page at ${width}x${height}`, async ({
    page,
  }) => {
    await resize(page, width, height);
    for (const name of PRIMARY_PAGES) {
      await gotoHash(page, HASH_OF[name], name);
      await expectNoHorizontalScroll(page, `${name} at ${width}px`);
      const metrics = await page.evaluate(
        ({ containerSelector, headerSelector }) => {
          const viewport = document.documentElement.clientWidth;
          const box = (selector: string) => {
            const element = document.querySelector<HTMLElement>(selector);
            if (element === null) throw new Error(`missing ${selector}`);
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return {
              left: rect.left,
              right: rect.right,
              width: rect.width,
              paddingLeft: parseFloat(style.paddingLeft),
              paddingRight: parseFloat(style.paddingRight),
            };
          };
          const header = document.querySelector<HTMLElement>('body header');
          const clipped = [
            ...document.querySelectorAll<HTMLElement>('main h1, main button, main a'),
          ]
            .filter((element) => element.closest('[role="region"][tabindex]') === null)
            .filter((element) => element.getClientRects().length > 0)
            .map((element) => ({
              text: (element.textContent ?? '').trim(),
              rect: element.getBoundingClientRect(),
            }))
            .filter(({ rect }) => rect.left < -0.5 || rect.right > viewport + 0.5)
            .map(({ text }) => text);
          const tables = [
            ...document.querySelectorAll<HTMLTableElement>('main table:not(.sr-only)'),
          ].map((table) => {
            const region = table.closest<HTMLElement>('[role="region"]');
            return {
              tableWidth: table.getBoundingClientRect().width,
              regionClient: region?.clientWidth ?? Number.NaN,
              regionScroll: region?.scrollWidth ?? Number.NaN,
            };
          });
          return {
            viewport,
            container: box(containerSelector),
            headerContainer: box(headerSelector),
            headerWidth: header?.offsetWidth ?? Number.NaN,
            clipped,
            tables,
          };
        },
        { containerSelector: PAGE_CONTAINER, headerSelector: HEADER_CONTAINER }
      );
      const label = `${name} at ${width}px`;
      expect(metrics.container.width, `${label}: container width`).toBeLessThanOrEqual(
        MAX_CONTAINER_WIDTH + ONE_PIXEL
      );
      expect(
        Math.abs(metrics.container.left - (metrics.viewport - metrics.container.right)),
        `${label}: container is centred`
      ).toBeLessThanOrEqual(ONE_PIXEL);
      expect(metrics.container.paddingLeft, `${label}: left padding`).toBe(padding);
      expect(metrics.container.paddingRight, `${label}: right padding`).toBe(padding);
      expect(metrics.headerWidth, `${label}: header background is full width`).toBe(
        metrics.viewport
      );
      expect(
        Math.abs(metrics.headerContainer.left - metrics.container.left),
        `${label}: header content aligns with page content`
      ).toBeLessThanOrEqual(ONE_PIXEL);
      expect(metrics.clipped, `${label}: headings and actions inside the viewport`).toEqual([]);
      for (const table of metrics.tables) {
        // A table never pushes the page wider: the region scrolls when the table is wider than it.
        expect(
          table.regionScroll,
          `${label}: table is inside its scroll region`
        ).toBeGreaterThanOrEqual(Math.floor(table.tableWidth));
        expect(table.regionClient, `${label}: region fits the column`).toBeLessThanOrEqual(
          metrics.container.width
        );
      }
    }
  });
}
// 34.4: the summary cards are one column below 768 px, two at 768 px and four from 1024 px.
for (const { width, columns } of [
  { width: 320, columns: 1 },
  { width: 390, columns: 1 },
  { width: 767, columns: 1 },
  { width: 768, columns: 2 },
  { width: 1023, columns: 2 },
  { width: 1024, columns: 4 },
  { width: 1440, columns: 4 },
] as const) {
  test(`Dashboard summary cards use ${columns} column(s) at ${width}px (34.4)`, async ({
    page,
  }) => {
    await resize(page, width);
    await gotoHash(page, HASH_OF.Dashboard, 'Dashboard');
    const cards = summaryRegion(page).locator('.card');
    await expect(cards).toHaveCount(4);
    const lefts = await cards.evaluateAll((elements) =>
      elements.map((element) => Math.round(element.getBoundingClientRect().left))
    );
    expect(new Set(lefts).size).toBe(columns);
  });
}
