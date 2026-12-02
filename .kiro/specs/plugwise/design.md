# Design Document — PlugWise MVP

## How to Read This Document

- **Source of truth:** `.kiro/specs/plugwise/requirements.md` (Requirements 1–40, Approved Decisions D-1…D-26, Open Questions A-1…A-62 with the statuses Resolved / Assumption / Deferred / Open, Foundation Risks FR-1…FR-14). Criteria are cited as `N.M` (for example `16.12`). This document does not restate requirements; it specifies how they are met.
- **Design proposals:** where a technical decision is needed but not specified, it is labelled **DP-n** with rationale and trade-offs. Every DP is listed in §16.3. The proposals that changed user-visible rules (formerly marked ★ "needs confirmation") were approved in Phase 1.3 and are now finalized: DP-5 → D-15, DP-6 → D-16, DP-11 → D-17, DP-13 → D-18, DP-16 → D-19, DP-31 → D-20. D-21 settles numeric tolerances. Phase 1.4 added: C-9 (labels for values that round to zero) is resolved by D-23, C-12 (failed startup backup versus the conflict banner) is resolved by D-22, and the project license is MIT (D-24; the LICENSE file is a prerequisite before public submission, §16.5 P-LICENSE). The Task 0 specification gate refined D-22 (a failed startup backup shows the dedicated Recovery_Screen under a Session_Lock; the Cross_Tab_Conflict of Requirement 40 is a separate state, §7.11; this replaces the earlier proposal of a disabled "Replace" control) and approved D-25 (currency strings without any whitespace, "Rp207.900", §4.6). D-26, approved after the Task 0 gate, confirms the four judgment calls (A-33 a–d) of that refinement: a Session_Lock has no controller and no listeners; a backup failure during an unresolved Cross_Tab_Conflict keeps the conflict unresolved; "Load Demo Data" is the explicit confirmation; import and reset stay available in memory in a Session_Lock with the loss of changes communicated (§7.11). The DP numbers are kept as historical labels in headings; the approved decision is authoritative where wording differs. No ★ items remain.
- **Conflicts:** places where requirements conflict with each other, with steering files, or with the requested design targets are labelled **C-n** and collected in §16.2 with a recommended resolution or the decision that resolved them. requirements.md is not edited by this design.
- **Naming:** camelCase fields and functions, PascalCase components and types, kebab-case files (D-13).
- Section numbers 1–16 follow the requested outline; top-level headings use the spec template names (Overview, Architecture, Data Models, Components and Interfaces, Error Handling, Testing Strategy).

---

## Overview

### 1.1 Purpose

PlugWise is a frontend-only React application that estimates appliance electricity use and cost from user inputs, and compares a Baseline against unsaved (Working_Scenario) and saved Scenarios without ever modifying the Baseline (D-1). This design turns Requirements 1–40 into module boundaries, types, algorithms, state transitions, persistence rules, UI structure, and a test plan that an implementer can follow without further product decisions, except the DPs listed in §16.

### 1.2 Scope

In scope: everything in Requirements 1–40, the five hash routes (D-8), LocalStorage persistence with recovery (Req 20, 21), JSON export/import (Req 22–25), demo reset (Req 26), accessibility including the manual audit (Req 33, D-20), responsive layout (Req 34), the test suites of Req 37, and cross-tab change detection with protection against silently overwriting another tab's data (Requirement 40, D-19).

### 1.3 Architectural Principles

1. **Pure domain core.** All calculations, validation, formatting, ordering, and data-set validation are pure TypeScript functions in `src/domain/` with no React, DOM, storage, clock, or random dependencies (Req 30). Clocks and ID generators are injected.
2. **Derived, never stored, results.** Only inputs (Appliances, Electricity_Settings, Scenarios, `isDemoData`) are state. Every energy, cost, difference, percentage, ranking, and chart value is computed from state during render through memoized selectors. This makes 2.3, 3.5, 4.5, 7.4, 13.10, 14.9, 19.5, and 24.6 hold by construction.
3. **One atomic state transition per user action.** A single root reducer owns all persisted data and the Working_Scenario, so cascades (3.3, 24.2, 26.2, 26.10) are one state update and one snapshot (DP-1).
4. **Unrounded arithmetic, rounding only at display.** IEEE-754 doubles with bounded inputs (Req 39), Calculation_Limits returning Out_Of_Range_Result, and `Intl.NumberFormat` rounding in the Formatter only (11.1, 39.4). Correctness is verified against exact BigInt reference arithmetic in tests (37.10, 39.5). See §4.8.
5. **Validate at every trust boundary.** Form drafts, Simulator inputs, LocalStorage reads, cross-tab incoming values, and imported files all pass through the same domain validators before reaching state (21.1, 23.1).
6. **Never silently lose data.** Unreadable storage is backed up before any overwrite (21.3); import and reset require confirmation and offer export-first (24.1, 26.1); cross-tab conflicts require an explicit, confirmed user choice (Requirement 40, D-19); when the automatic backup of unreadable data fails at startup, the unreadable value is left in place, no data is loaded, the Recovery_Screen is shown, and the Session_Lock blocks all storage writes until reload (21.6, 21.11, D-22).
7. **Small and boring.** React Context + `useReducer`, a ~50-line hash router hook, no state or router library, no backend (architecture steering "Must Not").

### 1.4 Major Decisions and Rationale

| #   | Decision                                                                                                                                 | Rationale                                                                                                                                               | Source           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1   | Single root reducer, state exposed through slice contexts (`ApplianceContext`, `SettingsContext`, `ScenarioContext`, `SimulatorContext`) | Atomic cascades (3.3, 24.2, 26.2) with no multi-dispatch ordering bugs; slice contexts keep the steering's context split and limit re-renders           | DP-1             |
| 2   | Custom hash router hook, real `<a href="#/…">` links                                                                                     | 5 static routes need no library; anchors give keyboard, middle-click, and history behavior natively (27.5, 27.6)                                        | DP-2             |
| 3   | IEEE-754 doubles, no decimal library                                                                                                     | Inputs bounded by D-14; worst-case relative error ≈ 2.2 × 10⁻¹⁴ is far below display resolution (39.5 rationale); exactness proven in tests with BigInt | §4.8             |
| 4   | Out_Of_Range_Result as a value in a `number \| OutOfRangeResult` union                                                                   | Keeps the common path a plain number while forcing every consumer to handle the limit case (39.2, 39.7)                                                 | §3.6             |
| 5   | Formatter in the domain layer, using only `Intl` (an ECMAScript built-in)                                                                | Formatting rules are business rules (Req 11) and must reach 100% coverage in the Node project (37.1)                                                    | DP-3             |
| 6   | Validation with two entry points: draft (text) validators and value validators                                                           | Satisfies both 6.11 (text such as "12abc" is rejected) and 23.10 (a JSON string `"500"` is an invalid type)                                             | §10.1            |
| 7   | LocalStorage snapshot of complete state, debounced 250 ms, max wait 1000 ms, flushed on `pagehide`                                       | 20.1 and 20.7 (≤ 1 s), atomic snapshots (architecture steering)                                                                                         | DP-15            |
| 8   | Optimistic concurrency by comparing the stored raw string with the last raw string this tab read or wrote                                | Detects foreign writes without adding a field to Application_Snapshot or Export_File (40.1, 40.7)                                                       | D-19 (was DP-16) |
| 9   | Design to WCAG 2.2 AA; axe configured with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`; manual audit before release           | 33.1, 33.9, 33.13, 33.14                                                                                                                                | D-20 (was DP-31) |
| 10  | Numeric tolerances relative to operand magnitude, derived from the IEEE-754 error bound γ₂₀₄                                             | 39.5, 39.6, Req 9 preamble                                                                                                                              | D-21             |

### 1.5 Explicitly Out of Scope

Backend services, user accounts or authentication, cloud sync, payments, analytics or telemetry (D-12), AI recommendations, smart meters, IoT, real-time monitoring, utility billing integration, measurement of actual consumption, guarantees of savings, native mobile apps, multi-user support, per-Scenario tariffs (7.8, A-10), light theme (DP-32), offline/service worker support (A-41), localization of UI text (DP-23), undo history (A-46), and persistence of the Working_Scenario across reloads (A-19).

---

## Architecture

### 2.1 Layers and Responsibilities

| Layer          | Location                             | Responsibilities                                                                                                                                                                                         | May import                                                                    |
| -------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Presentation   | `src/pages/`, `src/components/`      | Render pages, forms, tables, charts, dialogs, banners; hold local UI state (draft text, open/closed, selected comparison Scenarios); call application hooks                                              | `src/app`, `src/domain` (types, Formatter, constants), `src/lib`, `src/hooks` |
| Application    | `src/app/`                           | Root reducer and actions, contexts, service hooks (`useApplianceService`, …), selectors, router, persistence wiring, unsaved-changes registry                                                            | `src/domain`, `src/services`, `src/repositories`, `src/lib`                   |
| Domain         | `src/domain/`                        | Models, constants and limits, calculators, comparison, overrides, summaries, ordering, Formatter, validators, data-set validation (snapshot/import structure), factories with injected `newId` and `now` | Nothing outside `src/domain/` (30.1)                                          |
| Infrastructure | `src/repositories/`, `src/services/` | `SnapshotRepository` over a `StorageLike` interface, `PersistenceController` (debounce, flush, cross-tab), file reading for import, Blob download for export, startup loader                             | `src/domain`, `src/lib`                                                       |
| Utilities      | `src/lib/`                           | `createId()` (crypto UUID), `systemClock`, `cn()` class joiner, `debounce` helpers                                                                                                                       | `src/domain` types only                                                       |

Dependency rules (enforced by ESLint `no-restricted-imports` per directory, §13.9):

- `src/domain/**` imports only from `src/domain/**`. No `react`, `react-dom`, `node:*`, `fs`, `path`, `process`, and no browser globals (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location`, `history`, `indexedDB`, `fetch`, `XMLHttpRequest`, also via `globalThis`/`self`) (30.1, 30.2, 30.6).
- `src/repositories` never imports from `src/app`, `src/components`, or `src/pages`. `src/services` follows the same rule with one exception: an explicit `import type` from `src/app/state/app-state` (the `AppState` type used by `BootResult` and `startLockedSession`). Every other `src/app` import from `src/services` is rejected, whether runtime or type-only, and so is a runtime import of `app-state`. ESLint enforces this (`no-restricted-imports` with a regex pattern plus `allowTypeImports`); `tests/unit/static/services-import-rules.test.ts` guards it. A type-only import gives no runtime object identity, so values that both layers must share (such as `EMPTY_WORKING`, which the reducer compares by reference in `withWorking`) live in `src/lib/empty-working.ts`; `src/app/state/initial-state.ts` re-exports it.
- `src/components` and `src/pages` never import from `src/repositories` or `src/services` (architecture steering: "No direct access to persistence layer"). They reach them through `src/app` hooks.
- No circular imports. The directory rules above make cycles across layers impossible. No cycle-detection plugin is installed, so cycles inside one layer are caught in review.

### 2.2 Architecture Diagram

```mermaid
flowchart TB
  subgraph Presentation["Presentation (src/pages, src/components)"]
    Shell[AppShell + PrimaryNav/CompactNav]
    Pages[Dashboard / Appliances / Simulator / Scenarios / Settings / NotFound]
    Shared[Modal, ConfirmDialog, FormField, DecimalInput, Banner, LiveAnnouncer, ErrorBoundary]
  end
  subgraph Application["Application (src/app)"]
    Store[AppStateProvider<br/>root useReducer]
    Ctx[Slice contexts + service hooks]
    Sel[Memoized selectors]
    Router[useHashRoute]
    Sync[usePersistenceSync]
  end
  subgraph Domain["Domain (src/domain) — pure"]
    Models[models + limits]
    Calc[calculations: energy, cost, summary, comparison, overrides]
    Fmt[formatting]
    Val[validation: appliance, settings, scenario, override, data-set, decimal-input]
  end
  subgraph Infra["Infrastructure (src/repositories, src/services)"]
    Repo[SnapshotRepository]
    Ctrl[PersistenceController<br/>debounce, flush, storage events]
    IO[import-file reader, export downloader]
    Boot[startup loader]
  end
  LS[(window.localStorage)]
  Pages --> Ctx
  Shell --> Router
  Ctx --> Store
  Ctx --> Sel
  Sel --> Calc
  Pages --> Fmt
  Store --> Val
  Ctx --> Val
  Sync --> Ctrl
  Ctrl --> Repo
  Repo --> LS
  Boot --> Repo
  Boot --> Val
  IO --> Val
  Ctx --> IO
```

### 2.3 Data Flow

1. **Interaction.** A component collects raw text into local draft state (for example `ApplianceDraft` with string fields).
2. **Validation.** On submit, the service hook calls a domain draft validator (`validateApplianceDraft`) which parses text (D-16, §10.2), normalizes text (DP-7), and runs the value validator. Invalid → the component shows field errors (6.12, 6.16); state is untouched.
3. **State update.** Valid → the service builds the domain object with injected `newId`/`now` and dispatches exactly one action. The pure reducer returns the next `AppState`; unchanged slices keep their object identity.
4. **Calculation.** Components read derived values through selectors (`useBaselineSummary`, `useComparison`, `useScenarioComparisons`) implemented as `useMemo` over slice references. Recalculation happens in the same render that shows the new state (3.5 "before the next rendered frame").
5. **Persistence.** `usePersistenceSync` observes the `data` slice. When it changes with origin `local`, it calls `controller.schedule(data)`. The controller writes a complete Application_Snapshot after 250 ms of quiet, or at most 1000 ms after the first unsaved change, and synchronously on `pagehide`/`visibilitychange → hidden` (20.1, 20.7, DP-15).

### 2.4 Sequence: Edit Appliance → Recalculation → Persist

```mermaid
sequenceDiagram
  actor U as User
  participant F as ApplianceFormDialog
  participant S as useApplianceService
  participant V as domain/validation
  participant R as appReducer
  participant Sel as selectors (useMemo)
  participant P as usePersistenceSync
  participant C as PersistenceController
  participant LS as localStorage
  U->>F: Submit edited values
  F->>S: updateAppliance(id, draft)
  S->>V: validateApplianceDraft(draft, {billingPeriodDays})
  alt invalid
    V-->>S: {isValid:false, errors}
    S-->>F: {ok:false, errors}
    F-->>U: Errors next to fields (6.12), values kept (2.5)
  else valid
    V-->>S: {isValid:true, value: Appliance}
    S->>R: dispatch applianceUpdated(appliance)
    R-->>R: replace one record, keep id/order, isDemoData=false (2.2, 26.10)
    S-->>F: {ok:true} → close dialog
    R-->>Sel: new appliances reference
    Sel-->>U: Appliance list, Dashboard, Simulator, Scenarios recompute (2.3)
    R-->>P: data changed (origin local)
    P->>C: schedule(data)
    Note over C: wait 250 ms quiet (max 1000 ms)
    C->>LS: getItem(snapshotKey) === lastKnownRaw ?
    alt unchanged by another tab
      C->>LS: setItem(snapshotKey, JSON snapshot with new lastModified)
      C-->>P: status ok (20.8 clears warning)
    else changed by another tab
      C-->>P: status conflict (no write, 40.3, 40.6, 40.7)
    end
  end
```

---

## Data Models

All types live in `src/domain/models/`. Fields are `readonly`; arrays are `readonly T[]`. Domain objects are plain JSON-compatible objects (no classes, no `Date`, no `Map`) so that snapshot and export round trips are exact (20.4, 25.1).

### 3.1 Limits and Constants (`src/domain/models/limits.ts`)

| Constant                                              | Value                                                | Source                     |
| ----------------------------------------------------- | ---------------------------------------------------- | -------------------------- |
| `MAX_APPLIANCES`                                      | 200                                                  | 1.9, 4.6, 23.16, 39.1      |
| `MAX_SCENARIOS`                                       | 50                                                   | 17.13, 23.16, 39.1         |
| `MAX_NAME_LENGTH`                                     | 100 code points                                      | 6.2, 17.2 (unit: DP-7)     |
| `MAX_DESCRIPTION_LENGTH`                              | 500 code points                                      | 6.10, 17.2                 |
| `MIN_POWER_WATTS` / `MAX_POWER_WATTS`                 | 0.1 / 50,000 (inclusive)                             | 6.4, 6.5, D-15             |
| `MIN_HOURS_PER_DAY` / `MAX_HOURS_PER_DAY`             | 0.01 / 24 (inclusive)                                | 6.6, D-15                  |
| `MAX_FRACTION_DIGITS_POWER`, `…_HOURS`, `…_TARIFF`    | 2                                                    | 6.4, 6.6, 8.1, D-15        |
| `MIN_QUANTITY` / `MAX_QUANTITY`                       | 1 / 100 (integer)                                    | 6.8, 6.9                   |
| `MIN_BILLING_PERIOD_DAYS` / `MAX_BILLING_PERIOD_DAYS` | 1 / 366 (integer)                                    | 8.4                        |
| `MIN_TARIFF_PER_KWH` / `MAX_TARIFF_PER_KWH`           | 0 / 100,000 (inclusive)                              | 8.1, 8.2, D-15             |
| `MIN_APPLIANCE_ENERGY_KWH`                            | 0.000001 (derived: 0.1 × 0.01 × 1 × 1 / 1000)        | 6.15                       |
| `MAX_ENERGY_KWH`                                      | 1,000,000,000                                        | Glossary Calculation_Limit |
| `MAX_COST_IDR`                                        | 1,000,000,000,000                                    | Glossary Calculation_Limit |
| `MAX_APPLIANCE_ENERGY_KWH`                            | 43,920,000 (derived: 50,000 × 24 × 366 × 100 / 1000) | 6.15                       |
| `MAX_IMPORT_FILE_BYTES`                               | 5,242,880 (5 MiB, **DP-19**)                         | 23.3, A-35                 |
| `SCHEMA_VERSION`                                      | `'1.0'`                                              | Glossary                   |
| `SUPPORTED_CURRENCY`                                  | `'IDR'`                                              | D-6                        |

### 3.2 Appliance and Category (`appliance.ts`)

```ts
export const APPLIANCE_CATEGORIES = [
  'Cooling',
  'Computing',
  'Lighting',
  'Kitchen',
  'Entertainment',
  'Other',
] as const;
export type ApplianceCategory = (typeof APPLIANCE_CATEGORIES)[number];

export type ApplianceId = string; // format rule: ID_PATTERN (§3.9)

export interface Appliance {
  readonly id: ApplianceId; // required, unique, immutable (2.2)
  readonly name: string; // required, 1–100 code points, not whitespace-only (6.1, 6.2)
  readonly category: ApplianceCategory; // required, exact case-sensitive match (6.3)
  readonly powerWatts: number; // required, finite, 0.1 ≤ x ≤ 50,000, ≤ 2 decimal places (6.4, 6.5, D-15)
  readonly hoursPerDay: number; // required, finite, 0.01 ≤ x ≤ 24, ≤ 2 decimal places (6.6, D-15)
  readonly daysPerPeriod: number; // required, integer 1..billingPeriodDays (6.7)
  readonly quantity: number; // required, integer 1..100 (6.8, 6.9)
  readonly description?: string; // optional, ≤ 500 code points; absent when empty (DP-7)
}

/** Raw form state: every field is the text the user typed. */
export interface ApplianceDraft {
  name: string;
  category: string;
  powerWatts: string;
  hoursPerDay: string;
  daysPerPeriod: string;
  quantity: string;
  description: string;
}
```

### 3.3 Electricity Settings (`settings.ts`)

```ts
export interface ElectricitySettings {
  readonly tariffPerKwh: number; // finite, 0 ≤ x ≤ 100,000, ≤ 2 decimal places (8.1, 8.2, D-15)
  readonly currency: 'IDR'; // exactly "IDR" (8.3, D-6)
  readonly billingPeriodDays: number; // integer 1..366 (8.4)
  readonly isExampleTariff: boolean; // required boolean (8.11, D-7)
}
export interface SettingsDraft {
  tariffPerKwh: string;
  currency: string;
  billingPeriodDays: string;
}
```

`isExampleTariff` is never edited through the draft. It changes only by the rules of 7.7, 7.12, 7.13, 24.2, and 26.4 (§6.4).

### 3.4 Overrides, Scenario, Working_Scenario (`scenario.ts`)

```ts
/** D-2 / D-11: only these four keys can exist. There is deliberately no powerWatts,
 *  name, category, or description key, so no override can change them (15.14). */
export interface ApplianceOverride {
  readonly hoursPerDay?: number;
  readonly daysPerPeriod?: number;
  readonly quantity?: number;
  readonly isExcluded?: boolean;
}
export const OVERRIDABLE_FIELDS = [
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'isExcluded',
] as const;
export type OverridableField = (typeof OVERRIDABLE_FIELDS)[number];
export type OverridableNumericField = Exclude<OverridableField, 'isExcluded'>;

export type OverrideMap = Readonly<Record<ApplianceId, ApplianceOverride>>;

export interface Scenario {
  readonly id: string; // unique among Scenarios (17.1)
  readonly name: string; // 1–100 code points, not whitespace-only (17.2)
  readonly description: string; // 0–500 code points; "" when none (17.1)
  readonly applianceOverrides: OverrideMap; // keys = Appliance ids; no empty override objects (17.12)
  readonly createdAt: string; // ISO 8601 with zone designator, created as UTC "Z" (17.1, 22.3)
}

export interface InvalidOverrideInput {
  readonly raw: string;
  readonly message: string;
}

/** Ephemeral, never persisted or exported (A-19, 22.5). */
export interface WorkingScenario {
  readonly sourceScenarioId: string | null; // set when opened from / saved as a Scenario (15.15, D-17)
  readonly overrides: OverrideMap;
  /** While non-empty: no simulated value is shown and both save actions are disabled (15.12, 16.10, D-17). */
  readonly invalidInputs: Readonly<
    Record<ApplianceId, Partial<Record<OverridableNumericField, InvalidOverrideInput>>>
  >;
  readonly resetCounter: number; // bumps on reset/open so row inputs re-initialize
}
```

Type-level protection for D-2: `ApplianceOverride` has no `powerWatts`. `applyOverride` (§5.2) copies `powerWatts`, `name`, `category`, `description` from the Baseline unconditionally. The import validator rejects any other key, including `powerWatts` (23.15). The Simulator renders `powerWatts` as text only (15.14). A unit test asserts `OVERRIDABLE_FIELDS` equals exactly the four keys, and a compile-time test (`// @ts-expect-error` on `{ powerWatts: 1 } satisfies ApplianceOverride`) fails the type check if the field is ever added.

### 3.5 Persisted Data, Snapshot, Export File (`data-set.ts`)

```ts
export interface PersistedData {
  readonly appliances: readonly Appliance[]; // list order = user order (DP-8)
  readonly settings: ElectricitySettings;
  readonly scenarios: readonly Scenario[]; // stored in creation order (DP-8)
  readonly isDemoData: boolean; // D-4
}
export interface ApplicationSnapshot extends PersistedData {
  readonly version: '1.0';
  readonly lastModified: string; // ISO 8601 UTC, set at each write (20.2)
}
export interface ExportFile extends PersistedData {
  readonly version: '1.0';
  readonly exportedAt: string; // ISO 8601 UTC (22.3)
}
```

Canonical key order when serializing (used for byte-identical output, 25.3): `version`, `exportedAt` | `lastModified`, `appliances`, `settings`, `scenarios`, `isDemoData`; Appliance: `id`, `name`, `category`, `powerWatts`, `hoursPerDay`, `daysPerPeriod`, `quantity`, `description?`; Settings: `tariffPerKwh`, `currency`, `billingPeriodDays`, `isExampleTariff`; Scenario: `id`, `name`, `description`, `applianceOverrides`, `createdAt`; Override: `hoursPerDay?`, `daysPerPeriod?`, `quantity?`, `isExcluded?`. Override map entries are emitted in the order of the Appliance list, not in object key order, because JavaScript reorders integer-like keys (see §3.9). This makes serialized bytes depend only on the data, never on how a map was built (25.3).

**No revision field (D-19 design choice).** A `revision` counter was considered for cross-tab concurrency. It is rejected because Application_Snapshot is defined with exactly six fields (Glossary, 20.2), import requires a known field set (23.4), and the export round-trip properties (25.1, 25.3) would need special cases. Concurrency uses the raw stored string as the version token instead (§7.10).

### 3.6 Calculation Results (`calculation.ts`)

```ts
export type CalculationLimit = 'maxEnergyKwh' | 'maxCostIdr' | 'percentageNotFinite';

export type ResultField =
  | 'applianceEnergyKwh'
  | 'applianceEstimatedCost'
  | 'categoryEnergyKwh'
  | 'categorySharePercent'
  | 'costSharePercent'
  | 'totalEnergyKwh'
  | 'totalEstimatedCost'
  | keyof ComparisonResult;

/** 39.2: identifies the affected value and the exceeded limit; never a number. */
export interface OutOfRangeResult {
  readonly kind: 'outOfRange';
  readonly field: ResultField;
  readonly limit: CalculationLimit; // for dependents (39.7): the root cause's limit
  readonly applianceId?: ApplianceId; // per-Appliance values
  readonly category?: ApplianceCategory; // per-category values
}
export type GuardedNumber = number | OutOfRangeResult;
export type GuardedPercentage = number | null | OutOfRangeResult; // null = D-10 "not applicable"

export const isOutOfRange = (v: GuardedPercentage): v is OutOfRangeResult =>
  typeof v === 'object' && v !== null;

/** Exactly the fields of 16.12. */
export interface ComparisonResult {
  readonly baselineEnergyKwh: GuardedNumber;
  readonly simulatedEnergyKwh: GuardedNumber;
  readonly energyDifferenceKwh: GuardedNumber; // simulated − baseline (D-9)
  readonly energySavedKwh: GuardedNumber; // −energyDifferenceKwh exactly (16.11)
  readonly energyPercentageDifference: GuardedPercentage; // null when baseline energy = 0 (D-10)
  readonly baselineEstimatedCost: GuardedNumber;
  readonly simulatedEstimatedCost: GuardedNumber;
  readonly costDifference: GuardedNumber;
  readonly costSaved: GuardedNumber;
  readonly costPercentageDifference: GuardedPercentage;
}

/** Invalid-input results (9.6, 9.7, 10.4–10.6). Never thrown. */
export type InvalidInputError =
  | {
      readonly kind: 'invalidAppliances';
      readonly applianceErrors: Readonly<Record<ApplianceId, FieldErrors>>;
    }
  | {
      readonly kind: 'invalidOverrides';
      readonly overrideErrors: Readonly<Record<ApplianceId, FieldErrors>>;
    }
  | { readonly kind: 'invalidTariff'; readonly message: string }
  | { readonly kind: 'invalidEnergy'; readonly message: string }
  | { readonly kind: 'invalidSettings'; readonly errors: FieldErrors };

export type CalcOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: InvalidInputError };
```

Rationale for `number | OutOfRangeResult` rather than `{ kind: 'value', value }`: the reference tests (Req 29) and selectors stay readable (`typeof x === 'number'`), while TypeScript still forces every consumer to narrow before arithmetic or formatting. The Formatter accepts `GuardedPercentage` directly (§4.6).

Baseline summary types:

```ts
export interface ApplianceEstimate {
  readonly applianceId: ApplianceId;
  readonly name: string;
  readonly category: ApplianceCategory;
  readonly energyKwh: GuardedNumber; // provably a number for valid appliances (6.15)
  readonly estimatedCost: GuardedNumber; // may be OOR (37.8)
}
export interface RankedEstimate extends ApplianceEstimate {
  readonly rank: number; // 1-based (13.6)
  readonly costSharePercent: GuardedPercentage; // null when total cost is 0 (DP-24)
}
export interface CategoryEstimate {
  readonly category: ApplianceCategory;
  readonly energyKwh: GuardedNumber;
  readonly sharePercent: GuardedPercentage; // (category / total) × 100 (13.7)
}
export interface BaselineSummary {
  readonly applianceCount: number; // records, not quantity (13.3, A-29)
  readonly totalEnergyKwh: GuardedNumber;
  readonly totalEstimatedCost: GuardedNumber;
  readonly ranking: readonly RankedEstimate[];
  readonly highestConsumer: RankedEstimate | null; // ranking[0] ?? null (13.4, 13.5)
  readonly categories: readonly CategoryEstimate[]; // only non-empty categories (13.7)
}
```

### 3.7 Validation Result (`validation-result.ts`)

```ts
export type FieldErrors = Readonly<Record<string, string>>;
export type ValidationResult<T> =
  | { readonly isValid: true; readonly value: T; readonly errors: Readonly<Record<string, never>> }
  | { readonly isValid: false; readonly errors: FieldErrors };
```

`isValid` is `true` exactly when `errors` is empty (6.14). Validators accept `unknown` and never throw.

### 3.8 Application State (`src/app/state/app-state.ts`)

```ts
export interface AppState {
  readonly data: PersistedData; // persisted
  readonly dataOrigin: 'startup' | 'local' | 'external'; // persistence ignores 'startup'/'external' (§7.10)
  readonly dataGeneration: number; // bumps on import/reset/external load → forms reset
  readonly working: WorkingScenario; // ephemeral
  /** Set once at startup. 'sessionLocked' = the user activated "Load Demo Data" on the Recovery_Screen (21.10):
   *  nothing is written to storage and no cross-tab handling exists until PlugWise is reloaded (21.11, D-22).
   *  Import (24.2) and reset (26.2) still replace `data` in memory, but are never persisted. */
  readonly persistence: 'normal' | 'sessionLocked';
}
```

Persisted vs ephemeral:

| State                                                                    | Where                                                     | Persisted | Exported  |
| ------------------------------------------------------------------------ | --------------------------------------------------------- | --------- | --------- |
| Appliances, Settings, Scenarios, `isDemoData`                            | `AppState.data`                                           | Yes       | Yes       |
| Working_Scenario                                                         | `AppState.working`                                        | No (A-19) | No (22.5) |
| Form drafts, dialog open state, comparison selection                     | Component state                                           | No        | No        |
| Persistence state (`status`, `conflict`), recovery and cross-tab notices | `PersistenceController` store (absent in a Session_Lock)  | No        | No        |
| Session mode (`'normal'` or `'sessionLocked'`)                           | `AppState.persistence`, set once at startup (§3.8, §7.11) | No        | No        |
| Route                                                                    | `location.hash`                                           | URL only  | No        |

### 3.9 ID Generation (`src/lib/id.ts`, injected into domain factories) — DP-10

- `createId()` returns `crypto.randomUUID()` when available. `crypto.randomUUID` exists only in secure contexts (HTTPS, `localhost`). For non-secure origins (for example `vite preview --host` over a LAN IP), it falls back to an RFC 4122 v4 UUID built from `crypto.getRandomValues`, which is available in insecure contexts.
- Domain factories receive `newId: () => string` and loop until the candidate is not in `takenIds` (for Appliances: all Appliance ids ∪ all override keys in all Scenarios and the Working_Scenario, 1.4; for Scenarios: all Scenario ids). Collisions are astronomically unlikely; the loop makes uniqueness a guarantee rather than a probability and makes tests with a deterministic `newId` possible (30.4, A-39).
- IDs are immutable and never reassigned (2.2). A deleted Appliance's id cannot be regenerated except by a UUID collision, which the loop also excludes against current keys.
- **Accepted ID format** for imported and stored data: `ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/` (**DP-10**). It admits UUIDs and the demo IDs and rejects whitespace, dots, slashes, and non-ASCII characters. The names `__proto__`, `constructor`, and `prototype` match the pattern, so the ID validator rejects them explicitly, in addition to the forbidden-key scan of 23.8 (§7.8). A pure-digit id such as `"12"` still matches; JavaScript orders integer-like object keys numerically, which is why the serializer emits override maps in Appliance list order (§3.5).
- **Demo IDs** (DP-10, A-36): fixed `demo-ac`, `demo-laptop`, `demo-led-lamp`. They make E2E selectors and reference tests stable. Reuse across resets is safe because a reset replaces all Scenarios and clears the Working_Scenario in the same update (26.2), so no reference to an old Appliance can survive.

### 3.10 Demo Data (`src/domain/models/demo-data.ts`) — 26.3

```ts
export const DEMO_DATA: PersistedData = {
  appliances: [
    {
      id: 'demo-ac',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'demo-laptop',
      name: 'Laptop',
      category: 'Computing',
      powerWatts: 65,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'demo-led-lamp',
      name: 'LED lamp',
      category: 'Lighting',
      powerWatts: 10,
      hoursPerDay: 10,
      daysPerPeriod: 30,
      quantity: 1,
    },
  ],
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: true },
  scenarios: [],
  isDemoData: true,
};
```

A unit test asserts every Demo_Data record passes the validators (26.3).

---

## Components and Interfaces

### 4. Electricity Calculation Engine

Location: `src/domain/calculations/`. Every function is pure, total for inputs within its declared TypeScript types (never throws for them; type-valid input that fails domain validation returns a `CalcOutcome` error; see §4.4.1, OD-07), deterministic, and non-mutating (30.4, 30.5).

#### 4.1 Formulas and Units

| Quantity                       | Formula                                                                     | Unit              | Criteria         |
| ------------------------------ | --------------------------------------------------------------------------- | ----------------- | ---------------- |
| Appliance_Energy               | `(powerWatts × hoursPerDay × daysPerPeriod × quantity) / 1000`              | kWh               | 9.1              |
| Total energy                   | `Σ Appliance_Energy` over the list, each entry once                         | kWh               | 9.2, 9.3         |
| Estimated_Cost (per Appliance) | `applianceEnergyKwh × tariffPerKwh`                                         | Rp                | 10.1             |
| Total Estimated_Cost           | `totalEnergyKwh × tariffPerKwh` (not the sum of rounded or unrounded parts) | Rp                | 10.2             |
| Category total                 | `Σ Appliance_Energy` within the category                                    | kWh               | 13.7             |
| Category share                 | `(categoryEnergy / totalEnergy) × 100`                                      | percentage points | 13.7             |
| Cost share (chart)             | `(applianceCost / totalCost) × 100`; `null` when `totalCost = 0`            | percentage points | 14.2, DP-24      |
| Energy_Difference              | `simulatedEnergy − baselineEnergy`                                          | kWh               | D-9              |
| Energy_Saved                   | `−Energy_Difference` (exact negation)                                       | kWh               | D-9, 16.11       |
| Cost_Difference                | `simulatedCost − baselineCost`                                              | Rp                | D-9, Glossary    |
| Cost_Saved                     | `−Cost_Difference` (exact negation)                                         | Rp                | 16.11            |
| Percentage_Change              | `((simulated − baseline) / baseline) × 100`; `null` when `baseline = 0`     | percentage points | D-10, 16.4, 16.9 |

Multiplication order inside `energyOf` is fixed as `((((powerWatts * hoursPerDay) * daysPerPeriod) * quantity) / 1000)` so results are reproducible bit-for-bit (30.4). Zero normalization: differences equal to `0` or `-0` are returned as `+0`, and `saved = diff === 0 ? 0 : -diff`, so `saved === -diff` holds with `===` and no `-0` reaches the UI or tests.

#### 4.2 Function Signatures

```ts
// energy.ts
export function calculateApplianceEnergy(
  appliance: unknown,
  billingPeriodDays: number
): CalcOutcome<GuardedNumber>;
export function calculateTotalEnergy(
  appliances: readonly unknown[],
  billingPeriodDays: number
): CalcOutcome<GuardedNumber>;
/** Internal hot path; caller guarantees validity. Not exported from the barrel. */
export function energyOf(a: Appliance): number;

// cost.ts
export function calculateCost(
  energyKwh: unknown,
  tariffPerKwh: unknown,
  field?: ResultField
): CalcOutcome<GuardedNumber>;
export function calculateTotalCost(
  appliances: readonly unknown[],
  settings: unknown
): CalcOutcome<GuardedNumber>;

// guards.ts
export function guardEnergy(
  value: number,
  field: ResultField,
  ids?: Pick<OutOfRangeResult, 'applianceId' | 'category'>
): GuardedNumber;
export function guardCost(
  value: number,
  field: ResultField,
  ids?: Pick<OutOfRangeResult, 'applianceId' | 'category'>
): GuardedNumber;
export function sumGuarded(
  values: readonly GuardedNumber[],
  field: ResultField,
  guard: typeof guardEnergy
): GuardedNumber;
export function multiplyGuarded(
  energy: GuardedNumber,
  tariff: number,
  field: ResultField
): GuardedNumber;
export function percentageChange(
  simulated: GuardedNumber,
  baseline: GuardedNumber,
  field: ResultField
): GuardedPercentage;

// summary.ts
export function buildBaselineSummary(
  appliances: readonly unknown[],
  settings: unknown
): CalcOutcome<BaselineSummary>;

// comparison.ts (Scenario engine, §5)
export function compareScenario(
  appliances: readonly unknown[],
  overrides: unknown,
  settings: unknown
): CalcOutcome<ComparisonResult>;
export function compareScenarios(
  appliances: readonly unknown[],
  scenarios: readonly Scenario[],
  settings: unknown
): CalcOutcome<{
  readonly baseline: Pick<ComparisonResult, 'baselineEnergyKwh' | 'baselineEstimatedCost'>;
  readonly byScenarioId: Readonly<Record<string, ComparisonResult>>;
}>;
// The calculators return unrounded values only. Labels and directions depend on display rounding
// (D-23), so classifyDifference and changeLabel live in src/domain/formatting/change-labels.ts (§4.6).
```

`compareScenarios` validates the Baseline once and reuses per-Appliance Baseline energies across Scenarios, which keeps the 200 × 50 Practical_Dataset well inside the 50 ms budget of 31.1 (about 10,000 multiplications plus 10,000 override validations).

#### 4.3 Validation Inside Calculators

- `calculateApplianceEnergy` runs `validateAppliance(candidate, { billingPeriodDays })`. Invalid (type-valid input that fails validation, OD-07) → `{ ok: false, error: { kind: 'invalidAppliances', applianceErrors: { [id]: errors } } }` with exactly the Validator's errors (9.6). The key is the candidate's `id` if it is a string, otherwise `'(unknown)'`. When several rejected candidates share a key, the first one wins (§4.4.1, OD-02).
- `calculateTotalEnergy` validates every entry first; if any fails, it returns one error listing every rejected id and no number, never a partial sum (9.7).
- `calculateCost` checks `tariffPerKwh` as a finite number ≥ 0 (10.1, 10.4) and `energyKwh` as a finite number ≥ 0 or an `OutOfRangeResult`. It does not apply the Settings rule of 8.1 and 8.2 (0 to 100,000, at most two decimal places); that rule belongs to `validateSettings` (§4.4.1, OD-04). Invalid → `invalidTariff` or `invalidEnergy` (10.4, 10.5); when both inputs are wrong, only `invalidTariff` is returned (§4.4.1, OD-03). An `OutOfRangeResult` energy is not invalid; it propagates as an OOR cost (39.7).
- `calculateTotalCost` validates only `tariffPerKwh` and `billingPeriodDays` of the settings (`invalidSettings`, keyed by the failing field among the two; OD-05), then the Appliances (`invalidAppliances`, 10.6). `invalidSettings` is reported before `invalidAppliances` (OD-03).
- Calculators assume that the data set has passed dataset integrity validation (§7.8), including unique ids (OD-02).

#### 4.4 Calculation Limits and Propagation (Req 39)

```ts
export function guardEnergy(value: number, field: ResultField, ids = {}): GuardedNumber {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_ENERGY_KWH) {
    return { kind: 'outOfRange', field, limit: 'maxEnergyKwh', ...ids };
  }
  return value === 0 ? 0 : value; // normalizes -0
}
```

- A value equal to the limit is returned as a number (39.2, 37.11).
- `sumGuarded`: if any term is OOR, the sum is OOR with the dependent `field` and the term's `limit` (39.7). Otherwise it sums left to right in list order and guards the result.
- `multiplyGuarded(energy, tariff)`: OOR energy → OOR cost; else `guardCost(energy × tariff)`.
- Differences, saved values, and percentages are OOR when any operand is OOR (39.7).
- Values that do not depend on an OOR value stay numbers. Example (37.8): the upper-bound Appliance at tariff 100,000 has energy 43,920,000 kWh (number) and cost 4,392,000,000,000 Rp → OOR `maxCostIdr`.
- Per-Appliance energy cannot exceed 43,920,000 kWh for a valid Appliance (6.15), so the ranking sort key is always a number. Category totals and the total can exceed `MAX_ENERGY_KWH` (200 × 43,920,000 = 8.784 × 10⁹ kWh) and are guarded.
- Percentages: `percentageChange` returns `null` when `baseline === 0` without dividing (16.4). If the quotient is not finite it returns OOR with `limit: 'percentageNotFinite'` (a design-internal defensive guard, not a Calculation_Limit of the Glossary). Under the D-15 input minimums this cannot occur for valid data: the smallest non-zero Baseline is 10⁻⁶ kWh and the largest simulated total is 8.784 × 10⁹ kWh, so |Percentage_Change| ≤ about 8.784 × 10¹⁷ points (A-62). The guard exists so that no `NaN` or `Infinity` can reach the Formatter if a future change breaks that bound.

#### 4.4.1 Owner Decisions OD-01 to OD-07 after the Task 11.1 Audit and the Task 13.2 Review

The owner audited Task 11.1 (`guards.ts`, `energy.ts`, `cost.ts`) and decided OD-01 to OD-06 below; the Task 13.2 review of the scenario engine added OD-07 to OD-11. `OD-nn` labels are owner decisions recorded in the design, not part of the D-n registry of requirements.md (which this edit does not change). OD-07 is recorded here, OD-08 to OD-10 in §5.4.1, OD-11 in §13.3, OD-12 to OD-18 in §7.8.1, OD-19 in §14, OD-20 in §6.3.1 and OD-21 to OD-28 in §7.10.1. The design text prevails over the older wording of §4.3 where they differ.

- **OD-01 — per-Appliance cost carries `applianceId` (39.2, 39.7, 10.7).** The signatures of `calculateCost` and `multiplyGuarded` stay unchanged. Task 11.2 adds `applianceId` to the `OutOfRangeResult` of a per-Appliance cost. Task 11.3 tests an Appliance cost above `MAX_COST_IDR`: the 37.8 Appliance at tariff 100,000 yields `{ field, limit: 'maxCostIdr', applianceId }`.
- **OD-02 — duplicate ids (9.6, 9.7, 10.6).** Calculators assume the data has passed dataset integrity validation. On duplicate error keys in `invalidAppliances`, the first entry wins. A non-string id uses the key `'(unknown)'`. Task 14.1 rejects duplicate ids in snapshot validation (loader mode, `validateSnapshot`) as well as in import.
- **OD-03 — error precedence (10.4–10.6, 16.4, 39.7).** When several inputs are wrong, only the first error in this order is returned (`InvalidInputError` is unchanged). `calculateCost`: `invalidTariff`, then `invalidEnergy`. `percentageChange`: simulated out-of-range, then baseline out-of-range, then zero baseline. `calculateTotalCost`: `invalidSettings`, then `invalidAppliances`. Task 11.3 pins this order.
- **OD-04 — tariff in the calculator (10.1, 10.4, 8.1, 8.2).** Settings validation and calculation are separate. `validateSettings` keeps the rule tariff 0 to 100,000 with at most two decimal places (8.1, 8.2). `calculateCost` accepts any finite tariff ≥ 0, and `MAX_COST_IDR` stays enforced by `guardCost`. The calculator can therefore accept inputs that normal Settings validation rejects. **New design decision that deviates from the earlier §4.3 reading and from the current code.**
- **OD-05 — Settings in `calculateTotalCost` (10.2, 10.6, 8.1).** The calculator validates only `tariffPerKwh` and `billingPeriodDays`. `currency` and `isExampleTariff` are not preconditions of calculation; full Settings validation stays with `validateSettings` at the data-entry boundary. `invalidSettings` keeps carrying `FieldErrors`, keyed by the failing field(s) among the two.
- **OD-06 — out-of-range propagation (39.7).** The current implementation stays: no partial sums, and values that do not depend on an out-of-range result stay numbers (§4.4).
- **OD-07 — scope of the total and pure guarantee (30.4, 30.5, 9.6, 10.4).** The guarantee that calculators are total (never throw) applies to inputs within the declared TypeScript types. Type-valid input that fails domain validation yields a `CalcOutcome` error and never an exception. Arguments outside the type contract (for example a non-iterable Appliance list or Scenario list, or `null`/`undefined` as an element of the Scenario list) are an accepted limit: the implementation is not hardened for them and may throw a `TypeError`. The header comments of `src/domain/calculations/*.ts` state the same limit.

**Follow-up before Task 11.3 can test OD-04 and OD-05.** The current `src/domain/calculations/cost.ts` differs from them in two functions, and no production code was changed by this edit. (a) `calculateCost` calls `checkTariffPerKwh` (the 8.1/8.2 rule, including the 100,000 cap and two decimals); it must accept any finite tariff ≥ 0. (b) `calculateTotalCost` calls the full `validateSettings`; it must validate only `tariffPerKwh` and `billingPeriodDays`. OD-01 needs a code change in Task 11.2. The precedence of OD-03 already matches `calculateCost`, `calculateTotalCost`, and `percentageChange` in the current code; OD-06 matches as well. The alignment of `cost.ts` was done by Task 11.5 in tasks.md (prerequisite of Task 11.3).

#### 4.5 Tolerances Used by Tests

Tolerances follow D-21 (Req 9 preamble, 10.3, 16.7, 16.9, 39.6). B = Baseline value, S = simulated value.

| Comparison                                                                                   | Tolerance                                                                                                                                        | Source                     |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| Energy and cost values in property tests (per-Appliance, category, totals, simulated totals) | `                                                                                                                                                | actual − expected          | ≤ 1e-13 × | expected | `(kWh or Rp); exact equality when`expected` is 0                 | Req 9 preamble, 10.3, 39.6 |
| Differences and saved values (Energy_Difference, Energy_Saved, Cost_Difference, Cost_Saved)  | `≤ 1e-13 × max(                                                                                                                                  | B                          | ,         | S        | )`; exact equality when B and S are equal by construction (16.6) | 16.7, 39.6                 |
| Percentage_Change (Percentage_Tolerance)                                                     | `≤ 1e-11 × (                                                                                                                                     | S                          | +         | B        | ) /                                                              | B                          | ` percentage points; cost % vs energy % within the sum of both tolerances | 16.9, 39.6 |
| Reference cases (Req 29 only)                                                                | absolute 1e-9 kWh, 1e-6 Rp, 1e-6 percentage points                                                                                               | Req 29 preamble, 39.6      |
| Exact equality                                                                               | 16.6 identity differences, `energySavedKwh === -energyDifferenceKwh`, `costSaved === -costDifference` (16.11), round-trip fields (25.1(c)), 37.8 | 16.6, 16.11, 25.1(c), 37.8 |

**Why these bounds hold (D-21).** With unit roundoff u = 2⁻⁵³, a chain of at most n floating-point roundings has relative error at most γₙ = n·u / (1 − n·u). The longest chain in PlugWise is n ≤ 204 (4 operations per Appliance_Energy, at most 200 summed terms, one tariff multiplication; 39.5 rationale), so γ₂₀₄ ≈ 2.2649 × 10⁻¹⁴ (computed in Node v26.4). The tolerance 1e-13 therefore has a margin of about 4.4× over the worst case. A difference S − B inherits the absolute error of both operands, which is bounded relative to max(|B|, |S|), not relative to the difference; hence the max-scale tolerance. A Percentage_Change subtracts S and B (absolute error ≤ γ × (|S| + |B|)) and then divides by B, so its absolute error in percentage points is bounded by about 100 × 2γ₂₀₄ × (|S| + |B|) / |B| (one γ for the operand errors, one covering the subtraction, division, and ×100 roundings); 100 × 2γ₂₀₄ ≈ 4.5 × 10⁻¹² is below 1e-11, a margin of about 2.2×. The reference cases (S ≤ 207,900) keep the absolute tolerances of Requirement 29, which exceed γ₂₀₄ × S.

A shared helper `tests/support/tolerance.ts` exports `expectValueClose(actual, expected)`, `expectDifferenceClose(actual, expected, baseline, simulated)`, `expectPercentClose(actual, expected, baseline, simulated)`, and `expectReferenceClose(actual, expected, unit)` so no test hand-codes a tolerance.

#### 4.6 Formatter (`src/domain/formatting/format.ts`) — DP-3

```ts
export type FormattedValue =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'notApplicable'; readonly text: string } // NOT_APPLICABLE_TEXT
  | { readonly kind: 'outOfRange'; readonly text: string } // OUT_OF_RANGE_TEXT
  | { readonly kind: 'error' }; // 11.10

export const NOT_APPLICABLE_TEXT = 'N/A — baseline is zero'; // Glossary example
export const OUT_OF_RANGE_TEXT = 'Too large to estimate accurately'; // 11.11, 39.3

export function formatEnergy(v: unknown): FormattedValue; // 11.3
export function formatCost(v: unknown): FormattedValue; // 11.4
export function formatPercentageChange(v: unknown): FormattedValue; // 11.5, 11.12
export function formatShare(v: unknown): FormattedValue; // 13.7, 14.2
export function formatPower(v: unknown): FormattedValue; // 11.6
export function formatLimitMessage(limit: CalculationLimit): string; // 39.3
```

`Intl.NumberFormat` instances are created once at module load with explicit locale `id-ID`, so output does not depend on the browser's default locale (11.2):

| Function                 | Options                                                                                                                                                  | Suffix            | Verified outputs (Node v26.4)                                                                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `formatEnergy`           | `{ minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'negative' }`                                                                        | `' kWh'` (U+0020) | 15.6 → `15,60 kWh`; 138.6 → `138,60 kWh`; −60 → `-60,00 kWh`; −0.004 → `0,00 kWh`; 0.125 → `0,13 kWh`; 1.005 → `1,01 kWh`; 43,920,000 → `43.920.000,00 kWh`                                                                       |
| `formatCost`             | `{ style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0, signDisplay: 'negative' }`, then `stripCurrencySpace` (below) | —                 | 207,900 → `Rp207.900`; −90,000 → `-Rp90.000`; −0 → `Rp0`; 2.5 → `Rp3`; 117,899.99999999999 → `Rp117.900`; 27,900.000000000004 → `Rp27.900`; 65,880,000,000 → `Rp65.880.000.000` (D-25; all verified with `node -e` in Node v26.4) |
| `formatPercentageChange` | `{ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }` on the percentage-point value                                        | `'%'` (no space)  | −43.290043… → `-43,3%`; 25 → `+25,0%`; −0.04 → `0,0%`; −43.25 → `-43,3%`; 0.285 → `+0,3%`; `null` → Not_Applicable_Indicator                                                                                                      |
| `formatShare`            | `{ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'negative' }`                                                                        | `'%'`             | 120/138.6×100 → `86,6%`; 15.6/138.6×100 → `11,3%`; 3/138.6×100 → `2,2%`                                                                                                                                                           |
| `formatPower`            | `{ maximumFractionDigits: 2, signDisplay: 'negative' }`                                                                                                  | `' W'`            | 65 → `65 W`; 7.5 → `7,5 W`; 50,000 → `50.000 W`                                                                                                                                                                                   |

**`stripCurrencySpace` (D-25, 11.4).** `Intl.NumberFormat('id-ID', { style: 'currency', … })` puts a no-break space (U+00A0) between `Rp` and the digits in its raw output (verified in Node v26.4). 11.4 requires the output with every whitespace character removed. The removal happens in exactly one place, a helper `stripCurrencySpace(text) = text.replace(/\s/gu, '')` in `format.ts` (`\s` includes U+00A0), applied only by `formatCost`. No other module, component, or test post-processes currency text. Because the helper removes every whitespace character, the U+00A0 versus U+0020 choice of an ICU version does not affect the output; the formatter unit tests and `formatter-browser.spec.ts` assert that no currency output contains any whitespace character.

**DP-4 — percentage formatting without `style: 'percent'`.** 11.5 describes "id-ID percent style". Percent style multiplies its input by 100, so the engine would have to pass `pct / 100`, which introduces one extra binary rounding before the decimal tie decision. The design formats the percentage-point value in decimal style and appends `%`. For `id-ID` the output strings are identical to percent style (verified for every example above, including the tie cases −43.25 and 0.285), and the extra division disappears. A unit test asserts string equality between both forms for the 11.5/11.9 examples. If the team prefers the literal percent style, only this function changes.

Rules applied by every format function:

1. Input type check first: `typeof v === 'number' && Number.isFinite(v)` → format; `OutOfRangeResult` → `outOfRange` (11.11); `null` → `notApplicable` for percentage functions, `error` for others; anything else (including `NaN`, `±Infinity`, `undefined`, strings) → `error` (11.10).
2. Rounding is `Intl`'s default `halfExpand`, applied to the shortest round-trip decimal of the double, which is what V8 does (verified: 1.005 → `1,01`, 0.285 → `+0,3%`). §15.3 records the cross-engine risk and its test.
3. `signDisplay: 'negative'` (energy, cost, share, power) and `'exceptZero'` (percentage change) produce no sign for values that round to zero, including `-0` (11.9).
4. Difference labels and directions come from the same rounding (`change-labels.ts`, below).
5. The UI never renders `FormattedValue` by hand. `<DisplayValue value={…} format="energy" />` renders `text`, the Not_Applicable_Indicator, the out-of-range text, or for `error` an em dash with visually hidden "Value unavailable" (**DP-27**, A-58). No path can render `NaN`, `Infinity`, `undefined`, or `null` as text (11.10).

Browser support of `signDisplay: 'negative'` (Intl.NumberFormat v3): Chrome/Edge 106+, Firefox 116+, Safari 15.4+, all older than the "latest two versions" of 35.1.

#### 4.6.1 Difference Labels and Directions (`src/domain/formatting/change-labels.ts`) — D-23

12.4, 12.6, 16.8, and 18.4 decide "savings", "increase", and "no visible change" from the value **as displayed** (rounded at its Display_Precision), separately for each value: energy at 2 fraction digits, cost at 0. That makes the decision depend on display rounding, so the functions sit next to the Formatter and not in `calculations/`.

```ts
export type DifferenceKind = 'energy' | 'cost';
export type DifferenceDirection = 'decrease' | 'increase' | 'noVisibleChange' | 'unknown';
export type ChangeLabel = 'estimatedSavings' | 'estimatedIncrease' | 'noVisibleChange' | 'unknown';

/** 16.8, 18.4. `difference` is simulated − baseline (D-9). */
export function classifyDifference(
  difference: GuardedNumber,
  kind: DifferenceKind
): DifferenceDirection;
/** 12.4, 12.6. `saved` is baseline − simulated (= −difference exactly, 16.11). */
export function changeLabel(saved: GuardedNumber, kind: DifferenceKind): ChangeLabel;
```

Implementation rule: **no second rounding implementation**. `format.ts` exports the module-level formatters it already uses, and `change-labels.ts` builds a sign probe from the same options with only the sign mode changed:

```ts
// same fraction digits and locale as formatEnergy / formatCost; signDisplay differs
const energySignProbe = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
const costSignProbe = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
  signDisplay: 'exceptZero',
});

function displayedSign(value: number, kind: DifferenceKind): 'minus' | 'plus' | 'none' {
  const parts = (kind === 'energy' ? energySignProbe : costSignProbe).formatToParts(value);
  // A minusSign or plusSign part exists exactly when the value does not round to zero (halfExpand on String(value)).
  if (parts.some((p) => p.type === 'minusSign')) return 'minus';
  if (parts.some((p) => p.type === 'plusSign')) return 'plus';
  return 'none';
}
```

A unit test keeps the probes in step with the Formatter: the energy and cost options of the probes equal those of `formatEnergy` / `formatCost` except `signDisplay` (the options objects are shared constants, not copies), and Property 32 compares the probe result with the sign of the formatted string.

| Input                                                                                            | Result                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `difference` not a finite number and not an Out_Of_Range_Result (`NaN`, `±Infinity`, non-number) | `unknown` (the Formatter shows the `error` value) |
| `difference` is an Out_Of_Range_Result                                                           | `unknown` (39.3)                                  |
| `classifyDifference`: displayed sign of `difference` is minus                                    | `decrease`                                        |
| `classifyDifference`: displayed sign of `difference` is plus                                     | `increase`                                        |
| `changeLabel`: displayed sign of `saved` is plus                                                 | `estimatedSavings`                                |
| `changeLabel`: displayed sign of `saved` is minus                                                | `estimatedIncrease`                               |
| Either function: displayed sign is none (value rounds to zero, including exact 0 and `-0`)       | `noVisibleChange`                                 |

The examples of 12.6 are test cases: `-0.004` kWh → `noVisibleChange`; `-0.005` kWh → `decrease`, and its saved value `0.005` → `estimatedSavings`; `-0.4` Rp → `noVisibleChange`; `-0.5` Rp → `decrease`, saved `0.5` → `estimatedSavings`; exact `0` → `noVisibleChange`; any Out_Of_Range_Result → `unknown`.

These functions only classify. They never change the unrounded values returned by the Comparison_Calculator, and the exact negation of 16.11 (`energySavedKwh === -energyDifferenceKwh`) is untouched. A non-zero unrounded difference that displays as zero is never presented as a visible saving or increase.

#### 4.7 Reference Verification Table (Req 29 and 3.5)

All values recomputed in Node v26.4 with the formulas of §4.1 using IEEE-754 doubles.

| Case                      | Computation                         | Raw double result                       | Expected                        | Display                                                                | Criterion  |
| ------------------------- | ----------------------------------- | --------------------------------------- | ------------------------------- | ---------------------------------------------------------------------- | ---------- |
| AC energy                 | 500 × 8 × 30 × 1 / 1000             | 120                                     | 120 kWh                         | `120,00 kWh`                                                           | 29.1       |
| Laptop energy             | 65 × 8 × 30 × 1 / 1000              | 15.6                                    | 15.6 kWh                        | `15,60 kWh`                                                            | 29.2       |
| LED lamp energy           | 10 × 10 × 30 × 1 / 1000             | 3                                       | 3 kWh                           | `3,00 kWh`                                                             | 29.3       |
| Baseline total            | 120 + 15.6 + 3                      | 138.6 (`=== 138.6`)                     | 138.6 kWh                       | `138,60 kWh`                                                           | 29.4       |
| Baseline cost             | 138.6 × 1500                        | 207900                                  | 207,900                         | `Rp207.900`                                                            | 29.5       |
| Simulated AC (4 h)        | 500 × 4 × 30 × 1 / 1000             | 60                                      | 60 kWh                          | `60,00 kWh`                                                            | 29.6       |
| Simulated total           | 60 + 15.6 + 3                       | 78.6                                    | 78.6 kWh                        | `78,60 kWh`                                                            | 29.7       |
| Energy_Difference         | 78.6 − 138.6                        | −60                                     | −60 kWh                         | `-60,00 kWh`                                                           | 29.7       |
| Energy_Saved              | −(−60)                              | 60                                      | 60 kWh                          | `60,00 kWh`                                                            | 29.7       |
| Simulated cost            | 78.6 × 1500                         | 117899.99999999999                      | 117,900 ± 1e-6                  | `Rp117.900`                                                            | 29.8       |
| Cost_Difference           | 117899.99999999999 − 207900         | −90000.00000000001                      | −90,000 ± 1e-6                  | `-Rp90.000`                                                            | 29.8       |
| Cost_Saved                | exact negation                      | 90000.00000000001                       | 90,000 ± 1e-6                   | `Rp90.000`                                                             | 29.8       |
| Energy %                  | (−60 / 138.6) × 100                 | −43.290043290043286                     | −43.290043… ± 1e-6              | `-43,3%`                                                               | 29.9       |
| Cost %                    | (−90000.00000000001 / 207900) × 100 | −43.29004329004329                      | −43.290043… ± 1e-6              | `-43,3%`                                                               | 29.9       |
| Empty Baseline            | totals 0, diffs 0                   | 0, 0, 0, 0                              | pct `null`, `null`              | `0,00 kWh`, `Rp0`, N/A, N/A                                            | 29.10      |
| Tariff 0 (29.6 scenario)  | costs 0 × …                         | 0, 0, diff 0                            | energy % −43.29…, cost % `null` | `Rp0`, N/A                                                             | 29.14      |
| Non-mutation              | AC.hoursPerDay after comparison     | 8                                       | 8; recompute 138.6 / 207,900    | —                                                                      | 29.13      |
| Delete AC                 | 15.6 + 3; × 1500                    | 18.6; 27900.000000000004                | 18.6 kWh; 27,900                | `18,60 kWh`; `Rp27.900`                                                | 3.5        |
| Dashboard reference       | categories                          | Cooling 120, Computing 15.6, Lighting 3 | —                               | `120,00 kWh`, `15,60 kWh`, `3,00 kWh`; shares `86,6%`, `11,3%`, `2,2%` | 29.11      |
| Upper bound               | 50,000 × 24 × 366 × 100 / 1000      | 43920000                                | exact                           | `43.920.000,00 kWh`                                                    | 9.1, 37.8  |
| Upper bound cost @1,500   | 43,920,000 × 1500                   | 65880000000                             | exact                           | `Rp65.880.000.000`                                                     | 37.8       |
| Upper bound cost @100,000 | 43,920,000 × 100000                 | 4.392 × 10¹² > 10¹²                     | OOR `maxCostIdr`                | `Too large to estimate accurately`                                     | 37.8, 39.2 |
| Rounding example          | 3 × (2 × 1 × 2 × 1 / 1000)          | 0.004 each, 0.012 total                 | —                               | `0,00 kWh` each, `0,01 kWh` total                                      | 11.1, 39.4 |

The simulated cost, cost difference, and AC-deletion cost rows show why tests compare within tolerance and why display rounding happens only in the Formatter: the raw doubles are off by less than 10⁻¹¹ Rp and format to the exact expected strings.

#### 4.8 Numeric Correctness Strategy (financial values without relying on binary formatting alone)

1. **Bounded inputs.** D-14 / 39.1 limit every multiplicand. D-15 fixes the lower bounds and precision: `powerWatts` 0.1–50,000 W, `hoursPerDay` 0.01–24 h, `tariffPerKwh` 0–100,000 Rp per kWh, each with at most 2 decimal places; `daysPerPeriod`, `quantity`, and `billingPeriodDays` are integers. The smallest valid Appliance_Energy is therefore 0.1 W × 0.01 h × 1 day × 1 / 1000 = 10⁻⁶ kWh (6.15), far above the subnormal range, so no valid input can underflow to 0.
2. **Bounded error.** Each Appliance_Energy uses 4 IEEE-754 operations; a total sums at most 200 terms; a cost adds one multiplication. Every computed energy or cost value is therefore within γ₂₀₄ × S of the exact value, where γ₂₀₄ = 204u / (1 − 204u) ≈ 2.2649 × 10⁻¹⁴ and u = 2⁻⁵³ (39.5 rationale, §4.5). At `MAX_COST_IDR` that is ≤ 0.023 Rp; at `MAX_ENERGY_KWH` ≤ 2.3 × 10⁻⁵ kWh. Both are below display resolution (1 Rp, 0.01 kWh).
3. **Limits instead of silent loss.** Values above `MAX_ENERGY_KWH` / `MAX_COST_IDR` become Out_Of_Range_Result (39.2). `MAX_COST_IDR` (10¹²) is far below `Number.MAX_SAFE_INTEGER` (≈ 9.007 × 10¹⁵).
4. **Rounding once.** No calculator rounds (39.4). The Formatter rounds with `halfExpand` on the shortest decimal representation (11.8).
5. **Independent verification.** Property test P43 (§Correctness Properties) recomputes every displayed energy and cost string with exact scaled-BigInt arithmetic and compares strings (37.10, 39.5).

**Alternative considered: integer or scaled arithmetic, or a decimal library.**

| Option                                                              | Pros                    | Cons                                                                                                                                                                                                                                                                  | Verdict                                                 |
| ------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Scaled integers in `number` (for example centi-watts × centi-hours) | Exact products          | 50,000.00 W × 24.00 h × 366 × 100 in centi-units is 4.39 × 10¹⁴ per Appliance; 200 Appliances reach 8.8 × 10¹⁶ > `MAX_SAFE_INTEGER`, so exactness fails exactly where it matters                                                                                      | Rejected                                                |
| `BigInt` scaled arithmetic in production                            | Exact sums and products | Percentages and shares need division (rationals); charts need `number`; every selector and the Formatter would need BigInt paths (`Intl.NumberFormat.format` accepts decimal strings in v3, but the division problem remains); 2–3× more domain code to cover to 100% | Rejected for production, **adopted as the test oracle** |
| Decimal library (decimal.js, big.js)                                | Exact decimal semantics | Adds 8–32 KB gzip to a 350 KB budget (31.4), non-native API everywhere, still needs a rounding policy, and the measured error of doubles is already ~10⁹ times below display resolution                                                                               | Rejected                                                |

Recommendation: keep IEEE-754 doubles in production and prove display correctness with the BigInt oracle. Revisit only if a future requirement removes the input limits or adds sub-rupiah display precision.

**Tolerance and exclusion-window issues (C-4, C-5), resolved by D-21:**

- **C-4 (resolved by D-21)** — An absolute percentage tolerance cannot hold when the Baseline is tiny and the simulated total is large. Under D-15 the smallest non-zero Baseline is 10⁻⁶ kWh and the largest simulated total is 8.784 × 10⁹ kWh, so |Percentage_Change| can reach about 8.784 × 10¹⁷ points. D-21 replaces the absolute tolerance with the Percentage_Tolerance `1e-11 × (|S| + |B|) / |B|` (16.9, 39.6), which scales with the operands as the error analysis of §4.5 requires.
- **C-5 (resolved by D-21)** — For a difference, the floating-point error scales with the operands, not with the difference. Example: Baseline 8 × 10⁸ kWh and a difference of 0.005 kWh: the error can reach about 2 × 10⁻⁵ kWh. D-21 sets the rounding-boundary exclusion window of 39.5 / 37.10 to `1e-13 × S`, where S is the exact value's magnitude for per-Appliance values and totals, and `max(|Baseline value|, |simulated value|)` for differences and saved values. P43 implements exactly this window.
- **Percentage display strings** are not covered by 39.5. Very large percentages (A-62, still open) are displayed with all digits: `Intl.NumberFormat('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })` formats 8.784 × 10¹⁷ as `+878.400.000.000.000.000,0` (verified in Node v26.4), although only about 13 significant digits are meaningful.

---

### 5. Scenario Engine

Location: `src/domain/calculations/overrides.ts` and `comparison.ts`.

#### 5.1 Inputs

- Baseline = current `data.appliances` and `data.settings` (Glossary).
- Override set = a Scenario's `applianceOverrides` or the Working_Scenario's `overrides`.
- The Tariff is always the single global `settings.tariffPerKwh` (7.8).

#### 5.2 Applying Overrides (19.1, 19.2, 15.10, 15.14)

```ts
export interface EffectiveAppliance extends Appliance {
  readonly isExcluded: boolean;
}

export function applyOverride(
  base: Appliance,
  o: ApplianceOverride | undefined
): EffectiveAppliance {
  return {
    id: base.id,
    name: base.name,
    category: base.category,
    powerWatts: base.powerWatts, // never overridable (D-2)
    hoursPerDay: o?.hoursPerDay ?? base.hoursPerDay, // override wins when present (19.1)
    daysPerPeriod: o?.daysPerPeriod ?? base.daysPerPeriod,
    quantity: o?.quantity ?? base.quantity,
    ...(base.description === undefined ? {} : { description: base.description }),
    isExcluded: o?.isExcluded ?? false,
  };
}
export function applyOverrides(
  appliances: readonly Appliance[],
  overrides: OverrideMap
): readonly EffectiveAppliance[];
```

- Lookup uses `Object.hasOwn(overrides, id)` so inherited properties are never read (implemented with `Object.prototype.hasOwnProperty.call`, OD-08).
- An Appliance with no override (including newly added or duplicated ones) is simulated with its Baseline values (19.2, 4.4).
- Excluded Appliances contribute 0 kWh and 0 Rp to simulated totals and keep their Baseline contribution (15.10).
- **Orphan overrides** (keys that match no Appliance) are ignored because `applyOverrides` iterates Appliances, not override keys (19.3).

#### 5.3 Override Validation

`validateOverride(candidate: unknown, { billingPeriodDays })`:

- must be a plain object with only the keys in `OVERRIDABLE_FIELDS` (23.15);
- `hoursPerDay`, `daysPerPeriod`, `quantity` use the same rules as 6.6–6.9 and 6.11, with `daysPerPeriod` checked against `billingPeriodDays` (39.1);
- `isExcluded` must be a boolean (23.13);
- an empty object is valid input for import/loader compatibility but is never produced by the app (17.12).

`compareScenario` validates every override that targets an existing Appliance. Invalid → `invalidOverrides` error (never a partial result). Shape of the error, non-map arguments and `undefined` values: §5.4.1, OD-08.

#### 5.4 Comparison Algorithm

```ts
export function compareScenario(appliances, overrides, settings): CalcOutcome<ComparisonResult> {
  // 1. validate settings, appliances (vs settings.billingPeriodDays), overrides (§5.3)
  // 2. baselineE = sumGuarded(appliances.map(energyOf), 'baselineEnergyKwh', guardEnergy)
  // 3. effective = applyOverrides(appliances, overrides)
  //    simulatedE = sumGuarded(effective.map(a => a.isExcluded ? 0 : energyOf(a)), 'simulatedEnergyKwh', guardEnergy)
  // 4. baselineC = multiplyGuarded(baselineE, tariff, 'baselineEstimatedCost'); simulatedC likewise
  // 5. energyDiff = guarded(simulatedE − baselineE); energySaved = negate(energyDiff)
  //    costDiff   = guarded(simulatedC − baselineC); costSaved   = negate(costDiff)
  // 6. energyPct = percentageChange(simulatedE, baselineE); costPct = percentageChange(simulatedC, baselineC)
  // 7. return all ten fields of 16.12
}
```

Properties guaranteed by construction and verified by tests: identity for an empty or Baseline-equal override set (16.6), difference consistency (16.7), percentage formula and `null` on zero Baseline (16.4, 16.9), exact negation (16.11), field set equal to 16.12, and no hardcoded values (16.5).

`costDifference` follows the Glossary definition (`simulatedCost − baselineCost`). It also equals `energyDifference × tariff` within the cost tolerance (16.7); the reference case shows both forms differ by 1.5 × 10⁻¹¹ Rp.

#### 5.4.1 Owner Decisions on the Comparison (OD-08 to OD-10)

Recorded after the Task 13.2 review. They confirm the Task 13.1 implementation; none changes a requirement. `OD-nn` labels are not part of the D-n registry (§4.4.1, which also lists where the other OD labels are recorded: §6.3.1, §7.8.1 and §14).

- **OD-08 — override validation details (16.12, 19.3, 17.12, 23.7, 39.7).** (a) Own-property checks use `Object.prototype.hasOwnProperty.call`, because the project `lib` is ES2020 and `Object.hasOwn` is not available; this deviates from the wording of §5.2 and of the JSON-parsing row of the security table, with the same effect (inherited properties are never read). (b) `invalidOverrides` keeps its shape keyed by Appliance id; the error contract carries no Scenario id. When several Scenarios have errors under the same Appliance id, the first Scenario's errors win. (c) An overrides argument of `compareScenario` that is not a valid plain object map (`null`, `undefined`, arrays, primitives, `Map`, `Date`, and the like) is rejected as `invalidOverrides` under the key `'(unknown)'`. (d) An own key whose value is `undefined` is validated and reported invalid; an absent key is skipped. Pinned by `tests/unit/domain/comparison.test.ts` and `tests/unit/domain/overrides.test.ts`.
- **OD-09 — duplicate Scenario ids in `compareScenarios` (16.12, 39.7).** Every Scenario is validated, including a Scenario whose id duplicates an earlier one; its invalid overrides are still reported. For the same id, the first Scenario's result is the one stored in `byScenarioId`. Pinned by `tests/unit/domain/comparison.test.ts`.
- **OD-10 — `percentageNotFinite` test layer (39.7).** The `percentageNotFinite` guard is tested at the guards layer (`tests/unit/domain/guards.test.ts`). No comparison test is added, because the case is unreachable through `compareScenario` with valid input (§4.4).

#### 5.5 Direction and Labels (12.4, 12.6, 12.7, 16.8, 18.4) — D-23

Labels and directions are decided from the **displayed** value (rounded at its Display_Precision, same rounding as the Formatter, 11.8 and 11.9), separately for energy (2 fraction digits) and cost (0 fraction digits). Implementation: `classifyDifference` and `changeLabel` in `src/domain/formatting/change-labels.ts` (§4.6.1). The Simulator and the Comparison_View use the same functions (18.4, 18.5).

| Displayed value (after rounding)                          | `classifyDifference(difference, kind)` | `changeLabel(saved, kind)` | Displayed label                                                                              | Icon accessible name | Displayed number               |
| --------------------------------------------------------- | -------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------- | -------------------- | ------------------------------ |
| difference shows a minus sign / `saved` shows a plus sign | `decrease`                             | `estimatedSavings`         | "Estimated savings", plus the realized-savings note (12.7) in the same card, table, or panel | "Decrease"           | `saved` (positive)             |
| difference shows a plus sign / `saved` shows a minus sign | `increase`                             | `estimatedIncrease`        | "Estimated increase" (the word "savings" is not used, 12.6)                                  | "Increase"           | `                              | saved | `   |
| value rounds to zero, including exact 0 and `-0`          | `noVisibleChange`                      | `noVisibleChange`          | "No visible change"                                                                          | "No visible change"  | the value, which shows as zero |
| Out_Of_Range_Result                                       | `unknown`                              | `unknown`                  | limit message (39.3)                                                                         | none                 | out-of-range text              |

Rules that follow from the table:

- The realized-savings note of 12.7 appears only while a value labeled "Estimated savings" is displayed, and only in the card, table, or panel of that value. It is not shown for "Estimated increase" or "No visible change".
- Energy and cost are decided independently. A scenario can show "Estimated savings" for cost and "No visible change" for energy.
- The direction is shown with an icon that has an accessible name ("Decrease", "Increase", "No visible change") plus text (16.8, 33.11).
- Examples (12.6): an Energy_Difference of −0.004 kWh displays "0,00 kWh" and is "No visible change"; −0.005 kWh displays "-0,01 kWh" (decrease) and its Energy_Saved of 0.005 kWh displays "0,01 kWh" labeled "Estimated savings"; a Cost_Difference of −0.4 Rp displays "Rp0" and is "No visible change"; −0.5 Rp displays "-Rp1" and its Cost_Saved of 0.5 Rp displays "Rp1" labeled "Estimated savings".
- The unrounded values returned by the Comparison_Calculator and the exact negation of 16.11 are never altered.

#### 5.6 Working_Scenario Editing — DP-11 (A-27, finalized as D-17)

Invalid-input handling, "Update scenario", and "Open in Simulator" follow D-17 (15.6, 15.12, 15.15–15.17, 16.10, 17.3, 17.10). Removing an override field when the Baseline value is re-entered and linking the Working_Scenario after "Save as new scenario" follow the A-27 working default.

| Event                                                                                                       | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valid numeric input `v` for field `f` of Appliance `a`                                                      | If `v === a[f]` (Baseline value), remove `f` from the override; else set `f = v`. Remove `a`'s override object if it becomes empty. Clear `invalidInputs[a][f]` (15.3, 17.12).                                                                                                                                                                                                                                                                                                                                                                                                           |
| Invalid input (fails 6.6–6.9 or 6.11)                                                                       | Store `{ raw, message }` in `invalidInputs[a][f]`; show the message adjacent to the input and keep the entered text; leave `overrides` unchanged (15.6). While `invalidInputs` is non-empty, the comparison area keeps the Baseline totals and shows "Fix the highlighted inputs to see the comparison." in place of the simulated totals, Energy_Difference, Cost_Difference, Energy_Saved, Cost_Saved, both Percentage_Change values, and their labels. No simulated value computed before the input became invalid is displayed, so stale results are never shown as current (16.10). |
| Include checkbox                                                                                            | Unchecked → `isExcluded: true`; checked → remove `isExcluded` (false is the default, so it is never stored by the Simulator).                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| "Reset simulation"                                                                                          | `overrides = {}`, `invalidInputs = {}`, `resetCounter + 1`; keeps `sourceScenarioId` (15.7).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| "Save as new scenario"                                                                                      | Disabled while `invalidInputs` is non-empty, with the text "Fix the highlighted inputs before saving." next to the save controls (15.12). Rejected with the 50-Scenario limit message when 50 Scenarios exist (17.13). The dialog asks for a name and an optional description (17.2, 15.13). Creates a Scenario with a deep copy of `overrides` (15.8), then sets `sourceScenarioId` to the new id so the user can keep refining and use "Update scenario" (15.15, A-27).                                                                                                                |
| "Update scenario" (shown only while `sourceScenarioId` refers to an existing Scenario, and names it, 15.15) | Disabled while `invalidInputs` is non-empty, with the same text (15.12, 17.10). When enabled, it opens a Confirmation_Dialog that names the Scenario and states that its saved changes will be replaced (15.16). Confirm → writes a deep copy of `overrides` (minus orphans, 19.3) into that Scenario's `applianceOverrides`; `id`, `name`, `description`, `createdAt` unchanged (15.16, 17.3). Cancel → the Scenario is unchanged.                                                                                                                                                      |
| "Open in Simulator" (Scenarios page, one control per saved Scenario, 15.17)                                 | Copies that Scenario's overrides (minus orphans) into the Working_Scenario with `sourceScenarioId = id` and empty `invalidInputs`, then navigates to `#/simulator` (15.9, 15.17).                                                                                                                                                                                                                                                                                                                                                                                                        |
| Leave the Simulator route                                                                                   | Working_Scenario cleared without prompt (27.5, A-24). Implemented in the router transition effect, not in a component unmount, so React StrictMode double-mounting cannot clear it.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Appliance deleted                                                                                           | Its override and invalid-input entries are removed in the same reducer step (3.3).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

#### 5.7 Orphan Policy — DP-12 (A-32)

Orphans cannot be produced by the app (deletion cascades, 3.3; import rejects them, 23.7). They can only appear through manual edits of LocalStorage. Policy:

- On startup load, orphans do **not** make the snapshot unreadable (making the whole dataset unreadable for a harmless inconsistency would trigger 21.3 recovery and hide the user's data). They are kept in memory.
- They are ignored in every calculation (19.3), never shown, stripped when a Scenario is opened in the Simulator, stripped when the Scenario is saved through "Update scenario" (19.3 "next time it saves"), and excluded from exports (22.5).

#### 5.8 Scenario Ordering — DP-8 (A-22)

- Stored order: creation order (append). Stored order is never changed by display sorting, so 20.3 and 25.1(a) order guarantees are simple.
- Scenario list display: `createdAt` descending (newest first), ties by `id` ascending.
- Comparison columns: Baseline first, then Scenarios in the order the user selected them (18.1). Deselecting removes one column and keeps the others in place (18.7).

#### 5.9 Scenario Limits and Metadata

- 50-Scenario cap enforced in `createScenario` and "Save as new scenario"; the message names the limit (17.13).
- Rename edits only `name` (17.4). Description editing beyond creation is not required and is not added.
- `createdAt = now().toISOString()` using the injected clock (UTC `Z`, 22.3).

---

### 6. Application Services and State Management

Location: `src/app/`. Services are hooks returning stable functions (`useCallback` over `dispatch` and current state refs). Results are values, not exceptions.

#### 6.1 Root Reducer and Actions (`src/app/state/app-reducer.ts`) — DP-1

```ts
export type AppAction =
  | { type: 'applianceAdded'; appliance: Appliance }
  | { type: 'applianceUpdated'; appliance: Appliance }
  | { type: 'applianceDuplicated'; sourceId: ApplianceId; copy: Appliance } // inserted after source (DP-8)
  | { type: 'applianceDeleted'; id: ApplianceId } // cascades (3.3)
  | { type: 'settingsSaved'; settings: ElectricitySettings } // isExampleTariff precomputed (§6.4)
  | { type: 'exampleTariffConfirmed' } // 7.13
  | { type: 'scenarioCreated'; scenario: Scenario }
  | { type: 'scenarioRenamed'; id: string; name: string }
  | { type: 'scenarioOverridesSaved'; id: string; overrides: OverrideMap }
  | { type: 'scenarioDeleted'; id: string }
  | { type: 'dataReplaced'; data: PersistedData; origin: 'local' | 'external' } // import, reset, cross-tab load
  | {
      type: 'workingOverrideSet';
      applianceId: ApplianceId;
      field: OverridableNumericField;
      value: number;
      baselineValue: number;
    }
  | {
      type: 'workingInputInvalid';
      applianceId: ApplianceId;
      field: OverridableNumericField;
      raw: string;
      message: string;
    }
  | { type: 'workingExclusionSet'; applianceId: ApplianceId; isExcluded: boolean }
  | { type: 'workingReset' }
  | { type: 'workingLoaded'; sourceScenarioId: string; overrides: OverrideMap }
  | { type: 'workingLinked'; sourceScenarioId: string }
  | { type: 'workingCleared' };
```

Reducer rules:

- Pure: no IDs, clocks, or storage inside the reducer. Services generate IDs and timestamps and pass complete objects.
- Every appliance action (`applianceAdded`, `applianceUpdated`, `applianceDuplicated`, `applianceDeleted`) sets `isDemoData: false` in the same state (26.10).
- `applianceDeleted` in one step: removes the Appliance; removes its key from every Scenario's `applianceOverrides` and from `working.overrides` and `working.invalidInputs`; keeps every Scenario including those left empty (3.3, D-3, 19.4).
- `dataReplaced` replaces `data`, sets `working` to the initial empty value, increments `dataGeneration`, and sets `dataOrigin` (24.2, 26.2).
- Unchanged slices keep identity (`state.data.settings` is the same object after an appliance action), which keeps slice contexts and selectors from recomputing needlessly.
- Session mode does not change the reducer. In a Session_Lock (`AppState.persistence === 'sessionLocked'`), import (`dataReplaced`) and reset still replace `data` in memory, but `usePersistenceSync` is not mounted and `SessionPersistence.mode === 'locked'` has no controller, so nothing is persisted (21.11, §7.11, D-26). The import and reset services read `isSessionLocked` (derived from `AppState.persistence`, not from storage) only to choose the extra 21.11(ii) message text; the reducer itself is identical in both modes. Exports are built from `AppState.data` and stay available (21.11(i)).
- Defensive invariants: an `applianceAdded` beyond 200, a `scenarioCreated` beyond 50, or an action for an unknown id returns the same state. Services check first and report messages; the reducer guard only prevents corrupt state.
- `dataOrigin` is `'local'` after every action except `dataReplaced` with origin `external`.

#### 6.2 Contexts and Consumption

```tsx
<AppStateProvider initialState={bootResult.state} persistence={controller}>
  {/* internally: const [state, dispatch] = useReducer(appReducer, initialState) */}
  <ApplianceContext value={state.data.appliances}>
  <SettingsContext value={state.data.settings}>
  <ScenarioContext value={state.data.scenarios}>
  <DemoFlagContext value={state.data.isDemoData}>
  <SimulatorContext value={state.working}>
  <DispatchContext value={dispatch}>
  <PersistenceStateContext value={controller}> {/* getState() read with useSyncExternalStore */}
```

React 19 allows `<Context value>` directly. Components use hooks only (`useAppliances()`, `useSettings()`, `useApplianceService()`, `useBaselineSummary()`), never `useContext` on raw contexts, so the provider layout can change without touching pages.

#### 6.3 Service Interfaces

```ts
export type ActionResult =
  | { ok: true }
  | { ok: false; reason: 'validation'; errors: FieldErrors }
  | { ok: false; reason: 'limit'; message: string }
  | { ok: false; reason: 'notFound' };

export interface ApplianceService {
  addAppliance(draft: ApplianceDraft): ActionResult; // 1.4, 1.9
  updateAppliance(id: ApplianceId, draft: ApplianceDraft): ActionResult; // 2.2, 2.5
  duplicateAppliance(id: ApplianceId): ActionResult; // 4.1–4.6
  deleteAppliance(id: ApplianceId): void; // 3.2, 3.3
  countScenariosReferencing(id: ApplianceId): number; // 3.1
}

export interface SettingsService {
  saveSettings(
    draft: SettingsDraft
  ): ActionResult | { ok: false; reason: 'billingPeriodTooShort'; affected: BillingPeriodConflict }; // 7.3, 8.5, 8.6
  confirmExampleTariff(): void; // 7.13
}

export interface SimulatorService {
  setOverrideInput(applianceId: ApplianceId, field: OverridableNumericField, raw: string): void; // 15.3, 15.6
  setIncluded(applianceId: ApplianceId, isIncluded: boolean): void; // 15.10
  resetSimulation(): void; // 15.7
  saveAsNewScenario(meta: { name: string; description: string }): ActionResult; // 15.8, 15.12, 15.13, 17.13
  updateLinkedScenario(): ActionResult; // called after the 15.16 confirmation; 17.3, 17.10 (D-17)
}

export interface ScenarioService {
  createScenario(meta: { name: string; description: string }): ActionResult; // 17.1, 17.2, 17.13
  renameScenario(id: string, name: string): ActionResult; // 17.4, 17.9
  deleteScenario(id: string): void; // 17.6
  openInSimulator(id: string): void; // 15.9, 15.17 (D-17)
}

export interface ImportExportService {
  exportData(): { ok: true; fileName: string } | { ok: false; message: string }; // 22.x
  prepareImport(file: File): Promise<PreparedImport | ImportRejection>; // 23.x
  confirmImport(prepared: PreparedImport): void; // 24.2, 24.3, 24.7
  resetToDemo(): void; // 26.2–26.4
}

export interface CalculationSelectors {
  useBaselineSummary(): CalcOutcome<BaselineSummary>; // Dashboard, Appliances, charts
  useWorkingComparison(): CalcOutcome<ComparisonResult>; // Simulator
  useSimulatorView(): SimulatorView; // Simulator comparison area and save controls (D-17)
  useScenarioComparisons(): ReturnType<typeof compareScenarios>; // Scenario list, Comparison_View
}

/** Pure (src/app/state/simulator-view.ts): derived from `working` and the comparison outcome. */
export type SimulatorView =
  | {
      readonly kind: 'invalidInputs';
      readonly baseline: Pick<ComparisonResult, 'baselineEnergyKwh' | 'baselineEstimatedCost'>;
      readonly canSave: false;
    } // 15.12, 16.10: no simulated value is exposed at all
  | { readonly kind: 'unavailable'; readonly error: InvalidInputError; readonly canSave: false } // a calculation failed: no value of any kind
  | { readonly kind: 'ready'; readonly comparison: ComparisonResult; readonly canSave: true };
```

`selectSimulatorView` applies these rules in order: (a) when `working.invalidInputs` is non-empty and the Baseline calculation succeeded, it returns `invalidInputs`; (b) when the Baseline calculation or the comparison fails, with or without invalid inputs, it returns `unavailable`; (c) otherwise it returns `ready` with the successful `ComparisonResult`. `ready` is never produced from a failed outcome (its `comparison` is a `ComparisonResult`, not a `CalcOutcome`), and invalid input can never yield `canSave: true`. In `invalidInputs` the type carries only the Baseline totals, and in `unavailable` it carries only the failure, so a component cannot render a stale or partial simulated value even by mistake (16.10, D-17). The `error` of `unavailable` is `InvalidInputError` because that is exactly the failure type of `CalcOutcome<T>` (`{ ok: false; error: InvalidInputError }`, §3.6), returned by every calculator in its failure branch (`invalidAppliances`, `invalidOverrides`, `invalidTariff`, `invalidEnergy`, `invalidSettings`); no new error kind is introduced. Selectors are `useMemo` over slice references (`appliances`, `settings`, `scenarios`, `working.overrides`, `working.invalidInputs`). Because the Simulator and the Comparison_View call the same `compareScenario` with the same inputs and format with the same Formatter, their strings are identical (18.5).

#### 6.3.1 Owner Decision on the Simulator View (OD-20)

- **OD-20 — `SimulatorView` has three states (15.12, 16.10, D-17).** Owner decision (Option C): `invalidInputs` (invalid input and a computable Baseline; Baseline totals only, `canSave: false`), `unavailable` (a calculation failed; carries the `InvalidInputError` and no value, `canSave: false`) and `ready` (successful `ComparisonResult`, `canSave: true`). A validated data set does not reach `unavailable` (§7.8). To be pinned by `tests/unit/app/simulator-view.test.ts` (Task 16.2). `OD-nn` labels are not part of the D-n registry (§4.4.1).

#### 6.4 Settings Transition Rules (7.3, 7.7, 7.10, 7.12, 7.13)

```ts
nextIsExampleTariff = stored.isExampleTariff && parsedTariff === stored.tariffPerKwh;
```

Parsed numbers are compared, not text (7.7). `billingPeriodDays` changes never touch Appliances or Overrides (7.10). Before saving, `checkBillingPeriodReduction(data, newDays)` returns every Appliance and every Scenario/Appliance override whose `daysPerPeriod` exceeds `newDays` (8.5). The Working_Scenario is always empty while the Settings page is shown (it is cleared on leaving the Simulator, 27.5), so only saved Scenarios can block in practice.

#### 6.5 Unsaved-Changes Registry (`src/app/unsaved-changes.ts`)

A ref-based registry (`useRegisterUnsavedChanges(isDirty: boolean)`) lets the cross-tab logic (§7.10) decide whether this tab holds an Unsaved_Change as defined in the Glossary (D-19). Sources: (1) a data change of this tab not yet written to LocalStorage (the controller's `pending` value, reported by the controller itself); (2) an open Appliance_Form, Settings_Manager form, or Scenario name/description dialog whose entered values differ from the stored values (for a new Appliance or Scenario: from the prefilled values); (3) a non-empty Working_Scenario (any Override or any entry in `invalidInputs`); (4) an import waiting for confirmation (24.1). It is not used for navigation prompts; 27.5 requires discarding without confirmation.

#### 6.6 Atomicity Map

| Criterion                                                      | Single action                         |
| -------------------------------------------------------------- | ------------------------------------- |
| 3.3 delete + override cascade (scenarios and Working_Scenario) | `applianceDeleted`                    |
| 24.2 import replace incl. `isExampleTariff` and `isDemoData`   | `dataReplaced` (origin `local`)       |
| 26.2 reset + clear Working_Scenario                            | `dataReplaced` with `DEMO_DATA`       |
| 26.10 `isDemoData = false` with the Appliance change           | each appliance action                 |
| 7.3 + 7.7 settings and flag                                    | `settingsSaved` with precomputed flag |
| 2.2 replace all seven fields                                   | `applianceUpdated`                    |

---

### 7. Local Storage and Data Persistence

#### 7.1 Components

```ts
// src/repositories/storage-like.ts
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// src/repositories/snapshot-repository.ts
export type ReadOutcome =
  | { kind: 'empty' } // 21.2
  | { kind: 'valid'; snapshot: ApplicationSnapshot; raw: string } // 21.8
  | { kind: 'unreadable'; raw: string; reason: UnreadableReason } // 21.3
  | { kind: 'unavailable' }; // 21.7
export type WriteOutcome =
  { ok: true; raw: string } | { ok: false; reason: 'quota' | 'unavailable' | 'serialization' };

export interface SnapshotRepository {
  read(): ReadOutcome;
  readRaw(): string | null | { unavailable: true };
  write(data: PersistedData, lastModified: string): WriteOutcome; // full snapshot
  writeBackup(raw: string): WriteOutcome; // 21.3; overwrites the single slot
  // Deliberately no readBackup/removeBackup: the backup is never deleted automatically and the
  // MVP has no control to download, restore, or delete it (21.9, D-18).
}

// src/services/persistence-controller.ts  (exists only in a normal session; never created in a Session_Lock)
export type StorageStatus = 'ok' | 'failing' | 'unavailable'; // 'failing' = 20.5 write failure; 'unavailable' = 21.7
export type IncomingExternal =
  | { kind: 'valid'; raw: string; snapshot: ApplicationSnapshot }
  | { kind: 'unreadable'; raw: string } // fails 21.3
  | { kind: 'removed' }; // key absent or storage cleared
export interface ConflictState {
  readonly incoming: IncomingExternal; // newest foreign value seen (40.8)
  /** Mid-session backup failure (40.4, 40.5): the stored value was left in place and the tab stays in the
   *  conflict, still unresolved, with persistence suspended (40.6). Shows "Saved data could not be backed up, so it was
   *  left in place. Export your data to keep a copy." with an export action only while valid in-memory data exists
   *  (`canExport`, §7.1). This is NOT a Session_Lock (40.11). */
  readonly notice: 'backupFailed' | null;
}
export interface PersistenceState {
  readonly status: StorageStatus;
  readonly conflict: ConflictState | null; // non-null = Cross_Tab_Conflict (40.3, D-19)
}
/** The persistent 20.5 warning is visible while status !== 'ok' (20.5, 21.7). */
export type ReplaceOutcome = WriteOutcome | { ok: false; reason: 'backupFailed' | 'noConflict' }; // backupFailed: unreadable stored value could not be backed up: value left in place, nothing written, conflict stays with notice (40.5). noConflict: replace called while conflict === null; no storage call, no state change, no notification (OD-26)
export interface PersistenceController {
  getState(): PersistenceState;
  subscribe(listener: () => void): () => void;
  schedule(data: PersistedData): void; // debounced write; only records `pending` while a conflict is unresolved (20.1, 20.7, 40.6)
  flush(): void; // immediate write if pending; never writes during a conflict
  attachWindowListeners(win: Window): () => void; // window: storage, pagehide, pageshow; win.document: visibilitychange (OD-22)
  loadLatest(): void; // 40.4
  replaceSavedDataWithThisTab(): ReplaceOutcome; // 40.5; called only after the Confirmation_Dialog is confirmed; outside a conflict returns { ok: false, reason: 'noConflict' } (OD-26)
}

// src/app/contexts/session-persistence.ts  (D-22, 21.11)
/** What the provider and the UI see. A locked session has no controller at all, so no component can reach
 *  schedule/flush/loadLatest/replaceSavedDataWithThisTab, and no storage, visibility, or pagehide listener exists. */
export type SessionPersistence =
  | { readonly mode: 'normal'; readonly controller: PersistenceController }
  | { readonly mode: 'locked' }; // Session_Lock: writes nothing, ever, until reload (21.11)
```

Rules (D-22; criteria 20.1, 20.7, 21.6, 21.10, 21.11, 40.3–40.6, 40.11):

- **Session_Lock is a startup-only mode.** It is entered only from the `BootResult` outcome of §7.4 (`kind: 'recovery'`, `reason: 'backupFailed'`) and, after the user activates "Load Demo Data", is represented by `AppState.persistence === 'sessionLocked'` with `SessionPersistence.mode === 'locked'`. Nothing else ever sets it, and nothing clears it except reloading PlugWise, where the startup sequence runs again and retries the backup (21.11). A Session_Lock implies `conflict === null` always, because no controller and no listener exist (40.11).
- **Locked mode wiring.** `startLockedSession()` (§7.11) builds the `AppState` from DEMO_DATA without creating a `PersistenceController`: no `schedule`, `flush`, `loadLatest`, or `replaceSavedDataWithThisTab` exists, `usePersistenceSync` is not mounted, and no `storage`, `pagehide`, `visibilitychange`, or `pageshow` handler is attached. The locked path performs no `setItem` and no `removeItem` on the snapshot key or the backup key, and no `getItem` either after the failed startup read (a unit test with a spy storage asserts this, 37.13(b)).
- **Normal-session controller (unchanged by the lock).** `schedule()` records `pending` and writes by the rules of §7.5; during an unresolved Cross_Tab_Conflict it only records `pending` (40.6); `loadLatest()` and `replaceSavedDataWithThisTab()` follow §7.10.
- **Mid-session backup failure creates no Session_Lock.** When the backup of an unreadable stored value throws during `loadLatest()` (40.4) or during a confirmed `replaceSavedDataWithThisTab()` (40.5), the controller leaves the stored value unchanged, writes nothing (neither key), keeps the tab in the Cross_Tab_Conflict (the conflict stays unresolved), and sets `conflict.notice = 'backupFailed'` (D-26). The unreadable stored value is not overwritten, and persistence stays suspended while the conflict remains unresolved (40.6): a later local change only records `pending` and writes nothing. Both conflict controls stay available. A later successful "Load latest data" or "Replace" resolves the conflict normally.
- **Export action in the banner (`canExport`, 40.4, 40.5, D-26).** The banner computes `canExport = hasValidInMemoryData`. In a normal-session conflict this is always true, because this tab's own `AppState.data` is valid (it passed the validators before it reached state). Defensively, `hasValidInMemoryData` is false if `AppState.data` fails the same `validateSnapshot`-style check the loader uses. When `canExport` is true and `notice === 'backupFailed'`, the banner shows exactly "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." together with the export action. When `canExport` is false, the export action and the sentence "Export your data to keep a copy." are omitted and the banner shows "Saved data could not be backed up, so it was left in place."
- `status` and `conflict` keep their previous meaning.

The repository and controller depend on `StorageLike`, a `Clock` (`() => Date`), and timer functions, all injected, so unit tests use an in-memory storage, a throwing storage, and fake timers.

#### 7.2 Storage Keys — DP-13 (A-33)

| Key                        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plugwise:snapshot`        | JSON Application_Snapshot (compact `JSON.stringify`). The schema version lives inside the value (`version`), so 21.3(c)(d) and 21.5 can inspect it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `plugwise:snapshot-backup` | Raw string of the last unreadable value, copied unmodified (21.3). Exactly one slot (21.9). Written automatically before any write to `plugwise:snapshot` that would overwrite an unreadable value: on startup (21.3), on "Load latest data" with an unreadable value (40.4), and on a confirmed "Replace saved data with this tab's version" over an unreadable value (40.5). If the backup write throws at startup, the Recovery_Screen and Session_Lock apply and nothing is written to either key (21.6, 21.11); if it throws during the two mid-session cases, the stored value is left in place and the tab stays in the conflict (40.4, 40.5). Overwritten only when a later stored value is unreadable; never deleted automatically. |

**Backup behaviour and data safety limitations (D-18, 21.9, 38.7).** The MVP provides no control to download, restore, or delete the backup copy; the earlier proposal of a Settings backup panel is withdrawn. Consequences that the README must document (38.7):

- The backup is readable only through the browser's developer tools (Application → Local Storage → `plugwise:snapshot-backup`).
- There is one slot only: a second unreadable value overwrites the older backup.
- Clearing site data, private-browsing session end, or browser storage eviction (for example Safari's 7-day script-writable storage limit, R-2) removes both keys.
- Users should export their data regularly (Requirement 22), because the export file is the only copy outside browser storage.

Trade-off: one slot keeps quota use bounded (a corrupt value can be as large as the quota) at the cost of losing an older backup if corruption happens twice. The 21.4 message "a backup copy was kept in this browser" is accurate because the copy exists under its own key.

#### 7.3 Snapshot Schema and Migration (21.5)

- `version: '1.0'` is the only current version. `src/repositories/migrations.ts` exports `MIGRATIONS: Readonly<Record<string, (raw: unknown) => unknown>>`, keyed by source version, applied in sequence until `'1.0'`. It is empty for the MVP; the loader already routes through it, and a unit test registers a fake `'0.9'` migration to cover 21.5 (success and failing migration → unreadable).
- Any version newer than `'1.0'`, missing, or not migratable → unreadable (21.3(c)(d)).

#### 7.4 Startup Load Sequence (runs before the first render, 21.1)

`src/services/bootstrap.ts` is called synchronously in `main.tsx` before `createRoot().render()`. LocalStorage is synchronous, so there is no loading screen; the first rendered frame already shows validated data, or the Recovery_Screen.

```ts
export type BootResult =
  | {
      readonly kind: 'ready';
      readonly state: AppState;
      readonly controller: PersistenceController | null;
      readonly persistenceStatus: 'ok' | 'failing' | 'unavailable'; // initial controller status; 'failing' = readable storage but the DP-14 Demo_Data write failed (§7.6)
      readonly notices: readonly BootNotice[];
    } // controller is null only for 21.7 (storage inaccessible: status 'unavailable', no writes attempted)
  | { readonly kind: 'recovery'; readonly reason: 'backupFailed' }; // 21.6: no data loaded, nothing written, Session_Lock
export type BootNotice =
  'unreadableDataBackedUp' /* 21.4 */ | 'storageUnavailable'; /* 21.7, 20.5 warning */
```

`main.tsx` renders `RecoveryScreen` for `kind: 'recovery'` and the normal app for `kind: 'ready'` (§8.1). A `recovery` result carries no `AppState`: no Appliance, Settings, or Scenario is loaded and Demo_Data is not loaded before the user activates "Load Demo Data" (21.6, 21.10).

```mermaid
flowchart TD
  A[Start] --> B{localStorage accessible?<br/>property access + getItem in try}
  B -- no --> U[Demo_Data in memory<br/>status unavailable<br/>persistent warning 21.7]
  B -- yes --> C{raw === null?}
  C -- yes --> D[Demo_Data<br/>write demo snapshot now DP-14<br/>no message 21.2]
  C -- no --> E{JSON.parse ok<br/>and non-empty?}
  E -- no --> X[unreadable]
  E -- yes --> F{version}
  F -- "1.0" --> G[validateSnapshot]
  F -- "older + migration" --> M[migrate] --> G
  F -- "missing / newer / unknown" --> X
  G -- invalid --> X
  G -- valid --> V[load data, no demo, no message 21.8]
  X --> H{writeBackup raw}
  H -- ok --> I[Demo_Data + write demo snapshot DP-14<br/>dismissible-only message 21.4]
  H -- fails --> J["Recovery_Screen; no data loaded<br/>Session_Lock; nothing written 21.6<br/>stored value left in place, reload retries"]
  J -. user activates 'Load Demo Data' 21.10 .-> K["Demo_Data in memory only, app shell shown<br/>20.5 warning + 'left in place' message<br/>still no writes 21.11"]
```

Two cases that look alike are different: (1) `localStorage` is inaccessible (21.7): Demo_Data is loaded in memory immediately with the persistent 20.5 warning; this is neither a Recovery_Screen nor a Session_Lock, because no unreadable stored value exists to protect and the controller keeps retrying writes (§7.6). (2) The stored value is unreadable and the backup fails (21.6): the Recovery_Screen and the Session_Lock of §7.11 apply, and Demo_Data is never loaded automatically. Only a successful backup (21.4) loads Demo_Data automatically.

`validateSnapshot` uses the shared data-set validator (§7.8) in snapshot mode: same Appliance (against the snapshot's `billingPeriodDays`), Settings, and Scenario rules as Req 6, 8, 17.2; booleans for `isDemoData` and `settings.isExampleTariff`; `lastModified` ISO string; **DP-17 (A-61):** more than 200 Appliances, more than 50 Scenarios, or duplicate ids also make the value unreadable, consistent with 23.6 and 23.16. Orphan overrides are tolerated (DP-12). Unknown keys make the value unreadable (same strictness as import, DP-19).

**DP-14 (A-33):** the Demo_Data snapshot is written immediately on first launch and immediately after a successful backup. Without this, a corrupt value would stay under the main key and trigger the recovery message on every reload until the user edits something. If that write fails, status becomes `failing` (20.5).

#### 7.5 Debounced Writes and Flush — DP-15 (A-33)

- `schedule(data)` stores `pending = data` and arms a trailing timer of 250 ms; a max-wait timer of 1000 ms from the first pending change guarantees 20.1 even during continuous changes. The last scheduled `data` always wins (20.7).
- `flush()` runs on timer expiry, on `pagehide`, and on `visibilitychange` when `document.visibilityState === 'hidden'`. LocalStorage writes are synchronous, so a flush inside `pagehide` completes before the page is discarded; this closes the "tab closed inside the 1 s window" gap of A-33.
- Every write builds a full snapshot `{ version: '1.0', lastModified: clock().toISOString(), ...data }` with canonical key order (20.2, architecture steering "Atomicity").
- `usePersistenceSync` schedules only when `state.data` changed identity and `state.dataOrigin === 'local'`. Startup data and externally loaded data are not written back, which prevents two tabs from echoing writes forever (§7.10).
- The Working_Scenario is never written (A-19).
- Exceptions (D-22): criteria 20.1 and 20.7 each state two exemptions. While a Cross_Tab_Conflict is unresolved (40.6), no timer, flush, or `pagehide` handler writes the snapshot key; `schedule()` only records `pending` (§7.1, §7.10). While a Session_Lock is active (21.11) no controller exists, so nothing schedules, flushes, or writes at all (§7.1, §7.11).

#### 7.6 Write Failures, Quota, Unavailable Storage (20.5, 20.8, 21.6, 21.7)

| Situation                                                                                                               | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setItem` throws (quota, `SecurityError`, private mode)                                                                 | Keep in-memory state; keep `pending`; status `failing`; persistent banner "Changes are not being saved in this browser. Export your data to keep a copy." with an "Export data" button; announced assertively once (33.8). No timer hides it, and it has no dismiss control (owner decision, A-33; 20.5).                                                                                                                                                                                                                                                  |
| Next successful write                                                                                                   | Status `ok`; banner removed (20.8).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Retry policy                                                                                                            | Retry on the next `schedule` and on every `flush` trigger (`pagehide`, `visibilitychange`). No polling loop.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Storage unavailable on startup                                                                                          | Status `unavailable`; no write attempts; same banner text (21.7).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Backup write failed on startup (21.6)                                                                                   | Recovery_Screen and Session_Lock (D-22). The stored unreadable value is left in place. No data is loaded and Demo_Data is not loaded until the user activates "Load Demo Data" (21.10), which loads it in memory only. Nothing is written to the snapshot key or the backup key for the rest of the session. After the activation the persistent 20.5 warning and a message that the saved data could not be read and was left in place and that changes are not saved are shown. A reload runs the startup sequence again and retries the backup (§7.11). |
| Backup write failed mid-session (40.4 "Load latest data", 40.5 confirmed Replace, each over an unreadable stored value) | No Session_Lock (40.11). The stored value is left unchanged, nothing is written, the tab stays in the Cross_Tab_Conflict, and the banner shows "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." (§7.10).                                                                                                                                                                                                                                                                                                     |

Warning lifecycle (20.5, 20.8): the persistence warning is shown while `status !== 'ok'` or while `AppState.persistence === 'sessionLocked'`. It is removed only when a later write succeeds (status → `ok`, 20.8). When storage is unavailable at startup (21.7) or in a Session_Lock (21.11) no write is attempted, so the warning stays for the rest of the session until reload.

Size budget: the largest valid dataset (200 Appliances with 500-character descriptions, 50 Scenarios × 200 overrides) serializes to roughly 1.1 million characters, below the ~5 million UTF-16 code units most browsers allow per origin, leaving room for the backup slot.

#### 7.7 JSON Export (Req 22) — DP-18

- `buildExportFile(data, exportedAt): ExportFile` (domain, pure) copies data in canonical key order and drops every override key that matches no Appliance (22.5). The Working_Scenario is not part of `PersistedData`, so it cannot be exported.
- `serializeExportFile(file): string` = `JSON.stringify(file, null, 2) + '\n'`. Doubles serialize to their shortest round-trip decimal and parse back to the identical double (22.4, 25.1(c)). Strings stay Unicode; the Blob encodes UTF-8 (22.4).
- File name `plugwise-YYYY-MM-DD.json` from the **local** calendar date at export time (`getFullYear`, `getMonth() + 1`, `getDate()`, zero-padded) because users recognize their own date (**DP-18**, A-34). `exportedAt` is UTC ISO (22.3).
- Download: `new Blob([text], { type: 'application/json' })`, `URL.createObjectURL`, a temporary `<a download>` clicked programmatically, then `URL.revokeObjectURL` in `setTimeout(() => …, 0)` (function argument, 32.5). `blob:` URLs are not HTTP requests (32.1, A-41).
- Any thrown error during build, serialize, or download → error banner "Export failed. Your data was not changed." (22.7). Export never dispatches an action and never writes storage (22.6).
- Location of controls: Settings page, "Your data" section (Export, Import, Reset demo data), plus the export buttons inside the import and reset dialogs (24.5, 26.6) and in the persistence-failure banner (**DP-18**).
- An Export_File cannot exceed the 5 MiB import limit for data that passes Req 39 limits (~2.5 MB worst case with indentation), so the "export larger than import limit" case of A-34 cannot arise for valid data.

#### 7.8 JSON Import Pipeline (Req 23, 24, D-5)

```mermaid
flowchart LR
  A[File selected] --> B{size > 5 MiB?}
  B -- yes --> R1[Reject: size limit 23.3]
  B -- no --> C[await file.text]
  C -- throws --> R2[Reject: could not be read 23.12]
  C --> D{blank?}
  D -- yes --> R3[Reject: not valid JSON 23.2]
  D -- no --> E{JSON.parse}
  E -- throws --> R3
  E --> F{forbidden keys at any depth?}
  F -- yes --> R4[Reject: disallowed key 23.8]
  F -- no --> G{top-level object, version === '1.0'?}
  G -- no --> R5[Reject: expected version 1.0 only 23.5]
  G -- yes --> H[validateExportDocument: structure, fields, counts, ids, overrides]
  H -- errors --> R6[Reject: list errors with paths 23.4, 23.6, 23.7, 23.10, 23.13, 23.15, 23.16]
  H -- ok --> I[Confirmation dialog: replace all, counts, Export first, Confirm, Cancel 24.1]
  I -- Confirm --> J[dispatch dataReplaced 24.2 → success message with counts 24.3]
  I -- Cancel/Escape --> K[discard parsed data 24.4]
```

Details:

- **Size check before reading** uses `file.size` (23.3), so an oversized file shows only the size error.
- **Forbidden keys** (`__proto__`, `constructor`, `prototype`): `JSON.parse` defines `"__proto__"` as an own data property instead of changing the prototype, so the key is visible to `Object.keys`. The scan is iterative (explicit stack, no recursion) so deeply nested input cannot overflow the call stack; it stops at the first hit and reports its path (23.8).
- **Version precedence:** a non-object top level, a missing `version`, or `version !== '1.0'` produces only the version (or "must be a JSON object") error (23.5).
- **Structure validation** (`src/domain/validation/data-set.ts`, shared with the snapshot loader) builds fresh objects field by field with only known keys, so no input object or prototype reaches state. In import mode:
  - required top-level keys: `version`, `appliances` (array), `settings` (object), `scenarios` (array), `isDemoData` (boolean); `exportedAt` optional but, if present, an ISO 8601 date-time with zone (**DP-19**); any other key → error (**DP-19**: unknown keys rejected everywhere, required for overrides by 23.15);
  - counts ≤ 200 / ≤ 50 (23.16), checked before per-record validation so a huge array does not produce thousands of errors;
  - each Appliance: id (ID_PATTERN, not a forbidden name), Req 6 rules with `daysPerPeriod` checked against the file's `billingPeriodDays` (23.10); numeric strings are type errors (23.10);
  - Settings: Req 8 rules including `isExampleTariff` boolean (23.4);
  - each Scenario: id, `name` and `description` per 17.2, `createdAt` ISO 8601 with zone, `applianceOverrides` object whose keys must match Appliance ids in the file (23.7) and whose values pass §5.3 (23.13, 23.15);
  - duplicates: all duplicated Appliance ids and all duplicated Scenario ids are listed (23.6).
- **Result shape and check order:** the owner decisions on the check order, error keys and orphan overrides are in §7.8.1 (OD-12 to OD-18).
- **Error reporting (DP-19, A-35):** all errors are collected; the dialog shows the first 20 and "and N more". Paths are zero-based JSON paths such as `appliances[2].powerWatts must be greater than 0` (matching 23.4's example). Messages contain paths and rule text only, never field values (28.3 logging rule also applies to on-screen errors that might be screenshotted).
- **Confirmation (24.1):** states that all current Appliances, Settings, and Scenarios will be replaced, shows the counts from the file (A-35 proposal), and offers "Export current data first" (24.5, keeps the dialog open), "Replace my data" (confirm), and "Cancel".
- **Apply (24.2):** one `dataReplaced` action with the validated data, origin `local`; the Working_Scenario and the comparison selection are cleared (DP-19); the persistence write follows normally. If it fails, the data stays in memory and the 20.5 banner appears with the success message (24.7).
- **Rejection (23.9, 23.17):** nothing is dispatched; the file input is reset (`input.value = ''`) so the same or another file can be chosen again.

#### 7.8.1 Owner Decisions on Data-Set Validation (OD-12 to OD-18)

Recorded after the Task 14 / Gate B review. They apply to `validateExportDocument` (import mode) and `validateSnapshot` (loader mode) in `src/domain/validation/data-set.ts`. `OD-nn` labels are not part of the D-n registry (§4.4.1, which lists every section recording OD labels, including §6.3.1). All are pinned by `tests/unit/domain/data-set.test.ts`.

- **OD-12 — forbidden-key scan before the version check (23.5, 23.8).** The forbidden-key scan runs BEFORE the version check, following the order of the flowchart above, in both import and loader mode. Requirement 23.5 says that a missing `version` or a `version` other than `"1.0"` is rejected and the error is shown "in place of any record-level errors from criterion 23.4". Requirement 23.8 separately requires rejecting a file in which any object key at any nesting depth equals `__proto__`, `constructor` or `prototype`. A file with both a forbidden key and a wrong version therefore reports only the forbidden-key error under this decision, while a literal reading of 23.5 puts the version error first. The owner follows the flowchart. Requirement 23.5 is NOT changed by this decision, and the difference in interpretation stays recorded here, open for a later requirements clarification.
- **OD-13 — first message per path (23.4).** When several validation errors have the same path, the first message is kept, because `ValidationResult.errors` has one message per path.
- **OD-14 — result shape (23.4, 23.6, 23.7, 23.15, DP-19).** Both functions return `ValidationResult<T>` whose errors are keyed by path (zero-based paths such as `appliances[2].powerWatts`; root `$`). No partial value is returned on failure. Messages carry no field values (DP-19), except the documented exceptions for duplicate ids (23.6) and override keys in paths (23.7, 23.15).
- **OD-15 — unknown Appliance keys (DP-19).** Unknown keys on Appliance objects are rejected, as are unknown keys elsewhere (DP-19).
- **OD-16 — empty override object (17.12).** An empty override object `{}` is allowed. 17.12 is an app-side rule; import and loader accept `{}`.
- **OD-17 — orphan overrides (23.7, DP-12).** Loader mode tolerates orphan overrides (DP-12) but still validates their values; a corrupt orphan override makes the snapshot invalid. Import mode rejects orphan overrides (23.7).
- **OD-18 — provisional bound for override days (23.10, 23.13).** If `settings.billingPeriodDays` is invalid, the settings error is still reported and 366 is used as the provisional bound for validating override `daysPerPeriod`, so no message echoes the bad value.

#### 7.9 Reset to Demo Data (Req 26)

Reset dialog (26.1) → "Export current data first" (26.6), "Reset to demo data", "Cancel". Confirm → `dataReplaced(DEMO_DATA)` (26.2, 26.4), polite live announcement "Demo data loaded." (26.7), focus to the Settings page heading, page stays on Settings (**DP-18**, A-36).

#### 7.10 Cross-Tab Change Detection and Conflict Protection — DP-16 (A-33, finalized as D-19)

**Scope.** Everything in this section applies to a normal session only. A Session_Lock (§7.11) has no controller and no listeners, so none of 40.1–40.9 can arise in it (40.11). Requirement 40 behaviour is independent of the lock.

**Goal (Requirement 40, D-19):** a tab notices when another PlugWise tab changed the stored data, loads it automatically only when this tab has no Unsaved_Change, and never overwrites another tab's data without an explicit, confirmed user choice.

**Version token.** The controller keeps `lastKnownRaw`: the exact string this tab last read (at startup or when loading another tab's data) or last wrote. Comparing raw strings needs no schema change (§3.5) and has no timestamp-collision risk. Memory cost is one string of at most ~1.1 MB.

**Detection sources (40.1):**

1. `window` `storage` event with `event.key === 'plugwise:snapshot'` and `event.storageArea === localStorage` (fires only in other tabs). `event.key === null` (storage cleared) is treated as removal.
2. Before every write: `readRaw() !== lastKnownRaw` (catches events missed while the tab was frozen or in the back/forward cache, 40.7).
3. `visibilitychange → visible` and `pageshow` with `persisted === true`: the same comparison, without writing.

**Classifying the incoming value.** `null` → `removed`; a string that passes the startup validation of §7.4 (including migration) → `valid`; anything else → `unreadable` (criterion 21.3 rules).

**Does this tab have an Unsaved_Change?** Yes if the registry of §6.5 reports any source: unwritten `pending` data, a dirty Appliance_Form / Settings_Manager form / Scenario name or description dialog, a non-empty Working_Scenario, or an import waiting for confirmation.

**Decision table (40.2, 40.3, 40.8):**

| Incoming value | No Unsaved_Change                                                                                                                                                                 | Has an Unsaved_Change           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `valid`        | Dispatch `dataReplaced(origin: 'external')` in a single state update; `lastKnownRaw = incoming.raw`; write nothing; polite notice "Data was updated in another tab." (40.2, 40.9) | Enter Cross_Tab_Conflict (40.3) |
| `unreadable`   | Enter Cross_Tab_Conflict (40.3)                                                                                                                                                   | Enter Cross_Tab_Conflict (40.3) |
| `removed`      | Enter Cross_Tab_Conflict (40.3)                                                                                                                                                   | Enter Cross_Tab_Conflict (40.3) |

**Conflict state (40.3, 40.6, 40.8, 40.9).** In-memory data and Unsaved_Changes are kept unchanged. A persistent banner is shown on every application page: "Data was changed in another tab. Your changes in this tab are not saved." with exactly two controls, **Load latest data** and **Replace saved data with this tab's version**. The banner text is announced once through the assertive live region (40.9). Further local changes are applied in memory; `schedule()` only records `pending`; `flush()`, `pagehide`, and the pre-write check write nothing (40.6). A newer write by another tab replaces `incoming` and keeps the banner (40.8). When `conflict.notice === 'backupFailed'` the banner additionally shows the message "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." (40.4, 40.5); both controls stay available.

**Load latest data (40.4).** Re-read the currently stored value (not the cached `incoming`, so the newest value wins, 40.8):

- valid snapshot → `dataReplaced(snapshot, 'external')` in a single state update (closes forms through `dataGeneration`, clears the Working_Scenario);
- no stored value → load Demo_Data (and write the Demo_Data snapshot as on first launch, DP-14);
- unreadable → apply 21.3 and 21.4: copy the raw value to `plugwise:snapshot-backup`, then load Demo_Data, write the Demo_Data snapshot (DP-14), and show the unreadable-data message. **If that backup write throws**, leave the stored value unchanged, write nothing (neither key), keep the Cross_Tab_Conflict unresolved (the unreadable stored value is not overwritten), keep persistence suspended while the conflict remains unresolved (40.6), and set `conflict.notice = 'backupFailed'` (D-26). The banner shows "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." with the export action when `canExport` (valid in-memory data exists, §7.1); otherwise it omits the export action and that sentence. No Session_Lock is created and no Demo_Data is loaded (40.4, 40.11).

After a successful load, discard `pending` and this tab's other Unsaved_Changes, set `lastKnownRaw` to the value now stored, end the conflict, clear any `notice`, remove the banner, and resume persistence (40.4).

**Replace saved data with this tab's version (40.5).** The control opens a Confirmation_Dialog stating that the data saved by the other tab will be replaced and lost. Confirm → re-read the stored value; if it is unreadable, first copy it unmodified to `plugwise:snapshot-backup` (21.3); then write this tab's complete Application_Snapshot immediately (no debounce); set `lastKnownRaw` to the written string; end the conflict and remove the banner. If the snapshot write fails, criterion 20.5 applies (status `failing`, persistent warning). **If the backup of an unreadable stored value throws**, the controller leaves the stored value unchanged, writes nothing, returns `{ ok: false, reason: 'backupFailed' }`, and the tab stays in the Cross_Tab_Conflict, unresolved, with persistence still suspended (40.6) and `conflict.notice = 'backupFailed'` (message and `canExport` rule as above, D-26); it does not enter a Session_Lock (40.5, 40.11). Cancel or Escape → close the dialog, stay in the conflict state, write nothing.

The confirmed path is the only way this tab overwrites a value it did not last read or write (40.7).

**Explicit exception to the write timing of 20.1 and 20.7 (D-19).** Criteria 20.1 and 20.7 normally require a write within 1 s of every change. While a Cross_Tab_Conflict is unresolved, this tab writes nothing to the Application_Snapshot key (40.6); the banner states that this tab's changes are not saved. (The second exemption of 20.1 and 20.7, the Session_Lock, is implemented by not having a controller at all, §7.11.)

**State interplay.** A tab with `status: 'failing'` holds unwritten `pending` data, so a foreign write always puts it into conflict. A tab with `status: 'unavailable'` (21.7) cannot read storage and does not detect changes.

**Residual risk.** LocalStorage has no compare-and-swap. Two tabs can both pass the pre-write check within the same few microseconds and write in sequence. The losing tab then receives the winner's `storage` event and enters the conflict state. Data in memory in both tabs is still intact, so no change is lost without the user seeing the banner.

States are combinations of `PersistenceState` (§7.1). The diagram covers a normal session only; a Session_Lock is not a state of this machine (§7.11).

```mermaid
stateDiagram-v2
  [*] --> ok
  ok --> ok: local change → debounced write (stored == lastKnownRaw)
  ok --> ok: valid incoming & no Unsaved_Change → load, notice (40.2)
  ok --> conflict: valid incoming & Unsaved_Change (40.3)
  ok --> conflict: unreadable or removed incoming (40.3)
  ok --> conflict: pre-write check finds foreign value (40.7)
  failing --> conflict: foreign value detected (pending data is unsaved)
  conflict --> conflict: local change (memory only, no write, 40.6)
  conflict --> conflict: newer foreign write (banner stays, 40.8)
  conflict --> confirmReplace: "Replace saved data with this tab's version"
  confirmReplace --> conflict: Cancel / Escape (no write)
  confirmReplace --> ok: Confirm → backup if unreadable → write succeeds (40.5)
  confirmReplace --> failing: Confirm → snapshot write throws (20.5)
  confirmReplace --> conflict: Confirm → backup of unreadable value throws, value left in place, notice shown, no lock (40.5, 40.11)
  conflict --> ok: "Load latest data" (40.4)
  conflict --> conflict: "Load latest data" over unreadable value, backup throws → notice, nothing written (40.4)
  ok --> failing: setItem throws
  failing --> ok: later write succeeds (20.8)
```

#### 7.10.1 Owner Decisions on the Controller Boundary (OD-21 to OD-28)

- **OD-21 — `PersistenceHost` is injected and late-bound (Task 18.3).** `PersistenceControllerDeps.host` is a `PersistenceHost` declared in `src/services/persistence-controller.ts`, because `services` may not import `src/app` at runtime. It has exactly three members: `hasUnsavedChanges(): boolean` (registered Unsaved_Change sources, §6.5 sources 2 to 4; the controller adds its own `pending`), `getData(): PersistedData` and `applyExternalData(data, notice): void` (one `dataReplaced` update with origin `'external'`). The host must read the latest state on every call and must not hold a snapshot taken at construction.
- **OD-22 — `visibilitychange` is registered on `document`.** `attachWindowListeners(win)` adds `visibilitychange` to `win.document` and `storage`, `pagehide` and `pageshow` to `win`. Hidden flushes (DP-15); visible only runs the cross-tab check and writes nothing. The cleanup removes each listener from the target it was added to. A Session_Lock has no controller and so installs no listener.
- **OD-23 — `canExport` does not depend on a controller.** `canExport(data: PersistedData): boolean` is a pure function in `src/domain/serialization/snapshot.ts`. It builds a snapshot with a fixed placeholder timestamp, runs `validateSnapshot`, and returns false for invalid data or if building throws. It is not a member of `PersistenceController` or of `PersistenceState`. The banner and the locked session call it with `AppState.data`. It is true in a normal-session conflict while that data is valid.
- **OD-24 — Backup and conflict behavior follows the Task 18.3 decisions.** When a stored value is unreadable, its raw copy is written to the backup key before `loadLatest()` or a confirmed replace replaces it. If that backup write fails, the stored value stays byte-identical, neither key is written, the conflict stays unresolved with `notice = 'backupFailed'`, persistence stays suspended (40.6), and no Session_Lock is created (40.11).

- **OD-25 — A different incoming value resets the conflict notice (Task 18.4).** While a Cross_Tab_Conflict is active, a newer incoming value that differs from the current one (different kind or different raw string) replaces `incoming` and resets `notice` to `null`, because a `backupFailed` notice describes the previous stored value (40.8). An identical incoming value changes nothing: the state object keeps its identity and no subscriber is notified.
- **OD-26 — A replace outside a conflict returns `noConflict` without any storage operation (Task 18.4).** `replaceSavedDataWithThisTab()` while `conflict === null` returns `{ ok: false, reason: 'noConflict' }` and performs no storage call (no read, no write, no removal), no timer change, no state change (the state object keeps its identity) and no subscriber notification. `ReplaceOutcome` has the reasons `quota`, `unavailable`, `serialization`, `backupFailed` and `noConflict`; `noConflict` is returned only in this case. `'unavailable'` keeps meaning that storage cannot be accessed (an `unavailable` fresh read per OD-27, or a non-quota write failure), so the reason alone separates "not in conflict" from storage failures. The shell calls replace only from the conflict banner, so it treats `noConflict` as a no-op.
- **OD-27 — A replace whose fresh read is `unavailable` is rejected (Task 18.4).** A confirmed replace first reads the stored value. If that read is `unavailable`, the controller returns `{ ok: false, reason: 'unavailable' }` (the stored value cannot be accessed, which is what the reason means). It writes neither the snapshot key nor the backup key and removes nothing. `lastKnownRaw`, `conflict` (including `incoming` and `notice`), `pending`, the host's in-memory data and `status` are unchanged, and no state notification is sent. A later retry or flush behaves as before once the storage is readable.
- **OD-28 — Unverifiable storage is never safe to overwrite (Task 18.4).** The controller overwrites the snapshot key only after it has observed the stored value (read it, or compared its raw string), so that the overwritten value is known and, when unreadable, backed up first. If the stored value cannot be read, no overwrite is made on the user's confirmation alone. OD-27 applies this rule to the confirmed replace.

#### 7.11 Startup Recovery Screen versus Cross-Tab Conflict — D-22 (Task 0 refinement)

Two different protections guard unreadable or foreign data. They must not be merged: they have different triggers, UI, actions, and persistence rules (40.11).

| Aspect                         | Recovery_Screen with Session_Lock (21.6, 21.10, 21.11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Cross_Tab_Conflict (Requirement 40)                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trigger                        | At startup the stored value is unreadable (21.3) and the automatic backup write fails                                                                                                                                                                                                                                                                                                                                                                                                                                         | Another tab changed the stored data while this tab has an Unsaved_Change, or the stored value became unreadable or was removed (40.3)                                                                                                                                                                                    |
| Where shown                    | Replaces the whole application shell and all pages (own `main`, one `h1`); the URL hash is neither read nor changed                                                                                                                                                                                                                                                                                                                                                                                                           | Persistent banner on every application page; the shell and pages stay                                                                                                                                                                                                                                                    |
| Data in memory                 | None. No Appliance, Settings, or Scenario is loaded and Demo_Data is not loaded until the user acts. After "Load Demo Data": Demo_Data (`isDemoData` and `isExampleTariff` true), in memory only                                                                                                                                                                                                                                                                                                                              | This tab's own data and Unsaved_Changes, unchanged                                                                                                                                                                                                                                                                       |
| Actions offered                | One action on the Recovery_Screen: "Load Demo Data". No export action on that screen, no replace action, no navigation (after loading, the normal pages and their export controls are available)                                                                                                                                                                                                                                                                                                                              | "Load latest data" and "Replace saved data with this tab's version"                                                                                                                                                                                                                                                      |
| Export offered                 | The Recovery_Screen itself: no (no valid data exists to export). After "Load Demo Data", exports stay available in the locked session (Settings → Your data → Export, and the 20.5 banner), because valid in-memory data exists and exporting writes no storage (21.11(i))                                                                                                                                                                                                                                                    | Yes, through the normal application controls and the banner (`canExport` rule after a mid-session backup failure, §7.1)                                                                                                                                                                                                  |
| Confirmation                   | None. Activating "Load Demo Data" is the confirmation; no Confirmation_Dialog                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Confirmation_Dialog for "Replace…" (40.5); "Load latest data" has none                                                                                                                                                                                                                                                   |
| Persistence rules              | Session_Lock: no write to the snapshot key or the backup key, on any trigger (timer, `pagehide`, import, reset); no storage, visibility, or `pagehide` handling; no controller exists (21.11)                                                                                                                                                                                                                                                                                                                                 | Writes to the snapshot key are suspended until the conflict is resolved, then resume (40.6); detection stays active                                                                                                                                                                                                      |
| Ends when                      | PlugWise is reloaded (which retries the startup backup)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The user chooses "Load latest data" or confirms "Replace…" (40.4, 40.5)                                                                                                                                                                                                                                                  |
| Warnings afterwards            | After "Load Demo Data": the persistent 20.5 warning and the exact 21.10 message (see "Messages about loss of changes")                                                                                                                                                                                                                                                                                                                                                                                                        | None; the banner is removed. A mid-session backup failure keeps the conflict and shows its message instead (40.4, 40.5), without a Session_Lock                                                                                                                                                                          |
| Messages about loss of changes | After "Load Demo Data": the exact 21.10 message "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data."; after an import or reset completes, the 21.11(ii) text "This change is not saved and will be lost when the session ends unless you export your data." in addition to the 24.3 / 26.7 message; the import and reset Confirmation_Dialogs state that the result will not be saved in this session (21.11(iii)) | Banner text "Data was changed in another tab. Your changes in this tab are not saved."; after a mid-session backup failure also the 40.4 message "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." (export action and that sentence only while valid in-memory data exists) |
| Live region                    | Recovery_Screen explanation announced once, assertive, when displayed (33.8)                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Banner text announced once, assertive (40.9); the 40.2 notice is polite                                                                                                                                                                                                                                                  |
| Requirement IDs                | 21.3, 21.6, 21.10, 21.11, 20.1, 20.7, 33.10, 37.13                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 40.1–40.10, 20.1, 20.7, 37.13(d)(e)                                                                                                                                                                                                                                                                                      |

A Cross_Tab_Conflict cannot arise in a Session_Lock (40.11), because the locked session has no controller and no listener. A mid-session backup failure (40.4, 40.5) never creates a Session_Lock.

**Startup flow in code.**

```ts
// src/services/bootstrap.ts
export function bootstrap(deps: BootDeps): BootResult; // §7.4; kind 'recovery' when the backup throws (21.6)
// src/services/locked-session.ts
export function startLockedSession(deps: Pick<BootDeps, 'clock' | 'newId'>): AppState;
//   returns { data: DEMO_DATA (isDemoData true, settings.isExampleTariff true, 26.4), dataOrigin: 'startup',
//             dataGeneration: 0, working: EMPTY_WORKING, persistence: 'sessionLocked' }
//   No StorageLike parameter: it cannot touch storage. main.tsx renders the app with SessionPersistence { mode: 'locked' }.
```

`startLockedSession()` is called by the Recovery_Screen's "Load Demo Data" handler (21.10). The locked app shows the persistent 20.5 warning (derived from `persistence === 'sessionLocked'`) and the exact message "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data." (21.10) in the global banner area. Import (24.2) and reset (26.2) work in memory only (21.11), exports stay available (21.11(i)), and the Settings storage notice and the 20.5 warning stay visible.

**Approved decisions (D-26).** The four judgment calls of the Task 0 refinement (A-33 a–d) are now confirmed as decision D-26, not pending. The design implements them as follows:

| Decision                                                                                                                                                                                                                                          | Implemented as                                                                                                                                                                                            | Where             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| (1) A Session_Lock has no controller and no listeners; the locked tab never writes either key                                                                                                                                                     | No `PersistenceController`, no `usePersistenceSync`, no `storage`/`pagehide`/`visibilitychange` handler; no conflict handling, banner, "Load latest data", or "Replace…" exists while it is active        | §7.1, §7.11       |
| (2) A backup failure during an unresolved Cross_Tab_Conflict keeps the conflict unresolved, does not overwrite the unreadable stored value, keeps persistence suspended (40.6), and shows the export action only when valid in-memory data exists | `conflict.notice = 'backupFailed'`; banner `canExport` rule; no Session_Lock                                                                                                                              | §7.1, §7.10       |
| (3) Activating "Load Demo Data" is the explicit confirmation; no Confirmation_Dialog                                                                                                                                                              | Single button handler                                                                                                                                                                                     | §8.2              |
| (4) Import and reset stay available in memory in a Session_Lock; nothing is persisted; the UI communicates that changes are lost when the session ends unless exported                                                                            | Reducer works; no sync hook mounted; `isSessionLocked` (derived from `AppState.persistence`) adds the 21.11(ii) text to the success messages and the 21.11(iii) statement to the import and reset dialogs | §6.1, §8.2, §7.11 |

---

### 8. Frontend Component Architecture

#### 8.1 Component Tree

```mermaid
flowchart TB
  Main[main.tsx: bootstrap → BootResult] -->|"kind recovery (21.6)"| RootEB0[RootErrorBoundary 28.5]
  RootEB0 --> Rec["RecoveryScreen: own main, one h1<br/>action Load Demo Data only (21.10)"]
  Rec -. "startLockedSession()" .-> Provider
  Main -->|"kind ready"| RootEB[RootErrorBoundary 28.5]
  RootEB --> Provider[AppStateProvider<br/>SessionPersistence normal or locked]
  Provider --> Live[LiveAnnouncerProvider 33.8]
  Live --> Shell[AppShell]
  Shell --> Skip[SkipLink]
  Shell --> Header[AppHeader + PrimaryNav ≥768px / CompactNav <768px]
  Shell --> Banners[GlobalBanners: persistence, recovery, cross-tab]
  Shell --> MainEl["main#main-content"]
  MainEl --> PageEB[PageErrorBoundary key=route 28.1, 28.4]
  PageEB --> Outlet[RouteOutlet]
  Outlet --> Dash[DashboardPage]
  Outlet --> Appl[AppliancesPage]
  Outlet --> Sim[SimulatorPage]
  Outlet --> Scen[ScenariosPage]
  Outlet --> Set[SettingsPage]
  Outlet --> NF[NotFoundPage]
```

`main.tsx` renders `RecoveryScreen` instead of the tree below when `bootstrap()` returns `{ kind: 'recovery' }` (§7.4). The Recovery_Screen is not inside `AppShell`: it has no navigation, no banners, and no router (the URL hash is neither read nor changed while it is shown, 21.6). After "Load Demo Data" the same root element renders the tree below with `persistence: 'sessionLocked'` and `SessionPersistence { mode: 'locked' }`.

#### 8.2 Pages and Responsibilities

| Page / component                                               | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Data it reads                                                                                                             | Local state                                       |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `AppShell`                                                     | Layout, navigation, banners (`GlobalBanners`: persistence warning with no dismiss control (20.5), which is also shown whenever `AppState.persistence === 'sessionLocked'`; the exact message of 21.10 in a locked session, "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data." (announced assertively, §11.5); unreadable-data message of 21.4; `CrossTabConflictBanner` in a normal session only), `main` landmark, route → page, Working_Scenario clearing on leaving `#/simulator`                                                                                                                                                                                                                                                                                                                                                                                                                                                          | route, `SessionPersistence`, persistence state (`status`, `conflict`; absent in a locked session), `AppState.persistence` | —                                                 |
| `RecoveryScreen` (`src/components/layout/recovery-screen.tsx`) | Shown by `main.tsx` in place of the app shell when startup recovery fails to back up unreadable stored data (21.6). One `main` landmark, exactly one `h1` ("Saved data could not be read"), document title "Saved data could not be read — PlugWise" (differs from the six page titles, 33.10). States that the saved data could not be read and could not be backed up and was left in place, and that Demo Data, if loaded, exists in memory only and will not be saved in this session. Contains exactly one action, **Load Demo Data**; no export action (the screen itself has none because no valid data exists; exports are available once Demo_Data is loaded, 21.11(i)), no navigation, no "Replace saved data with this tab's version" action, no Confirmation_Dialog (activation is the explicit confirmation, 21.10, D-26). The explanation is announced once through the assertive live region when displayed (33.8). Whatever the URL hash is, it is neither read nor changed. The handler calls `startLockedSession()` (§7.11).             | `BootResult` only                                                                                                         | —                                                 |
| `CrossTabConflictBanner` (`cross-tab-conflict-banner.tsx`)     | Normal sessions only; never mounted in a locked session (40.11). Shown on every page while `conflict !== null` (40.3). Controls: "Load latest data" and "Replace saved data with this tab's version"; Replace opens `ReplaceSavedDataDialog` (40.5). When `conflict.notice === 'backupFailed'` the conflict stays unresolved, persistence stays suspended (40.6), and it also shows "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." with an export action only while `canExport` (valid in-memory data exists, §7.1); otherwise it omits the export action and that sentence (40.4, 40.5, D-26). Announces the banner text once through the assertive live region (40.9).                                                                                                                                                                                                                                                                                                                                   | persistence state                                                                                                         | —                                                 |
| `DashboardPage`                                                | `SummaryCards` (total energy with period, total cost, count, highest consumer — 13.1–13.4), `ExampleTariffNotice` with link to Settings (7.6), `DemoDataLabel` (13.13), `Disclaimer` (12.2), `ConsumptionRanking` table (13.6), `CategoryDistribution` table (13.7), `DashboardCharts` (14.x), `QuickSimulationLink` (13.9, 13.11), empty state (13.8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `useBaselineSummary`, settings, demo flag                                                                                 | —                                                 |
| `AppliancesPage`                                               | `ApplianceList` table (5.1, 5.5), `FormulaReveal` (`<details><summary>`, 5.4), `DemoDataLabel` (26.9), row actions Edit/Duplicate/Delete, `ApplianceFormDialog`, `DeleteApplianceDialog`, limit message (1.9), empty state (5.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | appliances, summary                                                                                                       | open dialog, target id                            |
| `ApplianceFormDialog`                                          | Seven labeled fields (1.1), category select with the six values plus an empty placeholder for new Appliances (1.3, DP-35), nominal-power help text (12.3), submit guard (1.8), errors (6.12, 6.13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | settings (prefill 1.2)                                                                                                    | `ApplianceDraft`, field errors, `hasSubmittedRef` |
| `SimulatorPage`                                                | `SimulatorTable` (one memoized row per Appliance: name, power as text, hours, days, quantity, "Include in simulation" checkbox — 15.2, 15.14), `ComparisonSummary` (16.1–16.3, 16.8, 12.4–12.7; rendered only when `useSimulatorView()` is `ready`), `InvalidInputsNotice` (shown in place of every simulated value while `useSimulatorView()` is `invalidInputs`: Baseline totals stay, the text "Fix the highlighted inputs to see the comparison." replaces the simulated values, 16.10), `UnavailableNotice` (shown while `useSimulatorView()` is `unavailable`: no simulated or Baseline-derived value, only the text "Perhitungan belum dapat dilakukan. Periksa kembali data dan pengaturan Anda.", OD-20), "Reset simulation", "Save as new scenario" and "Update scenario" (disabled while inputs are invalid or the view is `unavailable`, with "Fix the highlighted inputs before saving." next to them, 15.12; "Update scenario" names the linked Scenario, 15.15, and opens `UpdateScenarioDialog`, 15.16), `Disclaimer`, empty state (15.11) | appliances, settings, working, `useSimulatorView`                                                                         | row raw text (keyed by `resetCounter`)            |
| `ScenariosPage`                                                | `ScenarioList` (17.7, sorted per DP-8) with "Open in Simulator" on every Scenario (15.17) / Rename / Delete / Compare checkbox, `CreateScenarioDialog` (17.1), `RenameScenarioDialog`, `DeleteScenarioDialog` (17.5), `ComparisonView` section (18.x, A-31), limit message (17.13), empty states (17.8, 18.9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | scenarios, `useScenarioComparisons`                                                                                       | selected ids (ordered, DP-29), dialogs            |
| `SettingsPage`                                                 | `SettingsForm` (7.1, 7.2, 8.x) with `TariffStatus` (7.11), `ExampleTariffNotice` + "Confirm tariff" (7.6, 7.13), `StorageNotice` (20.6), `DataManagement` (export/import/reset, §7.7–7.9; Export is enabled in a locked session too, 21.11(i)). `isSessionLocked` (= `AppState.persistence === 'sessionLocked'`, read through `useSessionLocked()` in `src/app/hooks/use-session-locked.ts`, never from storage) is passed to `DataManagement`, `ImportConfirmDialog`, and `ResetConfirmDialog`. When true: the import and reset success messages (24.3, 26.7) get the extra text "This change is not saved and will be lost when the session ends unless you export your data." (21.11(ii), polite announcement), and `import-confirm-dialog` / `reset-confirm-dialog` add a statement that the result will not be saved in this session (21.11(iii)). No backup controls (21.9, D-18)                                                                                                                                                                    | settings, scenarios, appliances                                                                                           | `SettingsDraft`, errors, save message             |
| `NotFoundPage`                                                 | "Page not found" + link to `#/dashboard` (27.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                                         | —                                                 |

**Calculator:** there is no separate calculator page; the five-item navigation is fixed by 27.1. The calculator is the per-Appliance energy and cost columns in the Appliance list (5.1, 5.5) plus the formula reveal (5.4), and the totals on the Dashboard.

#### 8.3 Shared Components (`src/components/shared/`)

| Component                                                                                                    | Key behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Modal`                                                                                                      | Portal into `#modal-root`; `role="dialog"`, `aria-modal="true"`, `aria-labelledby` = heading id (33.5); sets `inert` on `#app-root` while open; Tab/Shift+Tab wrap; Escape → `onCancel`; initial focus target prop; returns focus to opener or fallback (33.12). Scrollable body with `max-height: 100dvh` at < 768 px (34.7). **DP-22:** custom modal instead of native `<dialog>` because 33.5 requires Tab wrapping inside the dialog (native modal dialogs let focus leave to browser UI) and jsdom's `<dialog>` support is incomplete for integration tests. |
| `ConfirmDialog`                                                                                              | `Modal` with message, confirm (destructive style), cancel, optional extra action (export-first). Initial focus on Cancel for destructive actions.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `FormField`                                                                                                  | Label, input slot, help text, error; wires `id`, `aria-describedby` (help + error), `aria-invalid` (33.6).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `DecimalInput` / `IntegerInput`                                                                              | `type="text"`, `inputMode="decimal"` / `"numeric"`, `autoComplete="off"`; raw string value; unit in the label ("Power (W)"). Avoids `type="number"` because it rejects `,` in some browsers, changes on mouse wheel, and returns `''` for partial input.                                                                                                                                                                                                                                                                                                          |
| `SelectInput`, `Checkbox`, `Button`, `IconButton` (requires `label` prop → `aria-label`, 33.7), `LinkButton` | Minimum 24 × 24 CSS px hit area (34.3); primary buttons 40 px tall.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `DisplayValue`                                                                                               | Renders `FormattedValue` (§4.6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `EstimateLabel`, `Disclaimer`, `ChangeIndicator`, `SavingsValue`                                             | Shared wording, one source for every page. `ChangeIndicator({ difference, kind })` calls `classifyDifference` and renders an icon with the accessible name "Decrease", "Increase", or "No visible change" plus text (16.8, 18.4). `SavingsValue({ saved, kind })` calls `changeLabel` and renders "Estimated savings" (with the 12.7 note in the same container), "Estimated increase" (absolute value), or "No visible change" (12.4, 12.6, D-23); neither component rounds on its own.                                                                          |
| `EmptyState`, `Banner` (`tone: info                                                                          | warning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | error`, optional actions, `persistent`), `LiveAnnouncer` (polite + assertive regions mounted at startup) |     |
| `ScrollRegion`                                                                                               | `role="region"`, `aria-label`, `tabIndex={0}`, `overflow-x: auto` for tables (34.5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `PageHeading`                                                                                                | The page's single `h1` with `tabIndex={-1}` and a ref used for focus after navigation (DP-20).                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `RootErrorBoundary`, `PageErrorBoundary`                                                                     | Class components (the only exception to "function components only", because React has no hook for error boundaries; documented in code and in the steering edit of §15.6).                                                                                                                                                                                                                                                                                                                                                                                        |

#### 8.4 States per Page

| State                   | Treatment                                                                                                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Startup                 | Synchronous validation before render (21.1); no spinner. When the backup of unreadable data fails, the full-page Recovery_Screen replaces the shell until the user activates "Load Demo Data" (21.6, 21.10).                                       |
| Empty                   | `EmptyState` with the required control (5.3, 13.8, 15.11, 17.8, 18.9); disclaimers remain (12.2); charts replaced by text (14.5).                                                                                                                  |
| Error                   | Field errors inline; page fallback (28.1); export/import errors in banners; OOR values show the out-of-range text and the limit message in the same card (39.3).                                                                                   |
| Confirmation            | `ConfirmDialog` for delete Appliance (3.1), delete Scenario (17.5), import (24.1), reset (26.1), update Scenario (15.16), replace saved data with this tab's version (40.5; exists only in normal sessions, a locked session has no such control). |
| Invalid Simulator input | Per-field errors; comparison replaced by "Fix the highlighted inputs to see the comparison."; save controls disabled with "Fix the highlighted inputs before saving." (15.6, 15.12, 16.10).                                                        |
| Notices                 | Demo label (13.13, 26.9), example tariff (7.6), persistence (20.5), unreadable-data message (21.4), locked-session message (21.10), cross-tab notice and conflict banner (40.2, 40.3) with the mid-session backup-failure message (40.4, 40.5).    |

#### 8.5 Charts (Req 14) — DP-24 (A-30)

- Three horizontal `BarChart`s from Recharts 3: energy by Appliance (14.1), estimated cost by Appliance with share labels (14.2), energy by category (14.3). Horizontal bars keep long names readable at 320 px and avoid the pie-chart problem of tiny slices.
- Data comes from `buildChartData(summary)` (pure, domain), which reuses the summary values so chart, ranking, and totals agree (14.4). Order = ranking order; category order = descending energy, ties by canonical category order (DP-8).
- Each data point is labelled with a visible axis label `"1. AC"` (rank prefix disambiguates duplicate names, A-30) and a value label formatted by the Formatter (14.7, 14.8). Cost share when total cost is 0 → Not_Applicable_Indicator.
- Each chart is a `<figure>` with a visible `<figcaption>` title such as "Estimated energy by appliance (kWh)" (12.5, 14.7). The SVG wrapper is `aria-hidden="true"` with Recharts `accessibilityLayer={false}`; the text alternative is a visually hidden `<table>` with caption, names, values, and units (14.6). This avoids a focusable SVG inside `aria-hidden`.
- Chart height = `max(160, 32 × points)` px inside a vertical `ScrollRegion` for large datasets.
- OOR values (category totals or costs): the point is omitted from the chart, the table row shows the out-of-range text, and the chart caption area shows the limit message (DP-27, A-59).
- Bundle: Recharts is the largest dependency. **DP-25:** measure initial gzip JS after the first build; if it exceeds 350 KB (31.4), load `DashboardCharts` with `React.lazy` (chunks come from the hosting origin, allowed by 32.1). Do not split preemptively.

#### 8.6 Visual Design Direction (FR-1, FR-2)

Dark-first only (**DP-32**). Tokens live in `src/styles/index.css` through Tailwind v4 `@theme`; `tailwind.config.js` is deleted when FR-1 is fixed because v4 ignores it.

```css
@import 'tailwindcss';

@theme {
  --color-surface-0: #0b1017; /* page background */
  --color-surface-1: #151a2c; /* cards */
  --color-surface-2: #1f2540; /* inputs, raised rows */
  --color-line: #3a3f5e; /* decorative dividers only (not used for meaning) */
  --color-line-strong: #8581ab; /* input and control borders */
  --color-ink: #f1f5f9; /* body text */
  --color-ink-muted: #a7b3c2; /* secondary text */
  --color-primary: #f5b301; /* lantern amber */
  --color-on-primary: #111827; /* text on amber */
  --color-accent: #a78bfa; /* spectral violet */
  --color-danger: #ff7b72;
  --color-success: #4ade80;
  --color-focus: #ffd166;
}

@utility card {
  border-radius: 0.75rem;
  border: 1px solid var(--color-line);
  background-color: var(--color-surface-1);
  padding: 1.5rem;
}
```

Contrast ratios (computed with the WCAG relative-luminance formula):

| Foreground                      | on surface-0 | on surface-1 | on surface-2 | Use                              | Requirement           |
| ------------------------------- | ------------ | ------------ | ------------ | -------------------------------- | --------------------- |
| ink `#f1f5f9`                   | 17.42        | 15.76        | 13.72        | text                             | ≥ 4.5                 |
| ink-muted `#a7b3c2`             | 8.97         | 8.12         | 7.07         | secondary text                   | ≥ 4.5                 |
| primary `#f5b301`               | 10.29        | 9.32         | 8.11         | links, chart bars, icons         | ≥ 4.5 / ≥ 3           |
| accent `#a78bfa`                | 7.01         | 6.35         | 5.52         | chart bars, info                 | ≥ 4.5 / ≥ 3           |
| danger `#ff7b72`                | 7.57         | 6.85         | 5.96         | error text                       | ≥ 4.5                 |
| success `#4ade80`               | 10.95        | 9.91         | 8.63         | decrease indicator               | ≥ 4.5                 |
| line-strong `#8581ab`           | 5.20         | 4.71         | 4.10         | input borders                    | ≥ 3 (33.2)            |
| focus `#ffd166`                 | 13.23        | 11.98        | 10.43        | 2 px focus ring with 2 px offset | ≥ 3 (33.4)            |
| on-primary `#111827` on primary | 9.57         | —            | —            | primary button text              | ≥ 4.5                 |
| line `#3a3f5e`                  | 1.86         | 1.69         | 1.47         | decorative only                  | not a meaning carrier |

The focus ring uses `outline: 2px solid var(--color-focus); outline-offset: 2px`, so the adjacent color is always a surface color, including on amber buttons. Amber and violet have only 1.47:1 between each other, so they are never used as the only distinction between adjacent chart series; each chart has one series and text labels (33.11). A unit test recomputes this table from the token values so palette edits cannot silently break contrast.

FR-2: the undefined `.card` class is replaced by the `@utility card` above; the placeholder `App.tsx` is replaced entirely.

---

### 9. Routing and Navigation — DP-2, DP-20

#### 9.1 Router Hook (`src/app/router/`)

```ts
export const ROUTES = ['dashboard', 'appliances', 'simulator', 'scenarios', 'settings'] as const;
export type RouteId = (typeof ROUTES)[number];
export type RouteMatch =
  { kind: 'page'; route: RouteId } | { kind: 'notFound' } | { kind: 'redirectToDashboard' };

const isRouteId = (s: string): s is RouteId => (ROUTES as readonly string[]).includes(s);

/** Pure; unit-tested in the Node project. */
export function parseHash(hash: string): RouteMatch {
  if (hash === '' || hash === '#' || hash === '#/') return { kind: 'redirectToDashboard' }; // 27.8
  const match = /^#\/([a-z]+)$/.exec(hash);
  const segment = match?.[1];
  return segment !== undefined && isRouteId(segment)
    ? { kind: 'page', route: segment }
    : { kind: 'notFound' };
}

export function useHashRoute(): RouteMatch; // useSyncExternalStore(subscribe 'hashchange', () => location.hash)
```

- Redirect (27.8): `history.replaceState(history.state, '', '#/dashboard')` (no new entry, `history.length` unchanged), then notify subscribers manually because `replaceState` does not fire `hashchange`. Done once in `bootstrap` before the first render, and again in the `hashchange` handler.
- Navigation items are real `<a href="#/appliances">` elements. Activating one changes only the hash, adds one history entry, and sends no document request (27.5). Back/forward fire `hashchange` and re-render (27.6).
- Activating the link of the current page: the HTML navigation algorithm treats a same-URL fragment navigation as a replace, so no history entry is added; the router does nothing (**DP-20**, A-53).
- `aria-current="page"` on exactly one item for primary pages; none on the not-found page (27.2). Non-color cue: 3 px amber bottom bar plus `font-weight: 600`.
- Document titles (27.7): `Dashboard — PlugWise`, `Appliances — PlugWise`, `Simulator — PlugWise`, `Scenarios — PlugWise`, `Settings — PlugWise`, `Page not found — PlugWise`. During a page error fallback, the page's title and `aria-current` stay (**DP-20**, A-54).
- Focus after in-app navigation (not initial load): move focus to the page `h1` (`tabIndex=-1`) and scroll to top, so screen-reader users hear the new page and keyboard users start at its top (**DP-20**, A-37).
- Leaving `#/simulator` dispatches `workingCleared` from the shell's route-transition effect (27.5).
- **Normalization (DP-20, A-52):** strict and case-sensitive. `#/Dashboard`, `#/dashboard/`, `#dashboard`, `#/simulator?x=1`, `#/scenarios/abc` → not found; the unknown hash is kept in the address bar so the user sees what failed. Trade-off: lenient matching is friendlier but makes "which URLs exist" fuzzy and complicates 27.4 tests.

**Why not a router library:** five static routes, no params, no nested layouts, no data loading. A library adds bundle weight against 31.4 and its own history semantics to test against 27.5–27.8. The hook is about 50 lines with full unit coverage.

---

## Error Handling

Form validation and error handling (design section 10).

### 10.1 Two-Layer Validation

1. **Draft layer** (`validateApplianceDraft`, `validateSettingsDraft`, `validateOverrideInput`, `validateScenarioMetaDraft`): input is text. Trims `name`/`description` (DP-7), parses numbers with `parseDecimalInput` (§10.2, D-16), then calls the value layer. Errors for unparsable text are reported here (6.11).
2. **Value layer** (`validateAppliance`, `validateSettings`, `validateOverride`, `validateScenarioMeta`, `validateSnapshot`, `validateExportDocument`): input is `unknown`. Numbers must be `typeof 'number'`; a string `"500"` is a type error (23.10). Used by calculators, the loader, the importer, and cross-tab loading.

Both layers return one message per failing field and no entry for passing fields (6.16, 8.8).

### 10.2 Decimal Input Parsing — DP-6 (A-26, finalized as D-16)

```ts
export type DecimalInputErrorKind =
  'required' | 'notANumber' | 'ambiguousNumber' | 'notWholeNumber' | 'tooManyDecimalPlaces';
export type DecimalInputResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly kind: DecimalInputErrorKind; readonly message: string };

export const DECIMAL_TEXT = /^[0-9]+([.,][0-9]+)?$/; // Glossary Decimal_Text
export const AMBIGUOUS_GROUPED = /^[1-9][0-9]{0,2}[.,][0-9]{3}$/; // 6.11 step 3

export function parseDecimalInput(
  raw: string,
  options: { readonly isInteger: boolean; readonly fieldLabel: string }
): DecimalInputResult;
```

`parseDecimalInput` lives in `src/domain/validation/decimal-input.ts` and is used by the Appliance_Form, Settings_Manager, and Simulator for `powerWatts`, `hoursPerDay`, `daysPerPeriod`, `quantity`, `tariffPerKwh`, and `billingPeriodDays` (6.11). It trims leading and trailing whitespace, then applies these checks in this order and reports only the first failing check for that field (6.11, D-16):

| Step | Check                                                                                                                                                                                                                                    | Error kind             | Message (example for "Power (W)")                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Trimmed text is empty                                                                                                                                                                                                                    | `required`             | "Power (W) is required."                                                                                                                 |
| 2    | Text is not Decimal_Text `^[0-9]+([.,][0-9]+)?$` (sign, exponent such as `1e3`, internal space such as `1 000`, more than one separator such as `1.234,56`, leading or trailing separator such as `.5` or `5.`, letters such as `12abc`) | `notANumber`           | "Power (W) must be a number, for example 7,5 or 7.5."                                                                                    |
| 3    | Text matches `^[1-9][0-9]{0,2}[.,][0-9]{3}$` (for example `1.500`, `1,500`, `12.345`)                                                                                                                                                    | `ambiguousNumber`      | "Power (W) is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half." |
| 4    | Integer field (`daysPerPeriod`, `quantity`, `billingPeriodDays`) and the text contains a separator                                                                                                                                       | `notWholeNumber`       | "Quantity must be a whole number."                                                                                                       |
| 5    | More than 2 digits after the separator                                                                                                                                                                                                   | `tooManyDecimalPlaces` | "Power (W) can have at most 2 decimal places."                                                                                           |
| 6    | Replace the separator with `.`, convert with `Number(...)`, then apply the range rules of 6.4–6.9 and 8.1–8.4 through the value layer                                                                                                    | (range error of §10.4) | for example "Power must be at least 0,1 W."                                                                                              |

Properties of this order:

- `.` and `,` are never read as a thousands separator. Both `1.500` and `1,500` are ambiguous (step 3); the old design proposal rejected only `1.500`.
- Step 3 needs a first digit 1–9 and exactly three fraction digits, so `0.500` is not ambiguous (it fails step 5), and `1.50` and `12,5` are not ambiguous (valid).
- Step 3 runs before step 4, so `1,500` in a quantity field reports the ambiguity, not the whole-number error.
- No rejected text ever produces a number, and parsing depends only on the text (no locale, no clock).

Test cases (37.12 is normative; the extra cases follow from the same order):

| Outcome                                                                   | Inputs                                                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| valid (37.12)                                                             | `7,5` → 7.5; `7.5` → 7.5; `12` → 12; `0,01` → 0.01; `007` → 7; `1500` → 1500; `1.50` → 1.5 |
| valid (extra)                                                             | `0,5` → 0.5; `12.5` → 12.5; `0.1` → 0.1; `24` → 24                                         |
| `notANumber` (37.12)                                                      | `-1`, `+1`, `1e3`, `1 000`, `1.2.3`, `1,2,3`, `1.234,56`, `.5`, `5.`, `12abc`              |
| `notANumber` (extra)                                                      | `abc`, `+5`                                                                                |
| `ambiguousNumber` (37.12)                                                 | `1.500`, `1,500`, `12.345`, `999,000`                                                      |
| `ambiguousNumber` (extra)                                                 | `999,999`                                                                                  |
| `tooManyDecimalPlaces` (37.12)                                            | `0,123`, `1234,567`                                                                        |
| `tooManyDecimalPlaces` (extra, not ambiguous because of the leading zero) | `0.500`                                                                                    |
| `notWholeNumber` for `quantity` (37.12)                                   | `1,5`, `1.0`                                                                               |
| `required` (37.12)                                                        | empty text, whitespace-only text (for example ` `)                                         |

Trade-off: accepting both separators matches Indonesian and English typing habits; the ambiguity rule removes the dangerous grouped forms. Alternative (comma only) would surprise users typing `7.5`.

### 10.3 Text Normalization — DP-7 (A-21, needs confirmation)

- Appliance_Form and Scenario dialogs trim leading/trailing whitespace from `name` and `description` before validation and storage.
- An empty Appliance description is stored as an absent key (4.1 "absent stays absent", 25.1(b)); a Scenario description is stored as `""` (17.1).
- Length unit: Unicode code points (`[...s].length`), so emoji count as one character and 4.3's truncation (`[...name].slice(0, 93).join('')`) never splits a surrogate pair. HTML `maxlength` is not used because it counts UTF-16 code units.
- The value layer never trims; imported strings are preserved byte for byte (25.1(c)).

### 10.4 Validation Rules and Messages (6.17)

| Field                           | Rule (value layer)                                                                | Message (examples)                                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `name`                          | string; not whitespace-only (`/^\s*$/u`, `\s` includes U+00A0); ≤ 100 code points | "Name is required." / "Name can be at most 100 characters."                                                                      |
| `category`                      | one of `APPLIANCE_CATEGORIES`                                                     | "Choose a category."                                                                                                             |
| `powerWatts`                    | number, finite, `0.1 ≤ x ≤ 50000`, ≤ 2 decimal places (6.4, 6.5, D-15)            | "Power must be at least 0,1 W." / "Power can be at most 50.000 W." / "Power can have at most 2 decimal places."                  |
| `hoursPerDay`                   | number, finite, `0.01 ≤ x ≤ 24`, ≤ 2 decimal places (6.6, D-15)                   | "Hours per day must be at least 0,01." / "Hours per day can be at most 24." / "Hours per day can have at most 2 decimal places." |
| `daysPerPeriod`                 | integer, `1 ≤ x ≤ billingPeriodDays`                                              | "Days per period must be a whole number from 1 to 30 (your billing period)."                                                     |
| `quantity`                      | integer, `1 ≤ x ≤ 100`                                                            | "Quantity must be a whole number from 1 to 100."                                                                                 |
| `description`                   | absent, or string ≤ 500 code points                                               | "Description can be at most 500 characters."                                                                                     |
| `tariffPerKwh`                  | number, finite, `0 ≤ x ≤ 100000`, ≤ 2 decimal places (8.1, 8.2, D-15)             | "Tariff must be 0 or more." / "Tariff can be at most Rp100.000 per kWh." / "Tariff can have at most 2 decimal places."           |
| `currency`                      | `=== 'IDR'`                                                                       | "Currency must be IDR."                                                                                                          |
| `billingPeriodDays`             | integer, `1 ≤ x ≤ 366`                                                            | "Billing period must be a whole number of days from 1 to 366."                                                                   |
| `isExampleTariff`               | boolean                                                                           | "Example tariff flag must be true or false." (import/load only)                                                                  |
| Scenario `name` / `description` | as Appliance name; description ≤ 500                                              | "Scenario name is required."                                                                                                     |

Limit values in messages are formatted with the id-ID Formatter (`50.000 W`) for consistency with displayed values (11.2).

Decimal-place checking for typed numbers in the value layer (D-15; used for imports, stored data, and after step 6 of §10.2) uses `String(value)`: reject if it contains `e` or has more than 2 digits after `.`. This matches what a user could type and what export produces; for example 12.34 and 7.25 pass, 12.345, 7.255, and 1444.705 fail (37.7). Within the valid ranges no value with at most 2 decimal places is printed in exponent form by `String`.

### 10.5 Form Behavior

- Submit validation shows every field error at once (6.12, 6.16); focus moves to the first invalid field; one assertive announcement "N fields need attention" (33.8).
- After a field shows an error, it re-validates on every change and removes the error as soon as it passes (6.13, 8.9). Fields without a shown error are not validated while typing.
- Double submit: a `hasSubmittedRef` set on the first successful submit ignores later submits for that opening (1.8).
- Settings save success: visible "Settings saved." text in the form and a polite announcement (**DP-34**, A-49). A rejected save never changes `isExampleTariff` or its label (8.6).

### 10.6 Invalid Simulator State

See §5.6 (D-17). While any Simulator input holds an invalid value:

- each invalid input shows its error message adjacent to the input and keeps the entered text (15.6);
- the comparison area keeps the Baseline totals and shows "Fix the highlighted inputs to see the comparison." in place of the simulated totals, Energy_Difference, Cost_Difference, Energy_Saved, Cost_Saved, both Percentage_Change values, and their labels (16.10);
- no simulated value computed before the input became invalid is displayed; `SimulatorView` in state `invalidInputs` carries no simulated field, so stale results cannot be shown as current (§6.3);
- "Save as new scenario" and "Update scenario" are disabled, with "Fix the highlighted inputs before saving." next to them; no Scenario is created or changed (15.12, 17.10).

While `SimulatorView` is `unavailable`, no simulated value is displayed, the message "Perhitungan belum dapat dilakukan. Periksa kembali data dan pengaturan Anda." is shown, and both save controls are disabled. This state arises only if a calculation fails; a validated data set does not reach it (§7.8, OD-20).

When every input is valid again, the comparison is recomputed from the current Overrides and shown within the 300 ms budget (15.4). "Update scenario" always asks for confirmation (15.16).

### 10.7 Runtime Errors (Req 28) — DP-26 (A-38)

- `PageErrorBoundary` keyed by route wraps the page outlet: fallback "Something went wrong on this page." with "Reload PlugWise" (`location.reload()`); navigation stays usable; navigating to another page remounts a fresh boundary (28.1, 28.4).
- `RootErrorBoundary` around everything: full-screen fallback with reload (28.5).
- Fallbacks never show stacks or field values (28.6). Error boundaries do not touch storage (28.2); a pending write is flushed normally by `pagehide`.
- Logging: `logError(context: string, error: unknown)` writes `console.error('[PlugWise]', context, errorName)` where `errorName = error instanceof Error ? error.name : typeof error`. The error message is not logged because messages can contain user text (28.3). Test: sentinel strings in Appliance and Scenario names never appear in captured console output.
- Event handler and async errors (not caught by boundaries): service functions wrap risky operations (file reading, export, storage) in `try/catch`, show an error banner, and call `logError`.

### 10.8 Preventing Invalid Persistence

- Every state-changing action receives values that already passed the value layer.
- The snapshot is validated on every load (21.1) and on every cross-tab load (§7.10).
- `PersistenceController` in development builds additionally runs `validateSnapshot` before each write and logs (name only) on failure; production skips it for speed because reducer inputs are validated.

---

## 11. Accessibility and Responsive Design

### 11.1 Target — DP-31, C-1

Target: **WCAG 2.2 Level AA** everywhere (D-20; 33.1 and 33.9 now name WCAG 2.2, and the WCAG-version part of A-42 is closed). The earlier requirement text named WCAG 2.1 AA; D-20 replaced it, which resolves C-1. WCAG 2.2 AA contains every 2.1 AA criterion except 4.1.1 Parsing, which 2.2 removed as obsolete. Its new Level A/AA criteria are 2.4.11 Focus Not Obscured (Minimum) (already required by 33.4), 2.5.8 Target Size (Minimum) (already required by 34.3), 2.5.7 Dragging Movements (no drag interactions exist), 3.2.6 Consistent Help (no help mechanism exists; if one is added it must stay in the same place on every page), 3.3.7 Redundant Entry (forms never ask for the same data twice), and 3.3.8 Accessible Authentication (no authentication exists). The axe run uses tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` (33.9). Automated checks are not a substitute for the manual audit of §11.8 (33.14).

### 11.2 Structure and Semantics (33.10)

- `<html lang="en">` (**DP-23**): all UI strings in requirements.md are English ("Estimated savings", "Too large to estimate accurately"); only number formatting is Indonesian (D-6). Numbers are not wrapped in `lang="id"` because a voice switch for every number is worse than English digit reading. Flag: if the UI is translated to Indonesian later, switch to `lang="id"` (A-26).
- Landmarks: one `header` with `nav aria-label="Primary"`, one `main id="main-content"`, banners in a `region aria-label="Notifications"`. A skip link "Skip to main content" is the first focusable element.
- Exactly one `h1` per page (the page name); sections use `h2`/`h3`.
- The Recovery_Screen (21.6) is a separate full page: its own single `main` landmark, exactly one `h1` ("Saved data could not be read"), no `nav` landmark (it offers no navigation), `lang="en"`, and the document title "Saved data could not be read — PlugWise", which differs from the six titles of 27.7 (33.10).
- Tables use `<table>`, `<caption>`, `<th scope>`; numeric cells right-aligned.

### 11.3 Keyboard and Focus

- Every action is a native `button`, `a`, `input`, `select`, or `details/summary` (33.3). DOM order equals visual order; no positive `tabIndex`.
- Modals: §8.3 (33.5). Initial focus: first field for forms, Cancel for destructive confirmations.
- Deleted trigger (3.7, 33.12, DP-21): after deleting an Appliance, focus moves to the next row's "Edit" button, or the previous row's, or the "Add appliance" button when the list becomes empty. Same pattern for Scenarios ("Create scenario" as last fallback).
- Focus not obscured (33.4): banners are in normal flow (not sticky); the compact bottom navigation is fixed, so `main` gets `padding-bottom` equal to its height and `html { scroll-padding-bottom }` the same value, which keeps focused elements scrolled clear of it.

### 11.4 Forms (33.6)

Visible labels include units ("Power (W)", "Hours per day", "Days per billing period", "Tariff (Rp per kWh)"). `aria-describedby` lists help text id and, while shown, the error id; `aria-invalid="true"` only while an error is shown. Required fields use the `required` attribute and the word "required" in the label.

### 11.5 Live Regions (33.8)

`LiveAnnouncer` mounts one `aria-live="polite"` and one `aria-live="assertive"` region at startup (regions must exist before content changes). `announce(message, politeness)` clears the region, then sets the text in the next animation frame with a unique key, so each occurrence is read exactly once without moving focus. Announced: form validation summaries (assertive), import rejected (assertive), import success with counts (polite), persistence warning (assertive), unreadable-data message (assertive), the locked-session message of 21.10 shown after "Load Demo Data" (assertive, once), the import and reset success messages including the extra 21.11(ii) text in a locked session (polite), the mid-session backup-failure message of 40.4 / 40.5 (assertive, once), the Recovery_Screen explanation when the screen is displayed (assertive, once, 33.8), reset complete (polite), settings saved (polite), cross-tab notices (polite), and the conflict banner (assertive, once, 40.9). Simulator recalculations are not announced (they change on every keystroke); the comparison area is a labelled region users can read on demand (A-42 note).

### 11.6 Color, Contrast, Charts

§8.6 palette; 33.2 thresholds verified by axe and by the palette unit test. Information never depends on color alone (33.11): direction icons have text, errors have text, the current nav item has a bar and weight, chart points have text labels (14.8) and tables (14.6).

### 11.7 Responsive Layout (Req 34)

- Breakpoint: Tailwind `md` = 48rem = 768 px at the default root font size.
- `< 768 px`: `CompactNav` fixed bottom bar with five labelled icon links (one activation per page, 34.2; not collapsible, so no expanded state is needed); Dashboard single column (34.4); dialogs full-width with an internally scrolling body (34.7).
- `≥ 768 px`: `PrimaryNav` horizontal in the header with all five links visible (34.6).
- Layout switches with CSS media queries only, so resizing or rotating never remounts components and keeps the page, open modal, form drafts, and Working_Scenario (34.8).
- Tables (Appliance list, ranking, Simulator, comparison) sit inside `ScrollRegion` (34.5). The page itself never scrolls horizontally (34.1): `min-width: 0` on flex children and `overflow-wrap: anywhere` for long names.
- Targets: all controls ≥ 24 × 24 CSS px, icon buttons 40 × 40 (34.3).

### 11.8 Manual Accessibility Audit (33.13, 33.14)

The automated axe run (33.9, §13.6) checks only rules a machine can decide, such as contrast, names, roles, and ARIA attributes. It cannot judge focus order against visual order, whether a screen reader announces content meaningfully, whether content reflows without loss at 320 CSS px, whether text survives 200% zoom, or most of the new WCAG 2.2 criteria. Requirement 33.13 therefore adds a manual audit for every release candidate, and 33.14 makes it a release gate (D-20).

**Scope.** Every page of 27.1 (Dashboard, Appliances, Simulator, Scenarios, Settings), the "page not found" page, and every dialog (Appliance_Form, delete Appliance, create/rename/delete Scenario, save as new scenario, update scenario, import confirmation, reset confirmation, replace saved data with this tab's version), and the Recovery_Screen (21.6) in its two states (before and after "Load Demo Data"), including their empty, error, and warning states.

**Checks (33.13):**

| Area                                                  | What is checked                                                                                                                                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard-only operation                               | Every function reachable and operable with Tab, Shift+Tab, Enter, Space, Escape; focus order matches the visual reading order; no trap outside modals; modal focus wrap and return (33.3, 33.5, 33.12)                          |
| Screen reader                                         | VoiceOver with Safari on macOS: page titles, landmarks, single `h1`, form labels with units, error association, live-region announcements (once each), chart text alternatives, conflict banner (33.6, 33.8, 33.10, 14.6, 40.9) |
| Reflow                                                | 320 CSS px width: no loss of content or function, no two-dimensional scrolling except inside table `ScrollRegion`s (34.1, 34.5)                                                                                                 |
| Text zoom                                             | 200% text zoom: no clipped or overlapping text, all controls usable                                                                                                                                                             |
| WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)       | Focused elements not entirely hidden by the compact navigation or banners (33.4)                                                                                                                                                |
| WCAG 2.2 SC 2.5.7 Dragging Movements                  | No function requires dragging                                                                                                                                                                                                   |
| WCAG 2.2 SC 2.5.8 Target Size (Minimum)               | Targets ≥ 24 × 24 CSS px or meet the spacing exception (34.3)                                                                                                                                                                   |
| WCAG 2.2 SC 3.2.6 Consistent Help                     | Any help mechanism appears in the same relative place on every page (none exists in the MVP; the check confirms this)                                                                                                           |
| WCAG 2.2 SC 3.3.7 Redundant Entry                     | No form asks again for data already entered in the same process                                                                                                                                                                 |
| WCAG 2.2 SC 3.3.8 Accessible Authentication (Minimum) | No authentication exists (32.3); the check confirms this                                                                                                                                                                        |

**Audit record (33.13).** Stored in the repository (proposed path `docs/accessibility-audit/YYYY-MM-DD.md`), one record per release candidate, with: date; tester; browser and assistive-technology versions (for example Safari and VoiceOver versions, macOS version); pages and dialogs covered; each covered item with a pass or fail result; every open issue with a description and the affected page.

**Release gate (33.14).** If the record lists an unresolved Level A or Level AA failure, the release candidate is not released until the failure is fixed or recorded as a known issue with a planned fix. A green axe run never replaces this record. NVDA with Firefox is a useful additional pass but is not required by 33.13.

---

## 12. Security and Data Integrity

| Topic                                        | Design                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Criteria                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Network                                      | No `fetch`, XHR, WebSocket, beacon, or third-party script. Only the static build is requested from the hosting origin with GET. Fonts are the system font stack (no web font requests).                                                                                                                                                                                                                                                                                                                                                                                                                                | 32.1, 32.7, 36.2             |
| Analytics                                    | None. The deployment docs state that host analytics and script injection (for example Cloudflare Web Analytics) stay disabled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | D-12, 32.2, 32.10            |
| Cookies                                      | None set; Playwright asserts `context.cookies()` is empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 32.6                         |
| Credentials                                  | No sign-in, no fields asking for password, email, phone, address, or the user's name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 32.3                         |
| JSON parsing                                 | `JSON.parse` only (never `eval`); iterative forbidden-key scan; field-by-field construction of new objects with known keys; ID pattern plus forbidden-name check; `Object.prototype.hasOwnProperty.call` for override lookups (`Object.hasOwn` is not available with `lib: ES2020`, OD-08).                                                                                                                                                                                                                                                                                                                            | 23.8, 32.4                   |
| Rendering                                    | All text through React text nodes; no `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, string timers. Enforced by ESLint `no-restricted-syntax`/`no-eval`/`no-implied-eval`/`no-new-func` and a source-scan unit test.                                                                                                                                                                                                                                                                                                                             | 23.11, 32.5                  |
| Downloads                                    | Blob + object URL, revoked after use.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 22.1, A-41                   |
| Integrity checks                             | Unique Appliance and Scenario ids, override keys reference Appliances (import), only four override keys, count limits, all field rules, version check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 23.4–23.16                   |
| Storage                                      | Complete validated snapshots only; single-slot backup before overwriting unreadable data, never deleted automatically and with no UI controls; no claim of remote backup; Settings states that data stays in this browser on this device; another tab's data is never overwritten without a confirmed choice.                                                                                                                                                                                                                                                                                                          | 20.6, 21.3, 21.9, 40.5, 40.7 |
| Secrets                                      | None exist; no environment variables are needed to build.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 36.8                         |
| Logs                                         | Error name and context only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 28.3                         |
| Content Security Policy (optional, deferred) | Candidate policy `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'`, injected as a `<meta http-equiv>` tag at build time only (Vite `transformIndexHtml` with `apply: 'build'`, because `connect-src 'none'` would break the dev server's HMR socket). `style-src 'unsafe-inline'` is needed for Recharts inline styles. A Cloudflare `_headers` file is not used because 36.1 allows only HTML, JS, CSS, font, image, and JSON files in `dist/`. Not required by any criterion; adopt only if time allows. | 32.1 (defense in depth)      |

---

## Testing Strategy

### 13.1 Test Layers

| Layer           | Tool                                                             | Environment                                          | Location               | Covers                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------- | ---------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit + property | Vitest 5 + fast-check                                            | **Node** (30.3)                                      | `tests/unit/**`        | Domain calculations, Formatter, validators, data-set validation, reducer, router `parseHash`, repository, persistence controller (fake storage, fake timers, fake event target), static source checks                             |
| Integration     | Vitest + React Testing Library (+ `@testing-library/user-event`) | jsdom                                                | `tests/integration/**` | Page workflows (37.4), dialogs and focus (33.5), import rejection UI (37.6), error boundaries (28.x), dashboard reference strings (29.11), cross-tab via `StorageEvent`                                                           |
| End-to-end      | Playwright 1.65 + `@axe-core/playwright`                         | Chromium (FR-3), production build via `vite preview` | `tests/e2e/**`         | PRD workflow (37.5), privacy (32.8), performance (31.2, 31.3), responsive widths (34.1), axe (33.9), routing and reload (27.x, 36.3), export/import/reload (25.5), two-tab conflict, Intl formatter strings in the browser engine |
| Build checks    | Node scripts                                                     | Node                                                 | `scripts/`             | Bundle budget (31.4), build output whitelist (36.1)                                                                                                                                                                               |

Rule: `tests/unit/` is Node-only; anything that needs a DOM lives in `tests/integration/`. This makes 30.3 a directory rule instead of a per-file comment.

### 13.2 Configuration Changes Required (prerequisites, not done in this phase)

- **FR-6** — `vitest.config.ts` uses `test.projects`:

  ```ts
  test: {
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['tests/unit/**/*.test.ts'] } },
      { extends: true, test: { name: 'dom', environment: 'jsdom', setupFiles: ['./tests/setup.ts'],
        include: ['tests/integration/**/*.test.{ts,tsx}'] } },
    ],
    coverage: {
      provider: 'v8', include: ['src/**/*.{ts,tsx}'],
      thresholds: { 'src/domain/**': { lines: 100, branches: 100, functions: 100, statements: 100 } },
    },
  }
  ```

  A guard test in the node project asserts `typeof window === 'undefined' && typeof document === 'undefined'` (30.3). `eslint.config.js` gets a `src/domain/**` block with `globals: {}` (no browser globals) plus `no-restricted-imports` (`react`, `react-dom`, `node:*`, `@/app/*`, `@/components/*`, `@/pages/*`, `@/hooks/*`, `@/repositories/*`, `@/services/*`, relative escapes), `no-restricted-globals` (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location`, `history`, `indexedDB`, `fetch`, `XMLHttpRequest`), and `no-restricted-properties` (`globalThis.*` and `self.*` access to the same names) (30.1, 30.2, 30.6; §13.9).

- **FR-7** — install `@vitest/coverage-v8` (matching Vitest 5); `test:run` becomes `vitest run --coverage` (or a separate `test:coverage` gate that CI runs) so threshold failures exit non-zero; thresholds 100% for `src/domain/**` (37.1, 37.9); README coverage command updated (38.5).
- **FR-8** — install `fast-check` (property tests). **FR-9** — install `@axe-core/playwright`. **FR-14** — install `@types/node` so `vitest.config.ts` and `vite.config.ts` type-check. Optional: `@testing-library/user-event` for realistic typing.
- **FR-3** — `playwright.config.ts`: `chromium` project always; `firefox` and `webkit` only when `PW_ALL_BROWSERS=1` and their engines are installed (35.2, 35.3). `webServer.command = 'npm run build && npm run preview -- --port 4173 --strictPort'` and `baseURL = 'http://localhost:4173'` (production build for 31.2/31.3, **DP-30**).
- **FR-11** — make `tsconfig.test.json` type-check: either add `src` to its `include` or drop `composite` (fixes TS6307); replace the `@testing-library/jest-dom` type entry with `@testing-library/jest-dom/vitest` (fixes TS2339 on `toBeInTheDocument`); install `@types/node` (FR-14, fixes TS2307 for `url`/`path`). Add a `typecheck` script that runs `tsc --noEmit` for both projects, and stop ESLint from ignoring `tests/**` and `*.config.*` (36.4, 36.5 scope).

### 13.3 Property-Based Testing Setup

- Library: **fast-check** (FR-8). Never hand-rolled.
- Every property test runs at least 100 generated cases: `fc.assert(property, { numRuns: 100 })` explicitly in each test (a global default is not relied on).
- **OD-11 — run-count constant (37.2, A-44).** Amendment by owner decision after the Task 13.2 review: the explicit `{ numRuns: 100 }` may be written with the constant `PROPERTY_NUM_RUNS` exported by `tests/support/arbitraries.ts`, provided its value is 100 (it is). Every property test must also prove at least 100 executions, for example with a run counter asserted `>= 100`. The previous wording "explicitly in each test" is relaxed by this decision.
- Each property is implemented by exactly one property test, tagged with a comment in this format:
  `// Feature: plugwise, Property 9: Calculation limits guard and propagate`
- fast-check prints the seed and the shrunk counterexample on failure (37.2 "report the failing input").
- Tolerances from `tests/support/tolerance.ts` (§4.5).
- Shared arbitraries in `tests/support/arbitraries.ts`:

| Arbitrary                       | Definition                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arbBillingPeriodDays`          | integer 1–366, biased to 1, 28, 30, 31, 365, 366                                                                                                                                                                                                                                                                                |
| `arbPowerWatts`                 | integer 10–5,000,000 divided by 100 (0.10–50,000.00 W, ≤ 2 decimal places, D-15), biased to the bounds 0.1 and 50,000                                                                                                                                                                                                           |
| `arbHoursPerDay`                | integer 1–2,400 divided by 100 (0.01–24.00 h, ≤ 2 decimal places, D-15), biased to 0.01 and 24                                                                                                                                                                                                                                  |
| `arbDaysPerPeriod(bpd)`         | integer 1–bpd                                                                                                                                                                                                                                                                                                                   |
| `arbQuantity`                   | integer 1–100                                                                                                                                                                                                                                                                                                                   |
| `arbTariff`                     | integer 0–10,000,000 divided by 100, biased to 0 and 100,000                                                                                                                                                                                                                                                                    |
| `arbText(max)`                  | 0/1–max code points from full Unicode including astral and non-ASCII; names filtered to non-whitespace-only                                                                                                                                                                                                                     |
| `arbAppliance(bpd)`             | record of the above, `description` present or absent, id from `ID_PATTERN`                                                                                                                                                                                                                                                      |
| `arbApplianceList(bpd, 0..200)` | `fc.uniqueArray` by id                                                                                                                                                                                                                                                                                                          |
| `arbOverride(bpd)`              | `fc.record` with all keys optional over `hoursPerDay`, `daysPerPeriod`, `quantity`, `isExcluded`                                                                                                                                                                                                                                |
| `arbOverrideMap(appliances)`    | keys drawn from appliance ids; `withOrphans` variant adds unknown ids                                                                                                                                                                                                                                                           |
| `arbPersistedData`              | 25.4 domain: 0–200 Appliances, 0–50 Scenarios, empty override maps, `isExcluded: true`, max-length texts, fractional hours, tariff 0                                                                                                                                                                                            |
| `arbInvalidValue(field)`        | per field: `NaN`, `±Infinity`, `-1`, `0` (where invalid), just below the minimum (0.09 W, 0.009 h), just above the maximum (+0.01), values with 3 decimal places (for example 12.345, 7.255, 1444.705), non-integers for integer fields, numeric strings, `null`, objects, whitespace strings (incl. U+00A0, tabs, line breaks) |
| `arbDecimalText`                | generated form text: valid Decimal_Text with `.` or `,`, leading zeros, surrounding whitespace; plus mutations (signs, exponents, internal spaces, extra separators, leading/trailing separator, letters, grouped forms matching `^[1-9][0-9]{0,2}[.,][0-9]{3}$`, 3+ fraction digits)                                           |
| `arbSimulatorCommand`           | `fc.commands` over set value, set invalid value, toggle include, reset, save as new, update, open scenario, leave simulator                                                                                                                                                                                                     |

### 13.4 Unit Tests (example-based)

Focus on concrete examples and boundaries, not on re-testing what properties cover:

- `reference-cases.test.ts`: one test per 29.1–29.11 calculator value, 29.13, 29.14 with Req 29 tolerances and exact strings (29.12); 29.11 strings also in integration.
- `change-labels.test.ts`: the 12.6 examples (−0.004 kWh → `noVisibleChange`; −0.005 kWh → `decrease` and saved 0.005 → `estimatedSavings`; −0.4 Rp → `noVisibleChange`; −0.5 Rp → `decrease` and saved 0.5 → `estimatedSavings`; exact 0 and `-0` → `noVisibleChange`; Out_Of_Range_Result, `NaN`, `Infinity` → `unknown`), independence of energy and cost, and a check that the sign probes of §4.6.1 share their options objects with `formatEnergy` / `formatCost` apart from `signDisplay` (D-23, no second rounding implementation).
- `formatter.test.ts`: every example string of 11.3–11.12 and §4.6 (currency strings exactly `Rp207.900`, `-Rp90.000`, `Rp0` for 0 and `-0`, `Rp3` for 2.5, `Rp65.880.000.000`, D-25), an assertion that no `formatCost` output contains any whitespace character (`/\s/u`, including U+00A0), a test that `stripCurrencySpace` is the only place currency text is post-processed, DP-4 equivalence with percent style, and locale independence (the suite runs once with `LANG=en_US.UTF-8` and once with `LANG=de_DE.UTF-8`; outputs must be identical because every `Intl.NumberFormat` names `id-ID` explicitly, 11.2).
- `validation-boundaries.test.ts`: 37.3 table (0, −1, empty, non-numeric string, `NaN`, `Infinity`, `-Infinity` for six fields; `tariffPerKwh = 0` accepted) and every 37.7 pair, including the D-15 pairs: `powerWatts` 0.1 accepted / 0.09 rejected, 12.34 accepted / 12.345 rejected, 50,000 accepted / 50,000.01 rejected; `hoursPerDay` 0.01 accepted / 0.009 rejected, 7.25 accepted / 7.255 rejected, 24 accepted / 24.01 rejected; `tariffPerKwh` 0.01 and 1444.7 accepted / 1444.705 rejected, 100,000 accepted / 100,000.01 rejected.
- `decimal-input.test.ts`: every 37.12 case with its exact error kind (`required`, `notANumber`, `ambiguousNumber`, `notWholeNumber`, `tooManyDecimalPlaces`) and the assertion that no number is produced for a rejected input, plus the extra cases of §10.2 (`0,5`, `12.5`, `0.1`, `24` valid; `abc`, `+5` not-a-number; `999,999` ambiguous; `0.500` too many decimal places; ` ` required) (6.11, D-16).
- `simulator-view.test.ts`: `selectSimulatorView` returns `invalidInputs` (no simulated field, `canSave: false`) whenever any invalid entry exists and the Baseline calculates; `unavailable` (no simulated field, `canSave: false`) when the Baseline or the comparison fails, with and without invalid inputs; and `ready` (carrying a successful `ComparisonResult`, `canSave: true`) otherwise (15.12, 16.10, D-17, OD-20).
- `limits.test.ts`: 37.8 and 37.11 (each limit: equal → number, above → OOR).
- Demo_Data (26.3): the cases live in `validation-boundaries.test.ts` (own `describe`) and `factories.test.ts`.
- `override-type.test.ts`: `OVERRIDABLE_FIELDS` exact set; `// @ts-expect-error` for `powerWatts` in `ApplianceOverride` (D-2).
- `performance.test.ts`: 31.1 median of 10 runs after 1 warm-up < 50 ms.
- `snapshot-repository.test.ts`, `bootstrap.test.ts`: 21.2–21.8 each condition, migration registry (21.5), backup success (backup written, `BootResult.kind === 'ready'` with Demo_Data loaded automatically, the 21.4 notice, the DP-14 snapshot written, later changes persisted: 37.13(c)), backup failure (`BootResult` is `{ kind: 'recovery', reason: 'backupFailed' }`, no state, no controller, the stored value unchanged, no `setItem`/`removeItem` on either key, Demo_Data not loaded; a second `bootstrap()` run against the same storage retries the backup: 37.13(a)), inaccessible storage (21.7: `ready` with Demo_Data, `status` unavailable, no Recovery_Screen), DP-14 immediate demo write, DP-17 limits, 21.9 (one backup slot, overwritten only by a later unreadable value, never removed by any code path).
- `locked-session.test.ts`: `startLockedSession()` returns `DEMO_DATA` with `isDemoData` and `settings.isExampleTariff` true, `persistence: 'sessionLocked'`, takes no storage argument, and a spy storage that is part of the surrounding test sees no call at all afterwards, including after fake timers advance and `pagehide`/`visibilitychange` are dispatched on `window`. It also asserts that dispatching `dataReplaced` (import and reset) on the locked state produces no storage call on either key, that `useSessionLocked()` is derived from `AppState.persistence` only, and that no controller, `schedule`, `flush`, or listener is created (37.13(b), 21.11, D-26).
- `persistence-controller.test.ts` (normal sessions only): 20.1 (write ≤ 1 s with fake timers), 20.5, 20.8, `pagehide` flush, echo prevention (`dataOrigin`), and Requirement 40 transitions: 40.2 load without write, 40.3 conflict entry for valid-with-unsaved, unreadable, and removed values, 40.4 "Load latest data" for valid / absent / unreadable stored values (backup written for unreadable), 40.5 replace only after confirmation with backup-then-write order, 40.6 no write during conflict (timers, flush, `pagehide`), 40.7 pre-write comparison, 40.8 newest value used. Mid-session backup failure (a storage double whose `setItem` throws for the backup key): "Load latest data" and a confirmed replace over an unreadable stored value each leave the stored value unchanged, write to neither key, return `backupFailed` (replace), keep `conflict` non-null (still unresolved) with `notice === 'backupFailed'`, and create no Session_Lock (there is no lock state in the controller at all). The stored value is byte-identical to before (string equality on the raw value). After the failure a later local `schedule()`, followed by timers, `flush`, and `pagehide`, still writes to neither key (persistence stays suspended while the conflict is unresolved, 40.6). `canExport` is true while `AppState.data` is valid and false for data failing the snapshot check, in which case the controller state still carries the notice; a later successful load or replace clears the notice (40.4, 40.5, 40.6, 40.11, 37.13(e), D-26).
- `import-file.test.ts`: every rejection of 37.6 at the service level, 23.3 size before read, 23.12 read failure, 23.14 empty arrays valid, error path format.
- `export-file.test.ts`: 22.1–22.3, 22.5, file name local date (DP-18).
- `router.test.ts`: `parseHash` examples (27.3, 27.4, 27.8, DP-20).
- Static checks: `domain-boundaries.test.ts` (30.1, 30.2), `unsafe-apis.test.ts` (32.5), `file-names.test.ts` (36.10, kebab-case under `src/` and `tests/`), `palette-contrast.test.ts` (§8.6).

### 13.5 Integration Tests (`tests/integration/`, RTL)

`renderApp({ storage, clock, newId, initialHash })` mounts the real app with injected infrastructure.

| File                            | Workflow / criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appliance-crud.test.tsx`       | Add → Dashboard totals (37.4), edit → recalculation (2.3), delete → totals and cascade (3.5, 3.3), duplicate (4.5), double submit (1.8), limits (1.9, 4.6), focus after delete (3.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tariff-change.test.tsx`        | Change tariff → every cost updates, energy unchanged (7.4), example flag rules (7.6–7.13), 8.5 block message                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `simulator.test.tsx`            | Override → comparison values (37.4, 16.x); invalid input → error next to the input, simulated values hidden and "Fix the highlighted inputs to see the comparison." shown, no earlier simulated string left in the DOM (15.6, 16.10); "Save as new scenario" and "Update scenario" disabled with "Fix the highlighted inputs before saving." (15.12, 17.10); reset (15.7); save as new scenario (15.8); "Update scenario" names the Scenario and requires confirmation, cancel leaves it unchanged (15.15, 15.16, 17.3); "Open in Simulator" from the Scenarios page (15.17); leaving clears (27.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scenarios-comparison.test.tsx` | Create, rename, delete (17.x), compare 3 Scenarios (18.2), identical strings with Simulator (18.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `export-import.test.tsx`        | Export → import the same file → equivalent data (37.4), confirmation, cancel, export-first (24.x)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `import-rejections.test.tsx`    | 37.6: each rejection shows a message and leaves state and stored snapshot deep-equal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `persistence-reload.test.tsx`   | Re-render from stored LocalStorage → same data (37.4, 20.3); write-failure banner (20.5, 20.8); no page offers a control to download, restore, or delete the backup (21.9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `recovery-screen.test.tsx`      | 37.13(a), (b), (d), (c) at UI level; 21.6, 21.10, 21.11, 33.8, 33.10. A spy storage holds an unreadable value and throws on `setItem` for the backup key. (a) The app shows the Recovery_Screen (own `main`, one `h1`, document title "Saved data could not be read — PlugWise"), no navigation, the explanation text, exactly one button "Load Demo Data", no export button, no "Replace saved data with this tab's version", Demo_Data not rendered anywhere, the URL hash unchanged whatever it was, the assertive live region received the explanation once, and the spy saw no `setItem`/`removeItem` on either key. (b) Clicking "Load Demo Data" (no dialog) renders the app shell with Demo_Data (Dashboard shows 3 Appliances, `138,60 kWh`, `Rp207.900`), the persistent 20.5 warning, and the exact 21.10 message "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data."; no Confirmation_Dialog appears; Export is available (Settings → Your data); after a local edit, advancing fake timers, and dispatching `pagehide`, the spy still saw no write to either key. After an import (the import Confirmation_Dialog states that the result will not be saved in this session, 21.11(iii)) and after a reset (the reset Confirmation_Dialog states the same), the 24.3 / 26.7 message appears together with the 21.11(ii) text "This change is not saved and will be lost when the session ends unless you export your data."; exports remain available and the spy still saw no `setItem`/`removeItem` on either key. (d) Dispatching a `StorageEvent` for the snapshot key with a valid foreign snapshot produces no conflict banner, no "Data was updated in another tab." notice, and no write. (c) With a succeeding backup the app starts directly on Demo_Data with the 21.4 message and no Recovery_Screen, and a later edit is persisted |
| `cross-tab.test.tsx`            | 37.13(e), 40.10: dispatch `StorageEvent` on `window` in a normal session: tab without Unsaved_Change loads incoming data, writes nothing, shows "Data was updated in another tab." (40.2); tab with an Unsaved_Change, and any tab receiving an unreadable or removed value, shows the conflict banner on every page with "Load latest data" and "Replace saved data with this tab's version" (40.3); no write while in conflict (40.6); "Load latest data" (40.4); "Replace saved data with this tab's version" opens a Confirmation_Dialog, cancel writes nothing, confirm backs up an unreadable stored value then writes (40.5); live-region announcements (40.9). Mid-session backup failure (40.4, 40.5): with an unreadable stored value and a backup key that throws, both actions leave the stored value in place, write nothing, keep the banner, show "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." with the export action, and neither action creates a Session_Lock (the 20.5 warning does not appear and a later successful action ends the conflict). Per 37.13(e) the test also asserts that after the failure the conflict is still unresolved, the stored value is byte-identical to before, nothing was written to either key, a later local change (for example adding an Appliance) followed by advancing timers and `pagehide` does not write (persistence suspended), and the export action is shown (D-26)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `dashboard-reference.test.tsx`  | 29.11 and 26.8 strings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `dialogs-a11y.test.tsx`         | 33.5 focus trap, Escape, return focus, 33.12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `error-boundary.test.tsx`       | 28.1, 28.4, 28.5, 28.6; 28.3 sentinel test with a spied `console.error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `estimate-labels.test.tsx`      | 12.1, 12.2, 12.5, 12.8 text scans per page; 12.4, 12.6, 12.7, 16.8, 18.4 (D-23): a tariff and usage that make the energy difference −0.004 kWh show "0,00 kWh" with "No visible change" and no savings note, −0.005 kWh shows "Estimated savings" with the 12.7 note, a cost difference of −0.4 Rp shows "No visible change", energy and cost labels are independent, icon accessible names are "Decrease", "Increase", "No visible change", and the Simulator and Comparison_View show identical labels                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `text-rendering.test.tsx`       | 23.11 imported `<script>`/`<b>` names render literally                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### 13.6 End-to-End Tests (`tests/e2e/`, Playwright)

| File                        | Criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prd-workflow.spec.ts`      | 37.5: fresh context → Demo_Data, add Appliances, configure tariff, Dashboard, Simulator AC 8 → 4 h, verify strings, save and compare a Scenario, reload, verify persistence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `privacy.spec.ts`           | 32.8: `page.route('**/*')` records every request; fail on non-origin, non-GET, or non-static path (32.1), or any request URL/body containing a sentinel name (32.7); `context.cookies()` empty (32.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `performance.spec.ts`       | 31.2 (median of 5 override changes ≤ 300 ms, measured from the `input` event to the updated text via `performance.now()` in the page), 31.3 (Dashboard values ≤ 2 s after navigation start with a seeded maximum dataset)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `responsive.spec.ts`        | 34.1 widths 320, 375, 767, 768, 1024, 1280, 1920 (`scrollWidth ≤ innerWidth`), 34.2, 34.4, 34.6–34.8                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `accessibility.spec.ts`     | 33.9: `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'])`, zero `serious`/`critical`, every page × {Demo_Data, empty} × {320, 1920}, plus Appliance_Form open and delete dialog open. Does not replace the manual audit of §11.8 (33.13, 33.14)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `routing.spec.ts`           | 27.3–27.9, 36.3 direct loads and reloads of every hash, `history.length` unchanged by the redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `export-import.spec.ts`     | 25.5 download, re-import through the file chooser, confirm, reload, same Dashboard strings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `cross-tab.spec.ts`         | 40.10: two pages of one browser context covering 40.2–40.7: edit in A → B loads it (no Unsaved_Change) or shows the conflict banner (Unsaved_Change); B never overwrites A's data without the confirmed "Replace saved data with this tab's version". Recovery_Screen note (21.6): the failed-backup startup cannot be forced reliably in a real browser context, so the Recovery_Screen is covered at integration level (`recovery-screen.test.tsx`); if an init script that makes `Storage.prototype.setItem` throw for `plugwise:snapshot-backup` proves stable in Chromium, the e2e suite may add one case that loads a seeded unreadable value and asserts the screen and its single action. The e2e path checks the normal-session conflict only |
| `formatter-browser.spec.ts` | Evaluates the Formatter examples of §4.6 inside the browser engine (guards ICU differences across engines, §15.3), including the exact currency strings of D-25 and that no currency output contains any whitespace character                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### 13.7 Coverage Gates (37.1, 37.9)

- `src/domain/**`: 100% lines, branches, functions, statements; enforced by Vitest thresholds so `npm run test:run` exits non-zero below 100%.
- No thresholds for other layers; integration and E2E suites cover them by workflow.
- `npm run test:e2e` exits non-zero on any failing test or project that cannot launch (35.3).

### 13.8 Criteria-to-Test Map (summary)

| Requirement      | Primary tests                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–5              | `appliance-crud.test.tsx`, reducer properties P14–P15, P13                                                                                                                  |
| 6, 8, 17.2, 39.1 | validator properties P10–P12, P48, `validation-boundaries.test.ts`, `decimal-input.test.ts` (6.11, 37.12)                                                                   |
| 7                | `tariff-change.test.tsx`, P16–P18                                                                                                                                           |
| 9, 10, 39.2–39.7 | P1–P9, `reference-cases.test.ts`, `limits.test.ts`                                                                                                                          |
| 11               | P41–P43, `formatter.test.ts`, `formatter-browser.spec.ts`                                                                                                                   |
| 12               | P32, `change-labels.test.ts`, `estimate-labels.test.tsx`                                                                                                                    |
| 13, 14           | P19–P21, `dashboard-reference.test.tsx`                                                                                                                                     |
| 15, 16, 18, 19   | P22–P31, `simulator-view.test.ts`, `simulator.test.tsx`, `scenarios-comparison.test.tsx`                                                                                    |
| 17               | P33, `scenarios-comparison.test.tsx`                                                                                                                                        |
| 20, 21           | P34–P36, P47, repository/bootstrap/locked-session/controller unit tests, `persistence-reload.test.tsx`, `recovery-screen.test.tsx` (21.6, 21.10, 21.11, 37.13(a)–(d), D-26) |
| 22–25            | P37–P40, import/export unit + integration + E2E                                                                                                                             |
| 26               | `validation-boundaries.test.ts`, `factories.test.ts`, `dashboard-reference.test.tsx`                                                                                        |
| 27               | P46, `routing.spec.ts`                                                                                                                                                      |
| 28               | `error-boundary.test.tsx`                                                                                                                                                   |
| 29               | `reference-cases.test.ts`, `dashboard-reference.test.tsx`                                                                                                                   |
| 30               | P44, P45, static checks, node project guard                                                                                                                                 |
| 31               | `performance.test.ts`, `performance.spec.ts`, bundle script                                                                                                                 |
| 32               | `privacy.spec.ts`, `unsafe-apis.test.ts`                                                                                                                                    |
| 33, 34           | `accessibility.spec.ts`, `responsive.spec.ts`, `dialogs-a11y.test.tsx`; manual audit record (33.13, 33.14, §11.8)                                                           |
| 35–38            | CI commands, config checks, documentation review (38.7 backup limitations in README)                                                                                        |
| 39.5, 39.6       | P43, tolerance helpers (§4.5)                                                                                                                                               |
| 40               | P47, `persistence-controller.test.ts`, `cross-tab.test.tsx`, `cross-tab.spec.ts` (40.4, 40.5, 40.6, 40.10, 37.13(e), D-26)                                                  |

### 13.9 Static Enforcement

- ESLint (`src/domain/**`): `no-restricted-imports` for `react`, `react-dom`, `node:*`, `fs`, `path`, `process`, `@/components/*`, `@/pages/*`, `@/app/*`, `@/hooks/*`, `@/repositories/*`, `@/services/*`, and relative paths escaping `src/domain`; `no-restricted-globals` and `no-restricted-properties` (`globalThis.window`, `self.localStorage`, …) for the 30.2 names.
- ESLint (`src/**`): `no-eval`, `no-implied-eval`, `no-new-func`, `no-restricted-syntax` for `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` (32.5).
- The static unit tests duplicate these checks with plain text scans, so a misconfigured lint rule cannot hide a violation (30.6 "lint command or unit test command").

---

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

Each property below is implemented by one fast-check test with at least 100 runs, tagged `// Feature: plugwise, Property N: <title>`. Redundant candidates from the prework were merged (for example 10.4 and 10.5 into Property 8; 2.2, 2.6, and 19.4 into Property 15).

"Energy tolerance" and "cost tolerance" mean `|actual − expected| ≤ 1e-13 × |expected|`, with exact equality when `expected` is 0; "difference tolerance" means `≤ 1e-13 × max(|Baseline value|, |simulated value|)`; "Percentage_Tolerance" means `≤ 1e-11 × (|Simulated| + |Baseline|) / |Baseline|` percentage points (D-21, 39.6, §4.5).

### Property 1: Appliance energy follows the formula and stays within bounds

_For any_ Appliance accepted by the Validator (any `billingPeriodDays` 1–366), `calculateApplianceEnergy` returns a number equal to `(powerWatts × hoursPerDay × daysPerPeriod × quantity) / 1000` within the energy tolerance, and that number is finite, at least 0.000001 kWh, and at most 43,920,000 kWh, with no rounding applied (generators include the bound Appliances 0.1 W / 0.01 h / 1 day / quantity 1 and 50,000 W / 24 h / 366 days / quantity 100).

**Validates: Requirements 6.15, 9.1, 39.4**

### Property 2: Total energy is the sum of its entries

_For any_ list of 0–200 valid Appliances, `calculateTotalEnergy` equals the sum of `calculateApplianceEnergy` over the list (each entry counted once) within the energy tolerance, and adding one valid Appliance increases the total by exactly that Appliance's energy within tolerance.

**Validates: Requirements 9.2, 9.3, 4.5**

### Property 3: Energy is linear in quantity

_For any_ valid Appliance and any integer k from 1 to `floor(100 / quantity)`, the energy with `quantity × k` equals k times the energy with `quantity` within the energy tolerance.

**Validates: Requirements 9.4**

### Property 4: Total energy is order-independent

_For any_ list of 0–200 valid Appliances and any permutation of it, `calculateTotalEnergy` returns equal values within the energy tolerance.

**Validates: Requirements 9.5**

### Property 5: Invalid Appliances poison energy and cost results

_For any_ list that contains at least one Appliance rejected by the Validator, `calculateTotalEnergy` and `calculateTotalCost` return an `invalidAppliances` error whose keys are exactly the rejected ids and whose field errors equal the Validator's, return no number or partial sum, and never throw; for a single invalid Appliance, `calculateApplianceEnergy` returns the same error.

**Validates: Requirements 9.6, 9.7, 10.6**

### Property 6: Cost follows the tariff formula

_For any_ valid Appliance list and valid Tariff, each Appliance's Estimated_Cost equals its energy × Tariff, the total Estimated_Cost equals the unrounded total energy × Tariff (0 for an empty list), and changing only the Tariff leaves every energy value identical.

**Validates: Requirements 10.1, 10.2, 7.4**

### Property 7: Total cost equals the sum of per-Appliance costs

_For any_ valid Appliance list and valid Tariff whose results are not out of range, the total Estimated_Cost equals the sum of per-Appliance Estimated_Costs within `1e-13 × |expected|`, and exactly when `expected` is 0 (for example a Tariff of 0 or an empty list).

**Validates: Requirements 10.3**

### Property 8: Invalid cost inputs return identified errors

_For any_ Tariff that is not a finite number ≥ 0 (OD-04 of §4.4.1; negative, `NaN`, `±Infinity`, strings, objects) or energy value that is not a finite number ≥ 0, `calculateCost` returns an error result naming the invalid input (`invalidTariff` or `invalidEnergy`), no number, and does not throw.

**Validates: Requirements 10.4, 10.5**

### Property 9: Calculation limits guard and propagate

_For any_ computed energy or cost value (including datasets built to exceed the limits), the calculator returns a number if and only if the value is finite and its magnitude is at most the matching Calculation_Limit; otherwise it returns an Out_Of_Range_Result naming the field and limit. Every total, difference, saved value, and percentage that depends on an Out_Of_Range_Result is itself an Out_Of_Range_Result, and every value that does not depend on one remains a number.

**Validates: Requirements 39.2, 39.7, 10.7**

### Property 10: Validators and formatters are total

_For any_ input value (`fc.anything()`, including `null`, `undefined`, arrays, and objects with wrong field types), every validator returns a Validation_Result without throwing and `isValid` is true exactly when `errors` is empty; every format function returns a `FormattedValue` without throwing and returns `error` for non-number inputs other than `null` percentages and Out_Of_Range_Results.

**Validates: Requirements 6.14, 11.10**

### Property 11: Validators report exactly the invalid fields

_For any_ valid Appliance and any subset S of its fields replaced by values from that field's invalid-value generator (whitespace-only and over-long names, non-category strings, non-finite numbers, values below the minimum (0.1 W, 0.01 h) or above the maximum, values with more than 2 decimal places for `powerWatts` and `hoursPerDay`, non-integers for integer fields, numeric strings, values above `billingPeriodDays` for days), `validateAppliance` returns errors whose keys are exactly S, each message naming the field. The same holds for `validateSettings` over `tariffPerKwh` (including more than 2 decimal places), `currency`, `billingPeriodDays`, and `isExampleTariff`.

**Validates: Requirements 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16, 8.1, 8.2, 8.3, 8.4, 8.8, 8.11, 39.1**

### Property 12: Form drafts round-trip to stored values

_For any_ valid Appliance, converting it to an `ApplianceDraft` (the edit form's prefill) and validating that draft returns an Appliance equal to the original, field for field (absent description stays absent).

**Validates: Requirements 1.7, 2.1**

### Property 13: Duplicate names keep the suffix within the limit

_For any_ valid name of 1–100 code points, the duplicate's name ends with " (copy)", has at most 100 code points, begins with the first `min(len, 93)` code points of the source when truncation applies, never splits a surrogate pair, and passes the name rule.

**Validates: Requirements 4.3**

### Property 14: Adding and duplicating Appliances touch only the new record

_For any_ application state with fewer than 200 Appliances, `applianceAdded` and `applianceDuplicated` increase the Appliance count by exactly 1, give the new Appliance an id not used by any Appliance or override key, copy all non-id, non-name fields of the source on duplication, leave every existing Appliance and every Scenario override unchanged, create no override for the new id, and set `isDemoData` to false.

**Validates: Requirements 1.4, 4.1, 4.2, 4.4, 26.10**

### Property 15: Editing and deleting Appliances follow the cascade rules

_For any_ application state and any existing Appliance, `applianceUpdated` replaces only that Appliance's fields while keeping its id, list position, all other Appliances, and all overrides unchanged; `applianceDeleted` removes exactly that Appliance, keeps the order of the others, removes its key from every Scenario and from the Working_Scenario in the same resulting state, keeps every Scenario (including ones left empty) with unchanged id, name, description, createdAt, and other overrides. Both set `isDemoData` to false.

**Validates: Requirements 2.2, 2.6, 3.2, 3.3, 19.4, 26.10**

### Property 16: Billing-period changes never alter usage data

_For any_ application state and any valid `billingPeriodDays` that is not blocked by the reduction check, `settingsSaved` leaves every Appliance and every override deep-equal to before, so every energy value is unchanged.

**Validates: Requirements 7.10**

### Property 17: Example-tariff flag transitions

_For any_ stored Electricity_Settings and any valid settings draft, saving yields `isExampleTariff = stored.isExampleTariff && parsedTariff === stored.tariffPerKwh`, independent of `billingPeriodDays`; confirming the tariff yields `false` and leaves the other three fields unchanged.

**Validates: Requirements 7.7, 7.12, 7.13**

### Property 18: Billing-period reduction check is exact

_For any_ application state and any candidate `billingPeriodDays` from 1 to 366, `checkBillingPeriodReduction` blocks the save if and only if some Appliance or saved override has `daysPerPeriod` greater than the candidate, and its affected lists contain exactly those Appliances and Scenarios.

**Validates: Requirements 8.5**

### Property 19: Ranking and highest consumer

_For any_ list of 1–200 valid Appliances (with generated ties in energy and name), the ranking is a permutation of the Appliances ordered by descending energy, then ascending name (code-unit order), then ascending id, with ranks 1..n, and the highest consumer equals the first ranking entry.

**Validates: Requirements 13.4, 13.5, 13.6**

### Property 20: Category totals partition the Baseline

_For any_ valid Appliance list, the category list contains exactly the categories that have at least one Appliance, each category total equals the sum of its Appliances' energy, the category totals sum to the total energy within tolerance, and the shares sum to 100 within `1e-13 × 100` = 1e-11 percentage points (the relative tolerance of D-21 applied to the expected sum) when the total is greater than 0.

**Validates: Requirements 13.7, 14.3, 3.6**

### Property 21: Chart data matches summary data

_For any_ valid Appliance list and Tariff, the energy and cost chart data contain one point per Appliance in ranking order with values identical to the ranking values, the category chart values equal the category totals, and point values sum to the Dashboard totals within the energy and cost tolerances.

**Validates: Requirements 14.1, 14.2, 14.4**

### Property 22: Simulator edits change only the edited field and invalid input hides all results

_For any_ Working_Scenario and any edit of one numeric Overridable_Field, a valid value sets (or, when equal to the Baseline value, removes) only that field of that Appliance's override, removes empty override objects, and clears that field's invalid entry; an invalid value only records the invalid entry and leaves all overrides unchanged; no stored override ever contains a key outside `hoursPerDay`, `daysPerPeriod`, `quantity`, `isExcluded`. After every edit, `selectSimulatorView` returns `invalidInputs` (no simulated value, `canSave: false`) exactly when at least one invalid entry exists and the Baseline is computable, `unavailable` (no simulated value, `canSave: false`) when a calculation fails, and `ready` with the comparison of the current overrides otherwise, so no simulated value from before an invalid edit is ever exposed (D-17).

**Validates: Requirements 15.3, 15.6, 15.12, 16.10, 17.10, 17.12**

### Property 23: The Simulator never changes the Baseline

_For any_ initial state and any sequence of Simulator commands (set value, set invalid value, toggle include, reset, save as new, update, open Scenario, leave Simulator), the Appliances and Electricity_Settings after the sequence are deep-equal to those before, and every saved Scenario created during the sequence stays deep-equal to its saved value after later Working_Scenario edits.

**Validates: Requirements 15.5, 15.8, 29.13**

### Property 24: Overrides replace only overridable fields

_For any_ valid Appliance and any valid override (or none), the effective Appliance takes `hoursPerDay`, `daysPerPeriod`, and `quantity` from the override when present and from the Baseline otherwise, always takes `id`, `name`, `category`, `powerWatts`, and `description` from the Baseline, and equals the Baseline (with `isExcluded = false`) when there is no override, as required by decision D-2.

**Validates: Requirements 19.1, 19.2, 15.14**

### Property 25: Excluded Appliances count as zero only in the simulation

_For any_ valid Baseline and override set, the simulated total energy equals the sum of effective energies over non-excluded Appliances, and the Baseline total is unaffected by `isExcluded` flags.

**Validates: Requirements 15.10**

### Property 26: Orphan overrides are ignored

_For any_ valid Baseline and override set, adding overrides keyed by ids that match no Appliance leaves every field of the ComparisonResult identical and produces no error.

**Validates: Requirements 19.3**

### Property 27: Comparison equals an independent reference model

_For any_ valid Baseline, override set, and Tariff, `compareScenario` returns an object with exactly the ten keys of 16.12 whose values match a straightforward reference implementation in the test (loop over Appliances, apply overrides field by field, apply the formulas of §4.1) within tolerance, so no value is hardcoded and the Simulator and Comparison_View produce identical strings for identical inputs.

**Validates: Requirements 16.5, 16.12, 18.5**

### Property 28: Identity scenario changes nothing

_For any_ valid Baseline, an override set that is empty, or whose every override has `isExcluded = false` (or absent) and values equal to the Baseline values, yields simulated totals equal to the Baseline totals, differences of 0, and percentages of 0 where the Baseline value is not 0.

**Validates: Requirements 16.6**

### Property 29: Differences are consistent with totals

_For any_ valid Baseline and override set without out-of-range results, `energyDifferenceKwh` equals `simulatedEnergyKwh − baselineEnergyKwh` within `1e-13 × max(|baselineEnergyKwh|, |simulatedEnergyKwh|)` kWh, and `costDifference` equals both `simulatedEstimatedCost − baselineEstimatedCost` and `energyDifferenceKwh × tariff` within `1e-13 × max(|baselineEstimatedCost|, |simulatedEstimatedCost|)`.

**Validates: Requirements 16.7**

### Property 30: Percentages follow the formula and are null at zero Baseline

_For any_ valid Baseline and override set, each percentage is `null` exactly when its Baseline value is 0 (never 0, `NaN`, or `Infinity`), and otherwise equals `((simulated − baseline) / baseline) × 100` within the Percentage_Tolerance `1e-11 × (|simulated| + |baseline|) / |baseline|` percentage points; when the Tariff is greater than 0, the cost percentage equals the energy percentage within the sum of the Percentage_Tolerance of both values. Generators include tiny Baselines (down to 10⁻⁶ kWh) with large simulated totals.

**Validates: Requirements 16.4, 16.9**

### Property 31: Saved values are exact negations

_For any_ valid Baseline and override set, `energySavedKwh === -energyDifferenceKwh` and `costSaved === -costDifference` (both numbers or both out of range), and no field is `-0`.

**Validates: Requirements 16.11**

### Property 32: Change labels and directions follow the displayed value

_For any_ finite difference d and kind `'energy'` or `'cost'` (generators include exact 0, `-0`, values just inside and just outside the half-unit rounding boundary of the displayed precision such as ±0.004, ±0.005, ±0.0049999, ±0.4, ±0.5, and large values), let s be the exact negation of d (16.11) and let `text(d)` be the Formatter output for d:

- `classifyDifference(d, kind)` is `decrease` if and only if `text(d)` starts with "-", `increase` if and only if `text(d)` does not start with "-" and shows a non-zero value (the Formatter prints no "+" for energy and cost), and `noVisibleChange` if and only if `text(d)` shows a zero value (all digits zero, no sign); the three outcomes are mutually exclusive and exhaustive, so the direction never disagrees with the sign of the displayed string;
- `changeLabel(s, kind)` is `estimatedSavings` exactly when `classifyDifference(d, kind)` is `decrease`, `estimatedIncrease` exactly when it is `increase`, and `noVisibleChange` exactly when it is `noVisibleChange`;
- both functions return `unknown` for every Out_Of_Range_Result, and neither changes d or s.

**Validates: Requirements 12.4, 12.6, 16.8, 18.4, 11.9**

### Property 33: Scenario edits preserve metadata

_For any_ state and any existing Scenario, `scenarioOverridesSaved` changes only that Scenario's overrides, `scenarioRenamed` changes only its name, and `scenarioDeleted` removes only that Scenario; in all three cases the Baseline and all other Scenarios are deep-equal to before and the edited Scenario keeps its id and createdAt.

**Validates: Requirements 17.3, 17.4, 17.6**

### Property 34: Snapshot persistence round trip

_For any_ valid PersistedData and ISO `lastModified`, writing through `SnapshotRepository` and reading back returns a `valid` outcome whose snapshot is deep-equal to the written one (version, lastModified, isDemoData, every field including `isExampleTariff`, array order, createdAt strings).

**Validates: Requirements 20.4, 21.8**

### Property 35: Coalesced writes store the last state

_For any_ sequence of 1–20 local data changes with arbitrary gaps (fake timers) and no Cross_Tab_Conflict, no more than 1000 ms after the last change the stored snapshot's data equals the last state, and every change is followed by a write within 1000 ms. The property applies only to a normal session without a Cross_Tab_Conflict: it excludes a Session_Lock (21.11) and an unresolved conflict (40.6), because 20.1 and 20.7 do not apply there. Property 47 covers those states.

**Validates: Requirements 20.1, 20.7**

### Property 36: Unreadable stored values are backed up verbatim

_For any_ stored string that is not a valid snapshot (random mutations of valid snapshots: truncation, wrong types, missing or newer version, invalid records, limits exceeded), then, in the branch where the backup write succeeds, the loader loads no record from it, starts with Demo_Data, and the backup key holds exactly the original string before any write to the snapshot key; in the branch where the backup write throws, `bootstrap()` returns `{ kind: 'recovery', reason: 'backupFailed' }` with no state, no `setItem` or `removeItem` is called on either key, and the stored value is still exactly the original string; a valid stored snapshot leaves an existing backup value untouched.

**Validates: Requirements 21.3, 21.4, 21.6, 21.9**

### Property 37: Export/import round trip

_For any_ Round_Trip_Valid_Data (25.4), serializing with the Exporter and parsing with the Importer succeeds without rejection and returns Appliances, Settings, Scenarios, and `isDemoData` equivalent to the original per 25.1(a)–(d) with strict `===` on values; when the input contains orphan overrides, the result equals the input with those overrides removed.

**Validates: Requirements 25.1, 25.2, 22.4, 22.5, 24.2**

### Property 38: Export is idempotent

_For any_ Round_Trip_Valid_Data and fixed `exportedAt`, the serialized Export_File of the original data and of the data after one export/import cycle are byte-identical.

**Validates: Requirements 25.3**

### Property 39: Rejected imports change nothing and name the problem

_For any_ valid Export_File and any single mutation of one field (wrong type, out-of-range value, missing required field, extra key, numeric string, `powerWatts` inside an override), the Importer rejects the file with an error whose path names the mutated record and field, and the application state and stored snapshot are deep-equal to before.

**Validates: Requirements 23.1, 23.4, 23.9, 23.10, 23.13, 23.15, 23.17, 32.4**

### Property 40: Import structural error conditions

_For any_ valid Export_File: duplicating any Appliance or Scenario id yields an error listing every duplicated id (23.6); adding an override for an id absent from the file yields an error naming the Scenario and id (23.7); inserting `__proto__`, `constructor`, or `prototype` as a key at any depth yields the disallowed-key error (23.8); any `version` other than `"1.0"` yields only the version error (23.5); any non-JSON or blank text yields the invalid-JSON error (23.2).

**Validates: Requirements 23.2, 23.5, 23.6, 23.7, 23.8**

### Property 41: Format round trip

_For any_ energy with magnitude ≤ `MAX_ENERGY_KWH`, cost with magnitude ≤ `MAX_COST_IDR`, and power in (0, 50,000], parsing the formatted string with the 11.7 procedure returns the input rounded half away from zero (on `String(value)`) to its Display_Precision, compared with `===`.

**Validates: Requirements 11.7, 11.8**

### Property 42: Values that round to zero carry no sign

_For any_ energy, cost, or percentage value whose magnitude is below half of the last displayed digit (including `-0`), the formatted string contains neither "+" nor "-".

**Validates: Requirements 11.9**

### Property 43: Displayed strings agree with exact decimal arithmetic

_For any_ dataset within the Req 39 limits whose inputs have at most 2 fraction digits and that produces no Out_Of_Range_Result, every formatted energy and cost string (per-Appliance, totals, simulated totals, differences, saved values) equals the string obtained by applying the same rounding to the exact result computed with scaled `BigInt` arithmetic in the test, skipping only cases whose exact value lies within `1e-13 × S` of a display rounding boundary, where S is the exact value's magnitude for per-Appliance values and totals, and `max(|Baseline value|, |simulated value|)` for differences and saved values (D-21). Percentage_Change strings are not covered (39.5).

**Validates: Requirements 39.5, 37.10, 11.1**

### Property 44: Domain functions are deterministic

_For any_ inputs (valid and invalid), repeated calls to the energy, cost, comparison, summary, Formatter, and validator functions with deep-equal arguments return deep-equal results, independent of call order, time zone, and the system clock (tests vary `TZ` and fake the clock).

**Validates: Requirements 30.4**

### Property 45: Domain functions do not mutate inputs

_For any_ inputs (valid and invalid), every argument passed to the energy, cost, comparison, summary, override, Formatter, and validator functions is deep-equal after the call to a `structuredClone` taken before it (inputs are also deep-frozen in the test so mutation throws).

**Validates: Requirements 30.5**

### Property 46: Hash parsing is exact

_For any_ string, `parseHash` returns `page` exactly for the five routes `#/dashboard`, `#/appliances`, `#/simulator`, `#/scenarios`, `#/settings`, `redirectToDashboard` exactly for `""`, `"#"`, `"#/"`, and `notFound` for every other string.

**Validates: Requirements 27.3, 27.4, 27.8**

### Property 47: Another tab's data is never overwritten silently, and a locked session writes nothing

_For any_ interleaving generated from these commands: local changes, import, reset, timer advances, `flush`, `pagehide`, `visibilitychange`, external writes (valid, unreadable, or removal) to the snapshot key, backup-write failures, and user choices ("Load latest data", "Replace saved data with this tab's version" confirmed or cancelled, "Load Demo Data"). The generator includes import and reset commands in the locked mode as well as in the normal mode. In either session mode:

- **Normal session.** The PersistenceController calls `setItem` on the snapshot key only when the stored value equals `lastKnownRaw`, or immediately after the user confirmed "Replace saved data with this tab's version" (in which case an unreadable stored value was copied to the backup key first). Whenever it skips a write for this reason, `conflict` is non-null; while `conflict` is non-null it performs no write to the snapshot key; and an external valid value is loaded without any write exactly when this tab has no Unsaved_Change (D-19). When the interleaving includes a backup-write failure (a storage double whose `setItem` throws for the backup key) during "Load latest data" or a confirmed replace over an unreadable stored value, the conflict stays unresolved, the stored value is byte-identical to before, neither key is written, `conflict.notice === 'backupFailed'`, no Session_Lock appears, and any subsequent local change (followed by timers, `flush`, `pagehide`) still causes no snapshot write while the conflict is unresolved (40.4, 40.5, 40.6, 40.11, D-26).
- **Locked session** (after `startLockedSession()`; no controller and no listener exist). Whatever the interleaving, including import and reset commands applied in memory, the storage double records no `setItem` or `removeItem` on any key, no conflict state is ever produced, and the stored value at the end equals the stored value at the start (21.10, 21.11, 40.11, D-26).

**Validates: Requirements 40.2, 40.3, 40.4, 40.5, 40.6, 40.7, 40.11, 21.6, 21.10, 21.11, 20.1, 20.7**

### Property 48: Decimal text parsing follows the 6.11 check order

_For any_ text from `arbDecimalText`, `parseDecimalInput` returns exactly one outcome, and that outcome is the first failing check in the order of 6.11 (required → not-a-number → ambiguous grouped number → whole-number for integer fields → too many decimal places), or a number; for every valid result the number equals `Number(trimmed.replace(',', '.'))`; and for any non-negative number with at most 2 decimal places, writing it with either `.` or `,` as separator and no grouping parses back to the same number (such text never matches the ambiguous pattern `^[1-9][0-9]{0,2}[.,][0-9]{3}$`, which needs exactly 3 fraction digits). Neither `.` nor `,` is ever read as a thousands separator (D-16).

**Validates: Requirements 6.11**

---

## 14. Directory Structure

All file names are kebab-case; React components are exported under PascalCase names (D-13). Existing directories are kept; `src/components/settings/`, `src/domain/formatting/`, `src/domain/serialization/`, `src/app/state/`, `src/app/router/`, `tests/support/`, and `scripts/` are added. The existing `src/App.tsx` and `tests/integration/App.test.tsx` are renamed to `app.tsx` / `app.test.tsx` when implementation starts (36.10), and `tests/unit/example.test.ts` is removed.

```
src/
├── main.tsx                         # bootstrap() → BootResult: 'recovery' → <RecoveryScreen />, 'ready' → <App initial={…} />
├── app.tsx                          # App: providers + AppShell
├── app/
│   ├── state/        app-state.ts · app-actions.ts · app-reducer.ts · initial-state.ts · simulator-view.ts
│   ├── contexts/     app-state-provider.tsx · slice-contexts.ts · persistence-status-context.ts · session-persistence.ts
│   ├── hooks/        use-appliances.ts · use-settings.ts · use-scenarios.ts · use-demo-flag.ts · use-session-locked.ts
│   │                 use-appliance-service.ts · use-settings-service.ts · use-simulator-service.ts
│   │                 use-scenario-service.ts · use-import-export-service.ts
│   │                 use-baseline-summary.ts · use-working-comparison.ts · use-simulator-view.ts
│   │                 use-scenario-comparisons.ts
│   │                 use-persistence-sync.ts · use-persistence-status.ts · use-unsaved-changes.ts
│   └── router/       routes.ts (ROUTES, parseHash, titles) · use-hash-route.ts · use-route-focus.ts
├── components/
│   ├── layout/       app-shell.tsx · app-header.tsx · primary-nav.tsx · compact-nav.tsx · skip-link.tsx
│   │                 global-banners.tsx · recovery-screen.tsx · cross-tab-conflict-banner.tsx
│   │                 replace-saved-data-dialog.tsx   (normal sessions only; never mounted in a Session_Lock)
│   │                 route-outlet.tsx
│   ├── dashboard/    summary-cards.tsx · consumption-ranking.tsx · category-distribution.tsx
│   │                 dashboard-charts.tsx · chart-figure.tsx · energy-by-appliance-chart.tsx
│   │                 cost-distribution-chart.tsx · category-comparison-chart.tsx · quick-simulation-link.tsx
│   ├── appliances/   appliance-list.tsx · appliance-row.tsx · appliance-form-dialog.tsx
│   │                 delete-appliance-dialog.tsx · formula-reveal.tsx
│   ├── simulator/    simulator-table.tsx · simulator-row.tsx · comparison-summary.tsx
│   │                 invalid-inputs-notice.tsx · unavailable-notice.tsx · save-scenario-dialog.tsx · update-scenario-dialog.tsx
│   ├── scenarios/    scenario-list.tsx · scenario-card.tsx · create-scenario-dialog.tsx
│   │                 rename-scenario-dialog.tsx · delete-scenario-dialog.tsx · comparison-view.tsx
│   ├── settings/     settings-form.tsx · tariff-status.tsx · storage-notice.tsx · data-management.tsx
│   │                 import-confirm-dialog.tsx · reset-confirm-dialog.tsx
│   └── shared/       modal.tsx · confirm-dialog.tsx · form-field.tsx · decimal-input.tsx · integer-input.tsx
│                     select-input.tsx · checkbox.tsx · button.tsx · icon-button.tsx · display-value.tsx
│                     estimate-label.tsx · disclaimer.tsx · change-indicator.tsx · savings-value.tsx
│                     empty-state.tsx · banner.tsx · live-announcer.tsx · scroll-region.tsx
│                     page-heading.tsx · visually-hidden.tsx · demo-data-label.tsx
│                     example-tariff-notice.tsx · error-boundary.tsx
├── pages/            dashboard-page.tsx · appliances-page.tsx · simulator-page.tsx · scenarios-page.tsx
│                     settings-page.tsx · not-found-page.tsx
├── domain/
│   ├── models/       appliance.ts · settings.ts · scenario.ts · data-set.ts · calculation.ts
│   │                 validation-result.ts · limits.ts · demo-data.ts · index.ts
│   ├── calculations/ energy.ts · cost.ts · guards.ts · summary.ts · overrides.ts · comparison.ts
│   │                 chart-data.ts · ordering.ts · billing-period.ts · index.ts
│   ├── formatting/   format.ts · change-labels.ts (classifyDifference, changeLabel; D-23)
│   ├── validation/   text.ts · decimal-input.ts · iso-date.ts · appliance.ts · settings.ts · scenario.ts
│   │                 override.ts · forbidden-keys.ts · data-set.ts · index.ts
│   ├── factories/    appliance-factory.ts · scenario-factory.ts · index.ts
│   └── serialization/ export-file.ts (buildExportFile, serializeExportFile, exportFileName) · snapshot.ts
├── repositories/     storage-like.ts · storage-keys.ts · snapshot-repository.ts · migrations.ts
├── services/         bootstrap.ts · locked-session.ts (startLockedSession; no storage access) · persistence-controller.ts · import-file.ts · export-download.ts · log-error.ts
├── hooks/            use-focus-trap.ts · use-return-focus.ts · use-document-title.ts
├── lib/              id.ts · clock.ts · cn.ts
└── styles/           index.css (Tailwind v4 @theme tokens, @utility card)

tests/
├── support/          arbitraries.ts · tolerance.ts · exact-decimal.ts · memory-storage.ts · render-app.tsx · fixtures/
├── unit/             (Node environment only)
│   ├── domain/       energy · cost · guards · summary · overrides · comparison · chart-data · format · change-labels
│   │                 validation-* · data-set · decimal-input · reference-cases · limits
│   │                 (Demo_Data 26.3 cases: validation-boundaries and factories)
│   │                 exact-decimal · determinism · performance · override-type   (*.test.ts)
│   ├── app/          app-reducer.test.ts · simulator-model.test.ts · simulator-view.test.ts · parse-hash.test.ts
│   ├── repositories/ snapshot-repository.test.ts · migrations.test.ts
│   ├── services/     bootstrap.test.ts · locked-session.test.ts · persistence-controller.test.ts · import-file.test.ts · export-file.test.ts
│   └── static/       domain-boundaries.test.ts · unsafe-apis.test.ts · file-names.test.ts · palette-contrast.test.ts
├── integration/      (jsdom) see §13.5
└── e2e/              (Playwright) see §13.6

scripts/              check-bundle-size.mjs (31.4) · check-dist-files.mjs (36.1)
```

`src/app/router/routes.ts` contains only pure code (`parseHash`, titles) so it can be unit-tested in the Node project; `use-hash-route.ts` holds the browser-specific part.

**OD-19 — formatting uses direct imports (§14).** Owner decision after the Task 14 / Gate B review: `src/domain/formatting/index.ts` is not created. Formatting modules are imported directly (`@/domain/formatting/format`, `@/domain/formatting/change-labels`); `formatting/` has no barrel. The barrels of `models/`, `calculations/`, `validation/` and `factories/` are unchanged. Not part of the D-n registry (§4.4.1).

**FR-13 conflict:** `.kiro/steering/coding-standards.md` shows PascalCase component files (`ApplianceCard.tsx`). D-13 (kebab-case files, PascalCase exports) is an approved decision and wins; the exact recommended steering edits are listed in §15.6. This design does not edit steering files.

The Settings page has no backup component (21.9, D-18): the earlier `backup-panel.tsx` was withdrawn.

---

## 15. Architecture Risks and Trade-offs

### 15.1 Technical and Browser Risks

| ID  | Risk                                                                                                                                                                                                                                       | Impact                                                         | Mitigation                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-1 | `Intl.NumberFormat` output can differ between engines or ICU versions (tie rounding on shortest decimal; the space character after "Rp" is irrelevant to the output because `stripCurrencySpace` removes every whitespace character, D-25) | Exact-string criteria (11.x, 29.5) could fail outside Chromium | `formatter-browser.spec.ts` runs the Formatter examples in each installed engine and asserts that no currency output contains whitespace; manual run per 35.4 for others; if an engine differs, normalize in `format.ts` (single place) |
| R-2 | Safari deletes script-writable storage (LocalStorage) for sites without user interaction for 7 days (Intelligent Tracking Prevention)                                                                                                      | Users may lose data without any app error                      | Settings storage notice recommends regular exports (20.6 text is already required); README states the limitation                                                                                                                        |
| R-3 | LocalStorage has no compare-and-swap across tabs                                                                                                                                                                                           | Two near-simultaneous writes: one wins                         | Requirement 40 detection after the fact (storage event, pre-write check, visibility check); data stays in both tabs' memory; the conflict banner forces a confirmed choice (§7.10, D-19)                                                |
| R-4 | Recharts 3 is large                                                                                                                                                                                                                        | 31.4 budget (350 KB gzip)                                      | Measure first; lazy-load charts if needed (DP-25)                                                                                                                                                                                       |
| R-5 | 200 Simulator rows × 4 inputs re-rendering per keystroke                                                                                                                                                                                   | 300 ms budget (15.4, 31.2)                                     | `React.memo` rows keyed by id with primitive props; comparison math is < 1 ms; measured in `performance.spec.ts`                                                                                                                        |
| R-6 | `crypto.randomUUID` missing on non-secure origins                                                                                                                                                                                          | Crash when adding on a LAN preview                             | `getRandomValues` fallback (§3.9)                                                                                                                                                                                                       |
| R-7 | React StrictMode double effects                                                                                                                                                                                                            | Duplicate listeners or cleared Working_Scenario in development | Listeners attached in effects with cleanup; Working_Scenario cleared from the route-transition effect, not on unmount                                                                                                                   |
| R-8 | `signDisplay: 'negative'` is a 2022–2023 Intl feature                                                                                                                                                                                      | Very old browsers throw `RangeError`                           | Outside 35.1 scope; module-level creation fails fast in tests if unsupported                                                                                                                                                            |

### 15.2 Numeric Precision

- Accepted trade-off: doubles instead of decimals (§4.8).
- Input bounds are final (D-15): `powerWatts` ≥ 0.1 W and `hoursPerDay` ≥ 0.01 h with at most 2 decimal places, so the smallest Appliance_Energy is 10⁻⁶ kWh and no valid input can underflow (A-55 resolved). The `percentageNotFinite` guard remains as defense in depth only.
- Tolerances are final (D-21): relative to operand magnitude, justified by γ₂₀₄ ≈ 2.2649 × 10⁻¹⁴ (§4.5). C-4 and C-5 are resolved; property tests use exactly the formulas of the Req 9 preamble, 16.7, 16.9, and 39.6.
- Residual: exact ties at a display rounding boundary lie inside the exclusion window of 39.5 and are not guaranteed to round as the exact decimal would; Percentage_Change strings are outside 39.5; very large percentages (up to about 8.784 × 10¹⁷ points) show all digits although only about 13 are meaningful (A-62, open).

### 15.3 Storage and Data

- Quota differs per browser (~5 million UTF-16 code units typical). The worst-case valid snapshot (~1.1 million characters) plus a backup of a corrupt value can approach the quota only if the corrupt value is itself huge; then the backup fails and 21.6 applies (data left in place).
- Backup limitations (D-18, 21.9): a single slot that a later unreadable value overwrites; readable only through browser developer tools; removed when the user clears site data or the browser evicts storage; no download, restore, or delete control. The README documents this and recommends regular exports (38.7).
- During an unresolved Cross_Tab_Conflict this tab saves nothing (40.6), and in a Session_Lock (21.6, 21.11) it saves nothing to either key for the rest of the session. Closing the tab in either state loses its unsaved changes; the conflict banner (conflict) and the persistent 20.5 warning plus the locked-session message (Session_Lock) say so (both messages are announced, §11.5; exports stay available in both states, 21.11(i), 40.4). In a Session_Lock the stored unreadable value is left exactly as it was, and a reload retries the backup.
- Working_Scenario loss on reload or navigation is by requirement (A-19, 27.5).

### 15.4 Accessibility and Testing Limitations

- axe detects roughly a third to a half of WCAG issues; 33.1 ("every WCAG criterion in every state") cannot be proven automatically. The manual audit of §11.8 (VoiceOver + Safari, keyboard-only, 320 px reflow, 200% zoom, WCAG 2.2 SC 2.4.11, 2.5.7, 2.5.8, 3.2.6, 3.3.7, 3.3.8) is required for every release candidate and gates the release (33.13, 33.14, D-20).
- jsdom has no layout and does not enforce `inert`; focus-trap behavior is unit-tested by key events, and layout/inert behavior is verified in Playwright.
- Recharts `ResponsiveContainer` needs `ResizeObserver`, which jsdom lacks; `tests/setup.ts` installs a minimal stub.
- Only Chromium is installed (FR-3); Firefox, WebKit, iOS Safari, and Chrome Android rely on manual runs (35.4, A-43).
- Timing tests (31.1–31.3) can be noisy on shared CI runners. Medians and warm-up runs reduce noise. The batch comparison of 31.1 is about 10⁴ multiplications plus 10⁴ small validations, far below a 50 ms budget, but this has not been measured yet because no code exists.

### 15.5 Foundation Risks (prerequisites before or early in implementation)

| FR                                                                                                    | Blocks                                    | When to fix                                                                | Fix (summary)                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1 Tailwind v4 ignores `tailwind.config.js`                                                         | All styling, contrast checks (33.2, 36.6) | Before any UI task                                                         | Move tokens to `@theme` in `index.css` (§8.6); delete the JS config                                                                                                                                                                                                                                               |
| FR-2 Undefined `.card`                                                                                | 36.6                                      | With FR-1                                                                  | `@utility card`                                                                                                                                                                                                                                                                                                   |
| FR-3 Playwright targets uninstalled engines                                                           | All E2E (35.2, 37.5)                      | Before the first E2E test                                                  | Chromium-only by default; optional engines behind `PW_ALL_BROWSERS=1`; production preview server                                                                                                                                                                                                                  |
| FR-4 Outdated versions in `docs/ARCHITECTURE.md`                                                      | 38.1                                      | Before submission                                                          | Update versions from `package.json`                                                                                                                                                                                                                                                                               |
| FR-5 No LICENSE file; no `license` field in `package.json` (MIT confirmed by D-24; status stays Open) | 38.2                                      | Before public submission (P-LICENSE, §16.5); does not block implementation | Create the root LICENSE file with the full MIT License text (copyright holder and year supplied by the owner, not specified anywhere yet), set `"license": "MIT"` in `package.json`, keep the README badge and License section naming MIT, and verify with the 38.2 check. Not created in the specification phase |
| FR-6 jsdom for all tests; browser globals for all of `src`                                            | 30.2, 30.3, 30.6                          | First task (before domain tests)                                           | Vitest projects; ESLint domain block (§13.2)                                                                                                                                                                                                                                                                      |
| FR-7 No coverage provider installed; `test:run` has no `--coverage`                                   | 37.1, 37.9, 38.5                          | Before the coverage gate                                                   | Install `@vitest/coverage-v8`; `test:run` with `--coverage`; 100% thresholds for `src/domain/**`                                                                                                                                                                                                                  |
| FR-8 No property-testing library                                                                      | 37.2, 37.10, 39.5                         | Before property tests                                                      | Install `fast-check`                                                                                                                                                                                                                                                                                              |
| FR-9 No accessibility checker                                                                         | 33.9                                      | Before a11y E2E                                                            | Install `@axe-core/playwright`                                                                                                                                                                                                                                                                                    |
| FR-10 No `engines` field                                                                              | 36.1, 38.6                                | Early                                                                      | `engines.node` = `^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0` (the intersection stated in requirements.md FR-10); README states the same minimum                                                                                                                                                                        |
| FR-11 Tests/config excluded from type check and lint; `tsconfig.test.json` fails                      | 36.4, 36.5 scope                          | Early                                                                      | Fix `tsconfig.test.json`, add a `typecheck` script, lint `tests/**` and config files (§13.2, §16.7)                                                                                                                                                                                                               |
| FR-12 Dev-only `npm audit` findings                                                                   | 36.5 hygiene                              | Track                                                                      | Keep ESLint 10; re-check when typescript-eslint updates `minimatch`; no downgrade without decision                                                                                                                                                                                                                |
| FR-13 Steering conflicts with D-4, D-6, D-7, D-10, D-11, D-13, D-15, D-20, DP-32                      | Contributor guidance                      | Owner decision                                                             | Apply the edits of §15.6 (not done here)                                                                                                                                                                                                                                                                          |
| FR-14 `@types/node` not installed                                                                     | 36.4 scope, FR-11                         | With FR-11                                                                 | Install `@types/node`                                                                                                                                                                                                                                                                                             |

All FR rows remain **Open**, matching the Foundation Risks table of requirements.md. Inspected facts and exact corrections are in §16.7.

### 15.6 Steering Conflicts and Recommended Edits

The owner applies these edits (C-3, FR-13); this design does not change steering files. Each edit aligns a steering statement with an approved decision or requirement and weakens none of them.

| File                                                                 | Current text (quoted or summarized)                                                                                                                                                                | Recommended edit                                                                                                                                                                                                                                                                                                                                                                           | Source                   |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `coding-standards.md` → Files and Directories                        | "Component files should match component name: `ApplianceCard.tsx`"; example tree with `ApplianceCard.tsx`, `ApplianceForm.tsx`, `Button.tsx`, `Modal.tsx`; import example `from './ApplianceCard'` | "All source and test file names are kebab-case; React components are exported under PascalCase names (for example `appliance-card.tsx` exports `ApplianceCard`)." Rename the tree entries to `appliance-card.tsx`, `appliance-form.tsx`, `button.tsx`, `modal.tsx` and the imports to `'./appliance-card'`, `'./appliance-form'`                                                           | D-13, 36.10, 36.11       |
| `coding-standards.md` → Validation Rules ("Specific Rules from PRD") | `powerWatts: number > 0`; `hoursPerDay: 0 < number ≤ 24`; `quantity: positive integer`; `tariffPerKwh: number ≥ 0`; `billingPeriodDays: positive integer`; `currency: non-empty string`            | `powerWatts: 0.1 ≤ number ≤ 50,000, at most 2 decimal places`; `hoursPerDay: 0.01 ≤ number ≤ 24, at most 2 decimal places`; `quantity: integer 1–100`; `tariffPerKwh: 0 ≤ number ≤ 100,000, at most 2 decimal places`; `billingPeriodDays: integer 1–366`; `currency: exactly "IDR"`; add "form text is parsed per criterion 6.11 (`,` or `.` decimal separator, no thousands separators)" | D-6, D-14, D-15, D-16    |
| `coding-standards.md` → Validation Errors example                    | `if (!appliance.powerWatts \|\| appliance.powerWatts <= 0)` with "Power rating must be greater than zero"                                                                                          | Check `powerWatts < 0.1 \|\| powerWatts > 50000` and decimal places; message "Power must be at least 0,1 W."                                                                                                                                                                                                                                                                               | D-15, 6.4, 6.17          |
| `coding-standards.md` → Component Definition                         | "Use **function components** exclusively"                                                                                                                                                          | Add: "Exception: React error boundaries must be class components because React provides no hook equivalent. PlugWise has exactly two, `RootErrorBoundary` and `PageErrorBoundary` (design §10.7)."                                                                                                                                                                                         | React API, 28.1, 28.5    |
| `coding-standards.md` → Color Contrast                               | "Ensure WCAG AA contrast ratios"; "Test with dark and light themes"                                                                                                                                | "Ensure WCAG 2.2 Level AA (contrast 4.5:1 normal text, 3:1 large text and UI components)"; "The MVP has a dark theme only; test that theme."                                                                                                                                                                                                                                               | D-20, 33.1, 33.2, DP-32  |
| `coding-standards.md` → Null Safety                                  | "Prefer `null` over `undefined` for intentionally missing values"                                                                                                                                  | Add: "Optional persisted fields (for example Appliance `description`) are omitted, never `null` or `undefined` in stored or exported data. `null` is used where the domain defines it, such as a Percentage_Change with a zero Baseline."                                                                                                                                                  | 4.1, 25.1(b), D-10, C-10 |
| `coding-standards.md` → Code Comments and Unit Tests examples        | `calculateEnergy(appliance: Appliance): number`; `expect(calculateEnergy(appliance)).toBe(120)`                                                                                                    | Use the design signature `calculateApplianceEnergy(appliance: unknown, billingPeriodDays: number): CalcOutcome<GuardedNumber>` and assert with the Req 29 tolerance, for example `expect(result).toEqual({ ok: true, value: 120 })`                                                                                                                                                        | §4.2, 9.6, 29.12         |
| `coding-standards.md` → Integration test example                     | `screen.getByText(/total: 120 kWh/i)`                                                                                                                                                              | Use the formatted string, for example `screen.getByText('120,00 kWh')`                                                                                                                                                                                                                                                                                                                     | 11.3, D-6                |
| `coding-standards.md` → Try-Catch example                            | `console.error('Failed to save to localStorage:', error)`                                                                                                                                          | Log the error name and a context only, for example `console.error('[PlugWise]', 'saveSnapshot', error instanceof Error ? error.name : typeof error)`                                                                                                                                                                                                                                       | 28.3, DP-26              |
| `architecture.md` → Calculation Modules                              | `calculateEnergy(appliance): number`; `calculateCost(energyKwh, tariff): number`; `compareScenarios(baseline: Appliance[], scenario: Appliance[], tariff: number): ComparisonResult`               | `calculateApplianceEnergy(appliance, billingPeriodDays): CalcOutcome<GuardedNumber>`; `calculateCost(energyKwh, tariffPerKwh): CalcOutcome<GuardedNumber>`; `compareScenario(appliances, overrides: OverrideMap, settings): CalcOutcome<ComparisonResult>` and `compareScenarios(appliances, scenarios, settings)`; Scenarios hold only Overrides, never copied Appliances                 | D-11, §4.2, §5.4         |
| `architecture.md` → (comparison result)                              | single percentage difference                                                                                                                                                                       | `ComparisonResult` with the ten fields of 16.12, including separate `energyPercentageDifference` and `costPercentageDifference`, each `null` when its Baseline is 0                                                                                                                                                                                                                        | D-9, D-10, 16.12         |
| `architecture.md` → LocalStorage Data Schema                         | `{ version, appliances, settings, scenarios, lastModified }`                                                                                                                                       | `{ version: "1.0", appliances, settings: { tariffPerKwh, currency: "IDR", billingPeriodDays, isExampleTariff }, scenarios, isDemoData, lastModified }`                                                                                                                                                                                                                                     | D-4, D-7, 20.2           |
| `architecture.md` → Repository Pattern example                       | `ApplianceRepository` with `getAll/getById/save/delete`                                                                                                                                            | `SnapshotRepository` that reads and writes the complete Application_Snapshot (matches the same file's "Atomicity: save complete snapshots")                                                                                                                                                                                                                                                | §7.1, 20.1               |
| `architecture.md` → Domain structure                                 | `models/`, `calculations/`, `validation/`                                                                                                                                                          | Add `formatting/`, `factories/`, `serialization/` (all pure)                                                                                                                                                                                                                                                                                                                               | §14, DP-3                |
| `architecture.md` → Accessibility                                    | "Color contrast compliance (WCAG AA minimum)"                                                                                                                                                      | "WCAG 2.2 Level AA; automated axe checks plus a manual audit per release candidate (33.13, 33.14)"                                                                                                                                                                                                                                                                                         | D-20                     |
| `architecture.md` → Performance "Lazy Loading: Code split by route"  | route-level code splitting                                                                                                                                                                         | "Measure the initial bundle first; split only if the 350 KB gzip budget of 31.4 is exceeded"                                                                                                                                                                                                                                                                                               | DP-25, 31.4              |
| `architecture.md` → themes                                           | No dark/light theme statement found in `architecture.md` (requirements FR-13 attributes one to it; only `coding-standards.md` contains "Test with dark and light themes")                          | No edit needed for themes                                                                                                                                                                                                                                                                                                                                                                  | —                        |
| `product.md`                                                         | "Export and import scenario data", "Reset to demo data", disclaimers, non-goals                                                                                                                    | No conflict found. All statements are consistent with D-1…D-21 and Requirements 1–40                                                                                                                                                                                                                                                                                                       | —                        |

---

## 16. Implementation Readiness

### 16.1 Finalized Decisions (from requirements.md)

D-1 through D-14 are adopted without change: unsaved Working_Scenario (D-1), four overridable fields (D-2), delete warning and cascade (D-3), Demo_Data on first launch (D-4), confirmed full-replace import with complete validation (D-5), IDR with `id-ID` formatting (D-6), persistent `isExampleTariff` (D-7), hash routing (D-8), difference sign convention and saved values (D-9), separate nullable percentages (D-10), override-only Scenarios (D-11), no external analytics (D-12), kebab-case files (D-13), numeric limits and guards (D-14). D-15 through D-21 (approved in Phase 1.3) are adopted and replace the former design proposals: numeric input bounds and 2-decimal precision (D-15, was DP-5), deterministic decimal input parsing (D-16, was DP-6), Simulator invalid-input behaviour, "Update scenario" with confirmation, and "Open in Simulator" (D-17, was DP-11), automatic single-slot backup with no UI controls (D-18, was DP-13), cross-tab conflict handling (D-19, was DP-16), WCAG 2.2 AA with a manual audit (D-20, was DP-31), and magnitude-relative numeric tolerances (D-21). D-22 to D-24 (approved in Phase 1.4) are adopted as well, and D-25 (Task 0 specification gate) with them, followed by D-26 (approved after the Task 0 gate; the four judgment calls A-33 a–d, §7.11): a failed startup backup shows the dedicated Recovery_Screen under a Session_Lock (no data loaded, nothing written, one action "Load Demo Data"), separate from the Cross_Tab_Conflict of Requirement 40 (D-22 as refined by the Task 0 gate, §7.1, §7.4, §7.10, §7.11), difference labels and directions follow the displayed rounding (D-23, §4.6.1, §5.5), the license is MIT with the LICENSE file still to be created (D-24, P-LICENSE in §16.5), and currency strings carry no whitespace, "Rp207.900" (D-25, §4.6). The 22 "Assumption" rows of requirements.md (A-2, A-5, A-10, A-14, A-15, A-16, A-17, A-18, A-19, A-24, A-26, A-27, A-29, A-31, A-36, A-40, A-43, A-44, A-47, A-48, A-49, A-50) are used as written; their defaults are tabulated in §16.4(b).

### 16.2 Conflicts Found (recommended resolutions)

| ID   | Conflict                                                                                                                                                                                                  | Recommendation or resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-1  | Earlier 33.1 / 33.9 text named WCAG 2.1 AA while the design targeted WCAG 2.2 AA                                                                                                                          | **Resolved by D-20.** 33.1 and 33.9 now name WCAG 2.2 AA; the WCAG-version part of A-42 is closed; manual audit per 33.13 / 33.14 (§11.8)                                                                                                                                                                                                                                                                                                                                        |
| C-2  | 20.1 / 20.7 require a write within 1 s of every change; the cross-tab design suspends writes during a conflict                                                                                            | **Resolved by D-19.** 40.6 is an explicit exception, and 20.1 / 20.7 state that they do not apply while a Cross_Tab_Conflict is unresolved (§7.10). The second exemption of 20.1 / 20.7 is the Session_Lock after a failed startup backup (21.6, 21.11, D-22), implemented by creating no controller at all (§7.11)                                                                                                                                                              |
| C-3  | Steering vs approved decisions (FR-13): file naming, calculator and comparison signatures, percentage fields, validation limits, currency, persisted schema, themes, WCAG version, error-boundary classes | Approved decisions win; the exact recommended edits are in §15.6; error boundaries are the documented exception                                                                                                                                                                                                                                                                                                                                                                  |
| C-4  | An absolute percentage tolerance cannot hold for very large percentages (tiny Baselines)                                                                                                                  | **Resolved by D-21.** Percentage_Tolerance `1e-11 × (                                                                                                                                                                                                                                                                                                                                                                                                                            | S              | +   | B               | ) /                                               | B   | ` (16.9, 39.6; §4.5) |
| C-5  | The rounding-boundary exclusion window for differences must scale with the operands, not with the difference                                                                                              | **Resolved by D-21.** Window `1e-13 × S` with S = `max(                                                                                                                                                                                                                                                                                                                                                                                                                          | Baseline value | ,   | simulated value | )` for differences and saved values (37.10, 39.5) |
| C-6  | 11.5 says "percent style"; DP-4 uses decimal style + "%"                                                                                                                                                  | Output is identical for `id-ID` (verified); keep DP-4 or switch with a one-line change                                                                                                                                                                                                                                                                                                                                                                                           |
| C-7  | 6.11 rejects non-numeric text while 23.10 rejects numeric strings                                                                                                                                         | Not a contradiction under the two-layer validation of §10.1 (text drafts vs typed values)                                                                                                                                                                                                                                                                                                                                                                                        |
| C-8  | The former DP-5 made 6.4, 6.6, and 8.1 stricter than their earlier "> 0" wording                                                                                                                          | **Resolved by D-15.** 6.4 (≥ 0.1 W), 6.6 (≥ 0.01 h), and 8.1 now include the minimums and the 2-decimal-place rule                                                                                                                                                                                                                                                                                                                                                               |
| C-9  | Labels chosen from the unrounded sign could show "Estimated increase Rp0" next to a value that displays as zero                                                                                           | **Resolved by D-23.** Labels and directions come from the value rounded at its displayed precision, per value (energy 2 fraction digits, cost 0); a value that displays as zero is "No visible change" (§4.6.1, §5.5)                                                                                                                                                                                                                                                            |
| C-10 | Coding standards prefer `null` for missing values; 4.1 and 25.1(b) require an absent `description`                                                                                                        | Requirement wins: `description` is an optional property, never `null`                                                                                                                                                                                                                                                                                                                                                                                                            |
| C-11 | PRD 10.4 shows "Energy difference: 60 kWh" for a reduction; D-9 defines it as −60                                                                                                                         | D-9 wins; the positive 60 appears as Energy_Saved ("Estimated savings")                                                                                                                                                                                                                                                                                                                                                                                                          |
| C-12 | 21.6 forbids any write for the rest of the session after a failed startup backup, while 40.3 always offers "Replace saved data with this tab's version"                                                   | **Resolved by D-22 (Task 0 refinement).** A failed startup backup shows the dedicated Recovery_Screen under a Session_Lock: no data is loaded, nothing is written to either key, and the only action is "Load Demo Data", which loads Demo_Data in memory only. This replaces the earlier proposal of a conflict banner with a disabled "Replace" control. The Cross_Tab_Conflict cannot arise in a Session_Lock, and a mid-session backup failure creates no lock (§7.1, §7.11) |

### 16.3 Design Proposals Requiring Confirmation

The proposals formerly marked ★ (they changed user-visible rules or added UI) were decided in Phase 1.3: DP-5 → D-15, DP-6 → D-16, DP-11 → D-17, DP-13 → D-18, DP-16 → D-19, DP-31 → D-20; D-21 settles numeric tolerances. Their rows below record the final decision. The remaining DPs are implementation-level proposals within the requirements and need no change to requirements.md.

| DP    | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Related                                                           |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| DP-1  | Single root reducer with slice contexts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Architecture steering                                             |
| DP-2  | Hand-written hash router (~50 lines), anchor-based links                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | D-8                                                               |
| DP-3  | Formatter in `src/domain/formatting` using `Intl` only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A-39                                                              |
| DP-4  | Percentages formatted in decimal style + "%"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 11.5, C-6                                                         |
| DP-5  | **Finalized as D-15:** `powerWatts` 0.1–50,000 W, `hoursPerDay` 0.01–24 h, `tariffPerKwh` 0–100,000, each with at most 2 decimal places; integer limits unchanged; `percentageNotFinite` kept as a defensive guard                                                                                                                                                                                                                                                                                                                       | A-55 (resolved), C-8 (resolved)                                   |
| DP-6  | **Finalized as D-16:** decimal input accepts `,` or `.`; never a thousands separator; ambiguous grouped forms such as `1.500`, `1,500`, `12.345` rejected; deterministic check order of 6.11 (§10.2)                                                                                                                                                                                                                                                                                                                                     | A-26 (input part)                                                 |
| DP-7  | Trim name/description in forms; empty Appliance description absent; lengths in code points                                                                                                                                                                                                                                                                                                                                                                                                                                               | A-21                                                              |
| DP-8  | Appliance insertion order, duplicate inserted after source; Scenarios stored by creation, shown newest first; categories by energy; comparison columns in selection order                                                                                                                                                                                                                                                                                                                                                                | A-22                                                              |
| DP-9  | Ties use exact equality; names compared by code-unit order                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | A-15, A-28                                                        |
| DP-10 | `crypto.randomUUID` + fallback, injected `newId`, uniqueness loop; ID pattern `^[A-Za-z0-9_-]{1,100}$` minus forbidden names; fixed demo IDs                                                                                                                                                                                                                                                                                                                                                                                             | A-36, A-39, A-35                                                  |
| DP-11 | **Finalized as D-17:** while any Simulator input is invalid, per-field errors are shown, simulated values and the comparison are hidden behind "Fix the highlighted inputs to see the comparison.", and "Save as new scenario" / "Update scenario" are disabled with "Fix the highlighted inputs before saving."; "Update scenario" requires confirmation; "Open in Simulator" on every Scenario. A-27 working default: Baseline-equal values remove the override; "Save as new scenario" links the Working_Scenario to the new Scenario | A-27, 15.12, 15.15–15.17, 16.10                                   |
| DP-12 | Orphan overrides tolerated on load, ignored, stripped on open/update/export                                                                                                                                                                                                                                                                                                                                                                                                                                                              | A-32                                                              |
| DP-13 | **Finalized as D-18:** keys `plugwise:snapshot` and `plugwise:snapshot-backup`; the single-slot backup is written automatically before unreadable data is overwritten and never deleted automatically; no download, restore, or delete control; limitations documented in the README (21.9, 38.7)                                                                                                                                                                                                                                        | A-33 (backup part)                                                |
| DP-14 | Write the Demo_Data snapshot immediately on first launch and after backup                                                                                                                                                                                                                                                                                                                                                                                                                                                                | A-33                                                              |
| DP-15 | Debounce 250 ms, max wait 1000 ms, flush on `pagehide`/hidden; retry on next change                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A-33                                                              |
| DP-16 | **Finalized as D-19 / Requirement 40:** detection by storage event, pre-write raw comparison, and visibility check; automatic load only without an Unsaved_Change; otherwise (and for unreadable or removed values) a Cross_Tab_Conflict with "Load latest data" and a confirmed "Replace saved data with this tab's version"; no writes during the conflict; a mid-session backup failure keeps the conflict with a message and creates no Session_Lock (D-22, 40.11)                                                                   | A-33 (multiple-tab part), C-2 (resolved), C-12 (resolved by D-22) |
| DP-17 | Stored snapshot with > 200 Appliances, > 50 Scenarios, duplicate ids, or unknown keys is unreadable                                                                                                                                                                                                                                                                                                                                                                                                                                      | A-61                                                              |
| DP-18 | Export file name uses the local date; export/import/reset in Settings "Your data"; stay on Settings after reset                                                                                                                                                                                                                                                                                                                                                                                                                          | A-34, A-36                                                        |
| DP-19 | Import: 5 MiB = 5,242,880 bytes; all errors collected, first 20 shown; zero-based paths; unknown keys rejected; `exportedAt` optional but validated; counts in the confirmation; Working_Scenario and comparison selection cleared                                                                                                                                                                                                                                                                                                       | A-35                                                              |
| DP-20 | Strict, case-sensitive routes; unknown hash kept; current-page link is a no-op; focus `h1` and scroll top after navigation; page title kept during a page fallback                                                                                                                                                                                                                                                                                                                                                                       | A-52, A-53, A-54, A-37                                            |
| DP-21 | Focus after deleting the trigger: next row's Edit, previous row's Edit, then "Add appliance" / "Create scenario"                                                                                                                                                                                                                                                                                                                                                                                                                         | 3.7, 33.12, A-37                                                  |
| DP-22 | Custom modal (`role="dialog"`, `inert` background, Tab wrap) instead of native `<dialog>`                                                                                                                                                                                                                                                                                                                                                                                                                                                | 33.5                                                              |
| DP-23 | `<html lang="en">`; numbers not language-tagged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | A-26                                                              |
| DP-24 | Horizontal bar charts; rank-prefixed labels; cost share N/A when total cost is 0; SVG hidden, table alternative                                                                                                                                                                                                                                                                                                                                                                                                                          | A-30                                                              |
| DP-25 | Lazy-load charts only if the 350 KB budget is exceeded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 31.4, A-18                                                        |
| DP-26 | Error logging with context and error name only; services catch handler/async errors                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A-38                                                              |
| DP-27 | Formatter error renders "—" with "Value unavailable"; OOR chart points omitted with message                                                                                                                                                                                                                                                                                                                                                                                                                                              | A-58, A-59                                                        |
| DP-28 | Scenario `createdAt` displayed as local `YYYY-MM-DD HH:mm`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 17.7, 18.1                                                        |
| DP-29 | Comparison selection is page-local and not persisted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | A-50                                                              |
| DP-30 | Vitest Node/jsdom projects; E2E against `vite preview` of the production build; Chromium by default                                                                                                                                                                                                                                                                                                                                                                                                                                      | FR-3, FR-6, FR-7                                                  |
| DP-31 | **Finalized as D-20:** WCAG 2.2 AA target; axe with WCAG 2.2 tags; manual audit and release gate (§11.8)                                                                                                                                                                                                                                                                                                                                                                                                                                 | C-1 (resolved), A-42 (version part closed), 33.13, 33.14          |
| DP-32 | Dark theme only for the MVP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | A-42                                                              |
| DP-33 | Repeated duplicates are named "X (copy) (copy)"; duplication saves immediately                                                                                                                                                                                                                                                                                                                                                                                                                                                           | A-47                                                              |
| DP-34 | "Settings saved." visible text plus polite announcement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | A-49, 33.8                                                        |
| DP-35 | New Appliance_Form starts with no category selected: a disabled, hidden-from-list prompt "Choose a category" with value `""` shows until the user picks one of the six values. Tests for 1.3 count only selectable options. Alternative if 1.3's "no other value" is read strictly: preselect "Other". Also, the delete dialog mentions only saved Scenarios because the Working_Scenario is always empty on the Appliances page (27.5)                                                                                                  | A-23, A-46                                                        |

### 16.4 Decision Status: Confirmed, Assumed, Deferred, Open

Verified against the Open Questions table of requirements.md (statuses Resolved / Assumption / Deferred / Open; A-60 does not exist in that table). The 61 rows split as 15 Resolved, 22 Assumption, 23 Deferred, and 1 Open (recounted from the status column of requirements.md).

#### (a) Confirmed decisions

D-1 to D-26 (§16.1) and the 15 Resolved rows of the Open Questions table: A-1, A-3, A-4, A-6, A-7, A-8, A-9, A-11, A-12, A-13, A-20, A-25, A-51, A-55, A-57. The design follows them as written. In particular A-57 is settled by D-23 (labels come from the displayed value; §4.6.1, §5.5) the failed-backup write suppression part of A-33 by D-22 (§7.1, §7.11), the currency string question A-51 by D-25 ("Rp207.900", §4.6; Resolved, so tests and the Formatter follow D-25 and no owner note remains), and the four judgment calls of the Task 0 refinement (A-33 a–d) by D-26 (§7.11): a Session_Lock has no controller and no listeners, a mid-session backup failure keeps the conflict unresolved with persistence suspended, "Load Demo Data" is the explicit confirmation, and import and reset stay available in memory in a locked session with the loss of changes communicated. They are confirmed, not pending.

#### (b) Assumptions (working defaults, pending confirmation)

Each default is used as written in requirements.md. Changing one changes only the criteria that cite it.

| ID   | Working default used by this design                                                                                                                                       | Criteria                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| A-2  | Reject a `billingPeriodDays` reduction below any `daysPerPeriod` and list the affected Appliances and Scenarios (§6.4)                                                    | 8.5                           |
| A-5  | On Appliance edit, overridden fields keep the Override and other fields follow the Baseline (§5.2)                                                                        | 2.6, 19.1, 19.3, 19.4         |
| A-10 | Global Tariff only; no per-Scenario Tariff                                                                                                                                | 7.8                           |
| A-14 | Duplicate name = source name + " (copy)", source part truncated to 93 code points when needed                                                                             | 4.3                           |
| A-15 | Highest-consumer ties: ascending `name`, then ascending `id`                                                                                                              | 13.5, 13.6                    |
| A-16 | At least 3 Scenarios compared side by side; Scenario names need not be unique                                                                                             | 18.2                          |
| A-17 | 5 MB import limit (design: 5,242,880 bytes, DP-19)                                                                                                                        | 23.3                          |
| A-18 | Bundle budget 350 KB gzip initial JavaScript (DP-25)                                                                                                                      | 31.4                          |
| A-19 | The Working_Scenario is not persisted across reloads                                                                                                                      | 15.1                          |
| A-24 | Unsaved form edits and the Working_Scenario are discarded without a confirmation prompt                                                                                   | 1.6, 2.4, 7.9, 15.1, 27.5     |
| A-26 | English UI text with `id-ID` number formatting (DP-23)                                                                                                                    | 7.7, 11.2, 33.10              |
| A-27 | Re-entering a Baseline value removes that Override field; after "Save as new scenario" the Working_Scenario keeps its Overrides and is linked to the new Scenario (DP-11) | 15.3, 15.8, 15.15             |
| A-29 | The Dashboard appliance count shows records, not the sum of `quantity`                                                                                                    | 13.3                          |
| A-31 | The Comparison_View is a section of the Scenarios page at `#/scenarios`                                                                                                   | 18.1                          |
| A-36 | `isDemoData` clears on any Appliance add, edit, duplicate, or delete; reset control in Settings, page stays on Settings (DP-18)                                           | 26.x                          |
| A-40 | Performance thresholds and measurement protocol as stated in 31.1–31.4 (1 KB = 1000 bytes in the bundle script as the stricter reading)                                   | 15.4, 31.x                    |
| A-43 | "Latest two" counted on the release date; manual runs for browsers Playwright does not cover                                                                              | 35.x                          |
| A-44 | 100 generated inputs per property test; remaining points follow §13                                                                                                       | 37.x                          |
| A-47 | Duplication saves immediately; repeated duplicates are named "X (copy) (copy)" (DP-33)                                                                                    | 4.1, 4.3                      |
| A-48 | "Estimated increase" and "No visible change" labels (D-23); the other sub-questions follow the criteria text                                                              | 5.x, 7.6, 12.x                |
| A-49 | Settings save is a single record; save message "Settings saved." with a polite announcement (DP-34)                                                                       | 7.3, 7.6, 7.7, 7.13, 8.5, 8.6 |
| A-50 | Per-Appliance breakdown in the Comparison_View is out of scope; selection is page-local and not persisted (DP-29)                                                         | 18.x                          |

#### (c) Deferred decisions

Not decided; they do not block implementation. The design default in the last column applies, and it is **not** a requirement. If the owner decides otherwise, only the cited design sections change.

| ID               | Topic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Criteria                                        | Design default                                                                                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-21             | Text trimming, empty description, length unit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 1.7, 2.2, 4.3, 6.1, 6.2, 6.10, 13.5, 17.2, 25.1 | DP-7                                                                                                                                                                                                                                                        |
| A-22             | List, category, and column ordering                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 1.5, 4.5, 5.1, 13.7, 14.3, 17.7, 18.1           | DP-8                                                                                                                                                                                                                                                        |
| A-23             | Initial category in a new Appliance_Form                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 1.2                                             | DP-35                                                                                                                                                                                                                                                       |
| A-28             | Tie tolerance and name collation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 13.5, 13.6                                      | DP-9                                                                                                                                                                                                                                                        |
| A-30             | Chart types, top-N, cost share at total 0, duplicate labels                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 14.1–14.8                                       | DP-24                                                                                                                                                                                                                                                       |
| A-32             | Orphan overrides in stored snapshots                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 19.3, 21.1, 21.3                                | DP-12                                                                                                                                                                                                                                                       |
| A-33 (remainder) | Tab close inside the 1 s window, write right after Demo_Data load, partial recovery versus whole rejection, handling of a newer Schema_Version. Backup retention is D-18, multiple tabs D-19, write suppression after a failed startup backup D-22, and the four judgment calls (a–d) of the Task 0 refinement are resolved by D-26 (design §7.11). Whether the persistence warning is dismissable is resolved by owner decision: it is not manually dismissible and stays visible until a later write succeeds (20.5, 20.8; §7.6) | 20.1, 20.5, 20.7, 21.2–21.11, 40.4, 40.5, 40.11 | DP-14 (immediate demo write), DP-15 (flush on `pagehide`), whole-value rejection (§7.4), newer version unreadable (§7.4). The warning behavior (no dismiss control, removed only by a later successful write) is owner-decided, not a design default (§7.6) |
| A-34             | Export filename time zone, control location, feedback, size                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 22.1, 22.2, 25.4                                | DP-18                                                                                                                                                                                                                                                       |
| A-35             | Import error reporting details, byte definition, unknown fields, `exportedAt`, id format                                                                                                                                                                                                                                                                                                                                                                                                                                           | 17.2, 23.x, 24.x                                | DP-19, DP-10                                                                                                                                                                                                                                                |
| A-37             | Focus management after delete and navigation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 3.7, 27.5, 33.5, 33.12                          | DP-20, DP-21                                                                                                                                                                                                                                                |
| A-38             | Errors outside rendering, repeated crash, pending write                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 28.x                                            | DP-26                                                                                                                                                                                                                                                       |
| A-39             | Domain layer dependencies, Formatter placement, factory determinism                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 30.x, 37.1                                      | DP-3, DP-10                                                                                                                                                                                                                                                 |
| A-41             | Offline use and `blob:` / `data:` URLs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 32.1                                            | §7.7 (blob downloads only)                                                                                                                                                                                                                                  |
| A-42 (remainder) | Theme scope, minimum viewport height, tablet layout, menu auto-close, charts at 320 px, Simulator announcements (WCAG version and manual audit are decided by D-20)                                                                                                                                                                                                                                                                                                                                                                | 33.x, 34.x                                      | DP-32, §11.5, §11.7                                                                                                                                                                                                                                         |
| A-46             | Delete dialog wording for the Working_Scenario, undo, success notice                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 3.1, 3.3                                        | DP-35 note                                                                                                                                                                                                                                                  |
| A-52             | Hash variants (case, trailing slash, query)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 27.3, 27.4                                      | DP-20                                                                                                                                                                                                                                                       |
| A-53             | Current-page link, back/forward with an open modal, scroll position                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 27.5, 27.6                                      | DP-20                                                                                                                                                                                                                                                       |
| A-54             | `aria-current` and title during a page fallback; navigation timing                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 27.2, 27.5–27.7                                 | DP-20                                                                                                                                                                                                                                                       |
| A-56             | Display precision of hours, days, quantity, tariff, count, axis ticks                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 11.2, 11.6                                      | Formatter defaults (§4.6)                                                                                                                                                                                                                                   |
| A-58             | Display of Formatter error results and of unguarded large numbers                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 11.10, 11.11                                    | DP-27                                                                                                                                                                                                                                                       |
| A-59             | Out-of-range presentation in charts and labels                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 14.x, 12.4, 12.6, 16.8, 39.3                    | DP-27                                                                                                                                                                                                                                                       |
| A-61             | Stored data above the count limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 21.1, 21.3, 39.1                                | DP-17 (unreadable)                                                                                                                                                                                                                                          |
| A-62             | Display of very large Percentage_Change values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 11.5, 16.3                                      | Displayed with all digits (§4.8)                                                                                                                                                                                                                            |

#### (d) Open

| ID   | Topic                                                                                                                                                                                                                                                                   | Blocks                                                           | Design handling                                                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-45 | The license choice is settled (MIT, D-24). Open: the LICENSE file is a prerequisite for public submission, and the sub-questions version source for 38.1, coverage command, PRD §19 submission materials, and README marking unimplemented features as done are pending | Public submission only (38.2). It does not block implementation. | LICENSE file: P-LICENSE (§16.5, FR-5). Coverage command: fixed with FR-7 (the README documents the `test:run` script). Version source for 38.1, PRD §19 materials, README feature status: no design default; the implementation follows the criterion text only (38.1, 38.3, 38.4, 38.5) |

### 16.5 Dependencies and Prerequisites

| Package                                   | Purpose                                                              | Type          |
| ----------------------------------------- | -------------------------------------------------------------------- | ------------- |
| `fast-check`                              | Property-based tests (FR-8)                                          | devDependency |
| `@vitest/coverage-v8` (matching Vitest 5) | Coverage gate (FR-7)                                                 | devDependency |
| `@axe-core/playwright`                    | Accessibility checks (FR-9)                                          | devDependency |
| `@types/node`                             | Type-checking `vitest.config.ts` and `vite.config.ts` (FR-14, FR-11) | devDependency |
| `@testing-library/user-event` (optional)  | Realistic typing in integration tests                                | devDependency |

No runtime dependency is added. `@testing-library/jest-dom` 7 is already installed; its `./vitest` export provides the matcher types (FR-11). Foundation fixes FR-1, FR-3, FR-6, FR-7, FR-8, FR-11, FR-14 come first (§15.5, §16.7).

**P-LICENSE (prerequisite before public submission; D-24, FR-5, criterion 38.2).** Before public submission, create the root `LICENSE` file with the full MIT License text (copyright holder and year supplied by the owner), set `"license": "MIT"` in `package.json`, keep the README badge and License section naming MIT, and verify with the 38.2 check. Not created in the specification phase. To be carried into tasks.md as an explicit task when tasks are generated.

### 16.6 Readiness Checklist

- [x] Former ★ proposals decided (DP-5 → D-15, DP-6 → D-16, DP-11 → D-17, DP-13 → D-18, DP-16 → D-19, DP-31 → D-20) and tolerances settled (D-21).
- [x] Conflicts C-1, C-2, C-4, C-5, C-8 resolved in requirements.md.
- [x] C-9 resolved by D-23 (labels from the displayed rounding) and C-12 resolved by D-22 (Recovery_Screen with Session_Lock; no disabled Replace control), D-25 applied to the Formatter; design reconciled in §4.6, §4.6.1, §5.5, §7.1, §7.4, §7.10, §7.11.
- [x] License confirmed as MIT (D-24).
- [x] Judgment calls A-33 a–d confirmed (D-26); design reconciled in §7.1, §7.10, §7.11, §8.2, §13.4–§13.8, Property 47.
- [x] Owner decisions after the Task 11.1 audit recorded in §4.4.1 as OD-01 to OD-06 (`cost.ts` alignment for OD-04 and OD-05 done in Task 11.5).
- [x] Owner decisions after the Task 13.2 review recorded as OD-07 to OD-11 (§4.4.1, §5.4.1, §13.3).
- [x] Owner decisions after Task 14 / Gate B review recorded as OD-12 to OD-19 (§7.8.1, §14); Demo_Data (26.3) tests located in validation-boundaries.test.ts and factories.test.ts
- [x] Owner decision on the Simulator view recorded as OD-20 (§6.3.1); Gate B (Task 15) audited PASS.
- [x] Owner decisions on the controller boundary (host injection, `visibilitychange` target, `canExport`, backup failure) recorded as OD-21 to OD-24 (§7.10.1).
- [x] Owner decisions on conflict notice reset, replace outside a conflict and replace with an unavailable read recorded as OD-25 to OD-28 (§7.10.1); referenced in §4.4.1.
- [x] A-33 remainder: persistence-warning dismissibility closed by owner decision (not dismissible; 20.5, 20.8); design reconciled in §7.6, §8.2.
- [ ] Deferred decisions reviewed (§16.4(c)); design defaults accepted unless the owner decides otherwise. Assumptions (§16.4(b)) confirmed or amended by the owner.
- [ ] FR-1, FR-3, FR-6, FR-7, FR-8, FR-9, FR-11, FR-14 fixed; dev dependencies of §16.5 installed (§16.7).
- [ ] P-LICENSE (§16.5): LICENSE file created, `license` field set, README and 38.2 check verified, before public submission. Add it as an explicit task when tasks.md is generated.
- [ ] Steering files updated with the edits of §15.6 (owner).
- [ ] Domain layer implemented first with Node-environment tests and 100% coverage, then application state, persistence, pages, then E2E.
- [ ] Reference values of §4.7 pass as the first green tests.
- [ ] Manual accessibility audit template created (`docs/accessibility-audit/`, §11.8) before the first release candidate.

### 16.7 Implementation Blockers (inspected facts and required corrections)

**Remaining blockers at a glance.**

| Class                             | Items                                                                                                                                                                                                                                                         | Effect                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Block the start of implementation | FR-1 (with FR-2), FR-3, FR-6, FR-7, FR-8, FR-9, FR-11, FR-14, and the dev dependencies of §16.5 (`fast-check`, `@vitest/coverage-v8`, `@axe-core/playwright`, `@types/node`; optional `@testing-library/user-event`). FR-10 (`engines`) is a small early fix. | Domain tests cannot run in Node, coverage and property tests cannot be built, styling and E2E do not work as configured |
| Block only public submission      | FR-4 (outdated versions in `docs/ARCHITECTURE.md`), FR-5 / P-LICENSE (LICENSE file, `license` field; MIT confirmed by D-24), A-45 remainder (version source for 38.1, PRD §19 materials, README feature status)                                               | Not needed to start coding; required before the open-source submission                                                  |
| Tracked, no blocker               | FR-12 (dev-only audit findings), FR-13 (steering edits of §15.6, owner action)                                                                                                                                                                                | Contributor guidance and tooling hygiene                                                                                |

Inspected in the workspace during design reconciliation (local Node v26.4.0). None of these is resolved; each matches the Open FR of the same number in requirements.md.

| FR                 | Inspected fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Required correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| FR-1, FR-2         | `tailwind.config.js` defines `primary` (#f59e0b) and `accent` (#3b82f6) colors, but Tailwind v4 ignores the file because no `@config` directive exists. `src/styles/index.css` contains only `@import 'tailwindcss';` and a `body` rule. `postcss.config.js` uses `'@tailwindcss/postcss'`. `src/App.tsx` uses `text-primary`, `from-primary`, `to-accent`, `bg-primary/10`, `bg-accent/10`, `border-primary`, `hover:border-primary/50`, `hover:border-accent/50`, `text-accent`, and `card`; none of these appears in the built CSS `dist/assets/index-DgaGzcf6.css` (searched). | Define `@theme` tokens (`--color-primary`, `--color-accent`, and the rest of §8.6) and `@utility card` in `src/styles/index.css`; delete `tailwind.config.js`; replace the placeholder `App.tsx`.                                                                                                                                                                                                                                                                                                                                                            |
| FR-3               | `playwright.config.ts` defines `chromium`, `firefox`, and `webkit` projects, `baseURL` `http://localhost:5173`, and `webServer.command` `npm run dev`; only Chromium is installed.                                                                                                                                                                                                                                                                                                                                                                                                 | Chromium by default; `firefox` and `webkit` only when `PW_ALL_BROWSERS=1`; `webServer.command` `npm run build && npm run preview -- --port 4173 --strictPort` (`vite preview`), `baseURL` `http://localhost:4173`.                                                                                                                                                                                                                                                                                                                                           |
| FR-6               | `vitest.config.ts` sets `environment: 'jsdom'` globally for `tests/unit/**` and `tests/integration/**`. `eslint.config.js` applies `globals.browser` to all of `src/**/*.{ts,tsx}`.                                                                                                                                                                                                                                                                                                                                                                                                | Vitest `test.projects`: `node` project for `tests/unit/**`, `jsdom` project for `tests/integration/**` (§13.2). ESLint block for `src/domain/**` without browser globals, with `no-restricted-imports` (`react`, `react-dom`, `node:*`, `@/app/*`, `@/components/*`, `@/pages/*`, `@/hooks/*`, `@/repositories/*`, `@/services/*`), `no-restricted-globals` (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location`, `history`, `indexedDB`, `fetch`, `XMLHttpRequest`), and `no-restricted-properties` (`globalThis.*`, `self.*`). |
| FR-7               | `coverage.provider: 'v8'` is configured, but `@vitest/coverage-v8` is not installed (`node_modules/@vitest` holds only `pretty-format`, `spy`, `ui`, `utils`). `test:run` is `vitest run` without `--coverage`. The README documents `npm run test -- --coverage`.                                                                                                                                                                                                                                                                                                                 | Install `@vitest/coverage-v8`; `test:run` = `vitest run --coverage` (or a separate `test:coverage` gate run in CI); thresholds 100% for `src/domain/**`; update the README command.                                                                                                                                                                                                                                                                                                                                                                          |
| FR-8, FR-9         | `fast-check` and `@axe-core/playwright` are not in `package.json` or `node_modules`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Install both as devDependencies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| FR-10              | `package.json` has no `engines` field; local Node is v26.4.0.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Add `"engines": { "node": "^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0" }` (requirements.md FR-10) and state the same minimum in the README (38.6).                                                                                                                                                                                                                                                                                                                                                                                                                 |
| FR-11              | `tsconfig.json` includes `src` only. ESLint ignores `'*.config.*'` and `'tests/**'`. `tsconfig.test.json` (`composite: true`, `types: ["vitest/globals", "@testing-library/jest-dom"]`, include `tests/**/*` and `vitest.config.ts`) exists but no script runs it. `npx tsc -p tsconfig.test.json --noEmit` fails with TS6307 (×1: `src/App.tsx` not listed in the file list of the composite project), TS2339 (×3: `toBeInTheDocument` missing), and TS2307 (×2: cannot find modules `url` and `path` in `vitest.config.ts`).                                                     | Include `src` in `tsconfig.test.json` or drop `composite`; use the `@testing-library/jest-dom/vitest` types (jest-dom exports `./vitest`); install `@types/node` (FR-14); add a `typecheck` script that runs both projects; lint `tests/**` and config files.                                                                                                                                                                                                                                                                                                |
| FR-14              | `node_modules/@types` has no `node` package.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Install `@types/node`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| FR-5 (D-24)        | Inspected: the README names the MIT License (license badge and the License section, which refers to a LICENSE file); no LICENSE file exists at the repository root; `package.json` has no `license` field. The copyright holder and year of the MIT notice are not specified anywhere in the repository or in requirements.md. Status stays Open.                                                                                                                                                                                                                                  | P-LICENSE (§16.5): create the root LICENSE file with the full MIT License text (holder and year from the owner; do not invent them), set `"license": "MIT"` in `package.json`, keep the README naming MIT, verify with the 38.2 check. Not done in the specification phase.                                                                                                                                                                                                                                                                                  |
| FR-4, FR-12, FR-13 | Unchanged from requirements.md (outdated versions in `docs/ARCHITECTURE.md`, dev-only audit findings, steering conflicts).                                                                                                                                                                                                                                                                                                                                                                                                                                                         | FR-4 before submission; FR-12 tracked; FR-13 per §15.6.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Required dev dependencies not installed:** `fast-check`, `@vitest/coverage-v8`, `@axe-core/playwright`, `@types/node`; optional `@testing-library/user-event`.

**Open questions that do not block implementation:** every Open row of §16.4 has a design default; A-45 blocks only the submission (license), not code.
