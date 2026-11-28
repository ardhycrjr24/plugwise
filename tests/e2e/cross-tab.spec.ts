import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import {
  addAppliance,
  expectApplianceCount,
  openPage,
  storedApplianceNames,
  storedTariff,
  waitForStoredSnapshot,
} from './support';
// Requirements 40.2–40.7 (40.10): two pages of ONE browser context share one LocalStorage, so a
// write in one page makes Chromium dispatch a real `storage` event in the other. Nothing here
// dispatches events by hand except where a test says so; the other page's writes are made through
// `page.evaluate` on the writing page, so the receiving page always gets the browser's own event.
const SNAPSHOT_KEY = 'plugwise:snapshot';
const BACKUP_KEY = 'plugwise:snapshot-backup';
const UNREADABLE_VALUE = 'not json {SENTINEL-33-3';
const UPDATED_NOTICE = 'Data was updated in another tab.';
const CONFLICT_MESSAGE = 'Data was changed in another tab. Your changes in this tab are not saved.';
const LOAD_LATEST = 'Load latest data';
const REPLACE_SAVED = "Replace saved data with this tab's version";
const BACKED_UP_MESSAGE =
  'Some saved data could not be read. A backup copy was kept in this browser.';
const PAGE_NAMES = ['Dashboard', 'Appliances', 'Simulator', 'Scenarios', 'Settings'] as const;
// The controller writes after a 250 ms quiet period and at the latest after 1000 ms (design §7.10).
// A "nothing is written" check observes the stored value for longer than that maximum.
const NO_WRITE_OBSERVATION_MS = 1_500;
const FAN = {
  name: 'Fan',
  category: 'Cooling',
  powerWatts: '50',
  hoursPerDay: '4',
  quantity: '2',
} as const;
const KETTLE = {
  name: 'Kettle',
  category: 'Kitchen',
  powerWatts: '1500',
  hoursPerDay: '1',
  quantity: '1',
} as const;
async function readStored(page: Page, key: string): Promise<string | null> {
  return page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
}
/** The raw string stored for the snapshot key, which must exist at this point. */
async function readSnapshotRaw(page: Page): Promise<string> {
  const raw = await readStored(page, SNAPSHOT_KEY);
  if (raw === null) throw new Error('Expected a stored Application_Snapshot');
  return raw;
}
/**
 * Asserts that the stored value stays `expected` for the whole observation window. It is a poll on
 * the real LocalStorage, not a fixed sleep: it reports `changed` as soon as any sample differs and
 * `stable` only once the window (longer than the controller's maximum wait) has passed unchanged.
 */
async function expectStoredValueUnchanged(
  page: Page,
  key: string,
  expected: string | null
): Promise<void> {
  const startedAt = Date.now();
  let hasChanged = false;
  await expect
    .poll(
      async () => {
        if ((await readStored(page, key)) !== expected) hasChanged = true;
        if (hasChanged) return 'changed';
        return Date.now() - startedAt >= NO_WRITE_OBSERVATION_MS ? 'stable' : 'observing';
      },
      {
        message: `the value stored under "${key}" is not written`,
        intervals: [100],
        timeout: NO_WRITE_OBSERVATION_MS + 5_000,
      }
    )
    .toBe('stable');
}
/** Two pages of one context, both on the Dashboard with the Demo_Data of a fresh start. */
async function openTwoTabs(context: BrowserContext): Promise<{ pageA: Page; pageB: Page }> {
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  for (const page of [pageA, pageB]) {
    await page.goto('/#/dashboard');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expectApplianceCount(page, 3);
  }
  return { pageA, pageB };
}
function conflictRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Data changed in another tab' });
}
/** An unsaved Settings form (Unsaved_Change, glossary D-19): a typed tariff that is not saved. */
async function makeSettingsFormDirty(page: Page, tariff = '1700'): Promise<void> {
  await openPage(page, 'Settings');
  await page.getByLabel('Tariff (Rp per kWh)').fill(tariff);
}
/** Page A adds the Fan and waits until it is stored, so the `storage` event is on its way to B. */
async function writeFanInPage(pageA: Page): Promise<string> {
  await addAppliance(pageA, FAN);
  await waitForStoredSnapshot(pageA, (snapshot) => storedApplianceNames(snapshot).includes('Fan'));
  return readSnapshotRaw(pageA);
}
async function expectConflictBanner(page: Page): Promise<void> {
  const region = conflictRegion(page);
  await expect(region).toBeVisible();
  await expect(region).toContainText(CONFLICT_MESSAGE);
  // Exactly the two controls of 40.3, and no dismiss control (persistent banner).
  await expect(region.getByRole('button')).toHaveText([LOAD_LATEST, REPLACE_SAVED]);
}

test('40.2: a change in page A loads in page B (no Unsaved_Change) with the notice and without a write by B', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  const rawWrittenByA = await writeFanInPage(pageA);
  // B loads A's data by itself, shows the notice, and no conflict.
  await expectApplianceCount(pageB, 4);
  await expect(pageB.getByText(UPDATED_NOTICE).first()).toBeVisible();
  await expect(conflictRegion(pageB)).toHaveCount(0);
  await openPage(pageB, 'Appliances');
  await expect(pageB.getByRole('rowheader', { name: 'Fan', exact: true })).toBeVisible();
  // B wrote nothing: a write would carry a new `lastModified`, so the raw value would differ.
  await expectStoredValueUnchanged(pageB, SNAPSHOT_KEY, rawWrittenByA);
});

test('40.3, 40.6, 40.7: with an Unsaved_Change page B shows the conflict banner on every page and never overwrites page A', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  await makeSettingsFormDirty(pageB);
  const rawWrittenByA = await writeFanInPage(pageA);
  await expectConflictBanner(pageB);
  // B keeps its own data: A's Fan is not loaded and the typed tariff is still in the form.
  await expect(pageB.getByLabel('Tariff (Rp per kWh)')).toHaveValue('1700');
  // The banner is shown on every page (40.3).
  for (const name of PAGE_NAMES) {
    await openPage(pageB, name);
    await expectConflictBanner(pageB);
  }
  await openPage(pageB, 'Appliances');
  await expect(pageB.getByRole('rowheader', { name: 'Fan', exact: true })).toHaveCount(0);
  // 40.6: changes made in B are applied in memory but not written, and A's value stays stored.
  await addAppliance(pageB, KETTLE);
  await expectStoredValueUnchanged(pageB, SNAPSHOT_KEY, rawWrittenByA);
  // 40.7: A's value was changed after B's last read, so B must not overwrite it, also when the page
  // is hidden or closed. Bringing A to the front and back drives the real visibility changes; closing
  // B fires its real `pagehide`, whose flush writes nothing during a conflict.
  await pageA.bringToFront();
  await pageB.bringToFront();
  await expectConflictBanner(pageB);
  await expectStoredValueUnchanged(pageA, SNAPSHOT_KEY, rawWrittenByA);
  await pageB.close();
  expect(await readSnapshotRaw(pageA)).toBe(rawWrittenByA);
  expect(storedApplianceNames(JSON.parse(rawWrittenByA) as Record<string, unknown>)).toEqual([
    'AC',
    'Laptop',
    'LED lamp',
    'Fan',
  ]);
});

test('40.3: a stored value that became unreadable raises the conflict, and "Load latest data" backs it up and loads Demo_Data (40.4)', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  await writeFanInPage(pageA);
  await expectApplianceCount(pageB, 4);
  // The OTHER page writes the garbage, so B receives the browser's own storage event.
  await pageA.evaluate(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
    },
    [SNAPSHOT_KEY, UNREADABLE_VALUE] as const
  );
  await expectConflictBanner(pageB);
  // B has not touched the unreadable value or created a backup yet.
  expect(await readStored(pageB, SNAPSHOT_KEY)).toBe(UNREADABLE_VALUE);
  expect(await readStored(pageB, BACKUP_KEY)).toBeNull();
  await conflictRegion(pageB).getByRole('button', { name: LOAD_LATEST }).click();
  await expect(conflictRegion(pageB)).toHaveCount(0);
  await expect(pageB.getByText(BACKED_UP_MESSAGE).first()).toBeVisible();
  await expectApplianceCount(pageB, 3);
  expect(await readStored(pageB, BACKUP_KEY)).toBe(UNREADABLE_VALUE);
});

test('40.3: a removed stored value raises the conflict, and "Load latest data" loads Demo_Data (40.4)', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  await writeFanInPage(pageA);
  await expectApplianceCount(pageB, 4);
  await pageA.evaluate((key) => {
    window.localStorage.removeItem(key);
  }, SNAPSHOT_KEY);
  await expectConflictBanner(pageB);
  expect(await readStored(pageB, SNAPSHOT_KEY)).toBeNull();
  await conflictRegion(pageB).getByRole('button', { name: LOAD_LATEST }).click();
  await expect(conflictRegion(pageB)).toHaveCount(0);
  await expectApplianceCount(pageB, 3);
});

test('40.4, 40.8: "Load latest data" loads the newest stored value, drops the unsaved form and resumes persistence', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  await makeSettingsFormDirty(pageB);
  await writeFanInPage(pageA);
  await expectConflictBanner(pageB);
  // A writes again while the conflict is unresolved: the banner stays and the newest value is used.
  await addAppliance(pageA, KETTLE);
  await waitForStoredSnapshot(pageA, (snapshot) =>
    storedApplianceNames(snapshot).includes('Kettle')
  );
  await expectConflictBanner(pageB);
  await conflictRegion(pageB).getByRole('button', { name: LOAD_LATEST }).click();
  await expect(conflictRegion(pageB)).toHaveCount(0);
  await openPage(pageB, 'Dashboard');
  await expectApplianceCount(pageB, 5);
  await openPage(pageB, 'Settings');
  await expect(pageB.getByLabel('Tariff (Rp per kWh)')).toHaveValue('1500');
  // Persistence resumed: a new change in B reaches LocalStorage and A loads it by itself.
  await addAppliance(pageB, { ...FAN, name: 'Heater' });
  await waitForStoredSnapshot(pageB, (snapshot) =>
    storedApplianceNames(snapshot).includes('Heater')
  );
  await openPage(pageA, 'Dashboard');
  await expectApplianceCount(pageA, 6);
});

test('40.5: "Replace saved data with this tab\'s version" asks first, cancel writes nothing, confirm writes B and A loads it', async ({
  context,
}) => {
  const { pageA, pageB } = await openTwoTabs(context);
  await makeSettingsFormDirty(pageB);
  const rawWrittenByA = await writeFanInPage(pageA);
  await expectConflictBanner(pageB);
  // A change of B made during the conflict: in memory only (40.6).
  await pageB.getByRole('button', { name: 'Save settings' }).click();
  await expect(pageB.getByText('Settings saved.').first()).toBeVisible();
  await expectStoredValueUnchanged(pageB, SNAPSHOT_KEY, rawWrittenByA);
  // Cancel: the dialog closes, the conflict stays, nothing is written.
  const region = conflictRegion(pageB);
  await region.getByRole('button', { name: REPLACE_SAVED }).click();
  const dialog = pageB.getByRole('dialog', { name: "Replace saved data with this tab's version?" });
  await expect(dialog).toContainText('The data saved by the other tab will be replaced and lost.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expectConflictBanner(pageB);
  await expectStoredValueUnchanged(pageB, SNAPSHOT_KEY, rawWrittenByA);
  // Confirm: B's complete data is written at once, the banner goes, and A loads B's version.
  await region.getByRole('button', { name: REPLACE_SAVED }).click();
  await dialog.getByRole('button', { name: 'Replace saved data' }).click();
  await expect(dialog).toBeHidden();
  await expect(conflictRegion(pageB)).toHaveCount(0);
  await waitForStoredSnapshot(
    pageB,
    (snapshot) => storedTariff(snapshot) === 1700 && !storedApplianceNames(snapshot).includes('Fan')
  );
  await expect(pageA.getByText(UPDATED_NOTICE).first()).toBeVisible();
  await expect(pageA.getByRole('rowheader', { name: 'Fan', exact: true })).toHaveCount(0);
  await openPage(pageA, 'Settings');
  await expect(pageA.getByLabel('Tariff (Rp per kWh)')).toHaveValue('1700');
});

// Optional, exploratory (task 33.3, not part of the Gate E inventory): the failed-backup startup
// state needs a backup key whose `setItem` throws. This init script makes exactly that single key
// fail, the same way a full or blocked storage would, and nothing else.
async function useUnreadableValueWithFailingBackup(page: Page): Promise<void> {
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
}

test.describe('Recovery_Screen (exploratory)', () => {
  test('an unreadable stored value whose backup cannot be written shows the Recovery_Screen and nothing is written', async ({
    page,
  }) => {
    await useUnreadableValueWithFailingBackup(page);
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Saved data could not be read' })
    ).toBeVisible();
    await expect(page.getByRole('button')).toHaveText(['Load Demo Data']);
    expect(await readStored(page, SNAPSHOT_KEY)).toBe(UNREADABLE_VALUE);
    expect(await readStored(page, BACKUP_KEY)).toBeNull();
  });

  // A-3 (WCAG 2.4.3): the button disappears on activation; focus must not fall to the body.
  test('"Load Demo Data" activated with Enter moves focus to the Dashboard h1 and writes nothing', async ({
    page,
  }) => {
    await useUnreadableValueWithFailingBackup(page);
    await page.goto('/#/dashboard');
    const loadButton = page.getByRole('button', { name: 'Load Demo Data' });
    await expect(loadButton).toBeVisible();
    await loadButton.focus();
    await page.keyboard.press('Enter');
    const dashboardHeading = page.getByRole('heading', { level: 1, name: 'Dashboard' });
    await expect(dashboardHeading).toBeVisible();
    await expect(dashboardHeading).toBeFocused();
    expect(await readStored(page, SNAPSHOT_KEY)).toBe(UNREADABLE_VALUE);
    expect(await readStored(page, BACKUP_KEY)).toBeNull();
  });

  // 27.8 after the handover: the Recovery_Screen leaves the empty hash alone (21.6), so the router
  // applies the redirect once the shell mounts.
  test('"Load Demo Data" from an empty hash shows the Dashboard, replaces the hash and writes nothing', async ({
    page,
  }) => {
    await useUnreadableValueWithFailingBackup(page);
    await page.goto('/');
    const loadButton = page.getByRole('button', { name: 'Load Demo Data' });
    await expect(loadButton).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    const historyLength = await page.evaluate(() => window.history.length);
    await loadButton.focus();
    await page.keyboard.press('Enter');
    const dashboardHeading = page.getByRole('heading', { level: 1, name: 'Dashboard' });
    await expect(dashboardHeading).toBeVisible();
    await expect(dashboardHeading).toBeFocused();
    await expect.poll(() => new URL(page.url()).hash).toBe('#/dashboard');
    expect(await page.evaluate(() => window.history.length)).toBe(historyLength);
    expect(await readStored(page, SNAPSHOT_KEY)).toBe(UNREADABLE_VALUE);
    expect(await readStored(page, BACKUP_KEY)).toBeNull();
  });
});
