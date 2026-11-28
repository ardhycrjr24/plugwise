/**
 * Task 29.2: Estimate_Label, Disclaimer, savings-label and forbidden-word text scans over the
 * real application (`renderApp`), page by page (12.1, 12.2, 12.4–12.8, 39.3). The Task 29.1 sweep
 * (limit messages inside the same panel, no NaN/Infinity/undefined/null/-0) is not repeated.
 *
 * jsdom only: the scans read the DOM text. Recharts draws nothing at zero width, so chart axis
 * titles and plotted bars are not visible here; the chart titles and the text-alternative tables,
 * which 12.1 names explicitly, are scanned. Rendered appearance belongs to Playwright (Task 33).
 */
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  DISCLAIMER_ESTIMATE_STATEMENT,
  DISCLAIMER_POWER_STATEMENT,
  DISCLAIMER_SAVINGS_STATEMENT,
} from '@/components/shared/disclaimer';
import { SAVINGS_NOTE } from '@/components/shared/savings-value';
import { OUT_OF_RANGE_TEXT, formatLimitMessage } from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { goTo, PAGES, rawSnapshotOf } from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

const CREATED_AT = '2025-01-01T00:00:00.000Z';

function scenario(id: string, name: string, overrides: Scenario['applianceOverrides']): Scenario {
  return { id, name, description: '', applianceOverrides: overrides, createdAt: CREATED_AT };
}

/** Demo_Data replaced by saved data: one saving, one increase and one unchanged Scenario. */
const MULTI_SCENARIO_DATA: PersistedData = {
  ...DEMO_DATA,
  isDemoData: false,
  scenarios: [
    scenario('s-save', 'Less AC', { 'demo-ac': { hoursPerDay: 4 } }),
    scenario('s-more', 'More laptop', { 'demo-laptop': { hoursPerDay: 16 } }),
    scenario('s-same', 'Same use', { 'demo-ac': { hoursPerDay: 8 } }),
  ],
};

const EMPTY_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [],
  scenarios: [],
  isDemoData: false,
};

function appliance(id: string, name: string, powerWatts: number, quantity = 1): Appliance {
  return {
    id,
    name,
    category: 'Other',
    powerWatts,
    hoursPerDay: 1,
    daysPerPeriod: 1,
    quantity,
  };
}

/**
 * Differences on either side of the display rounding (D-23, 12.6): at Rp100 per kWh, 4 W for one
 * hour is 0,004 kWh (Rp0,4) and 6 W is 0,006 kWh (Rp0,6). Exact ties such as 0,005 are avoided on
 * purpose: binary doubles may land on either side of a tie, which criterion 39.5 excludes.
 */
const ROUNDING_DATA: PersistedData = {
  appliances: [appliance('tiny-a', 'Tiny A', 4), appliance('tiny-b', 'Tiny B', 6)],
  settings: { tariffPerKwh: 100, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [
    scenario('r-tiny', 'Tiny increase', { 'tiny-a': { quantity: 2 } }),
    scenario('r-up', 'Rounds up increase', { 'tiny-b': { quantity: 2 } }),
    scenario('r-down', 'Rounds up saving', { 'tiny-b': { isExcluded: true } }),
  ],
  isDemoData: false,
};

function storageWith(data: PersistedData) {
  return createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(data) });
}

// ---------------------------------------------------------------------------------------------
// Value and label detection
// ---------------------------------------------------------------------------------------------

/** Formatter output for energy ("138,60 kWh"), cost ("Rp207.900", "-Rp1") and percentages. */
const VALUE_PATTERN = /\d[\d.,]*\s*kWh|Rp\s?\d|\d%/;
const LABEL_PATTERN = /\bestimated\b|\best\./i;
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, figcaption, legend';

const textOf = (element: Element | null | undefined): string => element?.textContent ?? '';

/** The title a container gives itself: an `aria-label`, a referenced label or a direct heading. */
function titleOf(container: Element): string | null {
  const ariaLabel = container.getAttribute('aria-label');
  if (ariaLabel !== null) return ariaLabel;
  const labelledBy = container.getAttribute('aria-labelledby');
  if (labelledBy !== null) return textOf(document.getElementById(labelledBy));
  const heading = Array.from(container.children).find((child) => child.matches(HEADING_SELECTOR));
  return heading === undefined ? null : textOf(heading);
}

function labelTextsOfCell(cell: HTMLTableCellElement): string[] {
  const texts = [textOf(cell)];
  const row = cell.parentElement;
  const table = cell.closest('table');
  if (!(row instanceof HTMLTableRowElement) || table === null) return texts;
  const headerRow = table.tHead?.rows[0];
  texts.push(textOf(headerRow?.cells[cell.cellIndex]));
  // A rowgroup heading ("Estimated energy (kWh)") names every row below it.
  for (let previous = row.previousElementSibling; previous !== null;) {
    const rowgroup = previous.querySelector('th[scope="rowgroup"]');
    if (rowgroup !== null) {
      texts.push(textOf(rowgroup));
      break;
    }
    previous = previous.previousElementSibling;
  }
  return texts;
}

/**
 * Every text that may carry the Estimate_Label of `value` (12.1): its own cell or term, the column
 * or rowgroup heading, or the title of the nearest titled container. Table cells use only table
 * headings, so the sr-only caption cannot label a column whose header lacks the word.
 */
function labelTexts(value: Element): string[] {
  const cell = value.closest('td, th');
  if (cell instanceof HTMLTableCellElement) return labelTextsOfCell(cell);
  const texts = [textOf(value.parentElement)];
  const definition = value.closest('dd');
  if (definition !== null) texts.push(textOf(definition.previousElementSibling));
  for (
    let ancestor = value.parentElement;
    ancestor !== null && ancestor.tagName !== 'MAIN';
    ancestor = ancestor.parentElement
  ) {
    const title = titleOf(ancestor);
    if (title !== null) {
      texts.push(title);
      break;
    }
  }
  return texts;
}

/** The setting the user typed (a tariff), not a computed value. */
function isTariffSetting(element: Element): boolean {
  return /^(?:Saved )?tariff:/i.test(textOf(element.parentElement));
}

function valueElements(): Element[] {
  return Array.from(document.querySelectorAll('main *')).filter(
    (element) =>
      element.children.length === 0 &&
      VALUE_PATTERN.test(textOf(element)) &&
      !isTariffSetting(element)
  );
}

/** Descriptions of the computed values on the page that have no Estimate_Label. */
function unlabelledValues(): string[] {
  return valueElements()
    .filter((value) => !labelTexts(value).some((text) => LABEL_PATTERN.test(text)))
    .map((value) => `${textOf(value)} (labels: ${JSON.stringify(labelTexts(value))})`);
}

/** Collects the elements of `label` text across the page. */
const labelsNamed = (label: string): HTMLElement[] =>
  within(document.body).queryAllByText(label, { selector: 'span' });

// ---------------------------------------------------------------------------------------------
// 12.1 / 12.5: Estimate_Label on every computed value
// ---------------------------------------------------------------------------------------------

const MIN_VALUES: Readonly<Record<string, number>> = {
  Dashboard: 20,
  Appliances: 6,
  Simulator: 10,
  Scenarios: 12,
};

async function visit(hash: string, heading: string): Promise<void> {
  await goTo(hash, heading);
}

describe('every computed value carries an Estimate_Label (12.1, 12.5)', () => {
  it('Demo_Data: Dashboard, Appliances, Simulator, Scenarios and Settings', async () => {
    renderApp({ hash: '#/dashboard' });
    expect(valueElements().length).toBeGreaterThanOrEqual(MIN_VALUES.Dashboard ?? 0);
    expect(unlabelledValues()).toEqual([]);
    for (const [hash, heading] of PAGES.slice(1)) {
      await visit(hash, heading);
      // Demo_Data holds no Scenario, so the Scenarios page shows no computed value.
      const minimum = heading === 'Scenarios' ? 0 : (MIN_VALUES[heading] ?? 0);
      expect(valueElements().length, heading).toBeGreaterThanOrEqual(minimum);
      expect(unlabelledValues(), heading).toEqual([]);
    }
  });

  it('a saved multi-scenario state, with an edited Simulator and three compared Scenarios', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/dashboard' });
    expect(unlabelledValues()).toEqual([]);
    await visit('#/appliances', 'Appliances');
    expect(unlabelledValues()).toEqual([]);

    await visit('#/simulator', 'Simulator');
    fireEvent.change(screen.getByLabelText('Hours per day: AC'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Hours per day: Laptop'), { target: { value: '16' } });
    expect(valueElements().length).toBeGreaterThanOrEqual(MIN_VALUES.Simulator ?? 0);
    expect(unlabelledValues()).toEqual([]);

    await visit('#/scenarios', 'Scenarios');
    for (const name of ['Less AC', 'More laptop', 'Same use']) {
      await user.click(screen.getByLabelText(`Compare ${name}`));
    }
    const table = screen.getByRole('table', { name: /scenario/i });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    expect(valueElements().length).toBeGreaterThanOrEqual(MIN_VALUES.Scenarios ?? 0);
    expect(unlabelledValues()).toEqual([]);
  });

  it('the scanner flags a value without a label and accepts the three label placements', () => {
    document.body.innerHTML = `<main>
      <section><h3>Total energy</h3><p><span>1,00 kWh</span></p></section>
      <section><h3>Total estimated energy</h3><p><span>2,00 kWh</span></p></section>
      <p><span>Est. 3,00 kWh</span></p>
      <table><thead><tr><th scope="col">Name</th><th scope="col">Est. cost</th></tr></thead>
        <tbody><tr><td>a</td><td><span>Rp4</span></td></tr></tbody></table>
    </main>`;
    expect(unlabelledValues()).toEqual([expect.stringContaining('1,00 kWh')]);
    document.body.innerHTML = '';
  });

  it('the chart titles and text-alternative tables name the estimate (12.1, 12.5)', async () => {
    renderApp({ hash: '#/dashboard' });
    const captions = Array.from(document.querySelectorAll('figure > figcaption'));
    expect(captions.length).toBeGreaterThanOrEqual(3);
    for (const caption of captions) expect(textOf(caption)).toMatch(LABEL_PATTERN);
    const tables = Array.from(document.querySelectorAll('figure table'));
    expect(tables.length).toBe(captions.length);
    for (const table of tables) {
      expect(textOf(table.querySelector('caption'))).toMatch(LABEL_PATTERN);
      const valueHeaders = Array.from(table.querySelectorAll('thead th')).slice(1);
      for (const header of valueHeaders) expect(textOf(header)).toMatch(LABEL_PATTERN);
    }
  });

  it('every heading, column header, card title and caption naming a cost contains the word (12.5)', async () => {
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/dashboard' });
    for (const [hash, heading] of PAGES) {
      await visit(hash, heading);
      if (heading === 'Scenarios') {
        for (const name of ['Less AC', 'More laptop', 'Same use']) {
          fireEvent.click(screen.getByLabelText(`Compare ${name}`));
        }
      }
      const titles = Array.from(
        document.querySelectorAll('main h2, main h3, main th[scope="col"], main caption, main dt')
      ).filter((element) => /\bcosts?\b/i.test(textOf(element)));
      for (const title of titles) {
        expect(textOf(title), `${heading}: ${textOf(title)}`).toMatch(LABEL_PATTERN);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 12.2: Disclaimer
// ---------------------------------------------------------------------------------------------

const DISCLAIMER_PAGES = [
  ['#/dashboard', 'Dashboard'],
  ['#/simulator', 'Simulator'],
  ['#/scenarios', 'Scenarios'],
] as const;

function expectDisclaimer(page: string): void {
  const disclaimer = screen.getByRole('region', { name: 'Disclaimer' });
  expect(disclaimer, page).toBeVisible();
  expect(disclaimer.closest('details'), page).toBeNull();
  expect(disclaimer.closest('[aria-hidden="true"], [hidden], [inert]'), page).toBeNull();
  const text = textOf(disclaimer);
  expect(text, page).toMatch(/estimates based on the inputs you provide/i);
  expect(text, page).toMatch(/actual power draw may differ from nominal ratings/i);
  expect(text, page).toMatch(/estimated savings differ from actual realized savings/i);
  expect(text, page).toContain(DISCLAIMER_ESTIMATE_STATEMENT);
  expect(text, page).toContain(DISCLAIMER_POWER_STATEMENT);
  expect(text, page).toContain(DISCLAIMER_SAVINGS_STATEMENT);
  // Not dismissable, not collapsible.
  expect(within(disclaimer).queryAllByRole('button'), page).toEqual([]);
}

describe('the Disclaimer on the Dashboard, Simulator and Comparison_View (12.2)', () => {
  for (const [stateName, data] of [
    ['Demo_Data', DEMO_DATA],
    ['multi-scenario data', MULTI_SCENARIO_DATA],
    ['no appliances and no scenarios (empty states)', EMPTY_DATA],
  ] as const) {
    it(`shows all three statements on all three pages: ${stateName}`, async () => {
      renderApp({ storage: storageWith(data), hash: '#/dashboard' });
      expectDisclaimer('Dashboard');
      for (const [hash, heading] of DISCLAIMER_PAGES.slice(1)) {
        await visit(hash, heading);
        expectDisclaimer(heading);
      }
    });
  }

  it('shows it beside the Comparison_View while Scenarios are compared', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/scenarios' });
    await user.click(screen.getByLabelText('Compare Less AC'));
    expect(screen.getByRole('table', { name: /scenario/i })).toBeVisible();
    expectDisclaimer('Scenarios with a comparison');
  });
});

// ---------------------------------------------------------------------------------------------
// 12.4, 12.6, 12.7, D-23: savings, increase and no-change labels
// ---------------------------------------------------------------------------------------------

const SAVINGS_LABEL = 'Estimated savings';
const INCREASE_LABEL = 'Estimated increase';
const NO_CHANGE_LABEL = 'No visible change';

function savingsNotes(): number {
  return within(document.body).queryAllByText(SAVINGS_NOTE).length;
}

/** The panel (card, article or table) that holds a label. */
const panelOf = (label: Element): Element | null => label.closest('section, article, table');

describe('savings, increase and no-change labels (12.4, 12.6, 12.7)', () => {
  it('Simulator: a saving carries "Estimated savings" and the note in the same card', async () => {
    renderApp({ hash: '#/simulator' });
    expect(labelsNamed(SAVINGS_LABEL)).toEqual([]);
    expect(savingsNotes()).toBe(0);
    fireEvent.change(screen.getByLabelText('Hours per day: AC'), { target: { value: '4' } });
    const labels = labelsNamed(SAVINGS_LABEL);
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(within(panelOf(label) as HTMLElement).getByText(SAVINGS_NOTE)).toBeVisible();
    }
    expect(savingsNotes()).toBe(2);
  });

  it('Simulator: an increase is labelled "Estimated increase" and never uses the word savings', async () => {
    renderApp({ hash: '#/simulator' });
    fireEvent.change(screen.getByLabelText('Hours per day: Laptop'), { target: { value: '16' } });
    const labels = labelsNamed(INCREASE_LABEL);
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(textOf(label.parentElement)).not.toMatch(/saving/i);
      // The value is shown without a minus sign.
      expect(textOf(label.parentElement)).not.toMatch(/-/);
    }
    expect(labelsNamed(SAVINGS_LABEL)).toEqual([]);
    expect(savingsNotes()).toBe(0);
  });

  it('Simulator: no edit shows "No visible change" twice and no note', async () => {
    renderApp({ hash: '#/simulator' });
    expect(labelsNamed(NO_CHANGE_LABEL)).toHaveLength(2);
    expect(savingsNotes()).toBe(0);
  });

  it('Comparison_View: the note appears once per "Estimated savings" label and only with it', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/scenarios' });
    const cardSavings = labelsNamed(SAVINGS_LABEL).length;
    expect(cardSavings).toBe(2);
    expect(savingsNotes()).toBe(cardSavings);

    await user.click(screen.getByLabelText('Compare More laptop'));
    await user.click(screen.getByLabelText('Compare Same use'));
    const table = screen.getByRole('table', { name: /scenario/i });
    // Only an increase and an unchanged Scenario are compared: no savings label in the table.
    expect(within(table).queryAllByText(SAVINGS_LABEL)).toEqual([]);
    expect(within(table).queryAllByText(SAVINGS_NOTE)).toEqual([]);
    expect(within(table).getAllByText(INCREASE_LABEL)).toHaveLength(2);
    expect(within(table).getAllByText(NO_CHANGE_LABEL)).toHaveLength(2);

    await user.click(screen.getByLabelText('Compare Less AC'));
    const withSavings = within(screen.getByRole('table', { name: /scenario/i }));
    expect(withSavings.getAllByText(SAVINGS_LABEL)).toHaveLength(2);
    expect(withSavings.getAllByText(SAVINGS_NOTE)).toHaveLength(2);
    for (const label of withSavings.getAllByText(SAVINGS_LABEL)) {
      expect(within(label.closest('td') as HTMLElement).getByText(SAVINGS_NOTE)).toBeVisible();
    }
    for (const label of withSavings.getAllByText(INCREASE_LABEL)) {
      expect(textOf(label.closest('td'))).not.toMatch(/saving/i);
    }
  });
});

interface Change {
  readonly value: string;
  readonly label: string;
}

/** The value and label of one `SavingsValue` block. */
function readChange(block: Element | null | undefined): Change {
  const wrapper = block?.querySelector(':scope > div') ?? block;
  return {
    value: textOf(wrapper?.querySelector('[data-kind]')),
    label: textOf(wrapper?.children[1]),
  };
}

function simulatorChanges(): { energy: Change; cost: Change } {
  const read = (name: string): Change => {
    const card = screen.getByRole('region', { name });
    const term = within(card).getByText('Change in estimate');
    return readChange(term.nextElementSibling);
  };
  return { energy: read('Estimated energy (kWh)'), cost: read('Estimated cost') };
}

function comparisonChanges(columnIndex: number): { energy: Change; cost: Change } {
  const table = screen.getByRole('table', { name: /scenario/i });
  const rows = within(table)
    .getAllByText('Change in estimate')
    .map((term) => term.closest('tr') as HTMLTableRowElement);
  expect(rows).toHaveLength(2);
  const [energyRow, costRow] = rows as [HTMLTableRowElement, HTMLTableRowElement];
  return {
    energy: readChange(energyRow.cells[columnIndex]),
    cost: readChange(costRow.cells[columnIndex]),
  };
}

function cardChanges(name: string): { energy: Change; cost: Change } {
  const card = screen.getByRole('article', { name });
  const read = (term: string): Change =>
    readChange(within(card).getByText(term).nextElementSibling);
  return {
    energy: read('Change in estimated energy'),
    cost: read('Change in estimated cost'),
  };
}

const EXPECTED_ROUNDING: ReadonlyArray<readonly [string, { energy: Change; cost: Change }]> = [
  // -0,004 kWh and -Rp0,4 display as zero: no visible change, never a saving or an increase.
  [
    'Tiny increase',
    {
      energy: { value: '0,00 kWh', label: NO_CHANGE_LABEL },
      cost: { value: 'Rp0', label: NO_CHANGE_LABEL },
    },
  ],
  // -0,006 kWh shows as -0,01 kWh and -Rp0,6 as -Rp1: an increase.
  [
    'Rounds up increase',
    {
      energy: { value: '0,01 kWh', label: INCREASE_LABEL },
      cost: { value: 'Rp1', label: INCREASE_LABEL },
    },
  ],
  [
    'Rounds up saving',
    {
      energy: { value: '0,01 kWh', label: SAVINGS_LABEL },
      cost: { value: 'Rp1', label: SAVINGS_LABEL },
    },
  ],
];

describe('D-23 labels follow the displayed rounding, identically in Simulator and Comparison_View', () => {
  for (const [name, expected] of EXPECTED_ROUNDING) {
    it(`${name}`, async () => {
      const user = userEvent.setup();
      renderApp({ storage: storageWith(ROUNDING_DATA), hash: '#/scenarios' });
      expect(cardChanges(name)).toEqual(expected);

      await user.click(screen.getByLabelText(`Compare ${name}`));
      expect(comparisonChanges(2)).toEqual(expected);

      await user.click(screen.getByRole('link', { name: `Open in Simulator: ${name}` }));
      await screen.findByRole('heading', { level: 1, name: 'Simulator' });
      expect(simulatorChanges()).toEqual(expected);
    });
  }

  it('the same Scenario gives the same labels on all three surfaces for the multi-scenario data', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/scenarios' });
    const expected = {
      'Less AC': {
        energy: { value: '60,00 kWh', label: SAVINGS_LABEL },
        cost: { value: 'Rp90.000', label: SAVINGS_LABEL },
      },
      'More laptop': {
        energy: { value: '15,60 kWh', label: INCREASE_LABEL },
        cost: { value: 'Rp23.400', label: INCREASE_LABEL },
      },
      'Same use': {
        energy: { value: '0,00 kWh', label: NO_CHANGE_LABEL },
        cost: { value: 'Rp0', label: NO_CHANGE_LABEL },
      },
    };
    for (const [name, changes] of Object.entries(expected)) {
      expect(cardChanges(name)).toEqual(changes);
      await user.click(screen.getByLabelText(`Compare ${name}`));
    }
    // Comparison columns follow the order in which the Scenarios were selected.
    Object.values(expected).forEach((changes, index) => {
      expect(comparisonChanges(index + 2)).toEqual(changes);
    });
    for (const [name, changes] of Object.entries(expected)) {
      await user.click(screen.getByRole('link', { name: `Open in Simulator: ${name}` }));
      await screen.findByRole('heading', { level: 1, name: 'Simulator' });
      expect(simulatorChanges(), name).toEqual(changes);
      await goTo('#/scenarios', 'Scenarios');
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 39.3: Out_Of_Range display in the real application
// ---------------------------------------------------------------------------------------------

/** One Appliance of 43,92 million kWh at the highest tariff: its cost passes Max_Cost_Idr. */
const COST_LIMIT_DATA: PersistedData = {
  appliances: [
    {
      id: 'max-0',
      name: 'Max 0',
      category: 'Other',
      powerWatts: 50_000,
      hoursPerDay: 24,
      daysPerPeriod: 366,
      quantity: 100,
    },
  ],
  settings: {
    tariffPerKwh: 100_000,
    currency: 'IDR',
    billingPeriodDays: 366,
    isExampleTariff: false,
  },
  scenarios: [scenario('max-s', 'Fewer hours', { 'max-0': { hoursPerDay: 12 } })],
  isDemoData: false,
};

describe('Out_Of_Range display for stored data above the cost limit (39.3)', () => {
  it('names the limit inside the panel that shows "Too large to estimate accurately", on each page', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(COST_LIMIT_DATA), hash: '#/dashboard' });
    const message = formatLimitMessage('maxCostIdr');

    const expectPanelHasBoth = (page: string, panel: HTMLElement): void => {
      expect(within(panel).getAllByText(OUT_OF_RANGE_TEXT).length, page).toBeGreaterThan(0);
      expect(within(panel).getByText(message), page).toBeVisible();
    };

    expectPanelHasBoth('Dashboard summary', screen.getByRole('region', { name: 'Summary' }));
    await visit('#/appliances', 'Appliances');
    const list = screen.getByRole('region', { name: 'Appliance list' });
    expectPanelHasBoth('Appliance list', list.parentElement as HTMLElement);

    await visit('#/scenarios', 'Scenarios');
    expectPanelHasBoth('Scenario card', screen.getByRole('article', { name: 'Fewer hours' }));
    await user.click(screen.getByLabelText('Compare Fewer hours'));
    expectPanelHasBoth(
      'Comparison_View',
      screen.getByRole('region', { name: 'Compare scenarios' })
    );

    await visit('#/simulator', 'Simulator');
    expectPanelHasBoth(
      'Simulator cost card',
      screen.getByRole('region', { name: 'Estimated cost' })
    );
    // Every value on every one of these pages is still labelled.
    expect(unlabelledValues()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 12.8 and the no-measurement claim: forbidden words on every page
// ---------------------------------------------------------------------------------------------

/** "billing" (as in "billing period") is a different word and is allowed (12.8). */
const FORBIDDEN_WORDS = /\b(?:bills?|invoices?|amount dues?)\b/i;
const GUARANTEE_CLAIM =
  /guarantee|\byou(?:'ll| will)? sav(?:e|ed)\b|\bsavings? (?:are|is) certain\b/i;
const MEASUREMENT_CLAIM =
  /\b(?:measured|metered|real-time|realtime|live|actual) (?:energy|consumption|usage|electricity)\b/i;

/** Visible text plus the text-bearing attributes a screen reader or a tooltip would expose. */
function pageText(): string {
  const attributes = Array.from(
    document.body.querySelectorAll('[aria-label], [title], [alt], [placeholder]')
  ).flatMap((element) =>
    ['aria-label', 'title', 'alt', 'placeholder'].map((name) => element.getAttribute(name) ?? '')
  );
  return [textOf(document.body), ...attributes].join('\n');
}

function expectNoForbiddenClaims(where: string): void {
  const text = pageText();
  expect(text.match(FORBIDDEN_WORDS), `${where}: bill, invoice or amount due`).toBeNull();
  expect(text.match(GUARANTEE_CLAIM), `${where}: guarantee claim`).toBeNull();
  expect(text.match(MEASUREMENT_CLAIM), `${where}: measured consumption claim`).toBeNull();
}

describe('forbidden words and claims (12.8)', () => {
  it('no page, in Demo_Data or in multi-scenario data, uses bill, invoice or amount due', async () => {
    for (const data of [DEMO_DATA, MULTI_SCENARIO_DATA, EMPTY_DATA]) {
      const { unmount } = renderApp({ storage: storageWith(data), hash: '#/dashboard' });
      expectNoForbiddenClaims(`Dashboard (${data.scenarios.length} scenarios)`);
      for (const [hash, heading] of PAGES.slice(1)) {
        await visit(hash, heading);
        if (heading === 'Scenarios') {
          for (const checkbox of screen.queryAllByRole('checkbox')) fireEvent.click(checkbox);
        }
        expectNoForbiddenClaims(heading);
      }
      unmount();
    }
  });

  it('the dialogs of Appliances, Scenarios and Settings use none of them either', async () => {
    const user = userEvent.setup();
    renderApp({ storage: storageWith(MULTI_SCENARIO_DATA), hash: '#/appliances' });
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expectNoForbiddenClaims('Appliance form');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expectNoForbiddenClaims('Delete appliance');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await visit('#/scenarios', 'Scenarios');
    await user.click(screen.getByRole('button', { name: 'Delete Less AC' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expectNoForbiddenClaims('Delete scenario');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getAllByRole('button', { name: 'Create scenario' })[0] as HTMLElement);
    expect(screen.getByRole('dialog')).toBeVisible();
    expectNoForbiddenClaims('Create scenario');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await visit('#/settings', 'Settings');
    await user.click(screen.getByRole('button', { name: /reset/i }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expectNoForbiddenClaims('Reset');
  });

  it('the scanner itself rejects the forbidden wording and accepts "billing period"', () => {
    for (const text of ['Your bill', 'Invoice total', 'Amount due', 'savings guaranteed']) {
      const found = FORBIDDEN_WORDS.test(text) || GUARANTEE_CLAIM.test(text);
      expect(found, text).toBe(true);
    }
    expect(FORBIDDEN_WORDS.test('Estimated for 30 days (billing period)')).toBe(false);
    expect(FORBIDDEN_WORDS.test('Billing period (days)')).toBe(false);
    expect(MEASUREMENT_CLAIM.test('Measured consumption')).toBe(true);
    expect(MEASUREMENT_CLAIM.test('Actual power draw may differ from nominal ratings.')).toBe(
      false
    );
  });
});
