/**
 * Task 28.2: the import pipeline before confirmation, at the service level (requirements 23.2–23.17,
 * 37.6; design §7.8, DP-19, A-17). Files are plain `{ size, text() }` objects, so no DOM is needed.
 */
import { describe, expect, it, vi } from 'vitest';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_IMPORT_FILE_BYTES } from '@/domain/models/limits';
import { buildExportFile, serializeExportFile } from '@/domain/serialization/export-file';
import {
  IMPORT_FORBIDDEN_KEY_MESSAGE,
  IMPORT_INVALID_JSON_MESSAGE,
  IMPORT_INVALID_MESSAGE,
  IMPORT_TOO_LARGE_MESSAGE,
  IMPORT_UNREADABLE_MESSAGE,
  MAX_SHOWN_IMPORT_ISSUES,
  prepareImport,
  type ImportOutcome,
  type ImportRejection,
  type ImportSource,
} from '@/services/import-file';

const SENTINEL = 'SENTINEL-VALUE-28-2';
const EXPORTED_AT = '2025-03-04T05:06:07.000Z';

function validText(): string {
  return serializeExportFile(buildExportFile(DEMO_DATA, EXPORTED_AT));
}

function validObject(): Record<string, unknown> {
  return JSON.parse(validText()) as Record<string, unknown>;
}

function source(
  text: string,
  size = text.length
): ImportSource & { text: ReturnType<typeof vi.fn> } {
  return { size, text: vi.fn(() => Promise.resolve(text)) };
}

function rejection(outcome: ImportOutcome): ImportRejection {
  if (outcome.ok) throw new Error('Expected a rejection');
  return outcome;
}

async function rejectionOf(content: unknown): Promise<ImportRejection> {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return rejection(await prepareImport(source(text)));
}

function everyText(result: ImportRejection): string {
  return [result.summary, ...result.issues.flatMap(({ path, message }) => [path, message])].join(
    '\n'
  );
}

describe('size limit (23.3)', () => {
  it('reads a file of exactly 5,242,880 bytes', async () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(5_242_880);
    const file = source(validText(), MAX_IMPORT_FILE_BYTES);
    const outcome = await prepareImport(file);
    expect(file.text).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(true);
  });

  it('rejects one byte more without reading the file', async () => {
    const file = source(validText(), MAX_IMPORT_FILE_BYTES + 1);
    const outcome = rejection(await prepareImport(file));
    expect(file.text).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      ok: false,
      reason: 'tooLarge',
      summary: IMPORT_TOO_LARGE_MESSAGE,
      issues: [],
      hiddenIssueCount: 0,
    });
  });
});

describe('read and parse failures (23.2, 23.12)', () => {
  it('rejects a file whose text() rejects, without leaking the error message', async () => {
    const outcome = rejection(
      await prepareImport({ size: 10, text: () => Promise.reject(new Error(SENTINEL)) })
    );
    expect(outcome.reason).toBe('unreadable');
    expect(outcome.summary).toBe(IMPORT_UNREADABLE_MESSAGE);
    expect(everyText(outcome)).not.toContain(SENTINEL);
  });

  it('rejects a file whose text() throws synchronously instead of throwing itself', async () => {
    const outcome = rejection(
      await prepareImport({
        size: 10,
        text: () => {
          throw new Error(SENTINEL);
        },
      })
    );
    expect(outcome.reason).toBe('unreadable');
  });

  it.each([
    ['empty', ''],
    ['spaces and newlines', '  \n\t \r\n'],
    ['not JSON', `{${SENTINEL}`],
    ['truncated JSON', validText().slice(0, 40)],
    ['a UTF-8 byte order mark before the JSON', `\uFEFF${validText()}`],
  ])('rejects %s as invalid JSON', async (_name, text) => {
    const outcome = rejection(await prepareImport(source(text)));
    expect(outcome.reason).toBe('invalidJson');
    expect(outcome.summary).toBe(IMPORT_INVALID_JSON_MESSAGE);
    expect(outcome.issues).toEqual([]);
    expect(everyText(outcome)).not.toContain(SENTINEL);
  });
});

describe('forbidden keys (23.8)', () => {
  it.each([
    ['__proto__', '{"version":"1.0","__proto__":{}}', '__proto__'],
    ['constructor', '{"version":"1.0","constructor":1}', 'constructor'],
    ['prototype', '{"version":"1.0","prototype":1}', 'prototype'],
    [
      'nested __proto__',
      '{"version":"1.0","appliances":[{"__proto__":{"x":1}}]}',
      'appliances[0].__proto__',
    ],
    [
      'nested constructor in settings',
      '{"version":"1.0","settings":{"constructor":{}}}',
      'settings.constructor',
    ],
    [
      'nested prototype in overrides',
      '{"version":"1.0","scenarios":[{"applianceOverrides":{"a":{"prototype":1}}}]}',
      'scenarios[0].applianceOverrides.a.prototype',
    ],
  ])('rejects %s with its path and no value', async (_name, text, path) => {
    const outcome = await rejectionOf(text);
    expect(outcome.reason).toBe('forbiddenKey');
    expect(outcome.summary).toBe(IMPORT_FORBIDDEN_KEY_MESSAGE);
    expect(outcome.issues).toEqual([
      { path, message: 'This key is not allowed anywhere in the data.' },
    ]);
    expect(outcome.hiddenIssueCount).toBe(0);
  });
});

describe('validation rejections (23.4–23.16, 37.6)', () => {
  const applianceOf = (): Record<string, unknown> =>
    (validObject().appliances as Record<string, unknown>[])[0]!;

  it.each([
    ['a top-level array', '[]', '$'],
    ['a top-level number', '5', '$'],
    ['a top-level null', 'null', '$'],
    ['a top-level string', '"x"', '$'],
    ['a missing version', JSON.stringify({ ...validObject(), version: undefined }), 'version'],
    ['an unsupported version', JSON.stringify({ ...validObject(), version: '2.0' }), 'version'],
    ['a numeric version', JSON.stringify({ ...validObject(), version: 1 }), 'version'],
    [
      'a missing settings object',
      JSON.stringify({ ...validObject(), settings: undefined }),
      'settings',
    ],
    ['an unknown top-level key', JSON.stringify({ ...validObject(), extra: 1 }), 'extra'],
    [
      'a numeric string power rating',
      JSON.stringify({
        ...validObject(),
        appliances: [{ ...applianceOf(), powerWatts: '500' }],
      }),
      'appliances[0].powerWatts',
    ],
    [
      'an out-of-range hours value',
      JSON.stringify({ ...validObject(), appliances: [{ ...applianceOf(), hoursPerDay: 25 }] }),
      'appliances[0].hoursPerDay',
    ],
    [
      'a missing appliance field',
      JSON.stringify({ ...validObject(), appliances: [{ ...applianceOf(), name: undefined }] }),
      'appliances[0].name',
    ],
    [
      'an unknown appliance key',
      JSON.stringify({ ...validObject(), appliances: [{ ...applianceOf(), color: 'red' }] }),
      'appliances[0].color',
    ],
  ])('rejects %s at "%s"', async (_name, text, path) => {
    const outcome = await rejectionOf(text);
    expect(outcome.reason).toBe('invalid');
    expect(outcome.summary).toBe(IMPORT_INVALID_MESSAGE);
    expect(outcome.issues.map((issue) => issue.path)).toContain(path);
  });

  it('reports an unknown top-level key with an empty name as the document path "$"', async () => {
    const outcome = await rejectionOf({ ...validObject(), '': 1 });
    expect(outcome.issues.map(({ path }) => path)).toEqual(['$']);
  });

  it('rejects duplicate appliance ids and duplicate scenario ids', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const duplicateAppliances = await rejectionOf({
      ...base,
      appliances: [appliance, appliance],
    });
    expect(duplicateAppliances.reason).toBe('invalid');
    expect(duplicateAppliances.issues.length).toBeGreaterThan(0);

    const scenario = {
      id: 's-1',
      name: 'Plan',
      description: '',
      applianceOverrides: {},
      createdAt: EXPORTED_AT,
    };
    const duplicateScenarios = await rejectionOf({ ...base, scenarios: [scenario, scenario] });
    expect(duplicateScenarios.reason).toBe('invalid');
    expect(duplicateScenarios.issues.length).toBeGreaterThan(0);
  });

  it('rejects an override keyed by an unknown id and a forbidden override key', async () => {
    const base = validObject();
    const id = applianceOf().id as string;
    const scenario = (applianceOverrides: unknown) => ({
      id: 's-1',
      name: 'Plan',
      description: '',
      applianceOverrides,
      createdAt: EXPORTED_AT,
    });
    const unknownId = await rejectionOf({
      ...base,
      scenarios: [scenario({ nobody: { quantity: 1 } })],
    });
    expect(unknownId.reason).toBe('invalid');
    expect(unknownId.issues.map((issue) => issue.path).join(' ')).toContain('nobody');
    const forbidden = await rejectionOf({
      ...base,
      scenarios: [scenario({ [id]: { powerWatts: 1 } })],
    });
    expect(forbidden.reason).toBe('invalid');
    expect(forbidden.issues.map((issue) => issue.path).join(' ')).toContain('powerWatts');
  });

  it('rejects 201 appliances and 51 scenarios (23.16)', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const appliances = Array.from({ length: 201 }, (_, index) => ({
      ...appliance,
      id: `many-${index}`,
    }));
    const tooManyAppliances = await rejectionOf({ ...base, appliances, scenarios: [] });
    expect(tooManyAppliances.reason).toBe('invalid');
    expect(tooManyAppliances.issues.some(({ path }) => path === 'appliances')).toBe(true);

    const scenarios = Array.from({ length: 51 }, (_, index) => ({
      id: `s-${index}`,
      name: `Plan ${index}`,
      description: '',
      applianceOverrides: {},
      createdAt: EXPORTED_AT,
    }));
    const tooManyScenarios = await rejectionOf({ ...base, scenarios });
    expect(tooManyScenarios.reason).toBe('invalid');
    expect(tooManyScenarios.issues.some(({ path }) => path === 'scenarios')).toBe(true);
  });

  it('accepts exactly 200 appliances and 50 scenarios', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const appliances = Array.from({ length: 200 }, (_, index) => ({
      ...appliance,
      id: `many-${index}`,
    }));
    const scenarios = Array.from({ length: 50 }, (_, index) => ({
      id: `s-${index}`,
      name: `Plan ${index}`,
      description: '',
      applianceOverrides: {},
      createdAt: EXPORTED_AT,
    }));
    const outcome = await prepareImport(source(JSON.stringify({ ...base, appliances, scenarios })));
    expect(outcome.ok).toBe(true);
  });

  it('shows at most 20 issues in validation order and counts the rest', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const appliances = Array.from({ length: 30 }, (_, index) => ({
      ...appliance,
      id: `bad-${index}`,
      powerWatts: -1,
    }));
    const outcome = await rejectionOf({ ...base, appliances, scenarios: [] });
    expect(MAX_SHOWN_IMPORT_ISSUES).toBe(20);
    expect(outcome.issues).toHaveLength(20);
    expect(outcome.hiddenIssueCount).toBe(10);
    expect(outcome.issues.map(({ path }) => path)).toEqual(
      Array.from({ length: 20 }, (_, index) => `appliances[${index}].powerWatts`)
    );
  });

  it('does not report a hidden count at exactly 20 issues', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const appliances = Array.from({ length: 20 }, (_, index) => ({
      ...appliance,
      id: `bad-${index}`,
      powerWatts: -1,
    }));
    const outcome = await rejectionOf({ ...base, appliances, scenarios: [] });
    expect(outcome.issues).toHaveLength(20);
    expect(outcome.hiddenIssueCount).toBe(0);
  });

  it('never puts imported values into a message or path', async () => {
    const base = validObject();
    const appliance = applianceOf();
    const outcome = await rejectionOf({
      ...base,
      appliances: [{ ...appliance, name: SENTINEL, powerWatts: SENTINEL, description: SENTINEL }],
      settings: { ...(base.settings as object), currency: SENTINEL, tariffPerKwh: SENTINEL },
    });
    expect(outcome.issues.length).toBeGreaterThan(2);
    expect(everyText(outcome)).not.toContain(SENTINEL);
  });
});

describe('valid documents (23.14)', () => {
  it('returns the validated data for an exported document', async () => {
    const outcome = await prepareImport(source(validText()));
    expect(outcome).toEqual({ ok: true, data: DEMO_DATA });
  });

  it('accepts empty appliance and scenario arrays', async () => {
    const outcome = await prepareImport(
      source(JSON.stringify({ ...validObject(), appliances: [], scenarios: [] }))
    );
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.data.appliances).toEqual([]);
      expect(outcome.data.scenarios).toEqual([]);
    }
  });

  it('accepts a document without exportedAt', async () => {
    const { exportedAt: _exportedAt, ...withoutTimestamp } = validObject();
    const outcome = await prepareImport(source(JSON.stringify(withoutTimestamp)));
    expect(outcome.ok).toBe(true);
  });

  it('returns a promise that resolves for every input and never throws', async () => {
    const inputs: ImportSource[] = [
      { size: Number.NaN, text: () => Promise.resolve('') },
      { size: -1, text: () => Promise.resolve('null') },
      { size: 0, text: () => Promise.resolve('{"__proto__":1}') },
    ];
    for (const input of inputs) {
      await expect(prepareImport(input)).resolves.toBeDefined();
    }
  });
});
