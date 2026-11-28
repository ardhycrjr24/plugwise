import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  addAppliance,
  expectApplianceCount,
  expectDashboardTotals,
  openPage,
  setTariff,
  storedApplianceNames,
  waitForStoredSnapshot,
} from './support';

// Requirement 25.5: export, re-import through the file chooser, confirm, reload, same Dashboard.
test('exported data re-imported after a reset restores the same Dashboard strings', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await expectDashboardTotals(page, { energy: '138,60 kWh', cost: 'Rp207.900' });

  // Custom data: one more Appliance and a user tariff. 12 kWh more, 150,60 kWh × 2000.
  await addAppliance(page, {
    name: 'Fan',
    category: 'Cooling',
    powerWatts: '50',
    hoursPerDay: '4',
    quantity: '2',
  });
  await setTariff(page, '2000');
  await openPage(page, 'Dashboard');
  await expectDashboardTotals(page, { energy: '150,60 kWh', cost: 'Rp301.200' });

  // Real download from the Export button.
  await openPage(page, 'Settings');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const exportPath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(exportPath);
  const exported: unknown = JSON.parse(await readFile(exportPath, 'utf8'));
  expect(exported).toMatchObject({
    appliances: expect.arrayContaining([expect.objectContaining({ name: 'Fan' })]),
    settings: expect.objectContaining({ tariffPerKwh: 2000 }),
  });

  // Change the data: reset to Demo_Data and check the Dashboard really differs.
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page
    .getByRole('dialog', { name: 'Reset to Demo Data?' })
    .getByRole('button', { name: 'Reset to demo data' })
    .click();
  await expect(page.getByText('Demo data loaded.').first()).toBeVisible();
  await openPage(page, 'Dashboard');
  await expectApplianceCount(page, 3);
  await expectDashboardTotals(page, { energy: '138,60 kWh', cost: 'Rp207.900' });

  // Import the exported file through the file input and confirm the dialog.
  await openPage(page, 'Settings');
  await page.getByLabel('Import data').setInputFiles(exportPath);
  const dialog = page.getByRole('dialog', { name: 'Replace all data?' });
  await expect(dialog).toContainText('4 appliances and 0 scenarios');
  await dialog.getByRole('button', { name: 'Replace my data' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(/Import complete: 4 appliances and 0 scenarios/).first()
  ).toBeVisible();

  // Reload after the import reached LocalStorage.
  await waitForStoredSnapshot(page, (snapshot) => storedApplianceNames(snapshot).includes('Fan'));
  await page.reload();

  await openPage(page, 'Dashboard');
  await expectApplianceCount(page, 4);
  await expectDashboardTotals(page, { energy: '150,60 kWh', cost: 'Rp301.200' });
});
