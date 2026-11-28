import { expect, test, type Page } from '@playwright/test';
import { expectDashboardTotals, openPage } from './support';
// Requirements 11.2–11.9, 29.5, D-25 (task 33.3): the production Formatter, running inside the
// browser engine. The Formatter is bundled into the app and has no global, so it is exercised
// through the real UI. The test seeds a valid Application_Snapshot into LocalStorage before the
// first load (approach (a)), which is the same data path a returning user has, and reads the
// strings the app renders. Nothing replaces the Formatter or `Intl`.
const SNAPSHOT_KEY = 'plugwise:snapshot';
interface SeedAppliance {
  id: string;
  name: string;
  category: string;
  powerWatts: number;
  hoursPerDay: number;
  daysPerPeriod: number;
  quantity: number;
}
function appliance(
  name: string,
  powerWatts: number,
  hoursPerDay: number,
  daysPerPeriod: number
): SeedAppliance {
  return {
    id: `seed-${name.toLowerCase().replace(/\s+/g, '-')}`,
    name,
    category: 'Other',
    powerWatts,
    hoursPerDay,
    daysPerPeriod,
    quantity: 1,
  };
}
function snapshotOf(appliances: SeedAppliance[], tariffPerKwh: number): string {
  return JSON.stringify({
    version: '1.0',
    lastModified: '2025-03-04T09:00:00.000Z',
    appliances,
    settings: { tariffPerKwh, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
    scenarios: [],
    isDemoData: false,
  });
}
async function seedSnapshot(page: Page, raw: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    },
    [SNAPSHOT_KEY, raw] as const
  );
}
/**
 * The text of every leaf element of the page, one entry per element and including the visually
 * hidden chart tables, so that every rendered money, energy and percentage string is checked and
 * not only the visible ones. Whole-body `textContent` would glue neighbouring elements together.
 */
async function leafTexts(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((element) => element.children.length === 0)
      .map((element) => element.textContent ?? '')
  );
}
/** D-25: no whitespace of any kind (U+0020, U+00A0, U+202F, ...) around "Rp" and its digits. */
async function expectNoWhitespaceInCurrency(page: Page): Promise<void> {
  const texts = await leafTexts(page);
  // "Rp" followed, after optional whitespace, by a digit is a currency amount; "Rp per kWh" is a label.
  const amounts = texts.flatMap(
    (text) => text.match(/-?Rp(?=[\s\u00a0\u202f]*\d)[\s\u00a0\u202f\d.,]*/g) ?? []
  );
  expect(amounts.length).toBeGreaterThan(0);
  for (const amount of amounts) {
    expect(amount.trimEnd()).toMatch(/^-?Rp\d{1,3}(\.\d{3})*$/);
  }
  expect(texts.join('\n')).not.toMatch(/Rp[\s\u00a0\u202f]/);
  expect(texts.join('\n')).not.toMatch(/[\u00a0\u202f]/);
}

test.describe('Intl in the real browser engine', () => {
  test('id-ID uses "." for thousands and "," for decimals, and raw currency output may hold a space that the Formatter must remove (D-25)', async ({
    page,
  }) => {
    await page.goto('/');
    const observed = await page.evaluate(() => {
      const energy = new Intl.NumberFormat('id-ID', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const currency = new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
      return { energy: energy.format(1234.5), currency: currency.format(207900) };
    });
    expect(observed.energy).toBe('1.234,50');
    // Raw Intl output may or may not hold a whitespace character between "Rp" and the digits,
    // depending on the engine (Chromium and Gecko: yes, WebKit 27.2: no). Both are accepted here;
    // the application output is asserted strictly in the tests below.
    expect(observed.currency).toMatch(/^Rp\s?207\.900$/u);
  });

  for (const locale of ['en-US', 'de-DE', 'ja-JP']) {
    test.describe(`browser default locale ${locale}`, () => {
      test.use({ locale });
      test('the Dashboard strings do not depend on the default locale (11.2)', async ({ page }) => {
        await page.goto('/');
        await expectDashboardTotals(page, { energy: '138,60 kWh', cost: 'Rp207.900' });
        await expect(page.getByRole('row', { name: '1 AC 120,00 kWh Rp180.000' })).toBeVisible();
        await expectNoWhitespaceInCurrency(page);
      });
    });
  }
});

test.describe('Formatter strings of the Demo_Data reference (29.5, 11.3, 11.4, 11.5, 11.6)', () => {
  test('Dashboard, Simulator difference and power strings', async ({ page }) => {
    await page.goto('/');
    // 29.5: 138.6 kWh at 1500 gives 207,900; 11.3: 15.6 and 138.6 with two decimals.
    await expectDashboardTotals(page, { energy: '138,60 kWh', cost: 'Rp207.900' });
    await expect(page.getByRole('row', { name: '2 Laptop 15,60 kWh Rp23.400' })).toBeVisible();
    await expectNoWhitespaceInCurrency(page);

    // AC 8 -> 4 h/day: Energy_Difference -60 kWh (11.3), Cost_Difference -90,000 (11.4),
    // Percentage_Change -43.290043 (11.5).
    await openPage(page, 'Simulator');
    await expect(page.getByRole('cell', { name: '65 W', exact: true })).toBeVisible(); // 11.6
    await page.getByLabel('Hours per day: AC').fill('4');
    const energyCard = page.getByRole('region', { name: 'Estimated energy (kWh)' });
    const costCard = page.getByRole('region', { name: 'Estimated cost' });
    await expect(energyCard.getByText('-60,00 kWh', { exact: true })).toBeVisible();
    await expect(energyCard.getByText('-43,3%', { exact: true })).toBeVisible();
    await expect(costCard.getByText('-Rp90.000', { exact: true })).toBeVisible();
    await expect(costCard.getByText('Rp207.900', { exact: true })).toBeVisible();
    await expectNoWhitespaceInCurrency(page);
  });
});

test.describe('Formatter strings of seeded data (11.3, 11.4, 11.6, 11.8, 11.9)', () => {
  test.beforeEach(async ({ page }) => {
    // Energies: 1200 kWh, 0.004, 0.125, 50 and 0.0075 kWh. Tariff 20 makes 0.125 kWh cost exactly 2.5.
    await seedSnapshot(
      page,
      snapshotOf(
        [
          appliance('Heater', 5000, 8, 30),
          appliance('Tiny', 2, 1, 2),
          appliance('Half', 125, 1, 1),
          appliance('Giant', 50000, 1, 1),
          appliance('Mid', 7.5, 1, 1),
        ],
        20
      )
    );
  });

  test('grouping, halfExpand rounding, zero values and power strings', async ({ page }) => {
    await page.goto('/#/appliances');
    // 11.8: 0.125 kWh -> "0,13 kWh" and 2.5 Rp -> "Rp3"; 11.1/11.9: 0.004 kWh -> "0,00 kWh", Rp0.
    await expect(page.getByRole('row', { name: /^Half\b.*0,13 kWh Rp3(?![\d.,])/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /^Tiny\b.*0,00 kWh Rp0(?![\d.,])/ })).toBeVisible();
    // 11.2: "." groups thousands, "," is the decimal separator.
    await expect(
      page.getByRole('row', { name: /^Heater\b.*1\.200,00 kWh Rp24\.000(?![\d.,])/ })
    ).toBeVisible();
    await expect(
      page.getByRole('row', { name: /^Giant\b.*50,00 kWh Rp1\.000(?![\d.,])/ })
    ).toBeVisible();
    // Total 1250.1365 kWh at 20 is 25,002.73.
    await openPage(page, 'Dashboard');
    await expectDashboardTotals(page, { energy: '1.250,14 kWh', cost: 'Rp25.003' });
    await expectNoWhitespaceInCurrency(page);

    // 11.6: power with at most 2 fraction digits, no trailing zeros, "." grouping.
    await openPage(page, 'Simulator');
    await expect(page.getByRole('cell', { name: '5.000 W', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '50.000 W', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '125 W', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '7,5 W', exact: true })).toBeVisible();
  });

  test('a difference that rounds to zero shows no minus sign (11.9, D-23)', async ({ page }) => {
    await page.goto('/#/simulator');
    // Excluding "Tiny" changes the energy by -0.004 kWh, the cost by -Rp0.08 and the percentage by
    // about -0.0003 %: all three round to zero and must show no "-" and no "+".
    await page.getByLabel('Include in simulation: Tiny').uncheck();
    const energyCard = page.getByRole('region', { name: 'Estimated energy (kWh)' });
    const costCard = page.getByRole('region', { name: 'Estimated cost' });
    await expect(energyCard.getByText('0,00 kWh', { exact: true }).first()).toBeVisible();
    await expect(costCard.getByText('Rp0', { exact: true }).first()).toBeVisible();
    await expect(energyCard.getByText('0,0%', { exact: true })).toBeVisible();
    const text = (await leafTexts(page)).join('\n');
    expect(text).not.toMatch(/-0,00 kWh|-Rp0(?!\d|\.)|-0,0%|\+0,0%/);
    await expectNoWhitespaceInCurrency(page);
  });
});

test('a positive Percentage_Change starts with "+" and a positive difference has no sign (11.3, 11.4, 11.5)', async ({
  page,
}) => {
  // 100 W x 4 h x 30 days = 12 kWh (Rp18.000); at 5 h/day it is 15 kWh (+25 %).
  await seedSnapshot(page, snapshotOf([appliance('Lamp', 100, 4, 30)], 1500));
  await page.goto('/#/simulator');
  await page.getByLabel('Hours per day: Lamp').fill('5');
  const energyCard = page.getByRole('region', { name: 'Estimated energy (kWh)' });
  const costCard = page.getByRole('region', { name: 'Estimated cost' });
  await expect(energyCard.getByText('12,00 kWh', { exact: true })).toBeVisible();
  await expect(energyCard.getByText('15,00 kWh', { exact: true })).toBeVisible();
  await expect(energyCard.getByText('3,00 kWh', { exact: true }).first()).toBeVisible();
  await expect(energyCard.getByText('+25,0%', { exact: true })).toBeVisible();
  await expect(costCard.getByText('Rp18.000', { exact: true })).toBeVisible();
  await expect(costCard.getByText('Rp22.500', { exact: true })).toBeVisible();
  await expect(costCard.getByText('Rp4.500', { exact: true }).first()).toBeVisible();
  await expectNoWhitespaceInCurrency(page);
});
