import { expect, test, type Browser, type Page } from '@playwright/test';

// Requirements 31.2, 31.3 (and 15.4, 19.5 through the same recalculation path), Assumption A-40,
// design §13.6 (task 35.1). Both measurements run in desktop Chromium against the production build
// served by `vite preview`, with no network or CPU throttling, and nothing is mocked.
//
// Maximum dataset (D-14, 31.1): 200 Appliances and 50 Scenarios, each Scenario holding an Override
// for each of the 200 Appliances. It is seeded into LocalStorage before the first load, the same
// data path a returning user has (see formatter-browser.spec.ts).
//
// 31.2 markers, both taken with `performance.now()` inside the page:
//   start = a capture-phase `input` listener on `document` (it runs before React's root listener,
//           so it stamps the moment the input event is dispatched);
//   end   = the first animation frame after the DOM shows the expected simulated energy and the
//           expected simulated cost in the comparison cards. All ten comparison values are rendered
//           in one React commit, so that moment includes the other eight values. After the stop the
//           test also checks the two differences and that no value is the "unavailable" mark.
// Requirement 31.2 names no warm-up, so all five consecutive changes are measured and the median
// is asserted.
//
// 31.3 markers: start = navigation start (`performance.now()` is relative to `timeOrigin`);
//   end = the first animation frame after the Dashboard shows the stored total energy, total cost
//   and Appliance count. Each of 5 loads uses a fresh browser context (cold HTTP cache), and every
//   load must meet the budget, which is stricter than a single load.

const SNAPSHOT_KEY = 'plugwise:snapshot';
const APPLIANCE_COUNT = 200;
const SCENARIO_COUNT = 50;
const TARIFF_PER_KWH = 1500;
const CATEGORIES = ['Cooling', 'Computing', 'Lighting', 'Kitchen', 'Entertainment', 'Other'];

const OVERRIDE_BUDGET_MS = 300; // 31.2, A-40
const DASHBOARD_BUDGET_MS = 2000; // 31.3, A-40
const OVERRIDE_CHANGES = 5; // 31.2: median of 5 consecutive changes
const DASHBOARD_LOADS = 5;

interface SeedAppliance {
  id: string;
  name: string;
  category: string;
  powerWatts: number;
  hoursPerDay: number;
  daysPerPeriod: number;
  quantity: number;
}

// Values are chosen so that every energy is an exact multiple of 0.05 kWh and the tariff is an
// integer. Totals therefore never sit on a rounding tie, and the expected strings can be formatted
// with plain `Intl` without reproducing application rounding rules.
function buildAppliances(): SeedAppliance[] {
  return Array.from({ length: APPLIANCE_COUNT }, (_, index) => ({
    id: `perf-appliance-${index}`,
    name: `Appliance ${String(index + 1).padStart(3, '0')}`,
    category: CATEGORIES[index % CATEGORIES.length] ?? 'Other',
    powerWatts: 100 * (1 + (index % 20)),
    hoursPerDay: 0.5 * (1 + (index % 16)),
    daysPerPeriod: 1 + (index % 30),
    quantity: 1 + (index % 4),
  }));
}

function buildSnapshot(appliances: SeedAppliance[]): string {
  const scenarios = Array.from({ length: SCENARIO_COUNT }, (_, scenarioIndex) => ({
    id: `perf-scenario-${scenarioIndex}`,
    name: `Scenario ${String(scenarioIndex + 1).padStart(2, '0')}`,
    description: '',
    createdAt: '2025-03-04T09:00:00.000Z',
    applianceOverrides: Object.fromEntries(
      appliances.map((appliance, index) => [
        appliance.id,
        (index + scenarioIndex) % 7 === 0
          ? { isExcluded: true }
          : {
              hoursPerDay: 0.5 * (1 + ((index + scenarioIndex) % 12)),
              daysPerPeriod: 1 + ((index + scenarioIndex) % 30),
              quantity: 1 + ((index + 2 * scenarioIndex) % 5),
            },
      ])
    ),
  }));
  return JSON.stringify({
    version: '1.0',
    lastModified: '2025-03-04T09:00:00.000Z',
    appliances,
    settings: {
      tariffPerKwh: TARIFF_PER_KWH,
      currency: 'IDR',
      billingPeriodDays: 30,
      isExampleTariff: false,
    },
    scenarios,
    isDemoData: false,
  });
}

function energyKwh(appliance: SeedAppliance): number {
  return (
    (appliance.powerWatts * appliance.hoursPerDay * appliance.daysPerPeriod * appliance.quantity) /
    1000
  );
}

const energyFormat = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const costFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

function expectedEnergyText(kwh: number): string {
  return `${energyFormat.format(kwh)} kWh`;
}

function expectedCostText(kwh: number): string {
  const cost = Math.round(kwh * TARIFF_PER_KWH);
  return `${cost < 0 ? '-' : ''}Rp${costFormat.format(Math.abs(cost))}`;
}

function median(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? Number.NaN)
    : ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function summarize(samples: number[]): {
  samples: number[];
  median: number;
  min: number;
  max: number;
} {
  return {
    samples: samples.map(round1),
    median: round1(median(samples)),
    min: round1(Math.min(...samples)),
    max: round1(Math.max(...samples)),
  };
}

async function record(name: string, body: unknown): Promise<void> {
  const text = JSON.stringify(body);
  test.info().annotations.push({ type: name, description: text });
  await test.info().attach(name, { body: text, contentType: 'application/json' });
}

interface SimulatorProbe {
  arm: (target: { energy: string; cost: string }) => void;
  inputAt: number | null;
  doneAt: number | null;
}

declare global {
  interface Window {
    __perf: SimulatorProbe;
  }
}

/** Installs the 31.2 stopwatch before any page script runs. */
async function installSimulatorProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let target: { energy: string; cost: string } | null = null;
    const probe: SimulatorProbe = {
      inputAt: null,
      doneAt: null,
      arm(next) {
        target = next;
        probe.inputAt = null;
        probe.doneAt = null;
      },
    };
    window.__perf = probe;

    document.addEventListener(
      'input',
      () => {
        if (target !== null && probe.inputAt === null) probe.inputAt = performance.now();
      },
      true
    );

    const simulatedValue = (cardTitle: string): string | null => {
      for (const heading of document.querySelectorAll('h3')) {
        if (heading.textContent !== cardTitle) continue;
        for (const term of heading.parentElement?.querySelectorAll('dt') ?? []) {
          if (term.textContent === 'Simulated') {
            return term.nextElementSibling?.textContent?.trim() ?? null;
          }
        }
      }
      return null;
    };

    let isStopping = false;
    const check = (): void => {
      if (target === null || probe.inputAt === null || probe.doneAt !== null || isStopping) return;
      if (
        simulatedValue('Estimated energy (kWh)') === target.energy &&
        simulatedValue('Estimated cost') === target.cost
      ) {
        isStopping = true;
        requestAnimationFrame(() => {
          probe.doneAt = performance.now();
          isStopping = false;
        });
      }
    };
    new MutationObserver(check).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

async function seed(target: { addInitScript: Page['addInitScript'] }, raw: string): Promise<void> {
  await target.addInitScript(
    ([key, value]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    },
    [SNAPSHOT_KEY, raw] as const
  );
}

test.describe('Performance (31.2, 31.3)', () => {
  // Timings must not be distorted by tests of this file running side by side.
  test.describe.configure({ mode: 'serial' });

  const appliances = buildAppliances();
  const snapshot = buildSnapshot(appliances);
  const baselineKwh = appliances.reduce((sum, appliance) => sum + energyKwh(appliance), 0);

  test('31.2: median of 5 Override changes shows the recalculated comparison within 300 ms (maximum dataset)', async ({
    page,
  }) => {
    await seed(page, snapshot);
    await installSimulatorProbe(page);
    await page.goto('/#/simulator');
    await expect(page.getByRole('heading', { level: 1, name: 'Simulator' })).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'Appliance 200', exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 3, name: 'Estimated energy (kWh)' })
    ).toBeVisible();
    // Readiness only: wait one frame so initial rendering is not part of the first sample.
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    );

    const samples: number[] = [];
    let simulatedKwh = baselineKwh;
    for (let change = 0; change < OVERRIDE_CHANGES; change += 1) {
      const appliance = appliances[change];
      if (appliance === undefined) throw new Error('missing seeded appliance');
      const newHours = 3 + change; // an integer that differs from the baseline hours (0.5 to 2.5)
      simulatedKwh +=
        (appliance.powerWatts *
          (newHours - appliance.hoursPerDay) *
          appliance.daysPerPeriod *
          appliance.quantity) /
        1000;
      const energy = expectedEnergyText(simulatedKwh);
      const cost = expectedCostText(simulatedKwh);

      await page.evaluate(
        (target) => {
          window.__perf.arm(target);
        },
        { energy, cost }
      );
      await page.getByLabel(`Hours per day: ${appliance.name}`).fill(String(newHours));
      await page.waitForFunction(() => window.__perf.doneAt !== null);

      const { inputAt, doneAt } = await page.evaluate(() => ({
        inputAt: window.__perf.inputAt,
        doneAt: window.__perf.doneAt,
      }));
      if (inputAt === null || doneAt === null) throw new Error('the stopwatch did not stop');
      samples.push(doneAt - inputAt);

      // The stop condition covered simulated energy and cost; check the rest of the comparison.
      const energyDifference = simulatedKwh - baselineKwh;
      const energyCard = page
        .getByRole('heading', { level: 3, name: 'Estimated energy (kWh)' })
        .locator('..');
      const costCard = page
        .getByRole('heading', { level: 3, name: 'Estimated cost' })
        .locator('..');
      await expect(energyCard.locator('dd').nth(0)).toHaveText(expectedEnergyText(baselineKwh));
      await expect(energyCard.locator('dd').nth(2)).toContainText(
        expectedEnergyText(energyDifference)
      );
      await expect(costCard.locator('dd').nth(2)).toContainText(expectedCostText(energyDifference));
      for (const card of [energyCard, costCard]) {
        await expect(card.locator('dd').nth(3)).toHaveText(/^[+-]?\d+,\d%$/);
      }
    }

    const result = summarize(samples);
    await record('31.2 override change latency (ms)', {
      ...result,
      budgetMs: OVERRIDE_BUDGET_MS,
      marginMs: round1(OVERRIDE_BUDGET_MS - result.median),
    });
    expect(result.median).toBeLessThanOrEqual(OVERRIDE_BUDGET_MS);
  });

  async function measureDashboardLoad(
    browser: Browser
  ): Promise<{ domMs: number; paintMs: number }> {
    const context = await browser.newContext({ baseURL: 'http://localhost:4173' });
    try {
      const page = await context.newPage();
      await seed(context, snapshot);
      const expected = {
        energy: expectedEnergyText(baselineKwh),
        cost: expectedCostText(baselineKwh),
        count: String(APPLIANCE_COUNT),
      };
      await page.addInitScript((target) => {
        const probe = { domAt: null as number | null, paintAt: null as number | null };
        (window as unknown as { __dashboard: typeof probe }).__dashboard = probe;
        const valueOf = (title: string): string | null => {
          for (const heading of document.querySelectorAll('h3')) {
            if (heading.textContent === title) {
              return heading.parentElement?.querySelector('p')?.textContent?.trim() ?? null;
            }
          }
          return null;
        };
        const check = (): void => {
          if (probe.domAt !== null) return;
          if (
            valueOf('Total estimated energy (kWh)') === target.energy &&
            valueOf('Total estimated cost') === target.cost &&
            valueOf('Appliance records') === target.count
          ) {
            probe.domAt = performance.now();
            requestAnimationFrame(() => {
              probe.paintAt = performance.now();
            });
          }
        };
        new MutationObserver(check).observe(document, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      }, expected);

      await page.goto('/#/dashboard');
      await page.waitForFunction(
        () =>
          (window as unknown as { __dashboard: { paintAt: number | null } }).__dashboard.paintAt !==
          null
      );
      const times = await page.evaluate(() => {
        const probe = (window as unknown as { __dashboard: { domAt: number; paintAt: number } })
          .__dashboard;
        return { domMs: probe.domAt, paintMs: probe.paintAt };
      });
      // Starting at navigation start is only valid if this document was the navigation target.
      const navigationStart = await page.evaluate(
        () => performance.getEntriesByType('navigation')[0]?.startTime ?? Number.NaN
      );
      expect(navigationStart).toBe(0);
      // The Dashboard also lists every Appliance in the ranking (13.6).
      await expect(
        page.getByRole('region', { name: 'Estimated consumption ranking table' }).getByRole('row')
      ).toHaveCount(APPLIANCE_COUNT + 1);
      return times;
    } finally {
      await context.close();
    }
  }

  test('31.3: Dashboard shows the stored totals and count within 2 s of navigation start (maximum dataset)', async ({
    browser,
  }) => {
    const domSamples: number[] = [];
    const paintSamples: number[] = [];
    for (let load = 0; load < DASHBOARD_LOADS; load += 1) {
      const { domMs, paintMs } = await measureDashboardLoad(browser);
      domSamples.push(domMs);
      paintSamples.push(paintMs);
    }
    const paint = summarize(paintSamples);
    await record('31.3 dashboard values rendered (ms from navigation start)', {
      ...paint,
      domCommitSamples: domSamples.map(round1),
      budgetMs: DASHBOARD_BUDGET_MS,
      marginMs: round1(DASHBOARD_BUDGET_MS - paint.max),
    });
    // 31.3 states a single load; every one of the five fresh loads must meet it.
    expect(paint.max).toBeLessThanOrEqual(DASHBOARD_BUDGET_MS);
  });
});
