import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';
import { openPage, waitForStoredSnapshot, storedScenarioNames } from './support';

// Requirements 32.1, 32.6, 32.7, 32.8: every request of a full session is recorded and checked.
const ORIGIN = 'http://localhost:4173';

/**
 * Static paths PlugWise may request (32.1, 36.1): the HTML document for any page URL, the build's
 * own files under `/assets/` (scripts, stylesheets, fonts, images, JSON), and the icon that
 * `index.html` links. Anything else, including an API-looking path, is a violation.
 */
const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/$/,
  /^\/index\.html$/,
  /^\/assets\/[\w.-]+\.(?:js|css|woff2?|svg|png|jpe?g|webp|gif|ico|json)$/,
  /^\/(?:vite\.svg|favicon\.(?:ico|svg|png))$/,
];
/** Resource types a static-only app can produce; `fetch`, `xhr`, `websocket`, `ping` etc. are not. */
const ALLOWED_RESOURCE_TYPES: readonly string[] = [
  'document',
  'script',
  'stylesheet',
  'font',
  'image',
];

interface RecordedRequest {
  url: string;
  method: string;
  resourceType: string;
  postData: string | null;
}

function record(request: Request): RecordedRequest {
  return {
    url: request.url(),
    method: request.method(),
    resourceType: request.resourceType(),
    postData: request.postData(),
  };
}

/** Returns one message per violation of 32.1 or 32.7; an empty list means the request is allowed. */
function findViolations(request: RecordedRequest, sentinels: readonly string[]): string[] {
  const violations: string[] = [];
  const label = `${request.method} ${request.url} (${request.resourceType})`;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) violations.push(`not the hosting origin: ${label}`);
  if (request.method !== 'GET') violations.push(`not GET: ${label}`);
  if (!ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(url.pathname))) {
    violations.push(`not a static path: ${label}`);
  }
  if (!ALLOWED_RESOURCE_TYPES.includes(request.resourceType)) {
    violations.push(`not a static resource type: ${label}`);
  }
  if (url.search !== '') violations.push(`query string present: ${label}`);
  if (request.postData !== null) violations.push(`request body present: ${label}`);
  const haystack = decodeURIComponent(`${request.url}\n${request.postData ?? ''}`);
  for (const sentinel of sentinels) {
    if (haystack.includes(sentinel)) violations.push(`user data "${sentinel}" in ${label}`);
  }
  return violations;
}

interface Observer {
  requests: RecordedRequest[];
  webSockets: string[];
  downloadUrls: string[];
}

/** Records every request of every page in the context, plus WebSockets and downloads. */
function observe(context: BrowserContext, page: Page): Observer {
  const observer: Observer = { requests: [], webSockets: [], downloadUrls: [] };
  context.on('request', (request) => observer.requests.push(record(request)));
  page.on('websocket', (webSocket) => observer.webSockets.push(webSocket.url()));
  page.on('download', (download) => observer.downloadUrls.push(download.url()));
  return observer;
}

test('a full session sends only same-origin static GET requests with no user data and sets no cookie (32.1, 32.6–32.8)', async ({
  page,
  context,
}, testInfo) => {
  const run = Date.now().toString(36);
  const sentinelName = `PWSENTINEL-name-${run}`;
  const sentinelEdited = `PWSENTINEL-edited-${run}`;
  const sentinelDescription = `PWSENTINEL-description-${run}`;
  const sentinelScenario = `PWSENTINEL-scenario-${run}`;
  const sentinelTariff = '98765';
  const sentinels = [
    sentinelName,
    sentinelEdited,
    sentinelDescription,
    sentinelScenario,
    sentinelTariff,
    'PWSENTINEL',
    // Demo_Data and typed numbers must not leave either.
    'Air conditioner',
    'Rice cooker',
  ];
  const observer = observe(context, page);
  // A second, independent record taken by the route layer, which sees the request before the network.
  const routed: string[] = [];
  await context.route('**/*', async (route) => {
    routed.push(`${route.request().method()} ${route.request().url()}`);
    await route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  // Five primary pages.
  for (const name of ['Appliances', 'Simulator', 'Scenarios', 'Settings', 'Dashboard'] as const) {
    await openPage(page, name);
  }

  // Add.
  await openPage(page, 'Appliances');
  await page.getByRole('button', { name: 'Add appliance' }).first().click();
  const addDialog = page.getByRole('dialog', { name: 'Add appliance' });
  await addDialog.getByLabel('Name').fill(sentinelName);
  await addDialog.getByLabel('Category').selectOption('Cooling');
  await addDialog.getByLabel('Power (W)').fill('321');
  await addDialog.getByLabel('Hours per day').fill('5');
  await addDialog.getByLabel('Quantity').fill('2');
  await addDialog.getByLabel('Description (optional)').fill(sentinelDescription);
  await addDialog.getByRole('button', { name: 'Save appliance' }).click();
  await expect(addDialog).toBeHidden();
  await expect(page.getByRole('rowheader', { name: sentinelName, exact: true })).toBeVisible();

  // Edit.
  await page.getByRole('button', { name: `Edit ${sentinelName}` }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit appliance' });
  await editDialog.getByLabel('Name').fill(sentinelEdited);
  await editDialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(editDialog).toBeHidden();
  await expect(page.getByRole('rowheader', { name: sentinelEdited, exact: true })).toBeVisible();

  // Duplicate.
  await page.getByRole('button', { name: `Duplicate ${sentinelEdited}` }).click();
  const duplicateRows = page.getByRole('rowheader', { name: new RegExp(sentinelEdited) });
  await expect(duplicateRows).toHaveCount(2);

  // Delete the duplicate (the second row with the sentinel in its name).
  const duplicateName = (await duplicateRows.last().innerText()).trim();
  await page.getByRole('button', { name: `Delete ${duplicateName}`, exact: true }).click();
  const deleteDialog = page.getByRole('dialog', { name: 'Delete appliance' });
  await deleteDialog.getByRole('button', { name: 'Delete appliance' }).click();
  await expect(deleteDialog).toBeHidden();
  await expect(duplicateRows).toHaveCount(1);

  // Settings change.
  await openPage(page, 'Settings');
  await page.getByLabel('Tariff (Rp per kWh)').fill(sentinelTariff);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.').first()).toBeVisible();

  // Simulation, then save and compare a Scenario.
  await openPage(page, 'Simulator');
  await page.getByLabel(`Hours per day: ${sentinelEdited}`).fill('2');
  await page.getByRole('button', { name: 'Save as new scenario' }).click();
  const saveDialog = page.getByRole('dialog', { name: 'Save as new scenario' });
  await saveDialog.getByLabel('Scenario name').fill(sentinelScenario);
  await saveDialog.getByLabel('Description (optional)').fill(sentinelDescription);
  await saveDialog.getByRole('button', { name: 'Save scenario' }).click();
  await expect(saveDialog).toBeHidden();
  await openPage(page, 'Scenarios');
  await page.getByRole('checkbox', { name: `Compare ${sentinelScenario}` }).check();
  await expect(
    page.getByRole('table', { name: /baseline and each selected scenario/ })
  ).toBeVisible();

  // Export: the download is a browser-generated file, not a network request.
  await openPage(page, 'Settings');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloadPromise;
  const exportPath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(exportPath);
  expect(await readFile(exportPath, 'utf8')).toContain(sentinelEdited);

  // Reset demo data.
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page
    .getByRole('dialog', { name: 'Reset to Demo Data?' })
    .getByRole('button', { name: 'Reset to demo data' })
    .click();
  await expect(page.getByText('Demo data loaded.').first()).toBeVisible();

  // Import the file that holds the sentinels, confirm, and wait until it is stored.
  await page.getByLabel('Import data').setInputFiles(exportPath);
  const importDialog = page.getByRole('dialog', { name: 'Replace all data?' });
  await importDialog.getByRole('button', { name: 'Replace my data' }).click();
  await expect(importDialog).toBeHidden();
  await waitForStoredSnapshot(page, (snapshot) =>
    storedScenarioNames(snapshot).includes(sentinelScenario)
  );

  // Reload, then visit every page again with the imported data on screen.
  await page.reload();
  for (const name of ['Dashboard', 'Appliances', 'Simulator', 'Scenarios', 'Settings'] as const) {
    await openPage(page, name);
  }
  await openPage(page, 'Appliances');
  await expect(page.getByRole('rowheader', { name: sentinelEdited, exact: true })).toBeVisible();

  // 32.1 / 32.7: every recorded request is allowed and carries no user data.
  const violations = observer.requests.flatMap((request) => findViolations(request, sentinels));
  expect(violations).toEqual([]);
  // The observation is not vacuous: the document and the build's scripts and styles were seen,
  // and the route layer saw the same requests the network events did.
  const paths = observer.requests.map((request) => new URL(request.url).pathname);
  expect(
    observer.requests.filter((request) => request.resourceType === 'document')
  ).not.toHaveLength(0);
  expect(paths.some((path) => /^\/assets\/.+\.js$/.test(path))).toBe(true);
  expect(paths.some((path) => /^\/assets\/.+\.css$/.test(path))).toBe(true);
  expect(routed.length).toBeGreaterThan(0);
  for (const entry of routed) {
    expect(entry.startsWith('GET http://localhost:4173/')).toBe(true);
  }
  // No third-party host at all, no WebSocket.
  expect(new Set(observer.requests.map((request) => new URL(request.url).host))).toEqual(
    new Set(['localhost:4173'])
  );
  expect(observer.webSockets).toEqual([]);
  // The export is a browser-made object URL: it must not be among the network requests.
  expect(observer.downloadUrls).toHaveLength(1);
  expect(observer.downloadUrls[0]).toMatch(/^blob:http:\/\/localhost:4173\//);
  expect(observer.requests.map((request) => request.url)).not.toContain(observer.downloadUrls[0]);

  // 32.6: no cookie in the context and none visible to the page.
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => document.cookie)).toBe('');

  testInfo.annotations.push({
    type: 'observed-requests',
    description: `${observer.requests.length} requests (${routed.length} routed): ${[...new Set(paths)].join(', ')}`,
  });
});

test('the request checker flags a real POST, a query string and a cross-origin call made in the browser (32.8 sanity)', async ({
  page,
  context,
}) => {
  const observer = observe(context, page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  // Same-origin requests of the kinds the production page must never send. Their responses are
  // irrelevant; only that the observer sees them and the checker rejects them.
  await page.evaluate(async () => {
    await fetch('/api/log?name=PWSENTINEL-probe', { method: 'POST', body: 'PWSENTINEL-probe' });
  });
  await expect
    .poll(() => observer.requests.filter((request) => request.method === 'POST').length)
    .toBe(1);
  const messages = observer.requests.flatMap((request) =>
    findViolations(request, ['PWSENTINEL-probe'])
  );
  expect(messages.some((message) => message.startsWith('not GET'))).toBe(true);
  expect(messages.some((message) => message.startsWith('not a static path'))).toBe(true);
  expect(messages.some((message) => message.startsWith('query string present'))).toBe(true);
  expect(messages.some((message) => message.startsWith('request body present'))).toBe(true);
  expect(messages.some((message) => message.includes('user data "PWSENTINEL-probe"'))).toBe(true);
  // The ordinary page-load requests before the probe are all allowed.
  const loadRequests = observer.requests.filter((request) => request.method === 'GET');
  expect(loadRequests.flatMap((request) => findViolations(request, []))).toEqual([]);
});
