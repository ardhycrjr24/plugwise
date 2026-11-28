import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

// Requirements 33.1, 33.9, 33.14, D-20 (task 34.1): automated axe checks with the WCAG 2.2 A/AA
// tag set. Serious and critical violations fail the test; moderate and minor ones are attached to
// the test and printed so they are reported without failing the suite. This does not replace the
// manual audit (task 38). No rule is disabled and no element is excluded.

const SNAPSHOT_KEY = 'plugwise:snapshot';
const BACKUP_KEY = 'plugwise:snapshot-backup';
const UNREADABLE_VALUE = 'not json {SENTINEL-34-1';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const BLOCKING_IMPACTS = ['serious', 'critical'];
const SNIPPET_LENGTH = 200;

const PAGES = [
  { hash: '#/dashboard', heading: 'Dashboard' },
  { hash: '#/appliances', heading: 'Appliances' },
  { hash: '#/simulator', heading: 'Simulator' },
  { hash: '#/scenarios', heading: 'Scenarios' },
  { hash: '#/settings', heading: 'Settings' },
  { hash: '#/does-not-exist', heading: 'Page not found' },
] as const;
const WIDTHS = [320, 1920] as const;
const EMPTY_SNAPSHOT = JSON.stringify({
  version: '1.0',
  lastModified: '2025-03-04T09:00:00.000Z',
  appliances: [],
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [],
  isDemoData: false,
});

interface AxeNode {
  target: unknown;
  html: string;
}
interface AxeViolation {
  id: string;
  impact?: string | null;
  helpUrl: string;
  nodes: AxeNode[];
}

function describeViolation(violation: AxeViolation): string {
  const nodes = violation.nodes
    .map(
      (node) =>
        `    target: ${JSON.stringify(node.target)}\n    html: ${node.html.slice(0, SNIPPET_LENGTH)}`
    )
    .join('\n');
  return `  ${violation.id} [${violation.impact ?? 'unknown'}] ${violation.helpUrl}\n${nodes}`;
}

/** Waits for charts to be drawn and for chart animations to settle, so contrast is measured on final pixels. */
async function waitForRendered(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const figures = page.locator('figure');
  if ((await figures.count()) > 0) {
    await expect(page.locator('figure svg').first()).toBeVisible();
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 1500);
      })
  );
}

async function audit(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  await waitForRendered(page);
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.includes(v.impact ?? ''));
  const others = results.violations.filter((v) => !BLOCKING_IMPACTS.includes(v.impact ?? ''));
  if (others.length > 0) {
    const text = `${label}: non-blocking findings\n${others.map(describeViolation).join('\n')}`;
    await testInfo.attach('axe-non-blocking', { body: text, contentType: 'text/plain' });
    console.log(text);
  }
  // "Incomplete" results are checks axe could not decide (needs manual review, task 38).
  const incomplete = results.incomplete.map((item) => `${item.id}(${item.nodes.length})`);
  if (incomplete.length > 0) {
    await testInfo.attach('axe-incomplete', {
      body: incomplete.join(', '),
      contentType: 'text/plain',
    });
    console.log(`${label}: axe incomplete (manual review): ${incomplete.join(', ')}`);
  }
  expect(
    blocking.map(describeViolation).join('\n'),
    `${label}: serious/critical axe violations`
  ).toBe('');
}

async function seed(page: Page, snapshot: string | null): Promise<void> {
  if (snapshot === null) return;
  await page.addInitScript(
    ([key, value]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    },
    [SNAPSHOT_KEY, snapshot] as const
  );
}

const STATES = [
  { name: 'Demo_Data', snapshot: null },
  { name: 'no Appliances', snapshot: EMPTY_SNAPSHOT },
] as const;

for (const state of STATES) {
  for (const width of WIDTHS) {
    for (const route of PAGES) {
      test(`${route.heading} page, ${state.name}, ${width} px has no serious or critical axe violations`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await seed(page, state.snapshot);
        await page.goto(`/${route.hash}`);
        await expect(page.getByRole('heading', { level: 1, name: route.heading })).toBeVisible();
        await audit(page, testInfo, `${route.heading} / ${state.name} / ${width}px`);
      });
    }
  }
}

for (const width of WIDTHS) {
  test.describe(`Appliances page dialogs, ${width} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#/appliances');
      await expect(page.getByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    });

    test('with the Appliance_Form open', async ({ page }, testInfo) => {
      await page.getByRole('button', { name: 'Add appliance' }).first().click();
      await expect(page.getByRole('dialog', { name: 'Add appliance' })).toBeVisible();
      await audit(page, testInfo, `Appliance_Form open / ${width}px`);
    });

    test('with the delete dialog open', async ({ page }, testInfo) => {
      await page
        .getByRole('button', { name: /^Delete / })
        .first()
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await audit(page, testInfo, `Delete dialog open / ${width}px`);
    });
  });
}

// The failed-backup startup state is forced with an init script that seeds an unreadable value and
// makes only the backup key's setItem throw (same approach as cross-tab.spec.ts).
for (const width of WIDTHS) {
  test(`Recovery_Screen, ${width} px has no serious or critical axe violations`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(
      ([snapshotKey, backupKey, value]) => {
        if (window.localStorage.getItem(snapshotKey) === null) {
          window.localStorage.setItem(snapshotKey, value);
        }
        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(this: Storage, key: string, data: string) {
          if (key === backupKey) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          originalSetItem.call(this, key, data);
        };
      },
      [SNAPSHOT_KEY, BACKUP_KEY, UNREADABLE_VALUE] as const
    );
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Saved data could not be read' })
    ).toBeVisible();
    await audit(page, testInfo, `Recovery_Screen / ${width}px`);
  });
}
