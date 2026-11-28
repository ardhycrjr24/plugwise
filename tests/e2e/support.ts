import { expect, type Locator, type Page } from '@playwright/test';

const SNAPSHOT_KEY = 'plugwise:snapshot';

export interface ApplianceInput {
  name: string;
  category: string;
  powerWatts: string;
  hoursPerDay: string;
  quantity: string;
}

/** The Dashboard "Summary" region, which holds the totals, count and highest consumer (13.1–13.4). */
export function summaryRegion(page: Page): Locator {
  return page.getByRole('region', { name: 'Summary' });
}

function summaryCard(page: Page, title: string): Locator {
  return summaryRegion(page).getByRole('heading', { name: title }).locator('..');
}

/** Asserts the two Dashboard totals as the exact strings the user sees (11.3, 11.4, D-25). */
export async function expectDashboardTotals(
  page: Page,
  totals: { energy: string; cost: string }
): Promise<void> {
  await expect(
    summaryCard(page, 'Total estimated energy (kWh)').getByText(totals.energy, { exact: true })
  ).toBeVisible();
  await expect(
    summaryCard(page, 'Total estimated cost').getByText(totals.cost, { exact: true })
  ).toBeVisible();
}

export async function expectApplianceCount(page: Page, count: number): Promise<void> {
  await expect(summaryCard(page, 'Appliance records').locator('p')).toHaveText(String(count));
}

/** Navigates in-app through the visible full navigation (the compact one is hidden at 1280 px). */
export async function openPage(
  page: Page,
  name: 'Dashboard' | 'Appliances' | 'Simulator' | 'Scenarios' | 'Settings'
): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Primary', exact: true })
    .getByRole('link', { name })
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

export async function addAppliance(page: Page, input: ApplianceInput): Promise<void> {
  await openPage(page, 'Appliances');
  await page.getByRole('button', { name: 'Add appliance' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add appliance' });
  await dialog.getByLabel('Name').fill(input.name);
  await dialog.getByLabel('Category').selectOption(input.category);
  await dialog.getByLabel('Power (W)').fill(input.powerWatts);
  await dialog.getByLabel('Hours per day').fill(input.hoursPerDay);
  await dialog.getByLabel('Quantity').fill(input.quantity);
  await dialog.getByRole('button', { name: 'Save appliance' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('rowheader', { name: input.name, exact: true })).toBeVisible();
}

export async function setTariff(page: Page, tariff: string): Promise<void> {
  await openPage(page, 'Settings');
  await page.getByLabel('Tariff (Rp per kWh)').fill(tariff);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.').first()).toBeVisible();
}

/**
 * Waits until the stored Application_Snapshot satisfies `isExpected`. Persistence is debounced, so
 * a reload right after an edit would otherwise race the write; reading the real LocalStorage keeps
 * the assertion about what is stored, not about timing.
 */
export async function waitForStoredSnapshot(
  page: Page,
  isExpected: (snapshot: Record<string, unknown>) => boolean
): Promise<void> {
  await expect
    .poll(
      async () => {
        const raw = await page.evaluate((key) => window.localStorage.getItem(key), SNAPSHOT_KEY);
        if (raw === null) return false;
        const parsed: unknown = JSON.parse(raw);
        return typeof parsed === 'object' && parsed !== null
          ? isExpected(parsed as Record<string, unknown>)
          : false;
      },
      { message: 'the Application_Snapshot reaches LocalStorage', timeout: 10_000 }
    )
    .toBe(true);
}

/** Counts the names of the stored Appliances in a snapshot, whatever its envelope looks like. */
export function storedApplianceNames(snapshot: Record<string, unknown>): string[] {
  const data = (snapshot['data'] ?? snapshot) as { appliances?: { name: string }[] };
  return (data.appliances ?? []).map((appliance) => appliance.name);
}

export function storedScenarioNames(snapshot: Record<string, unknown>): string[] {
  const data = (snapshot['data'] ?? snapshot) as { scenarios?: { name: string }[] };
  return (data.scenarios ?? []).map((scenario) => scenario.name);
}

export function storedTariff(snapshot: Record<string, unknown>): unknown {
  const data = (snapshot['data'] ?? snapshot) as { settings?: { tariffPerKwh?: number } };
  return data.settings?.tariffPerKwh;
}
