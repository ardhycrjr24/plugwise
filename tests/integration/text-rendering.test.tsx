/**
 * Task 29.2: user-provided text is rendered as literal text in the real application (23.11, 25.x
 * through stored and imported data). Names and descriptions that look like HTML, script, markdown,
 * bidirectional controls, zero-width characters, emoji, padding and very long words must appear
 * exactly as stored and must never create an element, an attribute or an event handler.
 *
 * jsdom only: the DOM is inspected, so "no horizontal scroll" is asserted as the wrapping classes
 * the layout relies on; the rendered layout belongs to Playwright (Task 33). Recharts draws
 * nothing at zero width in jsdom, so chart axis labels cannot be read here; the text-alternative
 * tables that list every chart data point are checked instead.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { goTo, rawSnapshotOf, settleAnnouncements } from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

const PWNED_FLAG = '__plugwisePwned';
const IMG_NAME = '<img src=x onerror="window.__plugwisePwned=1">';
const SCRIPT_NAME = '<script>window.__plugwisePwned=1</script>';
const MARKUP_NAME = '<b>bold</b> &lt;i&gt; &amp; <a href="javascript:alert(1)">x</a>';
const MARKDOWN_NAME = '**bold** _it_ [link](javascript:alert(1)) # heading `code`';
const RTL_NAME = '\u202Egnp.exe\u202C name';
const ZERO_WIDTH_NAME = 'a\u200Bb\u200Cc\u200Dd\u2060e';
const LONG_NAME = 'W'.repeat(100);
const EMOJI_NAME = '⚡🔌👩‍👩‍👧 plug';
const PADDED_NAME = '  padded name  ';

const NAMES = [
  IMG_NAME,
  SCRIPT_NAME,
  MARKUP_NAME,
  MARKDOWN_NAME,
  RTL_NAME,
  ZERO_WIDTH_NAME,
  LONG_NAME,
  EMOJI_NAME,
  PADDED_NAME,
] as const;

const SCENARIO_NAMES = [
  IMG_NAME,
  SCRIPT_NAME,
  MARKUP_NAME,
  MARKDOWN_NAME,
  RTL_NAME,
  'L'.repeat(100),
  EMOJI_NAME,
] as const;

const DESCRIPTION = '<script>window.__plugwisePwned=1</script> <b>x</b> **y** \u202E z';

function applianceNamed(index: number, name: string): Appliance {
  return {
    id: `evil-${index}`,
    name,
    category: 'Other',
    powerWatts: 100 + index,
    hoursPerDay: 2,
    daysPerPeriod: 10,
    quantity: 1,
  };
}

const EVIL_DATA: PersistedData = {
  appliances: NAMES.map((name, index) => applianceNamed(index, name)),
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: SCENARIO_NAMES.map((name, index): Scenario => ({
    id: `evil-s-${index}`,
    name,
    description: index === 0 ? DESCRIPTION : '',
    applianceOverrides: { 'evil-0': { hoursPerDay: 1 + index } },
    createdAt: '2025-01-01T00:00:00.000Z',
  })),
  isDemoData: false,
};

function renderEvil(hash: string) {
  const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(EVIL_DATA) });
  return renderApp({ storage, hash });
}

let baselineScripts = 0;

beforeEach(() => {
  baselineScripts = document.querySelectorAll('script').length;
  Reflect.deleteProperty(window, PWNED_FLAG);
});

afterEach(() => {
  Reflect.deleteProperty(window, PWNED_FLAG);
});

/** No element, handler or link came out of the text, anywhere in the document. */
function expectNothingWasParsed(where: string): void {
  expect(document.querySelector('img[src="x"]'), where).toBeNull();
  expect(document.querySelectorAll('script').length, `${where}: scripts`).toBe(baselineScripts);
  expect(document.querySelector('main b, main i, main img, main iframe, main u'), where).toBeNull();
  expect(document.querySelector('main a[href^="javascript"]'), where).toBeNull();
  const withHandler = Array.from(document.querySelectorAll('*')).filter((element) =>
    element.getAttributeNames().some((attribute) => attribute.startsWith('on'))
  );
  expect(withHandler, `${where}: event handler attributes`).toEqual([]);
  expect((window as unknown as Record<string, unknown>)[PWNED_FLAG], where).toBeUndefined();
}

/** An element whose whole text is exactly `text`: nothing trimmed, escaped or reinterpreted. */
function leafWithText(text: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('main *, [role="dialog"] *')).filter(
    (element) => element.children.length === 0 && element.textContent === text
  );
}

function expectLiteralNames(where: string, names: readonly string[]): void {
  for (const name of names) {
    expect(leafWithText(name).length, `${where}: "${name}"`).toBeGreaterThan(0);
  }
}

const WRAPPING = /break-words|break-all|\[overflow-wrap:anywhere\]|wrap-anywhere/;

/** The name's own element or an ancestor within its card or cell wraps long words. */
function expectWraps(where: string, name: string): void {
  const [element] = leafWithText(name);
  if (element === undefined) throw new Error(`${where}: no element shows the long name`);
  let wraps = false;
  for (
    let ancestor: Element | null = element;
    ancestor !== null && ancestor.tagName !== 'MAIN';
    ancestor = ancestor.parentElement
  ) {
    const classes = ancestor.getAttribute('class') ?? '';
    expect(classes, `${where}: nowrap on an ancestor`).not.toMatch(/whitespace-nowrap|truncate/);
    if (WRAPPING.test(classes)) wraps = true;
  }
  expect(wraps, `${where}: wrapping class`).toBe(true);
}

describe('names and descriptions render as literal text on every page (23.11)', () => {
  it('Appliances: the list shows each name exactly, with wrapping on the long one', () => {
    renderEvil('#/appliances');
    expectLiteralNames('Appliances', NAMES);
    expectNothingWasParsed('Appliances');
    expectWraps('Appliances', LONG_NAME);
    const row = screen.getByRole('row', { name: new RegExp(`^${LONG_NAME}`) });
    expect(within(row).getByRole('rowheader')).toHaveTextContent(LONG_NAME);
  });

  it('Dashboard: summary card, ranking and chart text alternatives show each name exactly', () => {
    renderEvil('#/dashboard');
    expectNothingWasParsed('Dashboard');
    const ranking = screen.getByRole('region', { name: 'Estimated consumption ranking table' });
    for (const name of NAMES) {
      const cells = within(ranking)
        .getAllByRole('rowheader')
        .filter((cell) => cell.textContent === name);
      expect(cells, `ranking: "${name}"`).toHaveLength(1);
    }
    // Chart tables prefix the rank ("1. name"); the name itself is the rest of the text.
    const chartRows = Array.from(document.querySelectorAll('figure table tbody th'));
    for (const name of NAMES) {
      const matches = chartRows.filter(
        (cell) => /^\d+\. /.test(cell.textContent ?? '') && cell.textContent?.endsWith(`. ${name}`)
      );
      expect(matches.length, `chart table: "${name}"`).toBeGreaterThan(0);
    }
    // The highest consumer is the 108 W entry, whose name is the last one.
    const card = screen.getByRole('heading', { level: 3, name: 'Highest estimated consumer' });
    expect(card.parentElement?.textContent).toContain(PADDED_NAME);
    expectWraps('Dashboard ranking', LONG_NAME);
  });

  it('Simulator: every row shows its name exactly and its inputs are labelled with it', () => {
    renderEvil('#/simulator');
    expectLiteralNames('Simulator', NAMES);
    expectNothingWasParsed('Simulator');
    for (const name of NAMES) {
      const labelled = Array.from(document.querySelectorAll('input')).filter(
        (input) => input.getAttribute('aria-label') === `Hours per day: ${name}`
      );
      expect(labelled, `row input: "${name}"`).toHaveLength(1);
    }
    expectWraps('Simulator', LONG_NAME);
    fireEvent.change(
      document.querySelector<HTMLInputElement>(
        `input[aria-label="Hours per day: ${IMG_NAME.replace(/"/g, '\\"')}"]`
      ) as HTMLInputElement,
      { target: { value: '3' } }
    );
    expectNothingWasParsed('Simulator after an edit');
  });

  it('Scenarios: cards, description, comparison headers and announcements show the text exactly', async () => {
    const user = userEvent.setup();
    renderEvil('#/scenarios');
    expectLiteralNames('Scenarios', SCENARIO_NAMES);
    expect(leafWithText(DESCRIPTION).length).toBe(1);
    expectNothingWasParsed('Scenarios');
    expectWraps('Scenarios card', 'L'.repeat(100));

    const checkbox = (name: string): HTMLElement => {
      const found = screen
        .getAllByRole('checkbox')
        .find((candidate) => candidate.getAttribute('aria-label') === `Compare ${name}`);
      if (found === undefined) throw new Error(`no compare control for ${name}`);
      return found;
    };
    for (const name of SCENARIO_NAMES) await user.click(checkbox(name));
    await settleAnnouncements();
    const table = screen.getByRole('table', { name: /scenario/i });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.querySelector('.break-words')?.textContent);
    expect(headers.slice(1)).toEqual([...SCENARIO_NAMES]);
    expectNothingWasParsed('Scenarios comparison');
    expectWraps('Scenarios comparison', 'L'.repeat(100));

    // The polite live region holds plain text for the last selected Scenario.
    const live = screen.getByTestId('live-polite');
    const last = SCENARIO_NAMES[SCENARIO_NAMES.length - 1] as string;
    await waitFor(() => {
      expect(live.textContent).toContain(last);
    });
    // Only the announcer's own wrappers: no element comes from the Scenario names.
    expect(live.querySelector('img, script, b, i, a, strong, em, u')).toBeNull();
    for (const element of Array.from(live.querySelectorAll('*'))) {
      expect(element.getAttributeNames().filter((n) => n.startsWith('on'))).toEqual([]);
    }
    expectNothingWasParsed('announcements');
  });

  it('dialogs: delete confirmations and edit fields show names exactly', async () => {
    const user = userEvent.setup();
    renderEvil('#/appliances');
    for (const name of NAMES) {
      const button = screen
        .getAllByRole('button')
        .find((candidate) => candidate.getAttribute('aria-label') === `Delete ${name}`);
      if (button === undefined) throw new Error(`no delete control for ${name}`);
      await user.click(button);
      const dialog = screen.getByRole('dialog');
      const strong = dialog.querySelector('strong');
      expect(strong?.textContent, `delete dialog: "${name}"`).toBe(name);
      expect(dialog.querySelectorAll('strong')).toHaveLength(1);
      expectNothingWasParsed(`delete dialog ${name}`);
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    }

    const edit = screen
      .getAllByRole('button')
      .find((candidate) => candidate.getAttribute('aria-label') === `Edit ${SCRIPT_NAME}`);
    if (edit === undefined) throw new Error('no edit control');
    await user.click(edit);
    const field = within(screen.getByRole('dialog')).getByLabelText(/^Name/) as HTMLInputElement;
    expect(field.value).toBe(SCRIPT_NAME);
    expectNothingWasParsed('edit dialog');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    await goTo('#/scenarios', 'Scenarios');
    const rename = screen
      .getAllByRole('button')
      .find((candidate) => candidate.getAttribute('aria-label') === `Rename ${MARKUP_NAME}`);
    if (rename === undefined) throw new Error('no rename control');
    await user.click(rename);
    const nameField = within(screen.getByRole('dialog')).getByLabelText(
      /^Scenario name/
    ) as HTMLInputElement;
    expect(nameField.value).toBe(MARKUP_NAME);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    const remove = screen
      .getAllByRole('button')
      .find((candidate) => candidate.getAttribute('aria-label') === `Delete ${RTL_NAME}`);
    if (remove === undefined) throw new Error('no scenario delete control');
    await user.click(remove);
    expect(screen.getByRole('dialog').querySelector('strong')?.textContent).toBe(RTL_NAME);
    expectNothingWasParsed('scenario delete dialog');
  });

  it('the names stay literal after a save round trip (the form trims padding, keeps the rest)', async () => {
    const user = userEvent.setup();
    renderApp({ hash: '#/appliances' });
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), '  <b>x</b> ⚡  ');
    await user.selectOptions(within(dialog).getByLabelText(/^Category/), 'Other');
    await user.clear(within(dialog).getByLabelText(/^Power/));
    await user.type(within(dialog).getByLabelText(/^Power/), '10');
    await user.clear(within(dialog).getByLabelText(/^Hours per day/));
    await user.type(within(dialog).getByLabelText(/^Hours per day/), '1');
    await user.clear(within(dialog).getByLabelText(/^Days per billing period/));
    await user.type(within(dialog).getByLabelText(/^Days per billing period/), '1');
    await user.clear(within(dialog).getByLabelText(/^Quantity/));
    await user.type(within(dialog).getByLabelText(/^Quantity/), '1');
    await user.click(within(dialog).getByRole('button', { name: /^Save/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(leafWithText('<b>x</b> ⚡').length).toBe(1);
    expectNothingWasParsed('after adding');
  });
});

describe('static check: no code path can turn text into markup', () => {
  it('src contains no dangerouslySetInnerHTML or innerHTML', () => {
    const offenders: string[] = [];
    const visit = (directory: string): void => {
      for (const entry of readdirSync(directory)) {
        const path = join(directory, entry);
        if (statSync(path).isDirectory()) visit(path);
        else if (
          /\.(ts|tsx)$/.test(entry) &&
          /dangerouslySetInnerHTML|innerHTML|outerHTML/.test(readFileSync(path, 'utf8'))
        ) {
          offenders.push(path);
        }
      }
    };
    visit('src');
    expect(offenders).toEqual([]);
  });

  it('the scan fails when text really is parsed into an element', () => {
    document.body.innerHTML = '<main><p><img src="x" onerror="void 0"></p></main>';
    expect(() => {
      expectNothingWasParsed('injected');
    }).toThrow();
    document.body.innerHTML = '';
  });

  it('Demo_Data names, for comparison, also pass the same scan', () => {
    renderApp({ hash: '#/appliances' });
    expectNothingWasParsed('Demo_Data');
    expect(DEMO_DATA.appliances.every((entry) => leafWithText(entry.name).length > 0)).toBe(true);
  });
});
