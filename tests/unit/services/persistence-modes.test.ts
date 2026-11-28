/**
 * Property 47 across both session modes (Task 18.6; design §7.1, §7.5, §7.10, §7.10.1, §7.11,
 * §13.1, §13.4; requirements 40.2–40.7, 40.11, 21.6, 21.10, 21.11, 20.1, 20.7; D-19, D-22, D-26).
 *
 * One `fc.commands` property drives a random interleaving against a model of the expected stored
 * value, `lastKnownRaw`, unsaved data (`pending`), conflict, timers and backup slot, and checks the
 * invariants after every command.
 *
 * - Normal session: the real `createPersistenceController`, a throwing storage double, injected
 *   window/document event targets and a model-driven `PersistenceHost` that applies external loads
 *   through the real `appReducer`.
 * - Locked session: state from `startLockedSession()` after a real failed startup, commands applied
 *   through the reducer only, a spy on `createPersistenceController`, a spy storage and injected
 *   event targets nothing is attached to.
 *
 * Scope notes (see the Task 18.6 report): dirty forms are not a command of Property 47, so the host
 * reports no Unsaved_Change of its own and `pending` is the Unsaved_Change; "Load Demo Data" is the
 * Recovery_Screen button, so it exists only in the locked mode; the snapshot write failure
 * (`status: 'failing'`) is not part of this property.
 */
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionPersistence } from '@/app/contexts/session-persistence';
import { getSessionController } from '@/app/contexts/session-persistence';
import type { AppAction } from '@/app/state/app-actions';
import type { AppState } from '@/app/state/app-state';
import { appReducer } from '@/app/state/app-reducer';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { bootstrap, createStartupState } from '@/services/bootstrap';
import { startLockedSession } from '@/services/locked-session';
import * as persistenceController from '@/services/persistence-controller';
import {
  DEBOUNCE_MAX_WAIT_MS,
  DEBOUNCE_QUIET_MS,
  systemTimers,
  type ExternalLoadNotice,
  type PersistenceController,
  type PersistenceHost,
  type ReplaceOutcome,
} from '@/services/persistence-controller';
import {
  PROPERTY_NUM_RUNS,
  arbApplianceList,
  arbSettings,
  arbTariff,
} from '../../support/arbitraries';
import {
  MemoryStorage,
  createThrowingStorage,
  type StorageCall,
  type ThrowingStorage,
} from '../../support/memory-storage';

const OWN_WRITE_ISO = '2025-03-04T05:06:07.000Z';
const OTHER_TAB_ISO = '2025-06-01T00:00:00.000Z';
const UNREADABLE_AT_LOCK = '{ unreadable value present at startup';
const MAX_COMMANDS = 60;
const MAX_ADVANCE_MS = 1500;
const MAX_APPLIANCES_PER_DATA = 3;
const LOCKED_STATE_KEYS = ['data', 'dataGeneration', 'dataOrigin', 'persistence', 'working'];

const clock = (): Date => new Date(OWN_WRITE_ISO);
const newId = (): string => 'unused-id';

const BACKUP_FAILURE = {
  methods: ['setItem'],
  keys: [SNAPSHOT_BACKUP_STORAGE_KEY],
} as const;

type Mode = 'normal' | 'locked';
type StoredKind = 'removed' | 'valid' | 'unreadable';

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

type Spec =
  | { kind: 'localChange'; tariffPerKwh: number; isExampleTariff: boolean }
  | { kind: 'import'; data: PersistedData }
  | { kind: 'reset' }
  | { kind: 'advance'; ms: number }
  | { kind: 'flush' }
  | { kind: 'pagehide' }
  | { kind: 'visibility'; state: 'visible' | 'hidden' }
  | { kind: 'pageshow'; persisted: boolean }
  | { kind: 'externalValid'; data: PersistedData; notify: boolean }
  | { kind: 'externalUnreadable'; n: number; notify: boolean }
  | { kind: 'externalRemoval'; notify: boolean; clearEvent: boolean }
  | { kind: 'backupFailure'; on: boolean }
  | { kind: 'loadLatest' }
  | { kind: 'replace'; confirmed: boolean }
  | { kind: 'loadDemoData' };

type Kind = Spec['kind'];

const ALL_KINDS: readonly Kind[] = [
  'localChange',
  'import',
  'reset',
  'advance',
  'flush',
  'pagehide',
  'visibility',
  'pageshow',
  'externalValid',
  'externalUnreadable',
  'externalRemoval',
  'backupFailure',
  'loadLatest',
  'replace',
  'loadDemoData',
];
/** Commands that act on a controller, which a locked session does not have. */
const CONTROLLER_ONLY: readonly Kind[] = ['flush', 'loadLatest', 'replace'];
/** Commands that exist in a locked session and are applied to the environment or the reducer. */
const LOCKED_KINDS: readonly Kind[] = ALL_KINDS.filter((kind) => !CONTROLLER_ONLY.includes(kind));
/** "Load Demo Data" is the Recovery_Screen button (§7.11); a normal session has no such control. */
const NORMAL_KINDS: readonly Kind[] = ALL_KINDS.filter((kind) => kind !== 'loadDemoData');

/** Valid data of a cheap size: up to 3 Appliances, no Scenarios (a loadable snapshot). */
const arbData: fc.Arbitrary<PersistedData> = fc
  .tuple(arbSettings, fc.boolean())
  .chain(([settings, isDemoData]) =>
    arbApplianceList(settings.billingPeriodDays, 0, MAX_APPLIANCES_PER_DATA).map((appliances) => ({
      appliances,
      settings,
      scenarios: [],
      isDemoData,
    }))
  );

const arbSpec: fc.Arbitrary<Spec> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .record({ tariffPerKwh: arbTariff, isExampleTariff: fc.boolean() })
      .map((fields): Spec => ({ kind: 'localChange', ...fields })),
  },
  { weight: 2, arbitrary: arbData.map((data): Spec => ({ kind: 'import', data })) },
  { weight: 2, arbitrary: fc.constant<Spec>({ kind: 'reset' }) },
  {
    weight: 6,
    arbitrary: fc
      .integer({ min: 1, max: MAX_ADVANCE_MS })
      .map((ms): Spec => ({ kind: 'advance', ms })),
  },
  { weight: 3, arbitrary: fc.constant<Spec>({ kind: 'flush' }) },
  { weight: 3, arbitrary: fc.constant<Spec>({ kind: 'pagehide' }) },
  {
    weight: 3,
    arbitrary: fc
      .constantFrom<'visible' | 'hidden'>('visible', 'hidden')
      .map((state): Spec => ({ kind: 'visibility', state })),
  },
  {
    weight: 2,
    arbitrary: fc.boolean().map((persisted): Spec => ({ kind: 'pageshow', persisted })),
  },
  {
    weight: 4,
    arbitrary: fc
      .tuple(arbData, fc.boolean())
      .map(([data, notify]): Spec => ({ kind: 'externalValid', data, notify })),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.nat({ max: 5 }), fc.boolean())
      .map(([n, notify]): Spec => ({ kind: 'externalUnreadable', n, notify })),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.boolean(), fc.boolean())
      .map(([notify, clearEvent]): Spec => ({ kind: 'externalRemoval', notify, clearEvent })),
  },
  { weight: 2, arbitrary: fc.boolean().map((on): Spec => ({ kind: 'backupFailure', on })) },
  { weight: 4, arbitrary: fc.constant<Spec>({ kind: 'loadLatest' }) },
  { weight: 4, arbitrary: fc.boolean().map((confirmed): Spec => ({ kind: 'replace', confirmed })) },
  { weight: 2, arbitrary: fc.constant<Spec>({ kind: 'loadDemoData' }) }
);

function describeSpec(spec: Spec): string {
  switch (spec.kind) {
    case 'localChange':
      return `localChange(tariff=${spec.tariffPerKwh}, example=${spec.isExampleTariff})`;
    case 'import':
      return `import(tariff=${spec.data.settings.tariffPerKwh}, appliances=${spec.data.appliances.length})`;
    case 'advance':
      return `advance(${spec.ms}ms)`;
    case 'visibility':
      return `visibility(${spec.state})`;
    case 'pageshow':
      return `pageshow(persisted=${spec.persisted})`;
    case 'externalValid':
      return `externalValid(tariff=${spec.data.settings.tariffPerKwh}, appliances=${spec.data.appliances.length}, event=${spec.notify})`;
    case 'externalUnreadable':
      return `externalUnreadable(#${spec.n}, event=${spec.notify})`;
    case 'externalRemoval':
      return `externalRemoval(event=${spec.notify}, clear=${spec.clearEvent})`;
    case 'backupFailure':
      return `backupFailure(${spec.on ? 'on' : 'off'})`;
    case 'replace':
      return `replace(${spec.confirmed ? 'confirmed' : 'cancelled'})`;
    case 'reset':
    case 'flush':
    case 'pagehide':
    case 'loadLatest':
    case 'loadDemoData':
      return spec.kind;
  }
}

// ---------------------------------------------------------------------------------------------
// Injected environment
// ---------------------------------------------------------------------------------------------

/** Event target that records every registration, so "no listener" is observable. */
class RecordingTarget extends EventTarget {
  readonly added: string[] = [];
  override addEventListener(
    type: string,
    callback: EventListenerOrEventListenerObject | null,
    options?: AddEventListenerOptions | boolean
  ): void {
    this.added.push(type);
    super.addEventListener(type, callback, options);
  }
}
class DocumentTarget extends RecordingTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
}
class WindowTarget extends RecordingTarget {
  constructor(readonly document: DocumentTarget) {
    super();
  }
}

interface Loaded {
  readonly data: PersistedData;
  readonly notice: ExternalLoadNotice | null;
}

interface Env {
  state: AppState;
  readonly applied: Loaded[];
}

type TestStorage = ThrowingStorage & { readonly inner: MemoryStorage };

interface Real {
  readonly mode: Mode;
  readonly storage: TestStorage;
  readonly env: Env;
  readonly controller: PersistenceController | null;
  readonly windowTarget: WindowTarget;
  readonly documentTarget: DocumentTarget;
  /** Storage calls recorded by the end of startup; a locked session adds none. */
  readonly baselineCalls: readonly StorageCall[];
}

// ---------------------------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------------------------

interface ModelConflict {
  kind: StoredKind;
  raw: string | null;
  notice: 'backupFailed' | null;
}
type WriteReason = 'debounced' | 'replace' | 'demo';
interface ModelWrite {
  value: string;
  reason: WriteReason;
  storedBefore: string | null;
  lastKnownBefore: string | null;
  conflictBefore: boolean;
}
interface Detection {
  kind: StoredKind;
  hadConflict: boolean;
  hadUnsaved: boolean;
  outcome: 'loaded' | 'conflict' | 'updatedConflict' | 'unchanged';
}
interface Model {
  readonly mode: Mode;
  stored: string | null;
  backup: string | null;
  lastKnownRaw: string | null;
  /** The only Unsaved_Change a command can create (no dirty form command exists). */
  pending: PersistedData | null;
  conflict: ModelConflict | null;
  appData: PersistedData;
  now: number;
  quietAt: number | null;
  maxAt: number | null;
  backupFails: boolean;
  readonly known: Map<string, PersistedData>;
  externalWrites: number;
  readonly startStored: string | null;
  // Per-step logs, reset before each command.
  writes: ModelWrite[];
  backups: Array<{ value: string; threw: boolean }>;
  loads: Loaded[];
  detections: Detection[];
  skippedWrite: boolean;
  backupFailedNotice: boolean;
  replaceOutcome: ReplaceOutcome | null;
}

function rawOfData(data: PersistedData, iso: string): string {
  return serializeSnapshot(buildSnapshot(data, iso));
}

function kindOfStored(model: Model, raw: string | null): StoredKind {
  if (raw === null) return 'removed';
  return model.known.has(raw) ? 'valid' : 'unreadable';
}

function dataOfValid(model: Model, raw: string | null): PersistedData {
  const data = raw === null ? undefined : model.known.get(raw);
  if (data === undefined) throw new Error('Model error: the stored value is not a known valid raw');
  return data;
}

function clearModelTimers(model: Model): void {
  model.quietAt = null;
  model.maxAt = null;
}

/** Design §7.10 decision table and 40.8; never writes the snapshot key. */
function modelDetect(model: Model): void {
  const kind = kindOfStored(model, model.stored);
  const hadConflict = model.conflict !== null;
  const hadUnsaved = model.pending !== null;
  const detection = (outcome: Detection['outcome']): void => {
    model.detections.push({ kind, hadConflict, hadUnsaved, outcome });
  };
  if (model.conflict === null && model.stored === model.lastKnownRaw) {
    detection('unchanged');
    return;
  }
  clearModelTimers(model);
  if (model.conflict !== null) {
    const same = model.conflict.raw === model.stored && model.conflict.kind === kind;
    if (!same) model.conflict = { kind, raw: model.stored, notice: null };
    detection(same ? 'unchanged' : 'updatedConflict');
    return;
  }
  if (kind === 'valid' && !hadUnsaved) {
    const data = dataOfValid(model, model.stored);
    model.lastKnownRaw = model.stored;
    model.appData = data;
    model.loads.push({ data, notice: 'updatedInAnotherTab' });
    detection('loaded');
    return;
  }
  model.conflict = { kind, raw: model.stored, notice: null };
  detection('conflict');
}

function modelWrite(model: Model, data: PersistedData, reason: WriteReason): void {
  const value = rawOfData(data, OWN_WRITE_ISO);
  model.writes.push({
    value,
    reason,
    storedBefore: model.stored,
    lastKnownBefore: model.lastKnownRaw,
    conflictBefore: model.conflict !== null,
  });
  model.known.set(value, data);
  model.stored = value;
  model.lastKnownRaw = value;
}

/** Timer expiry, `flush`, `pagehide` and hidden `visibilitychange` (design §7.5, §7.10). */
function modelFlush(model: Model): void {
  clearModelTimers(model);
  if (model.pending === null) return;
  if (model.conflict !== null) return;
  if (model.stored !== model.lastKnownRaw) {
    model.skippedWrite = true;
    modelDetect(model);
    return;
  }
  modelWrite(model, model.pending, 'debounced');
  model.pending = null;
}

function modelSchedule(model: Model, data: PersistedData): void {
  model.pending = data;
  if (model.conflict !== null) return;
  model.quietAt = model.now + DEBOUNCE_QUIET_MS;
  model.maxAt ??= model.now + DEBOUNCE_MAX_WAIT_MS;
}

function modelAdvance(model: Model, ms: number): void {
  const target = model.now + ms;
  for (;;) {
    const due = [model.quietAt, model.maxAt].filter((at): at is number => at !== null);
    const next = due.length === 0 ? null : Math.min(...due);
    if (next === null || next > target) break;
    model.now = next;
    modelFlush(model);
  }
  model.now = target;
}

function modelLoadDemo(model: Model, notice: ExternalLoadNotice | null): void {
  modelWrite(model, DEMO_DATA, 'demo');
  model.pending = null;
  model.conflict = null;
  model.appData = DEMO_DATA;
  model.loads.push({ data: DEMO_DATA, notice });
}

/** Design §7.10 "Load latest data" (40.4, D-26). */
function modelLoadLatest(model: Model): void {
  if (model.conflict === null) return;
  const kind = kindOfStored(model, model.stored);
  if (kind === 'valid') {
    const data = dataOfValid(model, model.stored);
    clearModelTimers(model);
    model.pending = null;
    model.lastKnownRaw = model.stored;
    model.conflict = null;
    model.appData = data;
    model.loads.push({ data, notice: null });
    return;
  }
  if (kind === 'removed') {
    modelLoadDemo(model, null);
    return;
  }
  const raw = model.stored ?? '';
  model.backups.push({ value: raw, threw: model.backupFails });
  if (model.backupFails) {
    model.conflict.notice = 'backupFailed';
    model.backupFailedNotice = true;
    return;
  }
  model.backup = raw;
  modelLoadDemo(model, 'unreadableDataBackedUp');
}

/** Design §7.10 confirmed "Replace saved data with this tab's version" (40.5, OD-26). */
function modelReplace(model: Model): ReplaceOutcome {
  if (model.conflict === null) return { ok: false, reason: 'noConflict' };
  const kind = kindOfStored(model, model.stored);
  if (kind === 'unreadable') {
    const raw = model.stored ?? '';
    model.backups.push({ value: raw, threw: model.backupFails });
    if (model.backupFails) {
      model.conflict.notice = 'backupFailed';
      model.backupFailedNotice = true;
      return { ok: false, reason: 'backupFailed' };
    }
    model.backup = raw;
  }
  model.lastKnownRaw = model.stored;
  clearModelTimers(model);
  modelWrite(model, model.appData, 'replace');
  model.pending = null;
  model.conflict = null;
  return { ok: true, raw: model.stored ?? '' };
}

// ---------------------------------------------------------------------------------------------
// Counters (proof that the generated runs exercised what the property claims)
// ---------------------------------------------------------------------------------------------

interface Counters {
  runs: number;
  commandsRun: number;
  byMode: Record<Mode, number>;
  kinds: Record<Mode, Record<Kind, number>>;
  effects: Record<string, number>;
}

function emptyKinds(): Record<Kind, number> {
  return {
    localChange: 0,
    import: 0,
    reset: 0,
    advance: 0,
    flush: 0,
    pagehide: 0,
    visibility: 0,
    pageshow: 0,
    externalValid: 0,
    externalUnreadable: 0,
    externalRemoval: 0,
    backupFailure: 0,
    loadLatest: 0,
    replace: 0,
    loadDemoData: 0,
  };
}

function freshCounters(): Counters {
  return {
    runs: 0,
    commandsRun: 0,
    byMode: { normal: 0, locked: 0 },
    kinds: { normal: emptyKinds(), locked: emptyKinds() },
    effects: {},
  };
}

let counters = freshCounters();

function bump(effect: string): void {
  counters.effects[effect] = (counters.effects[effect] ?? 0) + 1;
}

// ---------------------------------------------------------------------------------------------
// Applying a command to the system under test
// ---------------------------------------------------------------------------------------------

/** Applies a reducer action like the application does: local data changes are scheduled (§7.5). */
function dispatchLocal(model: Model, real: Real, action: AppAction): void {
  const before = real.env.state;
  real.env.state = appReducer(before, action);
  model.appData = real.env.state.data;
  const changed = real.env.state.data !== before.data && real.env.state.dataOrigin === 'local';
  if (changed && real.controller !== null) {
    real.controller.schedule(real.env.state.data);
    modelSchedule(model, real.env.state.data);
  }
}

function dispatchEvent(
  target: EventTarget,
  type: string,
  fields: Record<string, unknown> = {}
): void {
  target.dispatchEvent(Object.assign(new Event(type), fields));
}

function writeExternal(
  model: Model,
  real: Real,
  raw: string | null,
  notify: boolean,
  clear: boolean
) {
  // The other tab writes straight to the shared storage: the double records nothing for it.
  if (raw === null) real.storage.inner.removeItem(SNAPSHOT_STORAGE_KEY);
  else real.storage.inner.setItem(SNAPSHOT_STORAGE_KEY, raw);
  model.stored = raw;
  model.externalWrites += 1;
  if (!notify) return;
  dispatchEvent(real.windowTarget, 'storage', {
    key: clear ? null : SNAPSHOT_STORAGE_KEY,
    storageArea: real.storage,
  });
  if (real.controller !== null) modelDetect(model);
}

function requireController(real: Real): PersistenceController {
  if (real.controller === null) throw new Error('A controller command ran in a locked session');
  return real.controller;
}

function apply(spec: Spec, model: Model, real: Real): void {
  switch (spec.kind) {
    case 'localChange':
      dispatchLocal(model, real, {
        type: 'settingsSaved',
        settings: {
          ...real.env.state.data.settings,
          tariffPerKwh: spec.tariffPerKwh,
          isExampleTariff: spec.isExampleTariff,
        },
      });
      return;
    case 'import':
      dispatchLocal(model, real, { type: 'dataReplaced', data: spec.data, origin: 'local' });
      return;
    case 'reset':
      dispatchLocal(model, real, { type: 'dataReplaced', data: DEMO_DATA, origin: 'local' });
      return;
    case 'advance':
      vi.advanceTimersByTime(spec.ms);
      if (real.controller !== null) modelAdvance(model, spec.ms);
      else model.now += spec.ms;
      return;
    case 'flush':
      requireController(real).flush();
      modelFlush(model);
      return;
    case 'pagehide':
      dispatchEvent(real.windowTarget, 'pagehide');
      if (real.controller !== null) modelFlush(model);
      return;
    case 'visibility':
      real.documentTarget.visibilityState = spec.state;
      dispatchEvent(real.documentTarget, 'visibilitychange');
      if (real.controller === null) return;
      if (spec.state === 'hidden') modelFlush(model);
      else modelDetect(model);
      return;
    case 'pageshow':
      dispatchEvent(real.windowTarget, 'pageshow', { persisted: spec.persisted });
      if (real.controller !== null && spec.persisted) modelDetect(model);
      return;
    case 'externalValid': {
      const raw = rawOfData(spec.data, OTHER_TAB_ISO);
      model.known.set(raw, spec.data);
      writeExternal(model, real, raw, spec.notify, false);
      return;
    }
    case 'externalUnreadable':
      writeExternal(
        model,
        real,
        `{ unreadable value of another tab #${spec.n}`,
        spec.notify,
        false
      );
      return;
    case 'externalRemoval':
      writeExternal(model, real, null, spec.notify, spec.clearEvent);
      return;
    case 'backupFailure':
      real.storage.failOn = spec.on ? BACKUP_FAILURE : null;
      model.backupFails = spec.on;
      return;
    case 'loadLatest':
      requireController(real).loadLatest();
      modelLoadLatest(model);
      return;
    case 'replace': {
      if (!spec.confirmed) return; // Cancel or Escape: the dialog closes and nothing is called.
      const outcome = requireController(real).replaceSavedDataWithThisTab();
      model.replaceOutcome = modelReplace(model);
      expect(outcome).toEqual(model.replaceOutcome);
      return;
    }
    case 'loadDemoData':
      // The Recovery_Screen handler: in-memory Demo_Data, no storage, no controller (21.10).
      real.env.state = startLockedSession({ clock, newId });
      model.appData = real.env.state.data;
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// Invariants checked after every command
// ---------------------------------------------------------------------------------------------

interface StepStart {
  readonly callIndex: number;
  readonly appliedCount: number;
  readonly stored: string | null;
  readonly conflictBefore: boolean;
  readonly pendingBefore: boolean;
  readonly noticeBefore: 'backupFailed' | null;
}

function snapshotWrites(calls: readonly StorageCall[]): StorageCall[] {
  return calls.filter((call) => call.method === 'setItem' && call.key === SNAPSHOT_STORAGE_KEY);
}

function verifyLocked(model: Model, real: Real): void {
  const state = real.env.state;
  // Locked: no storage call of any kind after startup, no listener, no timer, no controller.
  expect(real.storage.calls).toEqual(real.baselineCalls);
  expect(real.windowTarget.added).toEqual([]);
  expect(real.documentTarget.added).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  expect(real.controller).toBeNull();
  // No conflict state exists on the application state either.
  expect(state.persistence).toBe('sessionLocked');
  expect(Object.keys(state).sort()).toEqual(LOCKED_STATE_KEYS);
  // Data changes are in memory only.
  expect(state.data).toEqual(model.appData);
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(model.stored);
  expect(real.storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
}

function verifyNormal(spec: Spec, model: Model, real: Real, start: StepStart): void {
  const controller = requireController(real);
  const calls = real.storage.calls.slice(start.callIndex);
  const writes = snapshotWrites(calls);
  const resolving = spec.kind === 'loadLatest' || (spec.kind === 'replace' && spec.confirmed);

  // Writes are exactly the ones the model predicts, with the exact serialized value.
  expect(writes.map((call) => ({ value: call.value, threw: call.threw }))).toEqual(
    model.writes.map((write) => ({ value: write.value, threw: false }))
  );
  // 21.3 / 40.4 / 40.5: the backup key only ever receives the unreadable value, before a replace.
  expect(
    calls
      .filter((call) => call.method === 'setItem' && call.key === SNAPSHOT_BACKUP_STORAGE_KEY)
      .map((call) => ({ value: call.value ?? '', threw: call.threw }))
  ).toEqual(model.backups);
  // D-26: nothing is ever removed.
  expect(calls.filter((call) => call.method === 'removeItem')).toEqual([]);
  expect(real.storage.callsOf('removeItem')).toEqual([]);

  // Property 47 clauses on every snapshot write.
  for (const write of model.writes) {
    if (write.reason === 'debounced') {
      // setItem only when the stored value equals lastKnownRaw, and never during a conflict.
      expect(write.storedBefore).toBe(write.lastKnownBefore);
      expect(write.conflictBefore).toBe(false);
      bump('debouncedWrite');
    } else if (write.reason === 'replace') {
      expect(spec.kind === 'replace' && spec.confirmed).toBe(true);
      bump('confirmedReplaceWrite');
    } else {
      // 40.4 / DP-14: Demo_Data replaces an absent or unreadable value when the user loads it.
      expect(spec.kind).toBe('loadLatest');
      bump('loadLatestDemoWrite');
    }
  }
  // While conflict is non-null no snapshot write occurs (40.6), except the user's resolution.
  if (start.conflictBefore && !resolving) expect(writes).toEqual([]);
  if (model.conflict !== null && !resolving) expect(writes).toEqual([]);
  // A skipped write always leaves a conflict (40.3, 40.7).
  if (model.skippedWrite) {
    expect(controller.getState().conflict).not.toBeNull();
    bump('skippedWrite');
  }

  // An external valid value is loaded exactly when this tab has no Unsaved_Change (D-19, 40.2).
  for (const detection of model.detections) {
    if (detection.kind === 'valid' && !detection.hadConflict && detection.outcome !== 'unchanged') {
      expect(detection.outcome === 'loaded').toBe(!detection.hadUnsaved);
    }
    if (detection.outcome === 'loaded') {
      expect(writes).toEqual([]);
      bump('externalLoadedWithoutWrite');
    }
    if (detection.outcome === 'conflict') bump('conflictEntered');
  }
  const applied = real.env.applied.slice(start.appliedCount);
  expect(applied).toEqual(model.loads);

  // A backup failure keeps the conflict unresolved and writes neither key (40.4, 40.5, D-26).
  if (model.backupFailedNotice) {
    bump('backupFailedNotice');
    bump(`backupFailedNotice:${spec.kind}`);
    expect(writes).toEqual([]);
    expect(calls.filter((call) => call.method === 'setItem' && !call.threw)).toEqual([]);
    expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(start.stored);
    expect(model.stored).toBe(start.stored);
    expect(controller.getState().conflict?.notice).toBe('backupFailed');
    expect(real.env.state.persistence).toBe('normal');
    expect(applied).toEqual([]);
  }
  if (spec.kind === 'loadLatest' && start.conflictBefore && model.conflict === null) {
    bump('loadLatestResolved');
  }
  if (model.replaceOutcome?.ok === true) bump('confirmedReplaceOk');
  if (model.backups.some((backup) => !backup.threw)) bump('unreadableBackedUp');

  // State of the model against the controller, the storage and the timers.
  const state = controller.getState();
  expect(state.status).toBe('ok');
  expect(real.env.state.persistence).toBe('normal');
  if (model.conflict === null) {
    expect(state.conflict).toBeNull();
  } else {
    const incoming = state.conflict?.incoming;
    expect(incoming?.kind).toBe(model.conflict.kind);
    expect(incoming === undefined || incoming.kind === 'removed' ? null : incoming.raw).toBe(
      model.conflict.raw
    );
    expect(state.conflict?.notice).toBe(model.conflict.notice);
  }
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(model.stored);
  expect(real.storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(model.backup);
  expect(real.env.state.data).toEqual(model.appData);
  expect(vi.getTimerCount()).toBe(
    (model.quietAt === null ? 0 : 1) + (model.maxAt === null ? 0 : 1)
  );
  const isLocalChange =
    spec.kind === 'localChange' || spec.kind === 'import' || spec.kind === 'reset';
  if (isLocalChange && start.conflictBefore) bump('localChangeDuringConflict');
  if (isLocalChange && start.noticeBefore === 'backupFailed' && model.conflict !== null) {
    bump('localChangeAfterBackupFailed');
  }
}

class Step implements fc.Command<Model, Real> {
  constructor(private readonly spec: Spec) {}

  check(model: Readonly<Model>): boolean {
    const allowed = model.mode === 'normal' ? NORMAL_KINDS : LOCKED_KINDS;
    return allowed.includes(this.spec.kind);
  }

  run(model: Model, real: Real): void {
    model.writes = [];
    model.backups = [];
    model.loads = [];
    model.detections = [];
    model.skippedWrite = false;
    model.backupFailedNotice = false;
    model.replaceOutcome = null;
    const start: StepStart = {
      callIndex: real.storage.calls.length,
      appliedCount: real.env.applied.length,
      stored: real.storage.peek(SNAPSHOT_STORAGE_KEY),
      conflictBefore: model.conflict !== null,
      pendingBefore: model.pending !== null,
      noticeBefore: model.conflict?.notice ?? null,
    };
    apply(this.spec, model, real);
    counters.commandsRun += 1;
    counters.kinds[model.mode][this.spec.kind] += 1;
    if (model.mode === 'locked') verifyLocked(model, real);
    else verifyNormal(this.spec, model, real, start);
  }

  toString(): string {
    return describeSpec(this.spec);
  }
}

const arbCommands = fc.commands([arbSpec.map((spec): fc.Command<Model, Real> => new Step(spec))], {
  maxCommands: MAX_COMMANDS,
  size: 'max',
});

// ---------------------------------------------------------------------------------------------
// Setup per run
// ---------------------------------------------------------------------------------------------

type InitialStorage =
  { kind: 'empty' } | { kind: 'valid'; data: PersistedData } | { kind: 'unreadable'; n: number };

const arbInitialStorage: fc.Arbitrary<InitialStorage> = fc.oneof(
  fc.constant<InitialStorage>({ kind: 'empty' }),
  arbData.map((data): InitialStorage => ({ kind: 'valid', data })),
  fc.nat({ max: 5 }).map((n): InitialStorage => ({ kind: 'unreadable', n }))
);

interface Scenario {
  readonly mode: Mode;
  readonly initial: InitialStorage;
  readonly backupFails: boolean;
  readonly commands: Iterable<fc.Command<Model, Real>>;
}

const arbScenario: fc.Arbitrary<Scenario> = fc.record({
  mode: fc.constantFrom<Mode>('normal', 'locked'),
  initial: arbInitialStorage,
  backupFails: fc.boolean(),
  commands: arbCommands,
});

function createEnv(initial: PersistedData): { env: Env; host: PersistenceHost } {
  const env: Env = { state: createStartupState(initial), applied: [] };
  const host: PersistenceHost = {
    // Dirty forms are not a Property 47 command, so `pending` is the only Unsaved_Change.
    hasUnsavedChanges: () => false,
    getData: () => env.state.data,
    applyExternalData(data, notice) {
      env.applied.push({ data, notice });
      env.state = appReducer(env.state, { type: 'dataReplaced', data, origin: 'external' });
    },
  };
  return { env, host };
}

function baseModel(
  mode: Mode,
  stored: string | null,
  appData: PersistedData,
  backupFails: boolean
): Model {
  return {
    mode,
    stored,
    backup: null,
    lastKnownRaw: stored,
    pending: null,
    conflict: null,
    appData,
    now: 0,
    quietAt: null,
    maxAt: null,
    backupFails,
    known: new Map(),
    externalWrites: 0,
    startStored: stored,
    writes: [],
    backups: [],
    loads: [],
    detections: [],
    skippedWrite: false,
    backupFailedNotice: false,
    replaceOutcome: null,
  };
}

/** A tab opened on `initial`; the controller starts from what that tab read (design §7.4). */
function setupNormal(scenario: Scenario): { model: Model; real: Real } {
  const { initial } = scenario;
  let stored: string | null = null;
  if (initial.kind === 'valid') stored = rawOfData(initial.data, OTHER_TAB_ISO);
  if (initial.kind === 'unreadable') stored = `{ unreadable value at startup #${initial.n}`;
  const storage = createThrowingStorage(
    scenario.backupFails ? BACKUP_FAILURE : null,
    stored === null ? {} : { [SNAPSHOT_STORAGE_KEY]: stored }
  );
  const startData = initial.kind === 'valid' ? initial.data : DEMO_DATA;
  const { env, host } = createEnv(startData);
  const model = baseModel('normal', stored, startData, scenario.backupFails);
  if (stored !== null && initial.kind === 'valid') model.known.set(stored, initial.data);
  const documentTarget = new DocumentTarget();
  const windowTarget = new WindowTarget(documentTarget);
  // `persistenceController.` goes through the module namespace so the spy counts the call.
  const controller = persistenceController.createPersistenceController({
    repository: createSnapshotRepository(storage),
    storage,
    clock,
    timers: systemTimers,
    initialStatus: 'ok',
    initialRaw: stored,
    host,
  });
  // The fake implements only the members attachWindowListeners uses (as in the controller tests).
  controller.attachWindowListeners(windowTarget as unknown as Window);
  return {
    model,
    real: {
      mode: 'normal',
      storage,
      env,
      controller,
      windowTarget,
      documentTarget,
      baselineCalls: [...storage.calls],
    },
  };
}

/** The startup-to-lock sequence of §7.11: unreadable value, failing backup, `startLockedSession`. */
function setupLocked(scenario: Scenario): { model: Model; real: Real } {
  const storage = createThrowingStorage(BACKUP_FAILURE, {
    [SNAPSHOT_STORAGE_KEY]: UNREADABLE_AT_LOCK,
  });
  const { env, host } = createEnv(DEMO_DATA);
  const boot = bootstrap({ storage, clock, newId, host });
  expect(boot).toEqual({ kind: 'recovery', reason: 'backupFailed' });
  env.state = startLockedSession({ clock, newId });
  const baselineCalls = [...storage.calls];
  expect(baselineCalls.map((call) => call.method)).toEqual(['getItem', 'setItem']);
  const session: SessionPersistence = { mode: 'locked' };
  const controller = getSessionController(session);
  const documentTarget = new DocumentTarget();
  const windowTarget = new WindowTarget(documentTarget);
  // The host wires listeners only through the session's controller; a locked one has none.
  controller?.attachWindowListeners(windowTarget as unknown as Window);
  const model = baseModel('locked', UNREADABLE_AT_LOCK, DEMO_DATA, scenario.backupFails);
  model.backupFails = true;
  return {
    model,
    real: {
      mode: 'locked',
      storage,
      env,
      controller,
      windowTarget,
      documentTarget,
      baselineCalls,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

function spyOnConstruction() {
  return vi.spyOn(persistenceController, 'createPersistenceController');
}

let constructSpy: ReturnType<typeof spyOnConstruction>;

beforeEach(() => {
  vi.useFakeTimers();
  constructSpy = spyOnConstruction();
});

afterEach(() => {
  constructSpy.mockRestore();
  vi.clearAllTimers();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------
// Deterministic scenarios: the rare effects that a random run does not always reach
// ---------------------------------------------------------------------------------------------

const SCENARIO_UNREADABLE_RAW = '{ unreadable value of another tab #0';
const SCENARIO_ADVANCE_MS = DEBOUNCE_MAX_WAIT_MS + 1;

function dataWithTariff(tariffPerKwh: number): PersistedData {
  return { ...DEMO_DATA, settings: { ...DEMO_DATA.settings, tariffPerKwh } };
}

const SCENARIO_START = dataWithTariff(DEMO_DATA.settings.tariffPerKwh + 1);
const SCENARIO_EXTERNAL = dataWithTariff(DEMO_DATA.settings.tariffPerKwh + 2);
const SCENARIO_LOCAL_TARIFF = DEMO_DATA.settings.tariffPerKwh + 3;

function localChangeSpec(tariffPerKwh: number): Spec {
  return { kind: 'localChange', tariffPerKwh, isExampleTariff: false };
}

/** Normal session, valid snapshot, a conflict with an unreadable stored value, then a failing backup. */
const UNREADABLE_CONFLICT_STEPS: Spec[] = [
  localChangeSpec(SCENARIO_LOCAL_TARIFF),
  { kind: 'externalValid', data: SCENARIO_EXTERNAL, notify: true },
  { kind: 'externalUnreadable', n: 0, notify: true },
  { kind: 'backupFailure', on: true },
];

function runSteps(model: Model, real: Real, specs: readonly Spec[]): void {
  fc.modelRun(
    () => ({ model, real }),
    specs.map((spec): fc.Command<Model, Real> => new Step(spec))
  );
}

function startDeterministicSession(): { model: Model; real: Real } {
  vi.clearAllTimers();
  constructSpy.mockClear();
  return setupNormal({
    mode: 'normal',
    initial: { kind: 'valid', data: SCENARIO_START },
    backupFails: false,
    commands: [],
  });
}

/**
 * Runs `body` with its own counters (bumped only by the real Step execution) and returns them.
 * The property's counters are restored afterwards.
 */
function withScenarioCounters(body: () => void): Counters {
  const saved = counters;
  const own = freshCounters();
  counters = own;
  try {
    body();
  } finally {
    counters = saved;
  }
  return own;
}

/** Confirmed replace over an unreadable value whose backup write fails (40.5, D-26). */
function runBackupFailedReplace(): void {
  const { model, real } = startDeterministicSession();
  runSteps(model, real, UNREADABLE_CONFLICT_STEPS);
  const controller = requireController(real);
  expect(controller.getState().conflict?.incoming.kind).toBe('unreadable');
  expect(controller.getState().conflict?.notice).toBeNull();
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(SCENARIO_UNREADABLE_RAW);

  const callIndex = real.storage.calls.length;
  runSteps(model, real, [{ kind: 'replace', confirmed: true }]);
  const during = real.storage.calls.slice(callIndex);
  expect(model.replaceOutcome).toEqual({ ok: false, reason: 'backupFailed' });
  expect(controller.getState().conflict?.notice).toBe('backupFailed');
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(SCENARIO_UNREADABLE_RAW);
  expect(
    during.filter((call) => call.method === 'setItem' && call.key === SNAPSHOT_STORAGE_KEY)
  ).toEqual([]);
  expect(
    during.filter(
      (call) => call.method === 'setItem' && call.key === SNAPSHOT_BACKUP_STORAGE_KEY && !call.threw
    )
  ).toEqual([]);
  expect(during.filter((call) => call.method === 'removeItem')).toEqual([]);
  expect(controller.getState().conflict).not.toBeNull();

  // Persistence stays suspended: nothing is written afterwards.
  const afterIndex = real.storage.calls.length;
  runSteps(model, real, [
    localChangeSpec(SCENARIO_LOCAL_TARIFF + 1),
    { kind: 'advance', ms: SCENARIO_ADVANCE_MS },
    { kind: 'flush' },
    { kind: 'pagehide' },
  ]);
  expect(real.storage.calls.slice(afterIndex).filter((call) => call.method === 'setItem')).toEqual(
    []
  );
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(SCENARIO_UNREADABLE_RAW);
  expect(controller.getState().conflict).not.toBeNull();
}

/** "Load latest data" over an unreadable value whose backup write fails (40.4, D-26). */
function runBackupFailedLoadLatest(): void {
  const { model, real } = startDeterministicSession();
  runSteps(model, real, [...UNREADABLE_CONFLICT_STEPS, { kind: 'loadLatest' }]);
  const conflict = requireController(real).getState().conflict;
  expect(conflict?.notice).toBe('backupFailed');
  expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(SCENARIO_UNREADABLE_RAW);
}

/** Every other tracked effect, in one fixed order. */
function runOtherEffects(): void {
  const { model, real } = startDeterministicSession();
  runSteps(model, real, [
    // debouncedWrite
    localChangeSpec(SCENARIO_LOCAL_TARIFF),
    { kind: 'advance', ms: SCENARIO_ADVANCE_MS },
    // externalLoadedWithoutWrite
    { kind: 'externalValid', data: SCENARIO_EXTERNAL, notify: true },
    // skippedWrite, then conflictEntered
    localChangeSpec(SCENARIO_LOCAL_TARIFF + 1),
    { kind: 'externalValid', data: SCENARIO_START, notify: false },
    { kind: 'flush' },
    // unreadableBackedUp, confirmedReplaceOk
    { kind: 'externalUnreadable', n: 0, notify: true },
    { kind: 'replace', confirmed: true },
    // conflictEntered, localChangeDuringConflict, localChangeAfterBackupFailed
    localChangeSpec(SCENARIO_LOCAL_TARIFF + 2),
    { kind: 'externalUnreadable', n: 1, notify: true },
    { kind: 'backupFailure', on: true },
    { kind: 'replace', confirmed: true },
    localChangeSpec(SCENARIO_LOCAL_TARIFF + 3),
    // loadLatestResolved
    { kind: 'backupFailure', on: false },
    { kind: 'loadLatest' },
  ]);
}

const REQUIRED_EFFECTS = [
  'debouncedWrite',
  'skippedWrite',
  'conflictEntered',
  'externalLoadedWithoutWrite',
  'backupFailedNotice',
  'confirmedReplaceOk',
  'loadLatestResolved',
  'unreadableBackedUp',
  'backupFailedNotice:loadLatest',
  'backupFailedNotice:replace',
  'localChangeDuringConflict',
  'localChangeAfterBackupFailed',
] as const;

describe('Property 47: deterministic scenarios for rare effects', () => {
  it('a confirmed replace over an unreadable value with a failing backup keeps everything intact', () => {
    const own = withScenarioCounters(runBackupFailedReplace);
    expect(own.effects['backupFailedNotice:replace'] ?? 0).toBeGreaterThan(0);
  });

  it('load latest over an unreadable value with a failing backup keeps the conflict', () => {
    const own = withScenarioCounters(runBackupFailedLoadLatest);
    expect(own.effects['backupFailedNotice:loadLatest'] ?? 0).toBeGreaterThan(0);
  });

  it('the remaining tracked effects are all reached by a fixed command order', () => {
    const own = withScenarioCounters(runOtherEffects);
    for (const effect of REQUIRED_EFFECTS.filter(
      (name) => name !== 'backupFailedNotice:loadLatest'
    )) {
      expect(own.effects[effect] ?? 0, effect).toBeGreaterThan(0);
    }
  });
});

describe('Property 47: both session modes', () => {
  it("never silently overwrites another tab's data and never writes in a locked session", () => {
    counters = freshCounters();
    // Feature: plugwise, Property 47: Another tab's data is never overwritten silently, and a locked session writes nothing
    // **Validates: Requirements 40.2, 40.3, 40.4, 40.5, 40.6, 40.7, 40.11, 21.6, 21.10, 21.11, 20.1, 20.7**
    fc.assert(
      fc.property(arbScenario, (scenario) => {
        vi.clearAllTimers();
        constructSpy.mockClear();
        counters.runs += 1;
        counters.byMode[scenario.mode] += 1;
        const { model, real } =
          scenario.mode === 'normal' ? setupNormal(scenario) : setupLocked(scenario);
        fc.modelRun(() => ({ model, real }), scenario.commands);

        if (scenario.mode === 'locked') {
          // No controller was ever constructed, and the stored value is only what other tabs left.
          expect(constructSpy).not.toHaveBeenCalled();
          expect(real.storage.calls).toEqual(real.baselineCalls);
          expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(model.stored);
          if (model.externalWrites === 0) {
            expect(real.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE_AT_LOCK);
          }
          expect(real.storage.callsOf('removeItem')).toEqual([]);
          expect(model.startStored).toBe(UNREADABLE_AT_LOCK);
        } else {
          expect(constructSpy).toHaveBeenCalledTimes(1);
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );

    const { runs, byMode, kinds, effects } = counters;
    expect(runs).toBeGreaterThanOrEqual(PROPERTY_NUM_RUNS);
    expect(byMode.normal).toBeGreaterThan(0);
    expect(byMode.locked).toBeGreaterThan(0);
    for (const kind of NORMAL_KINDS)
      expect(kinds.normal[kind], `normal ${kind}`).toBeGreaterThan(0);
    for (const kind of LOCKED_KINDS)
      expect(kinds.locked[kind], `locked ${kind}`).toBeGreaterThan(0);
    expect(kinds.locked.loadDemoData).toBeGreaterThan(0);
    // Rare effects must be reached by the random runs and the fixed scenarios together: a random
    // run does not always produce, for example, a backup failure during a confirmed replace.
    const scenarioEffects = [
      withScenarioCounters(runBackupFailedReplace),
      withScenarioCounters(runBackupFailedLoadLatest),
      withScenarioCounters(runOtherEffects),
    ].map((own) => own.effects);
    for (const effect of REQUIRED_EFFECTS) {
      const total =
        (effects[effect] ?? 0) + scenarioEffects.reduce((sum, own) => sum + (own[effect] ?? 0), 0);
      expect(total, effect).toBeGreaterThan(0);
    }
    // Reported for the task record (visible with `--reporter=verbose`).
    console.info(`Property 47 counters: ${JSON.stringify(counters)}`);
  });
});

describe('Session_Lock: no controller is reachable (design §7.1, §7.11; 21.11, 40.11)', () => {
  it('getSessionController returns null for a locked or missing session and the controller otherwise', () => {
    const storage = new MemoryStorage();
    const { host } = createEnv(DEMO_DATA);
    const controller = persistenceController.createPersistenceController({
      repository: createSnapshotRepository(storage),
      storage,
      clock,
      timers: systemTimers,
      initialStatus: 'ok',
      initialRaw: null,
      host,
    });
    expect(getSessionController({ mode: 'locked' })).toBeNull();
    expect(getSessionController(null)).toBeNull();
    expect(getSessionController({ mode: 'normal', controller })).toBe(controller);
  });
});
