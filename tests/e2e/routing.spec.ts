import { expect, test, type Page } from '@playwright/test';

interface PageCase {
  hash: string;
  heading: string;
  title: string;
}

const PRIMARY_PAGES: readonly PageCase[] = [
  { hash: '#/dashboard', heading: 'Dashboard', title: 'Dashboard — PlugWise' },
  { hash: '#/appliances', heading: 'Appliances', title: 'Appliances — PlugWise' },
  { hash: '#/simulator', heading: 'Simulator', title: 'Simulator — PlugWise' },
  { hash: '#/scenarios', heading: 'Scenarios', title: 'Scenarios — PlugWise' },
  { hash: '#/settings', heading: 'Settings', title: 'Settings — PlugWise' },
];

const NAV_LABELS = ['Dashboard', 'Appliances', 'Simulator', 'Scenarios', 'Settings'];

// The full navigation is the visible one at the default 1280 px width; the compact one is hidden
// by CSS and has a different accessible name.
function fullNavigation(page: Page) {
  return page.getByRole('navigation', { name: 'Primary', exact: true });
}

async function expectCurrentItem(page: Page, label: string | null): Promise<void> {
  const current = fullNavigation(page).locator('[aria-current="page"]');
  if (label === null) {
    await expect(current).toHaveCount(0);
  } else {
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText(label);
  }
}

async function expectPrimaryPage(page: Page, { hash, heading, title }: PageCase): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`${hash}$`));
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expect(page).toHaveTitle(title);
  await expectCurrentItem(page, heading);
}

for (const pageCase of PRIMARY_PAGES) {
  test(`direct load and reload of ${pageCase.hash} (27.3, 27.7, 36.3)`, async ({ page }) => {
    await page.goto(`/${pageCase.hash}`);
    await expectPrimaryPage(page, pageCase);
    await page.reload();
    await expectPrimaryPage(page, pageCase);
  });
}

test('the navigation has five items in order and marks one page (27.1, 27.2)', async ({ page }) => {
  await page.goto('/#/dashboard');
  await expect(fullNavigation(page).getByRole('link')).toHaveText(NAV_LABELS);
  await expect(fullNavigation(page).getByRole('link')).toHaveCount(5);

  for (const pageCase of PRIMARY_PAGES) {
    await fullNavigation(page).getByRole('link', { name: pageCase.heading }).click();
    await expectPrimaryPage(page, pageCase);
    // Every other item stays unmarked.
    await expect(fullNavigation(page).locator('a:not([aria-current])')).toHaveCount(4);
  }
});

test('an unknown hash shows the not-found page without a current item (27.4, 27.2, 27.7)', async ({
  page,
}) => {
  await page.goto('/#/unknown');
  await expect(page).toHaveURL(/#\/unknown$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found — PlugWise');
  await expect(fullNavigation(page).getByRole('link')).toHaveText(NAV_LABELS);
  await expectCurrentItem(page, null);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveURL(/#\/unknown$/);
  await expectCurrentItem(page, null);
});

test('the six page titles differ from each other (27.7)', async ({ page }) => {
  const titles: string[] = [];
  for (const { hash, title } of PRIMARY_PAGES) {
    await page.goto(`/${hash}`);
    await expect(page).toHaveTitle(title);
    titles.push(await page.title());
  }
  await page.goto('/#/unknown');
  await expect(page).toHaveTitle('Page not found — PlugWise');
  titles.push(await page.title());
  expect(new Set(titles).size).toBe(6);
});

for (const emptyHash of ['/', '/#', '/#/']) {
  test(`loading ${emptyHash} shows the Dashboard and replaces the hash without a new history entry (27.8, 36.3)`, async ({
    page,
  }) => {
    // Records history.length when the document starts, before any application code runs.
    await page.addInitScript(() => {
      Object.defineProperty(window, '__initialHistoryLength', {
        value: window.history.length,
        configurable: true,
      });
    });
    await page.goto(emptyHash);
    await expect(page).toHaveURL(/#\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page).toHaveTitle('Dashboard — PlugWise');
    const { before, after } = await page.evaluate(() => ({
      before: Reflect.get(window, '__initialHistoryLength') as number,
      after: window.history.length,
    }));
    expect(after).toBe(before);
  });
}

test('an in-app change to an empty hash is replaced by #/dashboard without an extra entry (27.8)', async ({
  page,
}) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const before = await page.evaluate(() => window.history.length);

  // The address-bar edit itself adds exactly one entry; the redirect must add none.
  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  expect(await page.evaluate(() => window.history.length)).toBe(before + 1);
});

test('navigation adds one history entry, sends no document request and back/forward work (27.5, 27.6)', async ({
  page,
}) => {
  await page.goto('/#/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const before = await page.evaluate(() => window.history.length);

  const documentRequests: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest()) documentRequests.push(request.url());
  });

  await fullNavigation(page).getByRole('link', { name: 'Appliances' }).click();
  await expectPrimaryPage(page, PRIMARY_PAGES[1] as PageCase);
  expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

  await page.goBack();
  await expectPrimaryPage(page, PRIMARY_PAGES[0] as PageCase);
  await page.goForward();
  await expectPrimaryPage(page, PRIMARY_PAGES[1] as PageCase);

  expect(documentRequests).toEqual([]);
});

test('the not-found link opens the Dashboard like a navigation item (27.9)', async ({ page }) => {
  await page.goto('/#/dashboard');
  await page.evaluate(() => {
    window.location.hash = '#/nowhere';
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  const before = await page.evaluate(() => window.history.length);

  await page.getByRole('link', { name: 'Go to Dashboard' }).click();
  await expectPrimaryPage(page, PRIMARY_PAGES[0] as PageCase);
  expect(await page.evaluate(() => window.history.length)).toBe(before + 1);
});
