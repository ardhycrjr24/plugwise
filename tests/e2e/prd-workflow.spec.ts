import { expect, test } from '@playwright/test';
import {
  addAppliance,
  expectApplianceCount,
  expectDashboardTotals,
  openPage,
  setTariff,
  storedApplianceNames,
  storedScenarioNames,
  storedTariff,
  waitForStoredSnapshot,
} from './support';

// Requirement 37.5: the PRD workflow in one fresh browser context (no stored snapshot), through the
// real production build and the real LocalStorage.
test('PRD workflow: Demo_Data, add, tariff, Dashboard, simulate, save, compare, reload', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/dashboard$/);

  // Demo_Data loads on first launch (D-4); reference values of 29.5 and 29.11 at the 1500 tariff.
  await expectApplianceCount(page, 3);
  await expectDashboardTotals(page, { energy: '138,60 kWh', cost: 'Rp207.900' });
  await expect(page.getByRole('row', { name: '1 AC 120,00 kWh Rp180.000' })).toBeVisible();
  await expect(page.getByRole('row', { name: '2 Laptop 15,60 kWh Rp23.400' })).toBeVisible();
  await expect(page.getByRole('row', { name: '3 LED lamp 3,00 kWh Rp4.500' })).toBeVisible();

  // Add an Appliance: 50 W × 4 h × 30 days × 2 = 12 kWh.
  await addAppliance(page, {
    name: 'Fan',
    category: 'Cooling',
    powerWatts: '50',
    hoursPerDay: '4',
    quantity: '2',
  });
  await expect(page.getByRole('row', { name: /^Fan\b.*12,00 kWh Rp18\.000/ })).toBeVisible();

  // Tariff 2000: 150,60 kWh × 2000 = Rp301.200.
  await setTariff(page, '2000');
  await openPage(page, 'Dashboard');
  await expectApplianceCount(page, 4);
  await expectDashboardTotals(page, { energy: '150,60 kWh', cost: 'Rp301.200' });

  // Simulator: AC 8 → 4 h/day. AC falls from 120 to 60 kWh, so the total falls by 60 kWh.
  await openPage(page, 'Simulator');
  await page.getByLabel('Hours per day: AC').fill('4');
  const energyCard = page.getByRole('region', { name: 'Estimated energy (kWh)' });
  const costCard = page.getByRole('region', { name: 'Estimated cost' });
  await expect(energyCard).toContainText('150,60 kWh');
  await expect(energyCard).toContainText('90,60 kWh');
  await expect(energyCard).toContainText('-60,00 kWh');
  await expect(energyCard).toContainText('-39,8%');
  await expect(costCard).toContainText('Rp301.200');
  await expect(costCard).toContainText('Rp181.200');
  await expect(costCard).toContainText('-Rp120.000');
  await expect(costCard).toContainText('-39,8%');

  // The simulation never changes the saved Appliances.
  await openPage(page, 'Appliances');
  await expect(page.getByRole('row', { name: /^AC\b.*120,00 kWh Rp240\.000/ })).toBeVisible();

  // Save the simulation as a Scenario, then compare it on the Scenarios page.
  await openPage(page, 'Simulator');
  await page.getByLabel('Hours per day: AC').fill('4');
  await page.getByRole('button', { name: 'Save as new scenario' }).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save as new scenario' });
  await saveDialog.getByLabel('Scenario name').fill('AC four hours');
  await saveDialog.getByRole('button', { name: 'Save scenario' }).click();
  await expect(saveDialog).toBeHidden();

  await openPage(page, 'Scenarios');
  const card = page.getByRole('article', { name: 'AC four hours' });
  await expect(card).toContainText('90,60 kWh');
  await expect(card).toContainText('Rp181.200');
  await page.getByRole('checkbox', { name: 'Compare AC four hours' }).check();
  const comparison = page.getByRole('table', { name: /baseline and each selected scenario/ });
  await expect(comparison.getByRole('columnheader')).toHaveText(['Baseline', /^AC four hours/]);
  const energyTotal = comparison.getByRole('row', { name: /^Estimated total 150,60 kWh/ });
  await expect(energyTotal).toHaveText(/150,60 kWh\s*90,60 kWh/);
  const costTotal = comparison.getByRole('row', { name: /^Estimated total Rp301\.200/ });
  await expect(costTotal).toHaveText(/Rp301\.200\s*Rp181\.200/);

  // Reload only after the debounced write has reached LocalStorage.
  await waitForStoredSnapshot(
    page,
    (snapshot) =>
      storedApplianceNames(snapshot).includes('Fan') &&
      storedTariff(snapshot) === 2000 &&
      storedScenarioNames(snapshot).includes('AC four hours')
  );
  await page.reload();

  // Persisted data survives the reload.
  await expect(page.getByRole('heading', { level: 1, name: 'Scenarios' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'AC four hours' })).toContainText('90,60 kWh');
  await openPage(page, 'Dashboard');
  await expectApplianceCount(page, 4);
  await expectDashboardTotals(page, { energy: '150,60 kWh', cost: 'Rp301.200' });
  await openPage(page, 'Appliances');
  await expect(page.getByRole('rowheader', { name: 'Fan', exact: true })).toBeVisible();
  await openPage(page, 'Settings');
  await expect(page.getByLabel('Tariff (Rp per kWh)')).toHaveValue('2000');
});
