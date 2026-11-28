/**
 * Task 28.2: every import rejection of 37.6 through the real application root. Each case shows a
 * path-keyed message without field values, announces it assertively, opens no dialog, resets the
 * file input, and leaves the in-memory data, the stored snapshot and the storage call log unchanged
 * (23.2–23.17, 24.2, 32.4, 37.6). The service-level matrix is in `tests/unit/services`.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PersistedData } from '@/domain/models/data-set';
import { MAX_IMPORT_FILE_BYTES } from '@/domain/models/limits';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  announcements,
  createManualTimers,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import {
  exportFromSettings,
  exportText,
  expectApplianceNames,
  importInput,
  jsonFile,
  renderLockedSettings,
  renderSettings,
  upload,
  yourData,
} from '../support/data-management';
import { createSpyStorage } from '../support/memory-storage';

guardConsole();

/** Placed in values only; a key name is a path and may be shown, a value never. */
const SENTINEL = 'SENTINEL-VALUE-28-2';
const NOT_JSON = 'The file is not valid JSON.';
const CANNOT_IMPORT = 'The file cannot be imported.';
const DISALLOWED_KEY = 'The file contains a disallowed key.';
const NOT_CHANGED = 'Your data was not changed.';

const STORED: PersistedData = {
  appliances: [
    {
      id: 'a-1',
      name: 'Fridge',
      category: 'Kitchen',
      powerWatts: 150,
      hoursPerDay: 24,
      daysPerPeriod: 30,
      quantity: 1,
      description: 'Kitchen',
    },
    {
      id: 'a-2',
      name: 'Fan',
      category: 'Cooling',
      powerWatts: 40,
      hoursPerDay: 6,
      daysPerPeriod: 30,
      quantity: 2,
    },
  ],
  settings: { tariffPerKwh: 1000, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [
    {
      id: 'sc-1',
      name: 'Less fan',
      description: '',
      applianceOverrides: { 'a-2': { hoursPerDay: 3 } },
      createdAt: '2025-02-01T00:00:00.000Z',
    },
  ],
  isDemoData: false,
};
const STORED_NAMES = ['Fridge', 'Fan'];

/** A valid document whose values carry the sentinel where the rules allow free text. */
function validDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = JSON.parse(exportText(STORED)) as {
    appliances: Record<string, unknown>[];
    scenarios: Record<string, unknown>[];
  };
  const appliances = base.appliances.map((appliance) => ({
    ...appliance,
    name: `${SENTINEL}-name`,
    description: SENTINEL,
  }));
  const scenarios = base.scenarios.map((scenario) => ({
    ...scenario,
    name: `${SENTINEL}-scenario`,
    description: SENTINEL,
  }));
  return { ...base, appliances, scenarios, ...overrides };
}

const firstAppliance = (): Record<string, unknown> =>
  (validDocument().appliances as Record<string, unknown>[])[0]!;
const secondAppliance = (): Record<string, unknown> =>
  (validDocument().appliances as Record<string, unknown>[])[1]!;
const firstScenario = (): Record<string, unknown> =>
  (validDocument().scenarios as Record<string, unknown>[])[0]!;

interface RejectionCase {
  readonly name: string;
  readonly content: () => string | Record<string, unknown>;
  readonly summary: string;
  /** Each entry is the start of one listed issue: `path: `. */
  readonly paths: readonly string[];
}

const PROTO_TEXT = (
  location: string
): string => `{"version":"1.0","exportedAt":"2025-01-01T00:00:00.000Z",
"appliances":[],"settings":{"tariffPerKwh":1,"currency":"IDR","billingPeriodDays":30,"isExampleTariff":false},
"scenarios":[],"isDemoData":false,${location}}`;

const cases: readonly RejectionCase[] = [
  { name: 'invalid JSON', content: () => `{${SENTINEL}`, summary: NOT_JSON, paths: [] },
  {
    name: 'truncated JSON',
    content: () => exportText(STORED).slice(0, 30),
    summary: NOT_JSON,
    paths: [],
  },
  { name: 'an empty file', content: () => '', summary: NOT_JSON, paths: [] },
  { name: 'a blank file', content: () => '  \n\t ', summary: NOT_JSON, paths: [] },
  { name: 'a top-level array', content: () => '[]', summary: CANNOT_IMPORT, paths: ['$: '] },
  { name: 'a top-level number', content: () => '42', summary: CANNOT_IMPORT, paths: ['$: '] },
  { name: 'a top-level null', content: () => 'null', summary: CANNOT_IMPORT, paths: ['$: '] },
  {
    name: 'a missing version',
    content: () => validDocument({ version: undefined }),
    summary: CANNOT_IMPORT,
    paths: ['version: '],
  },
  {
    name: 'an unsupported version',
    content: () => validDocument({ version: '2.0' }),
    summary: CANNOT_IMPORT,
    paths: ['version: '],
  },
  {
    name: 'a numeric version',
    content: () => validDocument({ version: 1 }),
    summary: CANNOT_IMPORT,
    paths: ['version: '],
  },
  {
    name: 'a top-level __proto__ key',
    content: () => PROTO_TEXT(`"__proto__":{"x":"${SENTINEL}"}`),
    summary: DISALLOWED_KEY,
    paths: ['__proto__: '],
  },
  {
    name: 'a top-level constructor key',
    content: () => PROTO_TEXT(`"constructor":"${SENTINEL}"`),
    summary: DISALLOWED_KEY,
    paths: ['constructor: '],
  },
  {
    name: 'a top-level prototype key',
    content: () => PROTO_TEXT(`"prototype":"${SENTINEL}"`),
    summary: DISALLOWED_KEY,
    paths: ['prototype: '],
  },
  {
    name: 'a nested __proto__ key in an appliance',
    content: () =>
      JSON.stringify(validDocument()).replace(
        '"id":"a-1"',
        `"id":"a-1","__proto__":{"x":"${SENTINEL}"}`
      ),
    summary: DISALLOWED_KEY,
    paths: ['appliances[0].__proto__: '],
  },
  {
    name: 'a nested constructor key in settings',
    content: () =>
      JSON.stringify(validDocument()).replace(
        '"currency":"IDR"',
        `"currency":"IDR","constructor":"${SENTINEL}"`
      ),
    summary: DISALLOWED_KEY,
    paths: ['settings.constructor: '],
  },
  {
    name: 'a nested prototype key in a scenario override',
    content: () =>
      JSON.stringify(validDocument()).replace(
        '"hoursPerDay":3}',
        `"hoursPerDay":3,"prototype":"${SENTINEL}"}`
      ),
    summary: DISALLOWED_KEY,
    paths: ['scenarios[0].applianceOverrides.a-2.prototype: '],
  },
  {
    name: 'a missing settings object',
    content: () => validDocument({ settings: undefined }),
    summary: CANNOT_IMPORT,
    paths: ['settings: '],
  },
  {
    name: 'a missing appliances array',
    content: () => validDocument({ appliances: undefined }),
    summary: CANNOT_IMPORT,
    paths: ['appliances: '],
  },
  {
    name: 'a missing appliance field',
    content: () => validDocument({ appliances: [{ ...firstAppliance(), name: undefined }] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].name: '],
  },
  {
    name: 'a numeric string where a number is required',
    content: () =>
      validDocument({ appliances: [{ ...firstAppliance(), powerWatts: '500' }], scenarios: [] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].powerWatts: '],
  },
  {
    name: 'a text value where a boolean is required',
    content: () => validDocument({ isDemoData: SENTINEL }),
    summary: CANNOT_IMPORT,
    paths: ['isDemoData: '],
  },
  {
    name: 'a text value where a number is required',
    content: () =>
      validDocument({
        appliances: [{ ...firstAppliance(), hoursPerDay: SENTINEL }],
        scenarios: [],
      }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].hoursPerDay: '],
  },
  {
    name: 'hours above 24',
    content: () =>
      validDocument({ appliances: [{ ...firstAppliance(), hoursPerDay: 25 }], scenarios: [] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].hoursPerDay: '],
  },
  {
    name: 'a negative power rating',
    content: () =>
      validDocument({ appliances: [{ ...firstAppliance(), powerWatts: -1 }], scenarios: [] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].powerWatts: '],
  },
  {
    name: 'a fractional quantity',
    content: () =>
      validDocument({ appliances: [{ ...firstAppliance(), quantity: 1.5 }], scenarios: [] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].quantity: '],
  },
  {
    name: 'days beyond the billing period of the file',
    content: () =>
      validDocument({
        settings: { ...STORED.settings, billingPeriodDays: 20 },
        scenarios: [],
      }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].daysPerPeriod: '],
  },
  {
    name: 'a billing period of 367 days',
    content: () => validDocument({ settings: { ...STORED.settings, billingPeriodDays: 367 } }),
    summary: CANNOT_IMPORT,
    paths: ['settings.billingPeriodDays: '],
  },
  {
    name: 'a negative tariff',
    content: () => validDocument({ settings: { ...STORED.settings, tariffPerKwh: -1 } }),
    summary: CANNOT_IMPORT,
    paths: ['settings.tariffPerKwh: '],
  },
  {
    name: 'an unknown top-level key',
    content: () => validDocument({ extraKey: SENTINEL }),
    summary: CANNOT_IMPORT,
    paths: ['extraKey: '],
  },
  {
    name: 'an unknown appliance key',
    content: () => validDocument({ appliances: [{ ...firstAppliance(), color: SENTINEL }] }),
    summary: CANNOT_IMPORT,
    paths: ['appliances[0].color: '],
  },
  {
    name: 'duplicate appliance ids',
    content: () =>
      validDocument({
        appliances: [firstAppliance(), { ...secondAppliance(), id: firstAppliance().id }],
      }),
    summary: CANNOT_IMPORT,
    paths: ['appliances: '],
  },
  {
    name: 'duplicate scenario ids',
    content: () => validDocument({ scenarios: [firstScenario(), firstScenario()] }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios: '],
  },
  {
    name: 'an override keyed by an unknown appliance id',
    content: () =>
      validDocument({
        scenarios: [{ ...firstScenario(), applianceOverrides: { nobody: { quantity: 1 } } }],
      }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios[0].applianceOverrides.nobody'],
  },
  {
    name: 'an override with a forbidden key (powerWatts)',
    content: () =>
      validDocument({
        scenarios: [{ ...firstScenario(), applianceOverrides: { 'a-2': { powerWatts: 1 } } }],
      }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios[0].applianceOverrides.a-2.powerWatts: '],
  },
  {
    name: 'an override with a non-boolean isExcluded',
    content: () =>
      validDocument({
        scenarios: [{ ...firstScenario(), applianceOverrides: { 'a-2': { isExcluded: 'yes' } } }],
      }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios[0].applianceOverrides.a-2.isExcluded: '],
  },
  {
    name: 'a scenario createdAt without a time zone',
    content: () =>
      validDocument({ scenarios: [{ ...firstScenario(), createdAt: '2025-02-01T00:00:00' }] }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios[0].createdAt: '],
  },
  {
    name: '201 appliances',
    content: () =>
      validDocument({
        appliances: Array.from({ length: 201 }, (_, index) => ({
          ...firstAppliance(),
          id: `many-${index}`,
        })),
        scenarios: [],
      }),
    summary: CANNOT_IMPORT,
    paths: ['appliances: '],
  },
  {
    name: '51 scenarios',
    content: () =>
      validDocument({
        scenarios: Array.from({ length: 51 }, (_, index) => ({
          ...firstScenario(),
          id: `many-${index}`,
          name: `Plan ${index}`,
          applianceOverrides: {},
        })),
      }),
    summary: CANNOT_IMPORT,
    paths: ['scenarios: '],
  },
];

function asFile(content: string | Record<string, unknown>): File {
  return jsonFile(content);
}

function setupStored() {
  const manual = createManualTimers();
  const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(STORED) });
  const view = renderSettings({ storage, timers: manual.timers });
  storage.clearCalls();
  return { ...view, storage, manual, storedRaw: storage.peek(SNAPSHOT_STORAGE_KEY) };
}

function rejectionBanner(summary: string): HTMLElement {
  const banner = yourData().getByText(summary).closest<HTMLElement>('[data-tone]');
  if (banner === null) throw new Error('The rejection is not inside a banner');
  return banner;
}

describe('rejections through the Settings page (37.6)', () => {
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))(
    '%s: shows path-keyed errors without values and leaves everything unchanged',
    async (_name, testCase) => {
      const user = userEvent.setup();
      const { download, storage, manual, storedRaw } = setupStored();
      const before = await exportFromSettings(user, download);
      expect(before).toBe(exportText(STORED));

      await upload(user, asFile(testCase.content()));
      await yourData().findByText(testCase.summary);
      const banner = rejectionBanner(testCase.summary);

      expect(within(banner).getByText(NOT_CHANGED)).toBeVisible();
      const items = within(banner)
        .queryAllByRole('listitem')
        .map((item) => item.textContent ?? '');
      if (testCase.paths.length === 0) expect(items).toEqual([]);
      else expect(items.length).toBeGreaterThanOrEqual(testCase.paths.length);
      for (const path of testCase.paths) {
        expect(items.some((item) => item.startsWith(path))).toBe(true);
      }
      // Messages never contain imported values or the whole document.
      expect(document.body.textContent).not.toContain(SENTINEL);
      expect(banner.textContent).not.toMatch(/"version"|\{|\}/);

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(yourData().queryByText(/^Import complete/)).toBeNull();
      expect(importInput().value).toBe('');
      expect(importInput()).toHaveAttribute('aria-invalid', 'true');

      await settleAnnouncements();
      expect(announcements('live-assertive')).toContain(testCase.summary);
      expect(announcements('live-polite')).not.toContain(testCase.summary);

      manual.runAll();
      expect(manual.pendingCount).toBe(0);
      expect(storage.callsOf('setItem')).toEqual([]);
      expect(storage.callsOf('removeItem')).toEqual([]);
      expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(storedRaw);
      // In-memory state: the export of the current data is byte-identical to the one before.
      expect(await exportFromSettings(user, download)).toBe(before);
      await expectApplianceNames(STORED_NAMES);
    }
  );

  it('every case of the matrix is distinct and covers the 37.6 list', () => {
    expect(new Set(cases.map((testCase) => testCase.name)).size).toBe(cases.length);
    const text = cases.map((testCase) => testCase.name).join('|');
    for (const word of [
      'invalid JSON',
      'missing version',
      'unsupported version',
      'duplicate appliance ids',
      'duplicate scenario ids',
      'unknown appliance id',
      '__proto__',
      'constructor',
      'prototype',
    ]) {
      expect(text).toContain(word);
    }
  });
});

describe('issue list limits (DP-19)', () => {
  function brokenAppliances(count: number): Record<string, unknown>[] {
    return Array.from({ length: count }, (_, index) => ({
      ...firstAppliance(),
      id: `bad-${index}`,
      powerWatts: -1,
    }));
  }

  it.each([
    [19, 19, null],
    [20, 20, null],
    [21, 20, 'and 1 more'],
    [30, 20, 'and 10 more'],
  ] as const)('with %i invalid fields lists %i and shows %s', async (count, shown, more) => {
    const user = userEvent.setup();
    renderSettings();
    await upload(
      user,
      asFile(validDocument({ appliances: brokenAppliances(count), scenarios: [] }))
    );
    await yourData().findByText(CANNOT_IMPORT);
    const banner = rejectionBanner(CANNOT_IMPORT);
    const items = within(banner).getAllByRole('listitem');
    expect(items).toHaveLength(shown);
    expect(items[0]).toHaveTextContent(/^appliances\[0\]\.powerWatts: /);
    expect(items[shown - 1]).toHaveTextContent(
      new RegExp(`^appliances\\[${shown - 1}\\]\\.powerWatts: `)
    );
    if (more === null) {
      expect(within(banner).queryByText(/^and \d+ more$/)).toBeNull();
    } else {
      expect(within(banner).getByText(more)).toBeVisible();
    }
    expect(document.body.textContent).not.toContain(SENTINEL);
  });
});

describe('file-level rejections (23.3, 23.12)', () => {
  it('rejects a file over 5 MB by its size, without reading it, and one of exactly 5 MB is read', async () => {
    const user = userEvent.setup();
    const { download, storage, manual, storedRaw } = setupStored();
    const big = jsonFile(validDocument());
    const text = vi.spyOn(big, 'text');
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_FILE_BYTES + 1 });
    await upload(user, big);
    const message = 'The file is larger than the 5 MB limit.';
    expect(await yourData().findByText(message)).toBeVisible();
    expect(text).not.toHaveBeenCalled();
    expect(within(rejectionBanner(message)).queryAllByRole('listitem')).toHaveLength(0);
    expect(within(rejectionBanner(message)).getByText(NOT_CHANGED)).toBeVisible();
    await settleAnnouncements();
    expect(announcements('live-assertive')).toContain(message);
    expect(importInput().value).toBe('');
    manual.runAll();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(storedRaw);
    expect(await exportFromSettings(user, download)).toBe(exportText(STORED));

    const boundary = jsonFile(validDocument());
    Object.defineProperty(boundary, 'size', { value: MAX_IMPORT_FILE_BYTES });
    await upload(user, boundary);
    expect(await screen.findByRole('dialog', { name: 'Replace all data?' })).toBeVisible();
    expect(yourData().queryByText(message)).toBeNull();
  });

  it('reports a file the browser cannot read, without the error text', async () => {
    const user = userEvent.setup();
    const { download, storage } = setupStored();
    const file = jsonFile(validDocument());
    vi.spyOn(file, 'text').mockRejectedValue(new Error(SENTINEL));
    await upload(user, file);
    const message = 'The file could not be read.';
    expect(await yourData().findByText(message)).toBeVisible();
    expect(document.body.textContent).not.toContain(SENTINEL);
    await settleAnnouncements();
    expect(announcements('live-assertive')).toContain(message);
    expect(storage.calls).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await exportFromSettings(user, download)).toBe(exportText(STORED));
  });
});

describe('after a rejection', () => {
  it('lets the same file be picked again and clears the error when a valid file is chosen', async () => {
    const user = userEvent.setup();
    renderSettings();
    const bad = jsonFile('{not json');
    const text = vi.spyOn(bad, 'text');
    await upload(user, bad);
    await yourData().findByText(NOT_JSON);
    expect(importInput().value).toBe('');
    await upload(user, bad);
    await yourData().findByText(NOT_JSON);
    expect(text).toHaveBeenCalledTimes(2);

    await upload(user, jsonFile(exportText(STORED)));
    expect(await screen.findByRole('dialog', { name: 'Replace all data?' })).toBeVisible();
    expect(yourData().queryByText(NOT_JSON)).toBeNull();
    expect(importInput()).not.toHaveAttribute('aria-invalid');
  });

  it('moves the error description onto the file input for assistive technology', async () => {
    const user = userEvent.setup();
    renderSettings();
    await upload(user, jsonFile('[]'));
    await yourData().findByText(CANNOT_IMPORT);
    expect(importInput()).toHaveAccessibleDescription(new RegExp(CANNOT_IMPORT));
  });
});

const lockedCases: readonly (readonly [string, () => string | Record<string, unknown>, string])[] =
  [
    ['invalid JSON', () => '{not json', NOT_JSON],
    ['an unsupported version', () => validDocument({ version: '9' }), CANNOT_IMPORT],
    [
      'a nested __proto__ key',
      () => '{"version":"1.0","appliances":[{"__proto__":{}}]}',
      DISALLOWED_KEY,
    ],
  ];

describe('locked session (21.11, D-26)', () => {
  it.each(lockedCases)(
    '%s leaves the in-memory data and storage unchanged',
    async (_name, content, summary) => {
      const user = userEvent.setup();
      const { download, storage } = await renderLockedSettings(user);
      const before = await exportFromSettings(user, download);
      await upload(user, asFile(content()));
      await yourData().findByText(summary);
      expect(within(rejectionBanner(summary)).getByText(NOT_CHANGED)).toBeVisible();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(importInput().value).toBe('');
      await settleAnnouncements();
      expect(announcements('live-assertive')).toContain(summary);
      expect(document.body.textContent).not.toContain(SENTINEL);
      expect(await exportFromSettings(user, download)).toBe(before);
      expect(storage.calls).toEqual([]);
    }
  );
});
