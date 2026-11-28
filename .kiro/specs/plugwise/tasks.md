# Implementation Plan: PlugWise MVP

## Overview

This plan implements the PlugWise MVP (Requirements 1–40, decisions D-1…D-26, design.md) as a frontend-only React 19 / TypeScript / Vite application. Work is split into four phases: Phase 0 (specification gate, documentation only), Phase A (foundation remediation, FR-1…FR-14), Phase B (application implementation in dependency order) and Phase C (quality and release readiness). The domain layer is built first (pure, Node-tested, 100% coverage), then application state and persistence, then pages.

All code uses TypeScript strict mode, kebab-case file names with PascalCase component exports (D-13), the `@/` path alias, and the layer rules of design §2.1. No backend, authentication, cloud sync, IoT, payments, telemetry or AI task exists in this plan.

## Task execution notes

**Tests are mandatory.** Every test sub-task in this plan is required for MVP acceptance (Requirement 37, design §13). No sub-task carries the optional `*` marker. A test sub-task is complete only when its test files exist, are non-empty, are collected and executed by the runner (Vitest `node` or `dom` project, or Playwright), and pass. The gates (Tasks 7, 15, 20, 32, 37) check this test inventory; a passing command alone is not sufficient. The only optional item in the plan is the inline, conditional Recovery_Screen e2e case described in Task 33.3; it is exploratory, because the required Recovery_Screen coverage is the integration test of Task 22.6 (design §13.6).

**Acceptance stages.** Each stage is a mandatory gate. A later stage starts only after the earlier gate passes.
- **Gate A — Foundation checkpoint (Task 7):** foundation tooling tasks (Tasks 1–6) done and the required checks pass.
- **Gate B — Domain checkpoint (Task 15):** domain implementation (Tasks 8–14), the mandatory domain unit tests and the domain property tests pass, with 100% domain coverage.
- **Gate C — State checkpoint (Task 20):** state management, storage, recovery, persistence controller and router (Tasks 16–19) with their required tests.
- **Gate D — Application checkpoint (Task 32):** application integration (Tasks 21–31) with the mandatory UI and integration tests.
- **Gate E — MVP completion gate (Task 37):** the auditable gate of the whole MVP, including E2E, axe, bundle and artifact checks and the test-file inventory. It requires no release-only activity.
- **Gate F — Release-only gate (Task 43):** manual WCAG 2.2 AA audit, browser compatibility matrix, LICENSE and `license` field (after the owner supplies the copyright holder and year), documentation version accuracy, submission and demo materials. It blocks only the public submission; MVP completion (Gate E) does not depend on it.

**Blockers and non-blockers.**
- Foundation tasks (Phase A, Tasks 1–6) and Gate A (Task 7) block all feature work in Phase B.
- Task 0 (specification amendment for D-22 and D-25) is complete. No task is gated by it any more; tasks that implement D-22 or D-25 carry the note "(Task 0 complete; implements D-22/D-25)".
- Tasks tagged **[RELEASE-ONLY]** (Tasks 38–42) and Gate F (Task 43) do not block core implementation or Gate E. They block only the public submission.

**Specification gate (complete).** Task 0 amended requirements.md and design.md for the two items of the owner's "Final Specification Gate" request, labelled F-1 and F-2 in that request. F-1 and F-2 are historical request labels, not decision IDs. The active decisions are D-22 (F-1: startup backup failure: Recovery_Screen, Session_Lock, no automatic Demo_Data) and D-25 (F-2: currency displayed as "Rp207.900", "-Rp90.000", "Rp0", with every whitespace character removed). The later judgment-call resolution of that refinement is decision D-26 (formerly A-33 a–d). Tasks below implement the amended text. D-23 (labels from displayed rounding), D-17 (invalid Simulator input), D-19 (no silent cross-tab overwrite) and D-24 (MIT) were already in the requirements.

**Owner decisions still pending (these defaults stay in force and stay changeable).**
- Deferred defaults used by tasks and labelled with their A-number: A-21, A-22, A-23, A-28, A-30, A-32, A-33 (remainder), A-34, A-35, A-37, A-38, A-39, A-41, A-42 (remainder), A-46, A-52, A-53, A-54, A-56, A-58, A-59, A-61, A-62 (A-51 is Resolved by D-25).
- A-33 remainder, persistence warning: requirements 20.5 and 20.8 are approved: the 20.5 warning ("Changes are not being saved in this browser…") stays visible on every page, no timer removes it, and it is removed only when a later write succeeds. Tasks implement it with no dismiss control (design default DP-15). The A-33 row of requirements.md and design §16.4(c) still lists "whether the warning is dismissable" as Deferred; this residual item is reported to the owner and not decided here. The separate unreadable-data message of 21.4 ("…a backup copy was kept in this browser") is a different message and is dismissible by the user (21.4); tasks name the two messages explicitly so they are not confused.
- The four judgment calls of the Task 0 refinement (formerly A-33 a–d) are confirmed as decision D-26 and are no longer pending. (1) A Session_Lock has no cross-tab controller and no listeners, and the locked tab never writes either LocalStorage key (21.11, 40.11). (2) A backup failure during an unresolved Cross_Tab_Conflict ("Load latest data" or a confirmed "Replace saved data with this tab's version" over an unreadable stored value) keeps the conflict unresolved, does not overwrite the unreadable value, keeps persistence suspended, and shows the export action only while valid in-memory data exists (40.4, 40.5, 40.6). (3) Activating "Load Demo Data" is the explicit confirmation, with no dialog (21.10). (4) Import and reset stay available in memory in a Session_Lock, nothing is persisted, and the UI communicates that changes are lost when the session ends unless exported (21.10, 21.11, 24.1, 26.1). Still pending after D-26: the Deferred defaults listed above (including the A-33 remainder), the Assumptions, the A-45 remainder, the FR-13 steering edits, and the copyright holder and year for the MIT LICENSE.
- Assumptions used as written: A-2, A-5, A-10, A-14, A-15, A-16, A-17, A-18, A-19, A-24, A-26, A-27, A-29, A-31, A-36, A-40, A-43, A-44, A-47, A-48, A-49, A-50.
- A-45 remainder: version source for criterion 38.1, PRD §19 submission materials, README feature-status wording.
- Steering edits (FR-13, design §15.6): prepared as a proposal by Task 6.2, not applied.
- Copyright holder and year for the MIT LICENSE (Task 39.1): not specified anywhere; the owner must supply them. Never invent them.

**Session-mode test boundaries (design §3.8, §7.1, §7.11, §8.1, §8.2).** Two distinct types exist and stay distinct: `AppState.persistence: 'normal' | 'sessionLocked'` and `SessionPersistence = { mode: 'normal', controller } | { mode: 'locked' }`. No task compares `AppState.persistence` with `'locked'` or `SessionPersistence.mode` with `'sessionLocked'`.
- Normal session: a `PersistenceController` exists; debounced sync and cross-tab conflict handling run; `storage`, `pagehide`, `visibilitychange` and `pageshow` listeners are registered. These behaviours are tested in the persistence-controller tasks (18.2, 18.4) and the normal branch of Property 47 (18.6).
- Locked session: no `PersistenceController` is instantiated, `usePersistenceSync` is not mounted, no `storage`/`pagehide`/`visibilitychange`/`pageshow` listener is registered, nothing is written (no `setItem`/`removeItem` on either key, no `getItem` after the failed startup read), and no cross-tab conflict handling exists. Absence is tested at the service, runtime and application boundary (Tasks 17.6, 18.6 locked branch, 22.6) with a spy storage, a spy on the single controller construction point, and (in jsdom) a spy on `window.addEventListener`. No task builds a fake or inert controller to test locked behaviour, and the controller tests (18.2, 18.4) contain no locked-session assertion.

**Execution conventions.**
- Do not run long-running commands (dev server, watch mode) in tasks; use `npm run test:run`, `npx vitest run`, `npm run build`.
- Property tests use `fast-check`, at least 100 runs (`numRuns: 100` or more, explicit in each test), a tag comment `// Feature: plugwise, Property N: <title>`, and the tolerances of `tests/support/tolerance.ts` (design §4.5, §13.3). Each of Properties 1–48 is implemented by exactly one property test (design §13.3); the property-to-task-to-file map is in the traceability section.
- Criterion references `N.M` point to requirements.md; `§x.y` points to design.md.

## Tasks

### Phase 0 — Specification gate (documentation only)

- [x] 0. Amend the specification for the owner's Final Specification Gate items F-1 and F-2 (complete; now decisions D-22 and D-25)
  - Documentation only. The amendment was performed in a spec-update run after the owner approved the task list. Task 0 is complete and the tasks that were gated by it are unblocked.
  - F-1 and F-2 are historical labels of the owner's "Final Specification Gate" request, not decision IDs. F-1 is recorded as decision D-22 and F-2 as decision D-25. The later judgment-call resolution of the F-1 refinement is decision D-26 (formerly A-33 a–d).
  - [x] 0.1 F-1 amendment performed (decision D-22: startup backup failure, Recovery_Screen, Session_Lock; refined by D-26)
    - Record of what was done. requirements.md: decision D-22 rewritten; Glossary entries Recovery_Screen and Session_Lock; criteria 21.4, 21.6, 21.10, 21.11, 26.4, 20.1, 20.7, 33.8–33.10, 37.13, 40.3–40.6, 40.9, 40.11; Open Question A-33 row. design.md: §3.8, §7.1, §7.2, §7.4, §7.6, §7.10, §7.11, §8.1, §8.2, §8.4, §11.x, §13.x, §14; Properties 35, 36 and 47.
    - Open details of the former Task 0.1, now resolved: (i) the Recovery_Screen offers no export action because no valid data exists; (ii) a Cross_Tab_Conflict banner does not exist in a Session_Lock, because the Recovery_Screen and its lock are a separate state with no controller and no listeners; (iii) the explicit "Load Demo Data" choice applies only to the failed-backup case, and a successful backup keeps the automatic Demo_Data loading of 21.4.
    - Confirmed afterwards as decision D-26 (judgment-call resolution): (a) a Session_Lock has no controller and no listeners; (b) a mid-session backup failure (40.4, 40.5) keeps the Cross_Tab_Conflict unresolved with a message and creates no lock; (c) activating "Load Demo Data" is the confirmation, with no dialog; (d) import and reset in a locked session are in-memory only, with the loss of changes communicated.
    - _Requirements: 21.4, 21.6, 21.10, 21.11, 26.4, 20.1, 20.7, 33.8–33.10, 37.13, 40.3–40.6, 40.9, 40.11, A-33, D-22, D-26_
    - _Design: §3.8, §7.1, §7.2, §7.4, §7.6, §7.10, §7.11, §8.1, §8.2, §8.4, §11, §13, §14, Properties 35, 36, 47_
  - [x] 0.2 F-2 amendment performed (decision D-25: currency display "Rp207.900")
    - Record of what was done. requirements.md: decision D-25 added; criteria 8.7, 11.4, 11.7, 11.8, 11.9, 12.6, 26.8, 29.5; Open Question A-51 now Resolved by D-25. design.md: §4.6 (single `stripCurrencySpace` helper), §4.7, §13.x, §15.1 R-1.
    - Outcome for implementation: money strings are the `id-ID` IDR `Intl` result with every whitespace character (including the no-break space) removed: "Rp207.900", "-Rp90.000", "Rp0".
    - _Requirements: 8.7, 11.4, 11.7, 11.8, 11.9, 12.6, 26.8, 29.5, A-51, D-25_
    - _Design: §4.6, §4.7, §13, §15.1_

### Phase A — Foundation remediation

- [x] 1. [FOUNDATION] Repository housekeeping and dev dependencies
  - [x] 1.1 Ignore and remove the stray `tsconfig.test.tsbuildinfo`
    - Add `*.tsbuildinfo` (and composite build output such as `tsconfig.test.tsbuildinfo`) to `.gitignore`; remove the untracked `tsconfig.test.tsbuildinfo` file from the working tree.
    - Do not commit; only change `.gitignore` and delete the stray file.
    - _Requirements: 36.4 (clean type-check scope), FR-11_
    - _Design: §13.2_
    - Depends on: none. Independently verifiable: yes — `git status` shows no `tsbuildinfo` file and `git check-ignore tsconfig.test.tsbuildinfo` succeeds.
  - [x] 1.2 Install dev dependencies and add the Node `engines` field
    - Install as devDependencies: `fast-check` (FR-8), `@vitest/coverage-v8` matching the installed Vitest 5 (FR-7), `@axe-core/playwright` (FR-9), `@types/node` (FR-14) and, optionally, `@testing-library/user-event`. No runtime dependency is added.
    - Add `"engines": { "node": "^22.22.2 || ^24.15.0 || >=26.0.0" }` to `package.json` (FR-10). Leave a note for Task 36.1 to align the README Node minimum (README itself is edited there).
    - _Requirements: 37.2, 33.9, 36.4, 36.1, 38.6, FR-7, FR-8, FR-9, FR-10, FR-14_
    - _Design: §13.2, §15.5, §16.5, §16.7_
    - Depends on: none. Independently verifiable: yes — `npm ls fast-check @vitest/coverage-v8 @axe-core/playwright @types/node` lists them and `npm run build` still passes.

- [x] 2. [FOUNDATION] Styling foundation (Tailwind v4 theme tokens)
  - [x] 2.1 Move theme tokens to `@theme`, add `@utility card`, delete `tailwind.config.js`
    - In `src/styles/index.css` define the `@theme` tokens and `@utility card` from design §8.6 (surface, line, ink, primary, accent, danger, success, focus colors; focus ring style, `scroll-padding-bottom` hook for the compact nav).
    - Delete `tailwind.config.js` (Tailwind v4 ignores it). Check the generated CSS contains selectors for the classes the placeholder `App.tsx` uses (`text-primary`, `bg-accent/10`, `card`, …); the placeholder itself is replaced in Task 22.3.
    - _Requirements: 36.6, 33.2, 33.4, FR-1, FR-2_
    - _Design: §8.6_
    - Depends on: none. Independently verifiable: yes — `npm run build` succeeds and a grep of `dist/assets/*.css` finds the `primary`, `accent` and `card` selectors.

- [x] 3. [FOUNDATION] Test, lint and type-check infrastructure
  - [x] 3.1 Split Vitest into a Node project and a jsdom project and add the guard test
    - `vitest.config.ts`: `test.projects` with `node` (`tests/unit/**/*.test.ts`, environment `node`) and `dom` (`tests/integration/**/*.test.{ts,tsx}`, environment `jsdom`, `tests/setup.ts`); `passWithNoTests` for the empty period.
    - `tests/setup.ts`: jest-dom matchers via `@testing-library/jest-dom/vitest`, a minimal `ResizeObserver` stub (Recharts, design §15.4).
    - `tests/unit/static/node-environment.test.ts`: asserts `typeof window === 'undefined' && typeof document === 'undefined'` (criterion 30.3).
    - _Requirements: 30.3, FR-6_
    - _Design: §13.1, §13.2, §15.4_
    - Depends on: Task 1.2. Independently verifiable: yes — `npx vitest run` runs the guard test in the node project and passes.
  - [x] 3.2 ESLint: domain isolation, unsafe-API rules, lint tests and config files
    - `eslint.config.js`: block for `src/domain/**` without browser globals, with `no-restricted-imports` (react, react-dom, `node:*`, fs, path, process, `@/components/*`, `@/pages/*`, `@/app/*`, `@/hooks/*`, `@/repositories/*`, `@/services/*`, relative paths escaping `src/domain`), `no-restricted-globals` and `no-restricted-properties` for the 30.2 names (also via `globalThis`/`self`).
    - Repository-wide `src/**`: `no-eval`, `no-implied-eval`, `no-new-func`, `no-restricted-syntax` for `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` (32.5); layer rules for `src/repositories`, `src/services`, `src/components`, `src/pages` (design §2.1).
    - Stop ignoring `tests/**` and `*.config.*`; keep `dist`, `node_modules`, reports ignored. Lint rules for React hooks stay on.
    - _Requirements: 30.1, 30.2, 30.6, 32.5, 36.5, FR-6, FR-11_
    - _Design: §2.1, §13.9_
    - Depends on: Task 1.2. Independently verifiable: yes — a temporary file in `src/domain/` that imports `react` makes `npm run lint` fail; removing it makes lint pass.
  - [x] 3.3 Coverage command and 100% domain thresholds
    - `vitest.config.ts`: `coverage.provider: 'v8'`, `include: ['src/**/*.{ts,tsx}']`, thresholds `src/domain/**` = 100% lines, branches, functions, statements (apply once domain files exist; keep the threshold block in place now).
    - `package.json`: `test:run` = `vitest run --coverage` (or add `test:coverage` and make `test:run` call it), so a threshold miss or failing test exits non-zero (37.9). Keep a script for tests without coverage for quick runs.
    - _Requirements: 37.1, 37.9, 38.5, FR-7_
    - _Design: §13.2, §13.7_
    - Depends on: Tasks 3.1, 1.2. Independently verifiable: yes — `npm run test:run` runs, reports coverage, and exits non-zero when a test fails.
  - [x] 3.4 Fix `tsconfig.test.json` and add a `typecheck` script
    - Make `tsc -p tsconfig.test.json --noEmit` pass: include `src` (or drop `composite`) to fix TS6307, switch to `@testing-library/jest-dom/vitest` types to fix TS2339, rely on `@types/node` for TS2307.
    - Add `typecheck` script running both the app and the test projects; keep `strict`, `noUncheckedIndexedAccess`, no `@ts-ignore`/`@ts-nocheck` (36.4).
    - _Requirements: 36.4, 36.5, FR-11, FR-14_
    - _Design: §13.2, §16.7_
    - Depends on: Tasks 3.3, 1.2 (both edit `package.json`). Independently verifiable: yes — `npm run typecheck` exits 0.

- [x] 4. [FOUNDATION] Playwright configuration
  - [x] 4.1 Chromium-by-default config with production preview server
    - `playwright.config.ts`: `chromium` project always; `firefox` and `webkit` only when `PW_ALL_BROWSERS=1`; `webServer.command` = `npm run build && npm run preview -- --port 4173 --strictPort`; `baseURL` = `http://localhost:4173`; test dir `tests/e2e`.
    - The existing placeholder `tests/e2e/app.spec.ts` stays valid or is updated minimally so `npm run test:e2e` can exit 0 (the real suites come in Phase C).
    - _Requirements: 35.2, 35.3, FR-3_
    - _Design: §13.2 (DP-30)_
    - Depends on: Task 1.2. Independently verifiable: yes — `npm run test:e2e` runs the Chromium project against the preview build and exits 0 (Playwright browsers must be installed, see README step in Task 36.1).

- [x] 5. [FOUNDATION] Rename placeholder files and remove the example test
  - [x] 5.1 Apply the file-name conventions of design §14
    - Rename `src/App.tsx` to `src/app.tsx` (export `App`) and `tests/integration/App.test.tsx` to `tests/integration/app.test.tsx`; remove `tests/unit/example.test.ts`; update imports in `src/main.tsx`.
    - Keep behaviour unchanged (the placeholder content is replaced in Task 22.3).
    - _Requirements: 36.10, 36.11, D-13_
    - _Design: §14_
    - Depends on: Tasks 2.1, 3.1. Independently verifiable: yes — `npm run build` and `npx vitest run` pass; all file names under `src/` and `tests/` are kebab-case.

- [x] 6. [FOUNDATION] Dependency audit review and steering edit proposal
  - [x] 6.1 Review `npm audit` development findings (FR-12; review only)
    - Run `npm audit` and `npm audit --omit=dev`; record the findings and the decision (keep ESLint 10, no forced downgrade, re-check when typescript-eslint updates `minimatch`) in `docs/DEVELOPMENT.md` under a short "Dependency audit" note, or as a file under `docs/`.
    - Do not run `npm audit fix --force`.
    - _Requirements: 36.5, FR-12_
    - _Design: §15.5_
    - Depends on: Task 1.2. Independently verifiable: yes — the note lists the date, the counts (dev vs production) and the decision; `npm audit --omit=dev` reports 0.
  - [x] 6.2 Prepare the steering document edit proposal (FR-13; do NOT apply)
    - Prepare a steering edit proposal, kept as a local working document that is not published with the repository, containing the edit list of design §15.6 (file, current text, recommended edit, source decision) for owner approval.
    - Do not edit any file under `.kiro/steering/`.
    - _Requirements: 36.10, 36.11, FR-13_
    - _Design: §15.6_
    - Depends on: none. Independently verifiable: yes — the local proposal lists every row of design §15.6 (it is not part of the published specification), and `git diff .kiro/steering` is empty.

- [x] 7. [GATE A] Foundation checkpoint (mandatory)
  - Mandatory gate; Phase B does not start until it passes.
  - Confirm every sub-task of Tasks 1–6 is checked.
  - Run `npm run build`, `npm run lint` (now including `tests/**` and config files, FR-11), `npm run typecheck`, `npm run format:check`, `npm run test:run` and `npm run test:e2e` (Chromium project against the preview build, FR-3); all must exit 0. The domain coverage threshold applies once domain files exist.
  - Inventory check: `npx vitest list` shows `tests/unit/static/node-environment.test.ts` collected in the `node` project and `tests/integration/app.test.tsx` collected in the `dom` project; the coverage report is produced by `@vitest/coverage-v8` (FR-7); `npm ls fast-check @vitest/coverage-v8 @axe-core/playwright @types/node` lists the four packages (FR-8, FR-9, FR-14); `package.json` has the `engines` field (FR-10); the built CSS contains the `primary`, `accent` and `card` selectors (FR-1, FR-2).
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 36.1, 36.4, 36.5, 36.7, 36.9, 37.9, 30.3, FR-1, FR-2, FR-3, FR-6, FR-7, FR-8, FR-9, FR-10, FR-11, FR-14_

### Phase B — Application implementation

- [x] 8. [IMPLEMENTATION] Domain models, limits, demo data, factories and IDs
  - [x] 8.1 Create models, limits and Demo_Data
    - `src/domain/models/`: `appliance.ts` (categories, `Appliance`, `ApplianceDraft`), `settings.ts`, `scenario.ts` (override types, `OVERRIDABLE_FIELDS`, `Scenario`, `WorkingScenario`), `data-set.ts` (`PersistedData`, snapshot, export file), `calculation.ts` (guarded results, `OutOfRangeResult`, `CalcOutcome`), `validation-result.ts`, `limits.ts` (all constants of design §3.1, `SCHEMA_VERSION`, `SUPPORTED_CURRENCY`), `demo-data.ts` (fixed ids `demo-ac`, `demo-laptop`, `demo-led-lamp`), `index.ts`.
    - `ApplianceOverride` has exactly the four keys (no `powerWatts`), D-2.
    - _Requirements: 6.4–6.9, 6.15, 26.3, 39.1, D-2, D-4, D-7, D-11, D-14, D-15_
    - _Design: §3.1–§3.7, §3.10_
    - Depends on: Task 7. Independently verifiable: yes — `npm run typecheck` passes and `src/domain` imports nothing outside `src/domain` (lint).
  - [x] 8.2 Create factories, ID generation and clock
    - `src/lib/id.ts` (`createId`: `crypto.randomUUID` with `getRandomValues` v4 fallback), `src/lib/clock.ts`, `src/lib/cn.ts`.
    - `src/domain/factories/`: `createAppliance` (injected `newId`, uniqueness loop against Appliance ids and all override keys), `createScenario` (injected `newId`, `now`), duplicate-name helper (" (copy)", truncate source to 93 code points, never split a surrogate pair — working default, Assumption A-14; repeated copies named "X (copy) (copy)" — design default DP-33, Assumption A-47). `ID_PATTERN` and forbidden id names per DP-10 (design default, Deferred A-35).
    - _Requirements: 1.4, 4.2, 4.3, 17.1, 30.4_
    - _Design: §3.9 (DP-10)_
    - Depends on: Task 8.1. Independently verifiable: yes — factories are exercised by Task 8.4 tests.
  - [x] 8.3 Create shared test support helpers
    - `tests/support/`: `tolerance.ts` (`expectValueClose`, `expectDifferenceClose`, `expectPercentClose`, `expectReferenceClose` per design §4.5), `arbitraries.ts` (all arbitraries of design §13.3 within D-15 bounds), `exact-decimal.ts` (scaled-BigInt oracle for Property 43), `memory-storage.ts` (in-memory, spy and throwing `StorageLike` doubles; the spy double records every `getItem`, `setItem` and `removeItem` call with its key).
    - Helper self-tests in `tests/unit/support/support-helpers.test.ts` (node project).
    - _Requirements: 37.2, 39.6, D-21_
    - _Design: §4.5, §13.3_
    - Depends on: Task 8.1. Independently verifiable: yes — helper self-tests pass in the node project.
  - [x] 8.4 Write unit and property tests for models, limits, IDs and factories
    - Files: `tests/unit/domain/override-type.test.ts` (`OVERRIDABLE_FIELDS` is exactly the four keys and a `// @ts-expect-error` for `powerWatts`, D-2), `tests/unit/domain/factories.test.ts` (limit constants and derived bounds 43,920,000 / 0.000001; id uniqueness and fallback path; deterministic `newId` injection; Property 13).
    - **Property 13: Duplicate names keep the suffix within the limit**
    - **Validates: Requirements 4.3**
    - _Requirements: 4.2, 4.3, 6.15, 39.1, D-2_
    - Depends on: Tasks 8.2, 8.3. Independently verifiable: yes — `npx vitest run tests/unit/domain` passes, Property 13 with at least 100 runs.

- [x] 9. [IMPLEMENTATION] Text helpers and decimal input parsing
  - [x] 9.1 Create text, ISO date and forbidden-key helpers
    - `src/domain/validation/text.ts` (code-point length, whitespace-only check including U+00A0; trimming helper for forms — design default DP-7, Deferred A-21), `iso-date.ts` (ISO 8601 with zone designator), `forbidden-keys.ts` (iterative scan for `__proto__`, `constructor`, `prototype` at any depth, returns the path of the first hit).
    - _Requirements: 6.1, 6.2, 22.3, 23.8, 25.1_
    - _Design: §7.8, §10.3_
    - Depends on: Task 8.1. Independently verifiable: yes — covered by Tasks 10.2 and 14.2 tests; deep-nesting input does not overflow the stack.
  - [x] 9.2 Implement `parseDecimalInput`
    - `src/domain/validation/decimal-input.ts` with `DECIMAL_TEXT`, `AMBIGUOUS_GROUPED` and the six ordered checks of 6.11 (D-16): required → not a number → ambiguous grouped → whole number → too many decimal places → range via the value layer. Never interprets `.` or `,` as a thousands separator.
    - _Requirements: 6.11, D-16_
    - _Design: §10.2_
    - Depends on: Task 9.1. Independently verifiable: yes — Task 9.3 cases pass.
  - [x] 9.3 Write unit tests for decimal input parsing (37.12)
    - `tests/unit/domain/decimal-input.test.ts`: every case of 37.12 with the exact error kind and "no number produced for a rejected input", plus the extra cases of design §10.2.
    - _Requirements: 6.11, 37.12_
    - Depends on: Task 9.2. Independently verifiable: yes — `tests/unit/domain/decimal-input.test.ts` passes.
  - [x] 9.4 Write property test for decimal text parsing
    - `tests/unit/domain/decimal-input-property.test.ts`.
    - **Property 48: Decimal text parsing follows the 6.11 check order**
    - **Validates: Requirements 6.11**
    - Depends on: Tasks 9.2, 8.3. Independently verifiable: yes — ≥100 runs, reports the failing text on failure.

- [x] 10. [IMPLEMENTATION] Validators (Appliance, Settings, Override, Scenario)
  - [x] 10.1 Implement draft-layer and value-layer validators
    - `src/domain/validation/`: `appliance.ts`, `settings.ts` (incl. `isExampleTariff` boolean, `currency === 'IDR'`), `override.ts` (only the four keys, `daysPerPeriod` against `billingPeriodDays`), `scenario.ts` (name/description 17.2), `index.ts`. Two layers: `validate…Draft(text)` using `parseDecimalInput` and `validate…(unknown)`; never throw; one message per failing field naming the field and the limit (6.14, 6.16, 6.17, 8.8); decimal-place check via `String(value)` (design §10.4).
    - Settings: reduction check helper for `billingPeriodDays` is in Task 11.2.
    - _Requirements: 6.1–6.10, 6.14, 6.16, 6.17, 8.1–8.4, 8.8, 8.10, 8.11, 17.2, 23.13, 23.15, 39.1, D-14, D-15, D-16_
    - _Design: §10.1, §10.4_
    - Depends on: Tasks 8.1, 9.1, 9.2. Independently verifiable: yes — Tasks 10.2 and 10.3 pass; 100% coverage of the touched files.
  - [x] 10.2 Write unit tests for validation boundaries and Demo_Data
    - `tests/unit/domain/validation-boundaries.test.ts` (including the Demo_Data 26.3 cases in their own `describe`): 37.3 table (0, −1, empty, non-numeric string, `NaN`, `Infinity`, `-Infinity` for six fields; `tariffPerKwh = 0` accepted) and every pair of 37.7 including the D-15 pairs; Settings accept cases of 8.10; Demo_Data records pass the validators (26.3; some Demo_Data value assertions are in `factories.test.ts`, Task 8.4); messages name the field and the limit (6.17); Scenario name/description limits (17.2).
    - _Requirements: 37.3, 37.7, 8.10, 26.3, 6.17, 17.2_
    - Depends on: Task 10.1. Independently verifiable: yes — both files pass.
  - [x] 10.3 Write property tests for validators
    - `tests/unit/domain/validation-properties.test.ts`. (Property 10 covers validators and formatters in one test and is written in Task 12.3, after the Formatter exists, so that each property has exactly one test, design §13.3.)
    - **Property 11: Validators report exactly the invalid fields**
    - **Validates: Requirements 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16, 8.1, 8.2, 8.3, 8.4, 8.8, 8.11, 39.1**
    - **Property 12: Form drafts round-trip to stored values**
    - **Validates: Requirements 1.7, 2.1**
    - Depends on: Tasks 10.1, 8.3. Independently verifiable: yes — ≥100 runs each.

- [x] 11. [IMPLEMENTATION] Calculation engine, summaries and chart data
  - [x] 11.1 Implement guards, energy and cost calculators
    - `src/domain/calculations/`: `guards.ts` (`guardEnergy`, `guardCost`, `sumGuarded`, `multiplyGuarded`, `percentageChange`, `-0` normalization), `energy.ts` (`calculateApplianceEnergy`, `calculateTotalEnergy`, internal `energyOf` with the fixed multiplication order), `cost.ts` (`calculateCost`, `calculateTotalCost`). Results are `CalcOutcome`/`GuardedNumber`; invalid input returns errors, never throws; no rounding anywhere (39.4).
    - _Requirements: 9.1–9.7, 10.1–10.7, 11.1, 39.2, 39.4, 39.7, D-14, D-21_
    - _Design: §4.1–§4.4, §4.8_
    - Depends on: Task 10.1. Independently verifiable: yes — Task 11.3 tests pass.
  - [x] 11.2 Implement summary, ordering, chart data and billing-period check
    - `summary.ts` (`buildBaselineSummary`: count of records (working default, Assumption A-29), ranking, highest consumer, categories only when non-empty, cost shares null at total 0 — design default DP-24, Deferred A-30), `ordering.ts` (energy desc, name by code-unit order, id asc — working default, Assumption A-15; design default DP-9, Deferred A-28; category order by energy desc then canonical order — design default DP-8, Deferred A-22), `chart-data.ts` (`buildChartData`, rank-prefixed labels, OOR points omitted — design default DP-27, Deferred A-59), `billing-period.ts` (`checkBillingPeriodReduction` for 8.5, working default Assumption A-2). Per-Appliance cost out-of-range results carry `applianceId` (signatures of `calculateCost` and `multiplyGuarded` unchanged; design §4.4.1, OD-01).
    - _Requirements: 8.5, 13.1–13.7, 14.1–14.4, 3.6, A-2, A-15, A-29_
    - _Design: §4.1, §6.4, §8.5_
    - Depends on: Task 11.1. Independently verifiable: yes — Task 11.4 tests pass.
  - [x] 11.5 Align calculators with OD-04 and OD-05 (calculator alignment prerequisite for 11.3)
    - `src/domain/calculations/cost.ts`: `calculateCost()` accepts any finite tariff ≥ 0 (OD-04). It does not apply the Settings maximum tariff (100,000) or the two-decimal rule; `MAX_COST_IDR` stays enforced by `guardCost`; non-finite or negative tariffs keep returning `invalidTariff`.
    - `calculateTotalCost()` validates only `tariffPerKwh` (finite and ≥ 0) and `billingPeriodDays` (integer from 1 through 366) (OD-05). Full Settings validation is not a precondition (`currency` and `isExampleTariff` are ignored). `invalidSettings` keeps carrying `FieldErrors`, keyed by the failing field(s) among those two.
    - Preserve the existing error result structure and the precedence of design §4.3/§4.4.1 (OD-03: `calculateCost` → `invalidTariff` then `invalidEnergy`; `calculateTotalCost` → `invalidSettings` then `invalidAppliances`). Public signatures stay unchanged (design §4.2); `InvalidInputError` is unchanged.
    - Modifies only `cost.ts` and, if strictly needed, a tiny reusable tariff/billing-period check in `src/domain` that must not change validator behavior. The Settings validator (`checkTariffPerKwh`, `validateSettings`) behavior is unchanged and remains the owner of the 0–100,000 and two-decimal rule (8.1, 8.2).
    - _Requirements: 10.1, 10.4, 10.5, 10.6, 39.2, 39.7, 8.1, 8.2, OD-03, OD-04, OD-05_
    - _Design: §4.2, §4.3, §4.4.1_
    - Depends on: Task 11.1. Independently verifiable: yes — the Task 11.3 cases for OD-04 and OD-05 pass (e.g. `calculateCost(1, 0.001)` and `calculateCost(1, 100000.01)` return numbers or an out-of-range result per `guardCost`, not `invalidTariff`; `calculateTotalCost` accepts settings without a valid `currency` or `isExampleTariff`).
  - [x] 11.3 Write reference-case, limit and property tests for energy and cost
    - Files: `tests/unit/domain/reference-cases.test.ts` (29.1–29.4, 29.5 numeric part only — the display string belongs to Task 12.3 — 29.10, 29.13), `tests/unit/domain/limits.test.ts` (37.8 and 37.11), `tests/unit/domain/energy.test.ts`, `tests/unit/domain/cost.test.ts`, `tests/unit/domain/guards.test.ts` (upper-bound and `-0` cases; Properties 1–9). Also test an Appliance cost above `MAX_COST_IDR` (the 37.8 Appliance at tariff 100,000 yields `{ field, limit: 'maxCostIdr', applianceId }`), the error precedence and the tariff and Settings rules of design §4.4.1 (OD-03 to OD-05; the OD-04 and OD-05 tests require the calculator alignment sub-task 11.5 first).
    - **Property 1: Appliance energy follows the formula and stays within bounds** — _Validates: Requirements 6.15, 9.1, 39.4_
    - **Property 2: Total energy is the sum of its entries** — _Validates: Requirements 9.2, 9.3, 4.5_
    - **Property 3: Energy is linear in quantity** — _Validates: Requirements 9.4_
    - **Property 4: Total energy is order-independent** — _Validates: Requirements 9.5_
    - **Property 5: Invalid Appliances poison energy and cost results** — _Validates: Requirements 9.6, 9.7, 10.6_
    - **Property 6: Cost follows the tariff formula** — _Validates: Requirements 10.1, 10.2, 7.4_
    - **Property 7: Total cost equals the sum of per-Appliance costs** — _Validates: Requirements 10.3_
    - **Property 8: Invalid cost inputs return identified errors** — _Validates: Requirements 10.4, 10.5_
    - **Property 9: Calculation limits guard and propagate** — _Validates: Requirements 39.2, 39.7, 10.7_
    - _Requirements: 29.12, 37.2, 37.8, 37.11_
    - Depends on: Tasks 11.1, 11.5, 8.3. Independently verifiable: yes — each property ≥100 runs; 100% coverage of the touched files.
  - [x] 11.4 Write tests for summary, ranking, category, chart data and billing check
    - Files: `tests/unit/domain/summary.test.ts` (Properties 18, 19, 20; 29.11 category totals as numbers; 3.5 deletion example 18.6 kWh, 27,900) and `tests/unit/domain/chart-data.test.ts` (Property 21).
    - **Property 18: Billing-period reduction check is exact** — _Validates: Requirements 8.5_
    - **Property 19: Ranking and highest consumer** — _Validates: Requirements 13.4, 13.5, 13.6_
    - **Property 20: Category totals partition the Baseline** — _Validates: Requirements 13.7, 14.3, 3.6_
    - **Property 21: Chart data matches summary data** — _Validates: Requirements 14.1, 14.2, 14.4_
    - _Requirements: 8.5, 13.x, 14.x, 3.5_
    - Depends on: Task 11.2. Independently verifiable: yes — ≥100 runs each.

- [x] 12. [IMPLEMENTATION] Formatter and change labels
  - [x] 12.1 Implement the Formatter (all value kinds)
    - `src/domain/formatting/format.ts`: module-level `Intl.NumberFormat` instances with explicit `id-ID`; `formatEnergy`, `formatCost`, `formatPercentageChange` (decimal style plus "%", DP-4), `formatShare`, `formatPower`, `formatLimitMessage`; `FormattedValue` kinds `text | notApplicable | outOfRange | error`; `NOT_APPLICABLE_TEXT`, `OUT_OF_RANGE_TEXT`; `signDisplay` rules for zero (11.9); never returns "NaN"/"Infinity"/"undefined"/"null"; shared options constants exported for Task 12.2. `formatCost` builds the IDR `Intl` string; the whitespace removal of D-25 is added by Task 12.5 in a single helper.
    - _Requirements: 11.1–11.3, 11.5, 11.6, 11.8–11.12, 7.5, 39.3 (text), D-6, D-23_
    - _Design: §4.6_
    - Depends on: Tasks 8.1, 11.1. Independently verifiable: yes — Task 12.3 tests pass for energy, percentage, share, power.
  - [x] 12.2 Implement difference classification and change labels (D-23)
    - `src/domain/formatting/change-labels.ts`: `classifyDifference` (`decrease | increase | noVisibleChange | unknown`) and `changeLabel` (`estimatedSavings | estimatedIncrease | noVisibleChange | unknown`), using sign probes built from the Formatter's exported option constants with only `signDisplay` changed (`'exceptZero'`), so there is no second rounding implementation. Out-of-range and invalid input → `unknown`; a value that rounds to zero (including exact 0 and `-0`) → `noVisibleChange`. Energy (2 fraction digits) and cost (0) are decided independently. Displayed labels: "Estimated savings", "Estimated increase", "No visible change".
    - _Requirements: 12.4, 12.6, 16.8, 18.4, 11.9, D-23_
    - _Design: §4.6.1, §5.5_
    - Depends on: Task 12.1. Independently verifiable: yes — Task 12.4 tests pass.
  - [x] 12.5 Implement the single `stripCurrencySpace` helper for D-25 currency strings (Task 0 complete; implements D-25)
    - In `src/domain/formatting/format.ts` add `stripCurrencySpace(text) = text.replace(/\s/gu, '')` and apply it only inside `formatCost`, after the IDR `Intl.NumberFormat` (`signDisplay: 'negative'`). It removes every whitespace character, including the no-break space, so no ICU choice of space matters. No other module post-processes currency text. Outputs: "Rp207.900", "-Rp90.000", "Rp0" (also for `-0`).
    - _Requirements: 11.4, 11.7, 8.7, 26.8, 29.5, 29.11, A-51, D-25_
    - _Design: §4.6, §4.7_
    - Depends on: Task 12.1. Independently verifiable: yes — `formatCost(207900)` equals `Rp207.900`, `formatCost(-90000)` equals `-Rp90.000`, `formatCost(-0)` equals `Rp0`, and no `formatCost` output matches `/\s/u`.
  - [x] 12.3 Write Formatter unit and property tests (Task 0 complete; implements D-25)
    - Files: `tests/unit/domain/formatter.test.ts` (examples, Properties 41, 42; Property 10's formatter half is added to the single Property 10 test in `tests/unit/domain/validation-properties.test.ts`) and `tests/unit/domain/exact-decimal.test.ts` (Property 43).
    - `formatter.test.ts`: every example of 11.3–11.12 and design §4.6; assert that no `formatCost` output contains any whitespace character (`/\s/u`) and that `stripCurrencySpace` is the only place currency text is post-processed; DP-4 equivalence with percent style; locale independence (run once under `LANG=en_US.UTF-8` and once under `LANG=de_DE.UTF-8`); error-result cases (11.10); out-of-range text (11.11); `null` percentage (11.12).
    - Reference display strings: `120,00 kWh`, `138,60 kWh`, `-60,00 kWh`, `-43,3%`, `Rp207.900`, `-Rp90.000`, `Rp117.900`, `Rp0` (29.5, 29.8, 29.9, 29.11, 8.7).
    - **Property 10: Validators and formatters are total** (one test covering every validator and every format function) — _Validates: Requirements 6.14, 11.10_
    - **Property 41: Format round trip** — _Validates: Requirements 11.7, 11.8_
    - **Property 42: Values that round to zero carry no sign** — _Validates: Requirements 11.9_
    - **Property 43: Displayed strings agree with exact decimal arithmetic** (uses `tests/support/exact-decimal.ts`) — _Validates: Requirements 39.5, 37.10, 11.1_
    - _Requirements: 11.x, 29.5, 29.12, 37.10, 39.5, 6.14_
    - Depends on: Tasks 12.5, 12.1, 10.1, 8.3. Independently verifiable: yes — all properties ≥100 runs; Formatter files at 100% coverage.
  - [x] 12.4 Write property and example tests for change labels (D-23; `tests/unit/domain/change-labels.test.ts`)
    - **Property 32: Change labels and directions follow the displayed value** — _Validates: Requirements 12.4, 12.6, 16.8, 18.4, 11.9_
    - Labels under test: "Estimated savings", "Estimated increase", "No visible change"; design §4.6.1.
    - Example tests for the 12.6 cases (−0.004 kWh → no visible change; −0.005 kWh → decrease and saved 0.005 → estimated savings; −0.4 Rp → no visible change; −0.5 Rp → decrease; exact 0 and `-0`; out-of-range → unknown) and a check that the probes share their options with `formatEnergy`/`formatCost` except `signDisplay`.
    - Depends on: Task 12.2. Independently verifiable: yes — `change-labels.test.ts` passes.

- [x] 13. [IMPLEMENTATION] Scenario engine (overrides and comparison)
  - [x] 13.1 Implement overrides and comparison
    - `src/domain/calculations/overrides.ts` (`applyOverride`, `applyOverrides` with `Object.hasOwn`, orphans ignored; overridden fields win, other fields follow the Baseline — working default, Assumption A-5; `powerWatts`, name, category, description never overridden) and `comparison.ts` (`compareScenario`, `compareScenarios` validating the Baseline once; all ten fields of 16.12; exact negation for saved values; percentages `null` at zero Baseline; out-of-range propagation; single global tariff — working default, Assumption A-10).
    - _Requirements: 15.10, 15.14, 16.4–16.7, 16.9, 16.11, 16.12, 19.1–19.3, 7.8, 39.7, D-2, D-9, D-10_
    - _Design: §5.1–§5.4_
    - Depends on: Tasks 11.1, 11.2. Independently verifiable: yes — Task 13.2 tests pass.
  - [x] 13.2 Write reference-case and property tests for the scenario engine
    - Files: `tests/unit/domain/overrides.test.ts` (Properties 24, 25, 26) and `tests/unit/domain/comparison.test.ts` (reference cases 29.6–29.9, 29.13, 29.14 as numbers with Req 29 absolute tolerances — strings belong to Task 12.3; Properties 27–31).
    - **Property 24: Overrides replace only overridable fields** — _Validates: Requirements 19.1, 19.2, 15.14_
    - **Property 25: Excluded Appliances count as zero only in the simulation** — _Validates: Requirements 15.10_
    - **Property 26: Orphan overrides are ignored** — _Validates: Requirements 19.3_
    - **Property 27: Comparison equals an independent reference model** — _Validates: Requirements 16.5, 16.12, 18.5_
    - **Property 28: Identity scenario changes nothing** — _Validates: Requirements 16.6_
    - **Property 29: Differences are consistent with totals** — _Validates: Requirements 16.7_
    - **Property 30: Percentages follow the formula and are null at zero Baseline** — _Validates: Requirements 16.4, 16.9_
    - **Property 31: Saved values are exact negations** — _Validates: Requirements 16.11_
    - Duplicate-Scenario-id behavior (every Scenario validated, the first result stored in `byScenarioId`) is decided in design §5.4.1 (OD-09) and pinned by `comparison.test.ts`; `PROPERTY_NUM_RUNS` (value 100) is allowed as run-count constant by OD-11 (design §13.3).
    - Depends on: Tasks 13.1, 8.3. Independently verifiable: yes — ≥100 runs each, tolerances from `tests/support/tolerance.ts`.
  - [x] 13.3 Write domain-wide determinism, non-mutation and performance tests
    - Files: `tests/unit/domain/determinism.test.ts` (Properties 44, 45) and `tests/unit/domain/performance.test.ts`.
    - **Property 44: Domain functions are deterministic** (vary `TZ`, fake clock) — _Validates: Requirements 30.4_
    - **Property 45: Domain functions do not mutate inputs** (deep-frozen inputs) — _Validates: Requirements 30.5_
    - `performance.test.ts`: 200 Appliances × 50 Scenarios × 200 overrides, median of 10 runs after 1 warm-up under 50 ms (31.1; working default thresholds, Assumption A-40).
    - _Requirements: 30.4, 30.5, 31.1_
    - Depends on: Tasks 13.1, 12.1, 11.2. Independently verifiable: yes — the three tests pass in the node project.

- [x] 14. [IMPLEMENTATION] Data-set validation, snapshot and export-file serialization
  - [x] 14.1 Implement data-set validation and export/snapshot serialization
    - `src/domain/validation/data-set.ts`: `validateExportDocument` (import mode) and `validateSnapshot` (loader mode): required fields, unknown keys rejected, counts 200/50, duplicate ids, override keys must match Appliances (import), values per Req 6/8/17.2/23.13, `daysPerPeriod` against the file's `billingPeriodDays`, numeric strings are type errors, all errors collected with zero-based paths and no field values in messages (design default DP-19, Deferred A-35; stored data above count limits is unreadable — design default DP-17, Deferred A-61; orphan overrides tolerated in stored snapshots — design default DP-12, Deferred A-32).
    - `src/domain/serialization/`: `export-file.ts` (`buildExportFile` drops orphan overrides, canonical key order, override maps emitted in Appliance order, `serializeExportFile`, `exportFileName` from the local date — design default DP-18, Deferred A-34), `snapshot.ts`.
    - Version precedence: wrong/missing `version` yields only the version error (23.5).
    - _Requirements: 20.2, 21.1, 22.1–22.5, 23.4–23.10, 23.13–23.16, 25.1–25.4, 39.1_
    - _Design: §3.5, §7.7, §7.8_
    - Depends on: Tasks 10.1, 9.1. Independently verifiable: yes — Task 14.2 tests pass.
  - [x] 14.2 Write property and unit tests for import/export
    - Files: `tests/unit/domain/data-set.test.ts` (Properties 37–40; empty arrays valid 23.14; count limits 23.16; forbidden keys at any depth 23.8) and `tests/unit/services/export-file.test.ts` (22.1–22.3, 22.5; file name format `plugwise-YYYY-MM-DD.json` from the local date, 22.2; `exportedAt` handling).
    - **Property 37: Export/import round trip** — _Validates: Requirements 25.1, 25.2, 22.4, 22.5, 24.2_
    - **Property 38: Export is idempotent** — _Validates: Requirements 25.3_
    - **Property 39: Rejected imports change nothing and name the problem** — _Validates: Requirements 23.1, 23.4, 23.9, 23.10, 23.13, 23.15, 23.17, 32.4_
    - **Property 40: Import structural error conditions** — _Validates: Requirements 23.2, 23.5, 23.6, 23.7, 23.8_
    - Depends on: Task 14.1. Independently verifiable: yes — ≥100 runs each.

- [x] 15. [GATE B] Domain checkpoint (mandatory)
  - Mandatory gate; Tasks 16–19 do not start until it passes.
  - Confirm every sub-task of Tasks 8–14, implementation and test (including the calculator alignment sub-task 11.5), is checked.
  - Run `npm run test:run`: all node-project tests pass and `src/domain/**` coverage is 100% for lines, branches, functions and statements (37.1); `npm run lint`, `npm run typecheck`, `npm run format:check` pass.
  - Inventory check: `npx vitest list --project node` collects every domain test file named in Tasks 8.3, 8.4, 9.3, 9.4, 10.2, 10.3, 11.3, 11.4, 12.3, 12.4, 13.2, 13.3 and 14.2 (Task 10.2 names `validation-boundaries.test.ts`); each file is non-empty; the Demo_Data (26.3) tests are in `validation-boundaries.test.ts` and `factories.test.ts`; the domain property tags `// Feature: plugwise, Property N:` for N = 1–13, 18–21, 24–32, 37–45 and 48 each appear exactly once with `numRuns` of at least 100.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 37.1, 37.2, 37.9, 29.12, 30.x_

- [x] 16. [IMPLEMENTATION] Application state, selectors and services
  - [x] 16.1 Implement the root reducer, actions and Simulator view model
    - `src/app/state/`: `app-state.ts`, `app-actions.ts`, `app-reducer.ts` (every action of design §6.1; delete cascade over Scenarios and Working_Scenario in one update; `isDemoData=false` on Appliance actions — working default, Assumption A-36; defensive limits), `initial-state.ts`, `simulator-view.ts` (`selectSimulatorView`: `invalidInputs` carries no simulated field; D-17).
    - Simulator editing rules of design §5.6 (re-entering a Baseline value removes the Override — working default, Assumption A-27; Working_Scenario linked after "Save as new scenario" — working default, Assumption A-27).
    - _Requirements: 3.3, 15.3, 15.5–15.9, 15.12, 15.15, 15.16, 16.10, 17.12, 24.2, 26.2, 26.10, D-1, D-3, D-17_
    - _Design: §6.1, §6.6, §5.6_
    - Depends on: Tasks 13.1, 14.1, 8.2. Independently verifiable: yes — Task 16.2 tests pass; reducer files covered.
  - [x] 16.2 Write reducer and state-model tests
    - Files: `tests/unit/app/app-reducer.test.ts` (Properties 14, 15, 16, 17, 33; limits of 200/50; unknown-id actions), `tests/unit/app/simulator-model.test.ts` (Properties 22, 23) and `tests/unit/app/simulator-view.test.ts` (D-17, OD-20: invalid input with a computable Baseline → `invalidInputs`; Baseline failure, with and without invalid inputs, or comparison failure → `unavailable`; `ready` only carries a successful `ComparisonResult`; `canSave` is `false` in `invalidInputs` and `unavailable` and `true` only in `ready`; no simulated field in `invalidInputs` and `unavailable`).
    - **Property 14: Adding and duplicating Appliances touch only the new record** — _Validates: Requirements 1.4, 4.1, 4.2, 4.4, 26.10_
    - **Property 15: Editing and deleting Appliances follow the cascade rules** — _Validates: Requirements 2.2, 2.6, 3.2, 3.3, 19.4, 26.10_
    - **Property 16: Billing-period changes never alter usage data** — _Validates: Requirements 7.10_
    - **Property 17: Example-tariff flag transitions** — _Validates: Requirements 7.7, 7.12, 7.13_
    - **Property 22: Simulator edits change only the edited field and invalid input hides all results** — _Validates: Requirements 15.3, 15.6, 15.12, 16.10, 17.10, 17.12_
    - **Property 23: The Simulator never changes the Baseline** (command model via `fc.commands`) — _Validates: Requirements 15.5, 15.8, 29.13_
    - **Property 33: Scenario edits preserve metadata** — _Validates: Requirements 17.3, 17.4, 17.6_
    - Depends on: Tasks 16.1, 8.3. Independently verifiable: yes — ≥100 runs each (run in the node project; reducer is pure).
  - [x] 16.3 Implement contexts, selectors, service hooks and the unsaved-changes registry
    - `src/app/contexts/` (`AppStateProvider`, slice contexts per design §6.2, persistence status context), `src/app/hooks/` (`useAppliances`, `useSettings`, `useScenarios`, service hooks `useApplianceService`, `useSettingsService`, `useSimulatorService`, `useScenarioService`, selectors `useBaselineSummary`, `useWorkingComparison`, `useSimulatorView` (returns the three-state view of design §6.3, OD-20), `useScenarioComparisons`, `useUnsavedChanges`). Services validate drafts, generate ids/timestamps with injected `newId`/`now`, and return `ActionResult`; limit messages for 200 Appliances and 50 Scenarios; double-submit protection support.
    - Components must reach infrastructure only through `src/app` hooks (layer rule).
    - _Requirements: 1.4, 1.8, 1.9, 2.2, 3.1, 4.1, 4.6, 7.3, 8.5, 15.8, 17.1, 17.13, 18.5, D-19 (Unsaved_Change sources)_
    - _Design: §6.2, §6.3, §6.5_
    - Depends on: Task 16.1. Independently verifiable: yes — compiles and is exercised by integration tests in Tasks 24.2, 25.2, 26.2, 27.2.

- [x] 17. [IMPLEMENTATION] Storage repository and startup load
  - [x] 17.1 Implement `StorageLike`, keys, `SnapshotRepository` and migrations
    - `src/repositories/`: `storage-like.ts`, `storage-keys.ts` (`plugwise:snapshot`, `plugwise:snapshot-backup` — design default DP-13 already approved as D-18), `snapshot-repository.ts` (`read` → empty/valid/unreadable/unavailable, `readRaw`, `write` with canonical full snapshot and `lastModified`, `writeBackup` single slot; no `readBackup`/`removeBackup`), `migrations.ts` (empty registry, sequential application, failure → unreadable).
    - _Requirements: 20.1, 20.2, 20.4, 21.1, 21.3, 21.5, 21.9, D-18_
    - _Design: §7.1–§7.3_
    - Depends on: Task 14.1. Independently verifiable: yes — Task 17.2 tests pass.
  - [x] 17.2 Write repository and migration tests
    - Files: `tests/unit/repositories/snapshot-repository.test.ts` (Property 34; every unreadable condition of 21.3 (a)–(d); unavailable storage 21.7; single backup slot never deleted by any code path 21.9) and `tests/unit/repositories/migrations.test.ts` (fake `0.9` migration success and failure, 21.5).
    - **Property 34: Snapshot persistence round trip** — _Validates: Requirements 20.4, 21.8_
    - Depends on: Task 17.1, 8.3. Independently verifiable: yes — `tests/unit/repositories/` passes.
  - [x] 17.3 Implement startup bootstrap, backup and recovery (Task 0 complete; implements D-22)
    - `src/services/bootstrap.ts` and `src/services/log-error.ts`: `bootstrap(deps): BootResult` runs synchronously before the first render (21.1). `BootResult` is `{ kind: 'ready', state, controller | null, notices }` or `{ kind: 'recovery', reason: 'backupFailed' }`.
    - First launch loads Demo_Data and writes the Demo_Data snapshot immediately (design default DP-14, Deferred A-33 remainder). Unreadable value: copy the raw string to the backup key first. Backup success → `ready` with automatic Demo_Data, the DP-14 snapshot and the 21.4 unreadable-data notice (`unreadableDataBackedUp`; the 21.4 message stays until the user dismisses it; it is not the 20.5 persistence warning). Backup failure (21.6) → `kind: 'recovery'` with no state, no controller, nothing written to either key (no `setItem`/`removeItem` on the snapshot or backup key), the stored value left in place, Demo_Data not loaded; a reload runs bootstrap again and retries the backup. Inaccessible storage (21.7) → `ready` with in-memory Demo_Data, status `unavailable` and the persistent 20.5 warning (no dismiss control), unchanged and not a Recovery_Screen.
    - The controller is created only through the single construction point of Task 18.1 (`createPersistenceController`), and only on the `ready` path with accessible storage.
    - Hash redirect `''|#|#/` → `#/dashboard` via `replaceState` (27.8). `logError` writes only the context and the error name (design default DP-26, Deferred A-38; 28.3).
    - _Requirements: 21.1–21.9, 21.6, 26.4, 27.8, 28.3, 20.5, D-22_
    - _Design: §7.4, §7.6, §10.7_
    - Depends on: Task 17.1. Independently verifiable: yes — Task 17.4 tests pass.
  - [x] 17.4 Write bootstrap and recovery tests (Task 0 complete; implements D-22; `tests/unit/services/bootstrap.test.ts`)
    - **Property 36: Unreadable stored values are backed up verbatim** (backup-success branch loads Demo_Data after the backup; backup-failure branch returns `kind: 'recovery'` with no `setItem`/`removeItem` on either key and the stored value unchanged) — _Validates: Requirements 21.3, 21.4, 21.6, 21.9_
    - Unit tests: empty storage (21.2), valid snapshot (21.8), each unreadable condition, backup success (37.13(c): backup written, Demo_Data loaded automatically, DP-14 snapshot written, later changes persisted), backup failure (37.13(a): `kind: 'recovery'`, no state, no controller, nothing written, a second `bootstrap()` retries the backup), unavailable storage (21.7), DP-17 limits, hash redirect without a new history entry (27.8), `logError` output contains no field value (28.3).
    - _Requirements: 21.x, 27.8, 28.3, 37.13(a)(c)_
    - Depends on: Tasks 17.3, 8.3. Independently verifiable: yes — tests pass, ≥100 runs for Property 36.
  - [x] 17.5 Implement `startLockedSession()` and `useSessionLocked()` (Task 0 complete; implements D-22, D-26)
    - `src/services/locked-session.ts`: `startLockedSession(deps: Pick<BootDeps, 'clock' | 'newId'>): AppState` returns DEMO_DATA with `isDemoData` and `settings.isExampleTariff` true (26.4), `dataOrigin: 'startup'`, `persistence: 'sessionLocked'`, empty Working_Scenario. It takes no `StorageLike` argument and touches no storage. Add the `SessionPersistence` union (`{ mode: 'normal', controller } | { mode: 'locked' }`) in `src/app/contexts/session-persistence.ts` and the `persistence` field of `AppState` (`'normal' | 'sessionLocked'`; extend Task 16.1 types). The two types stay distinct. A locked session has no controller, no `usePersistenceSync`, no storage, visibility, `pagehide` or `storage` listener, and never writes the snapshot key or the backup key (21.11, 40.11, D-26).
    - Add `src/app/hooks/use-session-locked.ts`: `useSessionLocked(): boolean`, derived only from `AppState.persistence === 'sessionLocked'` and never from storage. Import/reset UI (Task 28.1) and the global banners read the locked state through this hook.
    - _Requirements: 21.10, 21.11, 26.4, 40.11, D-22, D-26_
    - _Design: §3.8, §6.1, §7.1, §7.11_
    - Depends on: Tasks 16.1, 16.3, 17.3. Independently verifiable: yes — Task 17.6 tests pass.
  - [x] 17.6 Write locked-session boundary tests (`tests/unit/services/locked-session.test.ts`)
    - Service and runtime boundary, node project; no fake or inert controller is used.
    - Returned state is DEMO_DATA with both flags true and `persistence: 'sessionLocked'`.
    - Startup-to-lock sequence with a spy storage holding an unreadable value and a throwing backup key: `bootstrap()` returns `kind: 'recovery'`, then `startLockedSession()` is called; the spy records only the failed startup read and the failed backup attempt, and no `getItem`, `setItem` or `removeItem` on either key afterwards, including after fake timers advance and `pagehide`/`visibilitychange` events are dispatched on an injected fake event target (design §13.1) (37.13(b), 21.11).
    - A spy on the controller construction point (`createPersistenceController`, Task 18.1) records zero calls on the locked path; a locked `SessionPersistence` carries no controller.
    - Dispatching `dataReplaced` (the import and reset actions) on the locked state replaces data in memory but causes no storage call on either key. `useSessionLocked()` returns true only when `AppState.persistence === 'sessionLocked'` and does not touch storage (D-26).
    - Listener absence on the real `window` (`storage`, `pagehide`, `visibilitychange`, `pageshow`) is asserted in the jsdom application test of Task 22.6.
    - _Requirements: 21.10, 21.11, 37.13(b), 40.11, D-26_
    - Depends on: Tasks 17.5, 17.4, 18.1, 8.3. Independently verifiable: yes — tests pass.

- [x] 18. [IMPLEMENTATION] Persistence controller, cross-tab protection and wiring
  - [x] 18.1 Implement debounced writes, flush and failure status in `PersistenceController`
    - `src/services/persistence-controller.ts`: a single exported construction point `createPersistenceController(deps)` (used by `bootstrap` only), so tests can assert that a locked session never constructs a controller. `schedule` (250 ms quiet, 1000 ms max wait — design default DP-15, Deferred A-33 remainder), `flush` on timer, `pagehide`, `visibilitychange → hidden`; full snapshot writes; `status` `ok | failing | unavailable`; retry on next change/flush; the 20.5 persistence warning is shown while `status !== 'ok'`, has no dismiss control and is removed only when a later write succeeds (20.5, 20.8, DP-15); never writes `dataOrigin` `startup`/`external` data; injected `StorageLike`, clock, timers and event target.
    - _Requirements: 20.1, 20.2, 20.5, 20.7, 20.8, 21.7_
    - _Design: §7.1, §7.5, §7.6_
    - Depends on: Task 17.1. Independently verifiable: yes — Task 18.2 tests pass.
  - [x] 18.2 Write debounce/flush/failure tests (normal session; `tests/unit/services/persistence-controller.test.ts`)
    - **Property 35: Coalesced writes store the last state** (normal session without a Cross_Tab_Conflict only; it excludes a Session_Lock and an unresolved conflict, which Property 47 covers) — _Validates: Requirements 20.1, 20.7_
    - Unit tests: quota failure keeps in-memory state and last snapshot, `status` stays `failing` and the warning condition persists across timers and later failed writes until a later success (20.5, 20.8), `pagehide` flush, no echo write for external data.
    - No locked-session assertion belongs in this file.
    - Depends on: Task 18.1, 8.3. Independently verifiable: yes — fake timers, ≥100 runs.
  - [x] 18.3 Implement cross-tab detection and the Cross_Tab_Conflict state (Task 0 complete; implements D-19, D-22, D-26)
    - In `persistence-controller.ts`, which exists only in normal sessions (a locked session creates no controller, 21.11, 40.11): `PersistenceState { status, conflict }` with `ConflictState { incoming, notice: 'backupFailed' | null }`; `lastKnownRaw`; `storage` event (key + storageArea); pre-write raw comparison; `visibilitychange`/`pageshow` check; classify incoming `valid | unreadable | removed`; decision table of design §7.10 (no Unsaved_Change + valid → load, no write, notice; otherwise Cross_Tab_Conflict); no snapshot write during a conflict (40.6).
    - `loadLatest` (valid / absent / unreadable; ends the conflict; if the backup of an unreadable value throws, leave the stored value byte-identical, write to neither key, keep the conflict unresolved with `notice = 'backupFailed'`, and keep persistence suspended so that later local changes, timers, `flush` and `pagehide` write nothing, 40.4, 40.6). `replaceSavedDataWithThisTab` (after the confirmation: back up an unreadable value first, then write immediately; backup failure returns `{ ok: false, reason: 'backupFailed' }` with the same behavior, 40.5). Expose a `canExport` rule (true only while valid in-memory data exists, i.e. `AppState.data` passes the snapshot check; in a normal-session conflict it is true): the export action and the sentence "Export your data to keep a copy." are shown only when `canExport` is true. The controller has no Session_Lock state and exists only in normal sessions; a mid-session backup failure never creates a lock (21.11, 40.11, D-26).
    - _Requirements: 40.1–40.9, 40.11, 20.1, 20.7, 21.10, 21.11, D-19, D-22, D-26_
    - _Design: §7.1, §7.10, §7.11_
    - Depends on: Tasks 18.1, 17.3. Independently verifiable: yes — Task 18.4 tests pass.
  - [x] 18.4 Write controller conflict tests (normal session only; Task 0 complete; implements D-19, D-22, D-26; `tests/unit/services/persistence-controller.test.ts`)
    - Unit tests for the cases of design §13.4 (normal sessions only): 40.2 load without write; 40.3 conflict entry for valid-with-unsaved, unreadable and removed values; 40.4 "Load latest data" for valid / absent / unreadable stored values (backup written for unreadable); 40.5 replace only after confirmation with backup-then-write order; 40.6 no write during conflict (timers, flush, `pagehide`); 40.7 pre-write comparison; 40.8 newest value used.
    - `attachWindowListeners` registers `storage`, `pagehide`, `visibilitychange` and `pageshow` handlers on the injected event target and removes all of them on cleanup.
    - Mid-session backup failure for "Load latest data" and a confirmed replace (37.13(e), D-26): conflict unresolved, stored value byte-identical, nothing written to either key, `notice === 'backupFailed'`, no lock state exists in the controller, a later local change followed by timers, `flush` and `pagehide` does not write, `canExport` true with valid in-memory data and false with data failing the snapshot check; a later successful action clears the notice.
    - Property 47 (both session modes) is written in Task 18.6. No locked-session assertion belongs in this file.
    - _Requirements: 40.1–40.8, 40.11, 37.13(e), D-26_
    - Depends on: Task 18.3, 8.3. Independently verifiable: yes — throwing-storage doubles; tests pass.
  - [x] 18.5 Wire persistence into the app (`usePersistenceSync`, status hooks)
    - `src/app/hooks/use-persistence-sync.ts` (schedule only when `data` identity changed and `dataOrigin === 'local'`; mounted only when `SessionPersistence.mode === 'normal'`), `use-persistence-status.ts` (`useSyncExternalStore`), window listener attachment with cleanup (StrictMode safe; only in normal sessions), announcer hooks for the persistence/conflict messages.
    - _Requirements: 20.1, 20.5, 20.8, 40.1, 40.9, 21.11_
    - _Design: §2.3, §6.2, §7.5_
    - Depends on: Tasks 16.3, 18.1, 18.3. Independently verifiable: yes — exercised by Tasks 22.5 and 22.6.
  - [x] 18.6 Write the Property 47 test across both session modes (`tests/unit/services/persistence-modes.test.ts`)
    - **Property 47: Another tab's data is never overwritten silently, and a locked session writes nothing** — _Validates: Requirements 40.2, 40.3, 40.4, 40.5, 40.6, 40.7, 40.11, 21.6, 21.10, 21.11, 20.1, 20.7_
    - One `fc.commands` property test (≥100 runs) over local changes, import, reset, timer advances, `flush`, `pagehide`, `visibilitychange`, external writes (valid, unreadable, removal), backup-write failures, and user choices ("Load latest data", replace confirmed or cancelled, "Load Demo Data"), generated for both modes.
    - Normal branch: a real controller from `createPersistenceController` with a storage double and an injected event target; `setItem` on the snapshot key happens only when the stored value equals `lastKnownRaw` or right after a confirmed replace (backup first for an unreadable value); while `conflict` is non-null no snapshot write occurs; an external valid value is loaded without a write exactly when there is no Unsaved_Change; a backup failure during "Load latest data" or a confirmed replace keeps the conflict unresolved with `notice === 'backupFailed'`, leaves the stored value byte-identical, writes neither key, and later local changes still cause no write.
    - Locked branch: state from `startLockedSession()`, commands applied through the reducer only; no `PersistenceController` is constructed (the spy on `createPersistenceController` records zero calls) and no fake or inert controller is substituted; the storage double records no `getItem`, `setItem` or `removeItem` on any key; no conflict state exists; the stored value at the end equals the value at the start.
    - _Requirements: 40.2–40.7, 40.11, 21.6, 21.10, 21.11, 20.1, 20.7, D-19, D-26_
    - Depends on: Tasks 18.3, 17.5, 8.3. Independently verifiable: yes — ≥100 runs; reports the failing command sequence.

- [x] 19. [IMPLEMENTATION] Hash router
  - [x] 19.1 Implement `parseHash`, `useHashRoute`, titles and route focus
    - `src/app/router/routes.ts` (pure: `ROUTES`, `parseHash`, page titles of 27.7), `use-hash-route.ts` (`useSyncExternalStore` on `hashchange`), `use-route-focus.ts` (focus the page `h1`, scroll to top after in-app navigation — design default DP-20, Deferred A-37; strict case-sensitive matching and unknown hash kept — design default, Deferred A-52; current-page link is a no-op — design default, Deferred A-53; title/`aria-current` unchanged during a page fallback — design default, Deferred A-54).
    - Working_Scenario cleared from the route-transition effect when leaving `#/simulator` (27.5, working default, Assumption A-24).
    - _Requirements: 27.1–27.9, 33.10, A-24_
    - _Design: §9.1_
    - Depends on: Task 8.1. Independently verifiable: yes — Task 19.2 tests pass.
  - [x] 19.2 Write router tests (`tests/unit/app/parse-hash.test.ts`)
    - **Property 46: Hash parsing is exact** — _Validates: Requirements 27.3, 27.4, 27.8_
    - Unit tests for the six titles being distinct and `aria-current` rules (pure parts).
    - _Requirements: 27.2, 27.3, 27.4, 27.7, 27.8_
    - Depends on: Task 19.1. Independently verifiable: yes — ≥100 runs.

- [x] 20. [GATE C] State checkpoint (mandatory)
  - Mandatory gate; Tasks 21–31 do not start until it passes.
  - Confirm every sub-task of Tasks 16–19 (including 17.6 and 18.6) is checked.
  - Run `npm run test:run`, `npm run lint`, `npm run typecheck`, `npm run format:check`. Domain coverage stays 100%.
  - Inventory check: `npx vitest list --project node` collects `tests/unit/app/app-reducer.test.ts`, `simulator-model.test.ts`, `simulator-view.test.ts`, `parse-hash.test.ts`, `tests/unit/repositories/snapshot-repository.test.ts`, `migrations.test.ts`, `tests/unit/services/bootstrap.test.ts`, `locked-session.test.ts`, `persistence-controller.test.ts` and `persistence-modes.test.ts`; each is non-empty; the state property tags for Properties 14, 15, 16, 17, 22, 23, 33, 34, 35, 36, 46 and 47 each appear exactly once with `numRuns` of at least 100; `persistence-controller.test.ts` contains no locked-session case and `locked-session.test.ts` uses no controller double.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 37.2, 37.9, 37.13, 20.x, 21.x, 40.x_

- [x] 21. [IMPLEMENTATION] Shared UI components
  - [x] 21.1 Implement modal, confirm dialog and form primitives
    - `src/components/shared/`: `modal.tsx` (portal, `role="dialog"`, `aria-modal`, accessible name from heading, `inert` on `#app-root`, Tab wrap, Escape = cancel, focus return and fallback — DP-22), `confirm-dialog.tsx` (initial focus on Cancel for destructive actions), `form-field.tsx` (`aria-describedby`, `aria-invalid`), `decimal-input.tsx` / `integer-input.tsx` (`type="text"`, `inputMode`), `select-input.tsx`, `checkbox.tsx`, `button.tsx`, `icon-button.tsx` (required `label`), hooks `use-focus-trap.ts`, `use-return-focus.ts`, `use-document-title.ts`; minimum 24×24 targets.
    - _Requirements: 33.3–33.7, 33.12, 34.3, 34.7, 6.13_
    - _Design: §8.3, §11.3, §11.4_
    - Depends on: Task 20 (Gate C; Tasks 16.3, 19.1). Independently verifiable: yes — Task 21.4 tests pass.
  - [x] 21.2 Implement display and feedback components
    - `display-value.tsx` (renders `FormattedValue`; Not_Applicable text; out-of-range text; error shown as "—" with hidden "Value unavailable", design default DP-27, Deferred A-58), `estimate-label.tsx`, `disclaimer.tsx` (the three statements of 12.2), `change-indicator.tsx` and `savings-value.tsx` (use `classifyDifference`/`changeLabel`; icon accessible names "Decrease", "Increase", "No visible change"; savings note only with "Estimated savings", 12.7), `empty-state.tsx`, `banner.tsx` (a `persistent` banner renders no dismiss control), `live-announcer.tsx` (polite + assertive regions mounted at startup, one announcement per occurrence), `scroll-region.tsx`, `page-heading.tsx`, `visually-hidden.tsx`, `demo-data-label.tsx`, `example-tariff-notice.tsx`.
    - _Requirements: 11.10–11.12, 12.1–12.8, 14.6, 16.8, 33.8, 33.11, 34.5, 7.6, 13.13, 26.9, 20.5_
    - _Design: §8.3, §11.5_
    - Depends on: Tasks 12.2, 12.5 (money strings), 20 (Gate C). Independently verifiable: yes — covered by Tasks 21.4 and 29.2 tests; no component renders `NaN`/`Infinity`/`undefined`/`null`.
  - [x] 21.3 Implement error boundaries (documented class-component exception)
    - `src/components/shared/error-boundary.tsx`: `RootErrorBoundary` (full-screen fallback with reload, 28.5) and `PageErrorBoundary` keyed by route (page fallback with reload, navigation stays usable, 28.1, 28.4); no stack trace or field values shown (28.6); use `logError` (name and context only, 28.3). Document in a code comment that error boundaries are class components because React has no hook equivalent (steering exception, design §15.6).
    - _Requirements: 28.1–28.6_
    - _Design: §10.7, §15.6_
    - Depends on: Task 17.3 (`logError`). Independently verifiable: yes — Task 21.4 tests pass.
  - [x] 21.4 Write integration tests for dialogs, forms, shared components and error boundaries
    - Create `tests/support/render-with-providers.tsx` (providers, injected storage/clock/newId, no router).
    - `tests/integration/dialogs-a11y.test.tsx` (33.5 focus trap, Escape, focus return, 33.12; form field `aria-describedby`/`aria-invalid` wiring, 33.6; icon-button accessible names, 33.7).
    - `tests/integration/shared-components.test.tsx` (`DisplayValue` for text, Not_Applicable_Indicator, out-of-range text and error "—" with "Value unavailable", never rendering "NaN", "Infinity", "undefined" or "null", 11.10–11.12; `ChangeIndicator` accessible names "Decrease", "Increase", "No visible change", 16.8; `SavingsValue` shows the 12.7 note only with "Estimated savings", 12.4, 12.6, 12.7; `LiveAnnouncer` announces each occurrence once without moving focus, 33.8; a `persistent` `Banner` has no dismiss control, 20.5).
    - `tests/integration/error-boundary.test.tsx` (28.1, 28.4, 28.5, 28.6; console sentinel test for 28.3).
    - _Requirements: 33.5–33.8, 33.12, 11.10–11.12, 12.4, 12.6, 12.7, 16.8, 20.5, 28.1–28.6_
    - Depends on: Tasks 21.1, 21.2, 21.3, 8.3. Independently verifiable: yes — `npx vitest run tests/integration` passes.

- [x] 22. [IMPLEMENTATION] App shell, navigation, global banners and wiring
  - [x] 22.1 Implement app shell, navigation and global banners
    - `src/components/layout/`: `app-shell.tsx` (one `main#main-content`, banner region), `app-header.tsx`, `primary-nav.tsx` (≥768 px, five anchors in order, `aria-current` and a non-color cue), `compact-nav.tsx` (<768 px fixed bottom bar, `scroll-padding-bottom`), `skip-link.tsx`, `global-banners.tsx`.
    - `global-banners.tsx` shows these distinct messages:
      - The 20.5 persistence warning ("Changes are not being saved in this browser. Export your data to keep a copy." with an "Export data" button): persistent, no dismiss control, visible on every page, never removed by a timer; it is removed only when a later write succeeds (20.5, 20.8, design default DP-15, Deferred A-33 remainder). It is also shown whenever `AppState.persistence === 'sessionLocked'`, where it stays for the whole locked session because no write ever happens (21.10, 21.11).
      - The 21.4 unreadable-data message ("…could not be read… a backup copy was kept in this browser"): a different message that stays until the user dismisses it (21.4); it has a dismiss control.
      - In a locked session (read through `useSessionLocked()`) the exact 21.10 message "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data." announced assertively.
      - The cross-tab notice and conflict banner from Task 22.2, in normal sessions only.
    - CSS media queries only so resizing does not remount.
    - _Requirements: 27.1, 27.2, 34.2, 34.6, 34.8, 20.5, 20.8, 21.4, 21.10, 21.11, 33.4, 33.10, D-26_
    - _Design: §7.6, §8.1, §8.2, §11.2, §11.7_
    - Depends on: Tasks 21.1, 21.2, 22.2, 19.1, 18.5. Independently verifiable: yes — Task 22.5, Task 22.6 and Task 33.2 assertions.
  - [x] 22.2 Implement the cross-tab conflict banner and the replace dialog (Task 0 complete; implements D-19, D-22, D-26)
    - `cross-tab-conflict-banner.tsx` and `replace-saved-data-dialog.tsx`, mounted in normal sessions only and never in a Session_Lock (40.11). Banner on every page while `conflict !== null` with exactly two controls, "Load latest data" and "Replace saved data with this tab's version" (the latter opens the Confirmation_Dialog, 40.5). Banner text announced once through the assertive live region (40.9). When `conflict.notice === 'backupFailed'` the conflict stays unresolved (no Session_Lock) and the banner shows exactly "Saved data could not be backed up, so it was left in place. Export your data to keep a copy." with an export action only while `canExport` is true (valid in-memory data exists, Task 18.3); when `canExport` is false it shows "Saved data could not be backed up, so it was left in place." and omits the export action and the sentence "Export your data to keep a copy." (40.4, 40.5, D-26).
    - _Requirements: 40.3, 40.4, 40.5, 40.9, 40.11, 33.8, D-19, D-22, D-26_
    - _Design: §7.1, §7.10, §7.11, §8.2_
    - Depends on: Tasks 21.1, 21.2, 18.3. Independently verifiable: yes — Task 22.5 tests pass.
  - [x] 22.4 Implement the Recovery_Screen component (Task 0 complete; implements D-22)
    - `src/components/layout/recovery-screen.tsx`: a separate full page, not inside `AppShell`, with its own `main` landmark, exactly one `h1` ("Saved data could not be read"), the document title "Saved data could not be read — PlugWise" (distinct from the six page titles, 33.10), no navigation, no export action, no "Replace saved data with this tab's version" action, no Confirmation_Dialog. Text states that the saved data could not be read and could not be backed up and was left in place, and that Demo Data, if loaded, exists in memory only and will not be saved in this session. The screen has no export action because no valid data exists to export (exports become available once Demo_Data is loaded, 21.11(i)). Single action "Load Demo Data"; activating it is the explicit confirmation, with no Confirmation_Dialog (21.10, D-26), and it calls `startLockedSession()` from Task 17.5. The URL hash is neither read nor changed. The explanation is announced once through the assertive live region (33.8). Wired in `main.tsx` by Task 22.3.
    - _Requirements: 21.6, 21.10, 21.11, 33.8, 33.9, 33.10, 37.13, 40.11, D-22, D-26_
    - _Design: §7.4, §7.11, §8.1, §8.2_
    - Depends on: Tasks 17.5, 21.1, 21.2. Independently verifiable: yes — the integration test of Task 22.6 passes.
  - [x] 22.3 Wire the application: route outlet, `App`, `main.tsx`
    - `src/components/layout/route-outlet.tsx` (route → page, `PageErrorBoundary` keyed by route, `NotFoundPage` with link to `#/dashboard`, 27.4), `src/app.tsx` (replace the placeholder with providers, `LiveAnnouncerProvider`, `AppShell`, session-mode handling), `src/main.tsx` (call `bootstrap()` before `createRoot().render()`; render `RecoveryScreen` when `BootResult.kind === 'recovery'`, otherwise the app with a `SessionPersistence` of `{ mode: 'normal', controller }` or, after "Load Demo Data", `{ mode: 'locked' }`; mount `usePersistenceSync` and window listeners only for `mode: 'normal'`; `RootErrorBoundary`). Keep the root wiring in an importable component so the integration tests of Tasks 22.5 and 22.6 exercise the same path as `main.tsx`. `tests/support/render-app.tsx` (real app with injected storage, clock, newId, initial hash).
    - Add `src/pages/not-found-page.tsx`. Set `<html lang="en">` (design default DP-23 / working default, Assumption A-26) and the document titles via `use-document-title`.
    - Update `tests/integration/app.test.tsx` (from Task 5.1) to a smoke test of the real app: each of the five hash routes and the not-found page renders its `h1`, title and navigation (27.1, 27.3, 27.4, 27.7).
    - _Requirements: 27.1, 27.3–27.9, 28.5, 21.1, 33.10, 36.11_
    - _Design: §8.1, §9.1, §11.2_
    - Depends on: Tasks 22.1, 22.4, 23.2, 24.1, 25.1, 26.1, 27.1, 21.3, 17.3, 19.1. Independently verifiable: yes — `npm run build` passes and `tests/integration/app.test.tsx` passes.
  - [x] 22.5 Write application-level integration tests (persistence reload, persistence warning, cross-tab, canExport) (Task 0 complete; implements D-19, D-26)
    - `tests/integration/persistence-reload.test.tsx`: re-render from stored LocalStorage → same data (20.3, 37.4); write failure shows the 20.5 warning on every page, with no dismiss control, still visible after timers advance and after navigation, and removed only after a later successful write (20.5, 20.8, DP-15, Deferred A-33 remainder); no control to download, restore or delete the backup (21.9); the 21.4 unreadable-data message is dismissible and is a separate element from the 20.5 warning.
    - `tests/integration/cross-tab.test.tsx` per design §13.5 (normal session): dispatch `StorageEvent`; 40.2–40.9; one assertive announcement of the banner; mid-session backup failure over an unreadable stored value, for both "Load latest data" and a confirmed replace, implements 37.13(e) exactly: the conflict is still unresolved, the stored value is byte-identical to before, nothing was written to either key, the 40.4/40.5 message and the export action are shown, a later local change followed by advancing timers and `pagehide` does not write, and no Session_Lock appears (D-26).
    - canExport=false UI case in `cross-tab.test.tsx` (React Testing Library, jsdom project): with a conflict whose `notice === 'backupFailed'` and in-memory data that fails the snapshot check (injected through `render-with-providers`), the banner shows "Saved data could not be backed up, so it was left in place."; the export action is not rendered; the sentence "Export your data to keep a copy." is not rendered; and no other text or control in the banner offers to export (no element in the banner whose text or accessible name contains "export", case-insensitive). The unit-level `canExport` test of Task 18.4 stays.
    - _Requirements: 20.3, 20.5, 20.8, 21.4, 21.9, 40.2–40.10, 37.4, 37.13(e), D-26_
    - Depends on: Tasks 22.3, 22.2, 18.4, 21.4. Independently verifiable: yes — tests pass.
  - [x] 22.6 Write the Recovery_Screen and locked-session application test (Task 0 complete; implements D-22, D-26; `tests/integration/recovery-screen.test.tsx`)
    - Runs through the same root wiring as `main.tsx` (bootstrap → `RecoveryScreen` → `startLockedSession()`), jsdom project, spy storage, and a spy on `window.addEventListener` installed before rendering. Covers 37.13(a)(b)(c)(d).
    - (a) Unreadable stored value with a backup key whose `setItem` throws: the app shows only the Recovery_Screen (own `main`, one `h1`, title "Saved data could not be read — PlugWise", no navigation, exactly one button "Load Demo Data", no export button, no replace action), Demo_Data not rendered, URL hash unchanged, explanation announced once (assertive), no `setItem`/`removeItem` on either key.
    - Recovery_Screen export check: the only interactive control is "Load Demo Data"; no element on the Recovery_Screen has text or an accessible name containing "export" (case-insensitive) (21.6, 21.10, §8.2, D-22, D-26).
    - (b) Activating "Load Demo Data" (no Confirmation_Dialog) shows the app shell with Demo_Data (3 Appliances, `138,60 kWh`, `Rp207.900`), the persistent 20.5 warning (no dismiss control) and the exact 21.10 message "Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data."; Export is available and enabled (Settings → Your data → Export, and the "Export data" button of the 20.5 warning) because valid in-memory data exists (21.11(i)); after a local edit, advancing timers and dispatching `pagehide`, `visibilitychange` and `pageshow` on `window`, still no write to either key and no `getItem` after the failed startup read.
    - Locked-session absence at the application boundary: the `window.addEventListener` spy records no `storage`, `pagehide`, `visibilitychange` or `pageshow` registration after "Load Demo Data"; the spy on `createPersistenceController` records zero calls; `usePersistenceSync` is not mounted. No fake or inert controller is used.
    - After an import and after a reset in the locked session: the import and reset Confirmation_Dialogs state that the result will not be saved in this session (21.11(iii)), the 24.3 / 26.7 message appears together with the 21.11(ii) text "This change is not saved and will be lost when the session ends unless you export your data.", exports remain available, and nothing is written to either key.
    - (c) With a succeeding backup the app starts directly on Demo_Data with the 21.4 message, no Recovery_Screen, and later edits are persisted.
    - (d) A `StorageEvent` during a Session_Lock produces no conflict banner, no cross-tab notice and no write.
    - _Requirements: 21.4, 21.6, 21.10, 21.11, 24.1, 26.1, 33.8, 33.10, 37.13(a)(b)(c)(d), 40.11, D-22, D-26_
    - _Design: §7.1, §7.4, §7.11, §8.1, §8.2, §13.5_
    - Depends on: Tasks 22.3, 22.4, 17.6, 28.1. Independently verifiable: yes — tests pass.

- [x] 23. [IMPLEMENTATION] Dashboard and charts
  - [x] 23.1 Implement the three charts and their text alternatives
    - `src/components/dashboard/`: `chart-figure.tsx` (`<figure>`, visible `<figcaption>` title with Estimate label and unit, `aria-hidden` SVG, visually hidden data table), `energy-by-appliance-chart.tsx`, `cost-distribution-chart.tsx`, `category-comparison-chart.tsx`, `dashboard-charts.tsx`. Horizontal bar charts with rank-prefixed labels, one chart per data set, values formatted by the Formatter (design default DP-24, Deferred A-30). Empty state replaces charts (14.5). Out-of-range points omitted with the limit message (design default DP-27, Deferred A-59). Do not lazy-load unless Task 35.2 reports the budget exceeded (working default, Assumption A-18).
    - _Requirements: 14.1–14.9, 12.5, 33.11, 39.3_
    - _Design: §8.5_
    - Depends on: Tasks 11.2, 21.2, 12.5. Independently verifiable: yes — Task 23.3 and Task 34.1 assertions.
  - [x] 23.2 Implement the Dashboard page
    - `src/pages/dashboard-page.tsx` and `src/components/dashboard/`: `summary-cards.tsx` (total energy with `billingPeriodDays`, total estimated cost, record count, highest consumer), `consumption-ranking.tsx`, `category-distribution.tsx`, `quick-simulation-link.tsx` (navigate to the Simulator, 13.11), `ExampleTariffNotice` with link to Settings, `DemoDataLabel`, `Disclaimer`, empty state with an "Add appliance" control (13.8). Values come from Baseline only (13.12).
    - _Requirements: 13.1–13.13, 12.1, 12.2, 7.6_
    - _Design: §8.2_
    - Depends on: Tasks 23.1, 16.3, 21.2. Independently verifiable: yes — Task 23.3 tests pass.
  - [x] 23.3 Write the Dashboard reference integration test (Task 0 complete; implements D-25)
    - `tests/integration/dashboard-reference.test.tsx`: 29.11 and 26.8 strings (`138,60 kWh`, total estimated cost `Rp207.900`, AC highest, ranking AC → Laptop → LED lamp, categories `120,00 kWh`, `15,60 kWh`, `3,00 kWh`, shares `86,6%`, `11,3%`, `2,2%`) and the 3.5 deletion example.
    - Also: empty Dashboard (0 kWh, `Rp0`, count 0, empty-state message, "Add appliance" control, charts replaced by the empty-state text, 13.8, 14.5); chart text alternatives list every data point with name, value and unit, and chart titles carry an Estimate_Label and the unit (14.6, 14.7); the quick simulation control navigates to `#/simulator` (13.9, 13.11); Demo_Data_Label and example-tariff label while the flags are true (13.13, 7.6).
    - _Requirements: 29.11, 26.8, 3.5, 13.8, 13.9, 13.11, 13.13, 14.5–14.7, 7.6, 37.4_
    - Depends on: Tasks 23.2, 12.5, 21.4. Independently verifiable: yes — test passes.

- [x] 24. [IMPLEMENTATION] Appliances page
  - [x] 24.1 Implement the Appliances page, form and dialogs
    - `src/pages/appliances-page.tsx`; `src/components/appliances/`: `appliance-list.tsx` / `appliance-row.tsx` (name, category, power, hours, days, quantity, estimated energy and cost, estimate labels, 5.1–5.2, 5.5–5.6), `formula-reveal.tsx` (`<details>`, 5.4), `appliance-form-dialog.tsx` (seven labeled fields, nominal-power help text 12.3, prefill rules 1.2, category prompt "Choose a category" with value `""` — design default DP-35, Deferred A-23, errors next to fields, keep values, re-validate on change 6.13, submit guard 1.8), `delete-appliance-dialog.tsx` (names the Appliance and the count of Scenarios whose Overrides are removed; focus moves to the next/previous row's Edit or "Add appliance" — design default DP-21, Deferred A-37), limit message at 200, empty state, Demo label.
    - Duplicate saves immediately (working default, Assumption A-47).
    - _Requirements: 1.1–1.9, 2.1–2.5, 3.1–3.7, 4.1–4.6, 5.1–5.6, 6.12, 6.13, 12.3, 26.9_
    - _Design: §8.2, §10.5, §11.3_
    - Depends on: Tasks 16.3, 21.1, 21.2. Independently verifiable: yes — Task 24.2 tests pass.
  - [x] 24.2 Write Appliance workflow integration tests
    - `tests/integration/appliance-crud.test.tsx`: add → Dashboard totals (37.4), form fields, prefill and category options (1.1–1.3), cancel discards values (1.6, 2.4, 3.4), edit → recalculation (2.3), delete → totals and cascade (3.5, 3.3), duplicate (4.5), double submit (1.8), limits (1.9, 4.6), focus after delete (3.7), validation messages (6.12, 6.13).
    - Also: each list entry shows the values of 5.1 with estimate labels (5.2); the formula reveal is keyboard-operable and shows both formulas (5.4); the empty state (5.3); the list energy string equals the ranking string (5.6); the nominal-power help text next to the power input (12.3); the Demo_Data_Label while `isDemoData` is true and its removal after an Appliance change (26.9, 26.10).
    - _Requirements: 37.4, 1.x–6.x, 12.3, 26.9, 26.10_
    - Depends on: Tasks 24.1, 23.2, 21.4. Independently verifiable: yes — tests pass.

- [x] 25. [IMPLEMENTATION] Settings page: tariff configuration
  - [x] 25.1 Implement the Settings form, tariff status and example-tariff flow
    - `src/pages/settings-page.tsx`; `src/components/settings/`: `settings-form.tsx` (tariff, currency select with exactly `IDR`, billing period, "Save settings", errors adjacent to fields, kept values, 8.9 error removal), `tariff-status.tsx` ("Example tariff" / "Your tariff", 7.11), "Confirm tariff" control (7.13), saved message "Settings saved." with polite announcement (working default, Assumption A-49), 8.5 error naming affected Appliances/Scenarios (working default, Assumption A-2), `storage-notice.tsx` (data stays in this browser, not backed up remotely, 20.6). Page keeps unsaved edits out of calculations (7.9).
    - _Requirements: 7.1–7.13, 8.1–8.11, 20.6_
    - _Design: §6.4, §8.2, §10.5_
    - Depends on: Tasks 16.3, 21.1, 21.2, 11.2. Independently verifiable: yes — Task 25.2 tests pass.
  - [x] 25.2 Write tariff and settings integration tests
    - `tests/integration/tariff-change.test.tsx`: tariff change recalculates cost, energy unchanged (7.4); example flag rules (7.6–7.13); 8.5 block message; Tariff 0 shows zero cost without minus sign (8.7, "Rp0"); field errors adjacent and kept values (8.6, 8.9); currency select with exactly `IDR` (7.2); the storage notice states that data stays in this browser and is not backed up remotely, and no page claims a remote backup (20.6).
    - _Requirements: 7.x, 8.x, 20.6, 37.4_
    - Depends on: Tasks 25.1, 12.5, 21.4. Independently verifiable: yes — tests pass.

- [x] 26. [IMPLEMENTATION] Simulator page
  - [x] 26.1 Implement the Simulator page
    - `src/pages/simulator-page.tsx`; `src/components/simulator/`: `simulator-table.tsx` and a memoized `simulator-row.tsx` (name, read-only power text, hours/days/quantity inputs prefilled with Baseline values, "Include in simulation" checkbox; inputs keyed by `resetCounter`), `comparison-summary.tsx` (Baseline, Simulated, Energy_Difference, Energy_Saved, cost equivalents, both Percentage_Change values with Not_Applicable_Indicator, direction icons + text, "Estimated savings/increase/No visible change" labels from Task 12.2, realized-savings note, 16.1–16.3, 12.4–12.7), `invalid-inputs-notice.tsx` (D-17: Baseline totals stay, text "Fix the highlighted inputs to see the comparison." replaces every simulated value; "Fix the highlighted inputs before saving." next to the save controls, 15.12, 16.10), `unavailable-notice.tsx` (the `unavailable` state shows the owner's message of design §8.2, OD-20), "Reset simulation", `save-scenario-dialog.tsx` ("Save as new scenario"; 50-Scenario limit message), `update-scenario-dialog.tsx` (names the Scenario, replaces overrides after confirmation, 15.16), empty state (15.11), `Disclaimer`.
    - _Requirements: 15.1–15.17, 16.1–16.3, 16.8, 16.10, 12.2, 12.4–12.7, 17.10, 17.13, D-1, D-17_
    - _Design: §5.5, §5.6, §8.2, §10.6_
    - Depends on: Tasks 16.3, 21.1, 21.2, 12.2. Independently verifiable: yes — Task 26.2 tests pass.
  - [x] 26.2 Write Simulator integration tests
    - `tests/integration/simulator.test.tsx`: override → comparison values (37.4, 16.x); invalid input hides results and leaves no earlier simulated string in the DOM (15.6, 16.10); save/update disabled with the helper text (15.12, 17.10); reset (15.7); save as new scenario (15.8); "Update scenario" confirmation and cancel (15.15, 15.16, 17.3); "Open in Simulator" from the Scenarios page (15.17); leaving the Simulator clears the Working_Scenario (27.5); Baseline never changes (15.5); power shown as read-only text (15.14); empty state with Not_Applicable_Indicator (15.11).
    - Label cases of D-23 (−0.004 kWh → "No visible change", −0.005 kWh → "Estimated savings" with the note).
    - _Requirements: 15.x, 16.x, 12.4, 12.6, 12.7, 37.4_
    - Depends on: Tasks 26.1, 27.1, 21.4. Independently verifiable: yes — tests pass.

- [x] 27. [IMPLEMENTATION] Scenarios page and Comparison view
  - [x] 27.1 Implement the Scenarios page, dialogs and Comparison view
    - `src/pages/scenarios-page.tsx`; `src/components/scenarios/`: `scenario-list.tsx` / `scenario-card.tsx` (name, description, creation date, simulated totals via the Comparison_Calculator; newest first — design default DP-8, Deferred A-22; local `YYYY-MM-DD HH:mm` display — design default, DP-28), per-Scenario "Open in Simulator", Rename, Delete, Compare checkbox; `create-scenario-dialog.tsx`, `rename-scenario-dialog.tsx`, `delete-scenario-dialog.tsx` (17.5, 17.11); `comparison-view.tsx` (a section of this page, working default, Assumption A-31; Baseline first then selected Scenarios in selection order, at least 3 selectable — working default, Assumption A-16; page-local selection not persisted — working default, Assumption A-50; Not_Applicable_Indicator for zero Baselines; same strings as the Simulator, 18.5), empty states (17.8, 18.9), 50-Scenario limit message, orphan overrides stripped when opened (design default DP-12, Deferred A-32).
    - _Requirements: 17.1–17.13, 18.1–18.9, 19.5, 15.9, 15.17, 12.1_
    - _Design: §5.8, §5.9, §8.2_
    - Depends on: Tasks 16.3, 21.1, 21.2, 13.1. Independently verifiable: yes — Task 27.2 tests pass.
  - [x] 27.2 Write Scenario and comparison integration tests
    - `tests/integration/scenarios-comparison.test.tsx`: create, rename, delete (17.x), validation errors keep the dialog open (17.9), compare three Scenarios (18.2), identical strings with the Simulator (18.5), recalculation after Appliance edits within the render (19.5), deselect/delete handling (18.7, 18.8), empty states (17.8, 18.6, 18.9), 50-Scenario limit message (17.13).
    - _Requirements: 17.x, 18.x, 19.x_
    - Depends on: Tasks 27.1, 21.4. Independently verifiable: yes — tests pass.

- [x] 28. [IMPLEMENTATION] Settings data management (export, import, reset)
  - [x] 28.1 Implement export download, import pipeline UI and reset to demo data
    - `src/services/import-file.ts` (size check before reading 23.3 using 5,242,880 bytes — working default, Assumption A-17; `file.text()` failure 23.12; blank/invalid JSON 23.2; forbidden-key scan; `validateExportDocument`; returns prepared import or rejection with first 20 errors — design default DP-19, Deferred A-35), `src/services/export-download.ts` (Blob + object URL, revoke via function-argument timer, errors → banner, no state change, 22.6, 22.7), `src/components/settings/data-management.tsx` (Export, Import with file input reset on rejection, Reset), `import-confirm-dialog.tsx` (counts, "Export current data first" keeps the dialog open, confirm, cancel/Escape), `reset-confirm-dialog.tsx` (export first, confirm, cancel), success/failure messages with live announcements (24.3, 24.7, 26.7), focus to the Settings heading after reset (design default DP-18, Deferred A-34/A-36). Import replaces data in one `dataReplaced` action and clears the Working_Scenario and comparison selection. Reset follows 26.4 (`isDemoData` and `isExampleTariff` true). Read the locked state with `useSessionLocked()` (Task 17.5). In a locked session: Export stays enabled (21.11(i)); import and reset replace data in memory only and are never persisted; the import and reset success messages (24.3, 26.7) get the extra text "This change is not saved and will be lost when the session ends unless you export your data." (polite announcement, 21.11(ii)); `import-confirm-dialog` and `reset-confirm-dialog` add the statement that the result will not be saved in this session (21.11(iii)). Outside a locked session none of this extra text appears (D-26).
    - _Requirements: 22.1–22.7, 23.1–23.17, 24.1–24.7, 25.5, 26.1–26.10, 20.6, 21.11, 32.4, D-5, D-26_
    - _Design: §7.7–§7.9_
    - Depends on: Tasks 14.1, 25.1, 21.1, 21.2, 18.5, 17.5. Independently verifiable: yes — Task 28.2 tests pass.
  - [x] 28.2 Write export/import integration tests
    - `tests/integration/export-import.test.tsx` (export → import the same file → equivalent data, confirmation, cancel, export-first; 37.4; reset dialog with export-first, confirm and cancel, 26.1, 26.2, 26.5, 26.6; reset message announced through a live region, 26.7; import success counts, 24.3; persistent 20.5 warning together with the success message when the write fails, 24.7; export failure banner leaves state unchanged, 22.7) and `tests/integration/import-rejections.test.tsx` (every rejection of 37.6: invalid JSON, >5 MB, missing field, invalid type/value, missing/unsupported version, duplicate ids, unknown override id, `__proto__`/`constructor`/`prototype` top-level and nested; each shows a message and leaves state and stored snapshot deep-equal).
    - `tests/unit/services/import-file.test.ts` (node project): every rejection of 37.6 at the service level, 23.3 size checked before reading, 23.12 read failure, 23.14 empty arrays valid, error path format.
    - Locked-session cases (also covered end to end by Task 22.6; cite 21.11, 24.1, 26.1, D-26): with `AppState.persistence === 'sessionLocked'`, Export stays enabled; after a confirmed import and after a confirmed reset the 24.3 / 26.7 message appears with the text "This change is not saved and will be lost when the session ends unless you export your data."; both Confirmation_Dialogs state that the result will not be saved in this session; a spy storage sees no `setItem`/`removeItem` on either key. In a normal session none of this extra text appears.
    - _Requirements: 22.x, 23.x, 24.x, 25.x, 26.1, 26.2, 26.5–26.7, 37.4, 37.6, 21.11, D-26_
    - Depends on: Task 28.1, 21.4, 17.5. Independently verifiable: yes — tests pass.

- [x] 29. [IMPLEMENTATION] Empty, error and limit states; estimate labelling
  - [x] 29.1 Sweep empty/limit/out-of-range states and estimate labels across pages
    - Verify and complete: empty states (5.3, 13.8, 14.5, 15.11, 17.8, 18.9), Out_Of_Range display of "Too large to estimate accurately" plus a limit message naming the exceeded Calculation_Limit in the same card/table/panel (39.3; design default DP-27, Deferred A-59), estimate labels on every energy/cost/percentage value and chart title (12.1, 12.5), disclaimer on Dashboard/Simulator/Comparison_View including empty states (12.2), forbidden words "bill/invoice/amount due" (12.8), imported text rendered as literal text (23.11).
    - _Requirements: 5.3, 12.1, 12.2, 12.5, 12.8, 13.8, 14.5, 15.11, 17.8, 18.9, 23.11, 39.3_
    - _Design: §8.4, §12_
    - Depends on: Tasks 23.2, 24.1, 25.1, 26.1, 27.1, 28.1. Independently verifiable: yes — Task 29.2 tests pass.
  - [x] 29.2 Write labelling, text rendering and runtime error integration tests
    - `tests/integration/estimate-labels.test.tsx` (12.1, 12.2, 12.5, 12.8 text scans per page; D-23 label cases for Simulator and Comparison_View, identical in both; page-level checks of out-of-range display (39.3) using stored data above the cost limit), `tests/integration/text-rendering.test.tsx` (23.11 `<script>`/`<b>` names render literally).
    - _Requirements: 12.x, 23.11, 39.3_
    - Depends on: Tasks 29.1, 22.3. Independently verifiable: yes — tests pass.

- [x] 30. [IMPLEMENTATION] Responsive layout and WCAG 2.2 AA implementation
  - [x] 30.1 Complete responsive layout and accessibility details
    - Verify and complete: no horizontal document scroll at 320–1920 px, single-column Dashboard below 768 px, `ScrollRegion` tables with keyboard-reachable scrolling, targets ≥ 24×24 px, modals scroll inside the viewport, focus never hidden by the compact nav or banners (`scroll-padding-bottom`), `inert` background, one `h1` and one `main` per page, labels with units, `aria-describedby`/`aria-invalid` on all inputs, icon-button labels naming the item ("Delete AC"), decorative icons hidden, resize/rotation keeps page, modal, drafts and Working_Scenario (CSS only).
    - Working defaults for tablet layout, dark theme only: design defaults, Deferred A-42.
    - _Requirements: 33.1–33.7, 33.10–33.12, 34.1–34.8_
    - _Design: §11, §8.6_
    - Depends on: Tasks 29.1, 22.1. Independently verifiable: yes — Tasks 30.2, 33.2 and 34.1 pass.
  - [x] 30.2 Write palette contrast test
    - `tests/unit/static/palette-contrast.test.ts`: recompute the contrast table of design §8.6 from the CSS tokens (text ≥ 4.5:1, UI components and focus ≥ 3:1) so palette edits cannot silently break contrast.
    - _Requirements: 33.2, 33.4_
    - Depends on: Tasks 2.1, 30.1. Independently verifiable: yes — test passes.

- [x] 31. [QUALITY] Privacy and security static checks
  - [x] 31.1 Write static source checks
    - `tests/unit/static/domain-boundaries.test.ts` (30.1, 30.2 plain text scan, including `globalThis`/`self` access; also checks that components and pages do not import `src/repositories`/`src/services`), `tests/unit/static/unsafe-apis.test.ts` (32.5: zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, string timers; plus zero `@ts-ignore`/`@ts-nocheck`, 36.4), `tests/unit/static/file-names.test.ts` (36.10 kebab-case under `src/` and `tests/`).
    - _Requirements: 30.1, 30.2, 30.6, 32.5, 36.4, 36.10_
    - _Design: §12, §13.9_
    - Depends on: Task 22.3. Independently verifiable: yes — tests pass and fail when a violating line is temporarily added.

- [x] 32. [GATE D] Application checkpoint (mandatory)
  - Mandatory gate; Phase C does not start until it passes.
  - Confirm every sub-task of Tasks 21–31, implementation and test, is checked.
  - Run `npm run build`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run test:run` (unit + integration + coverage). All must pass with `src/domain/**` at 100%.
  - Inventory check: `npx vitest list --project dom` collects every integration file named in Tasks 21.4, 22.3, 22.5, 22.6, 23.3, 24.2, 25.2, 26.2, 27.2, 28.2 and 29.2; `npx vitest list --project node` additionally collects `tests/unit/services/import-file.test.ts` and the static files of Tasks 30.2 and 31.1; each file is non-empty and passes.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 36.1, 36.4, 36.5, 36.9, 37.1, 37.4, 37.6, 37.9, 37.13_

### Phase C — Quality and release readiness

- [x] 33. [QUALITY] End-to-end suites (Playwright, Chromium)
  - [x] 33.1 Write PRD-workflow, routing and export/import E2E suites
    - `tests/e2e/prd-workflow.spec.ts` (37.5: fresh context → Demo_Data, add Appliances, set Tariff, Dashboard, Simulator AC 8 → 4 h, verify strings, save and compare a Scenario, reload, verify persistence; D-25 currency strings), `tests/e2e/routing.spec.ts` (27.3–27.9, 36.3: direct load and reload of every hash, redirect keeps `history.length`; five navigation items in order with exactly one `aria-current="page"` on primary pages and none on the not-found page, 27.1, 27.2), `tests/e2e/export-import.spec.ts` (25.5: download, re-import through the file chooser, confirm, reload, same Dashboard strings).
    - _Requirements: 37.5, 27.x, 36.3, 25.5, 29.11_
    - _Design: §13.6_
    - Depends on: Task 32. Independently verifiable: yes — `npm run test:e2e` passes for these files.
  - [x] 33.2 Write privacy and responsive E2E suites
    - `tests/e2e/privacy.spec.ts` (32.8: intercept every request; fail on non-origin, non-GET, non-static path or sentinel data in URL/body; `context.cookies()` empty; flows: five pages, add/edit/duplicate/delete, settings change, simulation, save and compare, export, import, reset, reload), `tests/e2e/responsive.spec.ts` (34.1 widths 320, 375, 767, 768, 1024, 1280, 1920 with `scrollWidth ≤ innerWidth`; 34.2, 34.4, 34.6–34.8).
    - _Requirements: 32.1, 32.6–32.8, 34.1–34.8_
    - _Design: §13.6_
    - Depends on: Task 32. Independently verifiable: yes — specs pass.
  - [x] 33.3 Write cross-tab and Formatter-in-browser E2E suites (Task 0 complete; implements D-19, D-25)
    - `tests/e2e/cross-tab.spec.ts` (40.10: two pages of one browser context cover 40.2–40.7 in normal sessions; there is no required Recovery_Screen e2e: it is covered at integration level by `recovery-screen.test.tsx` of Task 22.6, and an optional e2e case is added only if an init script that makes the backup key's `setItem` throw is stable in Chromium — this optional case is exploratory and not part of the Gate E inventory), `tests/e2e/formatter-browser.spec.ts` (evaluates the Formatter examples inside the browser engine, including the D-25 currency strings "Rp207.900", "-Rp90.000", "Rp0" and an assertion that no currency output contains whitespace).
    - _Requirements: 40.2–40.7, 40.10, 11.2–11.9, 29.5, D-19, D-25_
    - _Design: §13.6, §15.1 R-1_
    - Depends on: Task 32. Independently verifiable: yes — specs pass in Chromium.

- [x] 34. [QUALITY] Automated accessibility checks
  - [x] 34.1 Write the axe E2E suite
    - `tests/e2e/accessibility.spec.ts` with `@axe-core/playwright` tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`; zero serious/critical violations on all five pages and the not-found page, with Demo_Data and with no Appliances, at 320 px and 1920 px; also the Appliances page with the Appliance_Form open and with a delete dialog open, and the Recovery_Screen state (seed an unreadable stored value; if the failed-backup state cannot be forced stably in Chromium, run the axe check on the Recovery_Screen in the integration/dev harness and record that choice) (33.9). This does not replace the manual audit (Task 38).
    - _Requirements: 33.1, 33.9, 33.14, D-20_
    - _Design: §11.1, §13.6_
    - Depends on: Task 32. Independently verifiable: yes — `npm run test:e2e` accessibility spec passes.

- [x] 35. [QUALITY] Performance, bundle size and production build verification
  - [x] 35.1 Write performance E2E tests
    - `tests/e2e/performance.spec.ts`: 31.2 (median of 5 Override changes ≤ 300 ms with the maximum dataset, measured from the `input` event), 31.3 (Dashboard values within 2 s of navigation start with a seeded maximum dataset). Thresholds are working defaults (Assumption A-40).
    - _Requirements: 31.2, 31.3, 15.4, 19.5_
    - _Design: §13.6_
    - Depends on: Task 32. Independently verifiable: yes — specs pass against the production build.
  - [x] 35.2 Add bundle-size and dist-files scripts
    - `scripts/check-bundle-size.mjs` (gzip size of initial JavaScript ≤ 350 KB, 1 KB = 1000 bytes as the stricter reading — working default, Assumption A-18/A-40; fail otherwise) and `scripts/check-dist-files.mjs` (only HTML, JS, CSS, fonts, images, JSON in `dist/`, no server or function file, 36.1); add npm scripts. If the budget is exceeded, lazy-load `DashboardCharts` with `React.lazy` (design DP-25) and re-measure.
    - _Requirements: 31.4, 36.1_
    - _Design: §8.5 (DP-25), §13.1_
    - Depends on: Task 32. Independently verifiable: yes — both scripts exit 0 after `npm run build`.
  - [x] 35.3 Verify the production build as plain static files
    - Add `scripts/check-static-serve.mjs` (with an npm script): `npm ci` then `npm run build` with no `.env` (36.8), serve `dist/` with a static file server and no rewrite rules, load every hash route directly and after reload (36.3), assert zero requests to other origins (36.2, 32.1), assert that every static class name used in a `className` under `src/` matches a selector in the built CSS (36.6), and confirm that type errors or build errors make `npm run build` exit non-zero (36.7).
    - _Requirements: 36.1–36.3, 36.6, 36.7, 36.8, 32.1_
    - _Design: §13.1_
    - Depends on: Task 35.2. Independently verifiable: yes — script passes.
  - [x] 35.4 Add the required-test inventory check script
    - `scripts/check-test-inventory.mjs` (with an npm script `test:inventory`): holds the required test-file inventory of the Task 37 table; fails if any listed file is missing or contains no `test(`/`it(` call; compares the inventory with the files the runners actually collect (`npx vitest list --json` for the `node` and `dom` projects, `npx playwright test --list` for Chromium) and fails on any listed file that is not collected; checks that each tag `// Feature: plugwise, Property N:` for N = 1–48 appears exactly once across `tests/unit/**`, that each tagged test uses `numRuns` of at least 100 (design §13.3), and that the property is in the file named in the property traceability table.
    - _Requirements: 37.2, 37.9, 29.12, 37.13_
    - _Design: §13.3, §13.7_
    - Depends on: Task 35.3 (both edit `package.json`). Independently verifiable: yes — the script exits 0 on the complete suite and non-zero when a listed file is renamed or a property tag is removed.

- [x] 36. [QUALITY] Documentation accuracy
  - [x] 36.1 Update the README for commands, Node minimum, estimate wording and backup limitations
    - README: install, dev, build, `test:run`, `test:e2e` commands (each names an existing script, 38.3); Playwright browser install step (38.5); Node/npm minimum equal to the `engines` field (38.6); estimate/not-a-bill/savings wording (38.4); the automatic single-slot backup limitations — separate key, no UI to download or restore, readable via developer tools only, overwritten by a later unreadable value, export regularly (38.7, D-18). For completeness also document the Recovery_Screen: if saved data is unreadable and cannot be backed up, PlugWise leaves it in place, shows a recovery screen with one action "Load Demo Data" (in memory only), and saves nothing until the page is reloaded (21.6, 21.10, 21.11, D-22).
    - Do not touch the license section or badge here (Task 39.1 verifies them).
    - _Requirements: 38.3–38.7, 38.5, D-18_
    - _Design: §7.2, §16.5_
    - Depends on: Tasks 35.2, 1.2. Independently verifiable: yes — every documented `npm run` command exists in `package.json`.
  - [x] 36.2 Add deployment documentation (no host analytics)
    - New `docs/DEPLOYMENT.md`: static hosting steps, no rewrite rules needed (hash routing, D-8), and the statement that host-provided analytics and script injection (for example Cloudflare Web Analytics) must remain disabled (32.10, D-12).
    - _Requirements: 32.10, 36.3, D-12_
    - Depends on: Task 32. Independently verifiable: yes — the file exists and contains the statement.

- [x] 37. [GATE E] MVP completion gate (mandatory, auditable)
  - Mandatory gate. The MVP is complete only when every row of the checklist below passes and its evidence is recorded (command output or report path). This gate requires no release-only activity (Tasks 38–43 are excluded).
  - Task state: every sub-task of Tasks 1–36 is checked, including every test sub-task (no `*` sub-task exists) and the new sub-tasks 18.6 and 35.4. Gates A–D (Tasks 7, 15, 20, 32) are checked.
  - Commands, each exiting 0: `npm run build`; `npm run typecheck`; `npm run lint` (0 errors and 0 warnings, test and config files included, 36.5, FR-11); `npm run format:check` (36.9); `npm run test:run` (unit and integration with coverage; `src/domain/**` at 100% lines, branches, functions and statements, 37.1, FR-7); `npm run test:e2e` (Chromium against the `vite preview` production build, FR-3, 35.3); `npm run test:inventory` (Task 35.4); the bundle-size, dist-files and static-serve scripts (Tasks 35.2, 35.3).
  - A passing command is not sufficient on its own: the inventory script must confirm that every file in the table exists, is non-empty, and is collected and executed by its runner, and that Properties 1–48 each have exactly one tagged test with `numRuns` ≥ 100.
  - Ensure all tests pass, ask the user if questions arise.

  | Required category | Tasks | Test artifacts / checks | Pass criterion (source) |
  |-------------------|-------|-------------------------|-------------------------|
  | Production build | 3.4, 35.3 | `npm run build`; `scripts/check-static-serve.mjs` | Exit 0; no `.env` needed; every hash route loads from plain static files; type or build error → non-zero (36.1–36.3, 36.6–36.8) |
  | Production artifacts and bundle size | 35.2 | `scripts/check-dist-files.mjs`, `scripts/check-bundle-size.mjs` | Only HTML/JS/CSS/font/image/JSON files in `dist/` (36.1); initial JS ≤ 350 KB gzip, 1 KB = 1000 bytes (31.4, A-18, A-40) |
  | Type check | 3.4 | `npm run typecheck` | Zero errors, app and test projects, no `@ts-ignore`/`@ts-nocheck` (36.4) |
  | ESLint incl. tests and config | 3.2 | `npm run lint` | Zero errors and warnings; `tests/**` and `*.config.*` linted (36.5, FR-11) |
  | Prettier | — | `npm run format:check` | Zero differing files (36.9) |
  | Static source checks | 3.1, 30.2, 31.1 | `tests/unit/static/node-environment.test.ts`, `domain-boundaries.test.ts`, `unsafe-apis.test.ts`, `file-names.test.ts`, `palette-contrast.test.ts` | Pass (30.1–30.3, 30.6, 32.5, 33.2, 36.4, 36.10) |
  | Domain unit tests | 8.3, 8.4, 9.3, 10.2, 11.3, 11.4, 12.3, 12.4, 13.2, 13.3, 14.2 | `tests/unit/support/support-helpers.test.ts`; `tests/unit/domain/override-type.test.ts`, `factories.test.ts`, `decimal-input.test.ts`, `validation-boundaries.test.ts`, `reference-cases.test.ts`, `limits.test.ts`, `energy.test.ts`, `cost.test.ts`, `guards.test.ts`, `summary.test.ts`, `chart-data.test.ts`, `formatter.test.ts`, `change-labels.test.ts`, `overrides.test.ts`, `comparison.test.ts`, `performance.test.ts`; `tests/unit/services/export-file.test.ts` | Pass; Req 29 reference cases 29.1–29.10, 29.13, 29.14 present (29.12); 37.3, 37.7, 37.8, 37.11, 37.12 cases present |
  | Domain coverage | 3.3 | `npm run test:run` coverage report | 100% lines, branches, functions, statements for `src/domain/**` (37.1, 37.9, FR-7) |
  | Property-based tests 1–48 | 8.4, 9.4, 10.3, 11.3, 11.4, 12.3, 12.4, 13.2, 13.3, 14.2, 16.2, 17.2, 17.4, 18.2, 18.6, 19.2 | Files listed in the property traceability table | Each of Properties 1–48 tagged exactly once, `numRuns` ≥ 100, collected by the `node` project (37.2, design §13.3) |
  | State and reducer | 16.2, 19.2 | `tests/unit/app/app-reducer.test.ts`, `simulator-model.test.ts`, `simulator-view.test.ts`, `parse-hash.test.ts` | Pass |
  | Persistence and recovery | 17.2, 17.4, 17.6, 18.2, 22.5, 22.6 | `tests/unit/repositories/snapshot-repository.test.ts`, `migrations.test.ts`; `tests/unit/services/bootstrap.test.ts`, `locked-session.test.ts`, `persistence-controller.test.ts`; `tests/integration/persistence-reload.test.tsx`, `recovery-screen.test.tsx` | Pass; 37.13(a)–(d) covered; locked-session absence (no controller construction, no listeners, no writes) asserted at service and application boundary |
  | Cross-tab conflict | 18.4, 18.6, 22.5, 33.3 | `tests/unit/services/persistence-controller.test.ts`, `persistence-modes.test.ts`; `tests/integration/cross-tab.test.tsx`; `tests/e2e/cross-tab.spec.ts` | Pass; 40.2–40.10 and 37.13(e) covered; canExport=false UI case present |
  | UI / component integration | 21.4, 22.3, 22.5, 22.6, 23.3, 24.2, 25.2, 26.2, 27.2, 28.2, 29.2 | `tests/integration/dialogs-a11y.test.tsx`, `shared-components.test.tsx`, `error-boundary.test.tsx`, `app.test.tsx`, `persistence-reload.test.tsx`, `cross-tab.test.tsx`, `recovery-screen.test.tsx`, `dashboard-reference.test.tsx`, `appliance-crud.test.tsx`, `tariff-change.test.tsx`, `simulator.test.tsx`, `scenarios-comparison.test.tsx`, `export-import.test.tsx`, `import-rejections.test.tsx`, `estimate-labels.test.tsx`, `text-rendering.test.tsx`; `tests/unit/services/import-file.test.ts` | Pass in the `dom` project (node for `import-file.test.ts`); 37.4 workflows and 37.6 rejections present |
  | Playwright E2E (preview build) | 4.1, 33.1, 33.2, 33.3, 35.1 | `tests/e2e/prd-workflow.spec.ts`, `routing.spec.ts`, `export-import.spec.ts`, `privacy.spec.ts`, `responsive.spec.ts`, `cross-tab.spec.ts`, `formatter-browser.spec.ts`, `performance.spec.ts` | Pass in Chromium against `vite preview` (35.2, 35.3, 37.5, 31.2, 31.3, 32.8, 34.1, 40.10) |
  | Automated axe | 34.1 | `tests/e2e/accessibility.spec.ts` | Zero serious/critical violations with the WCAG 2.2 tag set on every page and state of 33.9 |
  | Required test-file inventory | 35.4 | `scripts/check-test-inventory.mjs` (`npm run test:inventory`) | Every file of this table exists, is non-empty, and appears in the runner's collected list; property tags and run counts verified |
  | MVP documentation | 36.1, 36.2 | `README.md`, `docs/DEPLOYMENT.md` | Every documented `npm run` command exists (38.3); 38.4–38.7 statements present; host analytics statement present (32.10) |

  - _Requirements: 29.12, 31.4, 35.3, 36.1–36.9, 37.1–37.13, 38.3–38.7, 32.10_

#### Release-only tasks (not blockers to core implementation or Gate E)

- [ ] 38. [RELEASE-ONLY] Manual accessibility audit and release gate
  - [x] 38.1 [RELEASE-ONLY] Create the audit record template
    - `docs/accessibility-audit/TEMPLATE.md` with the date, tester, browser and assistive-technology versions, and a pass/fail row for every check of design §11.8 (keyboard-only, VoiceOver with Safari on macOS, 320 px reflow, 200% text zoom, WCAG 2.2 SC 2.4.11, 2.5.7, 2.5.8, 3.2.6, 3.3.7, 3.3.8) on every page and dialog, and on the Recovery_Screen in its two states (before and after "Load Demo Data"), plus open issues.
    - _Requirements: 33.13, 33.14, D-20_
    - _Design: §11.8_
    - Depends on: Task 32. Independently verifiable: yes — the template lists every check and page of §11.8.
  - [-] 38.2 [RELEASE-ONLY] Perform the manual audit and apply the release gate
    - Human task: fill one dated record per release candidate. An unresolved Level A/AA failure blocks the release until it is fixed or recorded as a known issue with a planned fix. A green axe run (Task 34.1) never replaces this record.
    - _Requirements: 33.13, 33.14_
    - _Design: §11.8_
    - Depends on: Tasks 38.1, 34.1. Independently verifiable: yes — a complete audit record exists in `docs/accessibility-audit/`.

- [x] 39. [RELEASE-ONLY] P-LICENSE: MIT license file and `license` field
  - [x] 39.1 [RELEASE-ONLY] Create the root LICENSE and set `license` to "MIT"
    - The owner must supply the copyright holder and the year. They are not specified anywhere in the repository or in the spec; do not invent or guess them. Stop and ask the owner if they are not provided.
    - Create the root `LICENSE` with the full MIT License text, set `"license": "MIT"` in `package.json`, verify that the README badge and License section name the MIT License, run the 38.2 check.
    - Required before public submission only; it does not block implementation.
    - _Requirements: 38.2, D-24, FR-5, A-45_
    - _Design: §16.5 (P-LICENSE)_
    - Depends on: Task 36.1. Independently verifiable: yes — `LICENSE` exists with full MIT text, `package.json` has `"license": "MIT"`.

- [ ] 40. [RELEASE-ONLY] Browser matrix manual runs
  - [ ] 40.1 [RELEASE-ONLY] Run and record the PRD workflow in each supported browser
    - For the latest two stable versions of desktop Chrome, Edge, Firefox, Safari, iOS Safari and Chrome for Android counted on the release date (working default, Assumption A-43), run the 37.5 workflow, record pass/fail and console errors in `docs/browser-matrix.md`. Playwright covers Chromium only (FR-3); install other engines and use `PW_ALL_BROWSERS=1` where available.
    - _Requirements: 35.1, 35.4, 35.5, A-43_
    - _Design: §15.4_
    - Depends on: Task 32. Independently verifiable: yes — the matrix lists every browser version with a result.

- [x] 41. [RELEASE-ONLY] Documentation version accuracy sweep
  - [x] 41.1 [RELEASE-ONLY] Align documented dependency versions with `package.json`
    - Update `docs/ARCHITECTURE.md` (and any README/docs mention) so each named dependency version matches the major.minor in `package.json` (for example Recharts 3.x, lucide-react 1.x, Tailwind 4.3.x, Playwright 1.65); the version source (`package.json` vs lockfile) is an A-45 remainder — use `package.json` specifiers until the owner decides.
    - _Requirements: 38.1, FR-4, A-45_
    - Depends on: Task 36.1. Independently verifiable: yes — a script or manual diff finds no mismatched version.

- [x] 42. [RELEASE-ONLY] Submission prerequisites and demo preparation
  - [x] 42.1 [RELEASE-ONLY] Prepare submission materials checklist
    - Create `docs/SUBMISSION.md` listing PRD §19 items: public GitHub repository, open-source license (Task 39.1), complete `.kiro` directory (steering, `specs/plugwise/`, hooks where used), working application URL, English project description, public demo video under three minutes, explanation of how Kiro was used (only features actually used), testing instructions, disclosure of pre-existing work. Add the PRD §18 demo script (Demo_Data → AC 8 → 4 h → show difference) using real calculations.
    - Every detail the PRD does not specify (hosting provider and URL, video link, repository URL, category confirmation, official rule checks) is marked "owner-supplied"; none is invented.
    - _Requirements: 38.4, PRD §18, PRD §19, A-45_
    - Depends on: Task 36.1. Independently verifiable: yes — the checklist exists and every unspecified item is marked owner-supplied.

- [ ] 43. [GATE F] Release-only gate (mandatory before public submission only)
  - Mandatory before public submission; it is not part of MVP completion and Gate E does not depend on it. Requires Gate E (Task 37) to be checked.
  - Confirm: manual WCAG 2.2 AA audit record complete with no unresolved Level A/AA failure, or each recorded as a known issue with a planned fix (Tasks 38.1, 38.2; 33.13, 33.14); browser compatibility matrix complete (Task 40.1; 35.1, 35.4, 35.5); root `LICENSE` with the MIT text and `"license": "MIT"` in `package.json`, created only after the owner supplied the copyright holder and year (Task 39.1; 38.2, D-24, FR-5); documentation versions match `package.json` (Task 41.1; 38.1, FR-4); submission and demo materials ready with every unspecified item marked owner-supplied (Task 42.1; PRD §19, A-45 remainder).
  - Ensure all checks pass, ask the user if questions arise.
  - _Requirements: 33.13, 33.14, 35.1, 35.4, 35.5, 38.1, 38.2, D-24, A-45_

## Notes

- Every test sub-task is mandatory; no sub-task is marked optional with `*`. The single exploratory item is the conditional, inline Recovery_Screen e2e case of Task 33.3, which is not in the Gate E inventory.
- Each task cites the requirement IDs it implements or verifies and the design sections it follows.
- Gates A–F (Tasks 7, 15, 20, 32, 37, 43) are mandatory verification points, not coding tasks. Gates A–E form the MVP acceptance path; Gate F is release-only.
- Task 0 (specification amendment for D-22 and D-25; historical request labels F-1 and F-2) is complete; no task is gated by it.
- Tasks tagged [RELEASE-ONLY] (Tasks 38–42) and Gate F (Task 43) do not block core implementation or Gate E.
- Property tests validate universal properties from design.md (Properties 1–48, one test each); unit tests validate examples and edge cases.

## Task Dependency Graph

This graph lists implementation and test leaf sub-tasks only. Top-level tasks and the completed gates (Tasks 7, 15, 20, 32) are not leaf sub-tasks and are excluded; the open gates (Tasks 37 and 43) appear as waves of their own; the mandatory gate sequence that interleaves with these waves follows the JSON block.

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1", "0.2", "1.1", "1.2", "2.1", "6.2"] },
    { "id": 1, "tasks": ["3.1", "3.2", "4.1", "6.1"] },
    { "id": 2, "tasks": ["3.3", "5.1"] },
    { "id": 3, "tasks": ["3.4"] },
    { "id": 4, "tasks": ["8.1"] },
    { "id": 5, "tasks": ["8.2", "8.3", "9.1"] },
    { "id": 6, "tasks": ["8.4", "9.2"] },
    { "id": 7, "tasks": ["9.3", "9.4", "10.1"] },
    { "id": 8, "tasks": ["10.2", "10.3", "11.1"] },
    { "id": 9, "tasks": ["11.2", "11.5", "12.1"] },
    { "id": 10, "tasks": ["11.3", "11.4", "12.2", "13.1", "14.1"] },
    { "id": 11, "tasks": ["12.4", "12.5", "13.2", "14.2"] },
    { "id": 12, "tasks": ["12.3", "13.3"] },
    { "id": 13, "tasks": ["16.1", "17.1", "19.1"] },
    { "id": 14, "tasks": ["16.2", "16.3", "17.2", "17.3", "18.1", "19.2"] },
    { "id": 15, "tasks": ["17.4", "17.5", "18.2", "18.3"] },
    { "id": 16, "tasks": ["17.6", "18.4", "18.5", "18.6"] },
    { "id": 17, "tasks": ["21.1", "21.2", "21.3"] },
    { "id": 18, "tasks": ["21.4", "22.2", "23.1", "24.1", "25.1", "26.1", "27.1"] },
    { "id": 19, "tasks": ["22.1", "22.4", "23.2", "25.2", "26.2", "27.2", "28.1"] },
    { "id": 20, "tasks": ["23.3", "24.2", "28.2", "29.1"] },
    { "id": 21, "tasks": ["22.3", "30.1"] },
    { "id": 22, "tasks": ["22.5", "22.6", "29.2", "30.2", "31.1"] },
    { "id": 23, "tasks": ["33.1", "33.2", "33.3", "34.1", "35.1", "35.2", "36.2"] },
    { "id": 24, "tasks": ["35.3", "36.1"] },
    { "id": 25, "tasks": ["35.4"] },
    { "id": 26, "tasks": ["37"] },
    { "id": 27, "tasks": ["38.1", "39.1", "40.1", "41.1", "42.1"] },
    { "id": 28, "tasks": ["38.2"] },
    { "id": 29, "tasks": ["43"] }
  ]
}
```

### Gate sequence (mandatory)

| Gate | Task | Runs after waves | Blocks waves | Scope |
|------|------|------------------|--------------|-------|
| A — Foundation checkpoint | 7 | 0–3 | 4 onward | Foundation tooling, FR-1–FR-3, FR-6–FR-11, FR-14 |
| B — Domain checkpoint | 15 | 4–12 | 13 onward | Domain implementation, domain unit and property tests, 100% domain coverage |
| C — State checkpoint | 20 | 13–16 | 17 onward | State, storage, recovery, persistence controller, Property 47, router |
| D — Application checkpoint | 32 | 17–22 | 23 onward | UI, pages, wiring, integration and static tests |
| E — MVP completion gate | 37 | 23–25 | — (MVP complete) | Auditable checklist of Task 37; no release-only task |
| F — Release-only gate | 43 | 27–28 (after Gate E) | Public submission only | Manual audit, browser matrix, LICENSE, doc versions, submission materials |

Gate E does not depend on waves 27–28 or on Gate F.

## Requirements traceability

Task numbers refer to this document. "T0" = Task 0 amendments. Every requirement has at least one implementation task and at least one verification task. Release-only verification is marked (R).

| Requirement | Implemented by | Verified by |
|-------------|----------------|-------------|
| 1 Create Appliance | 8.2, 10.1, 16.1, 16.3, 24.1 | 8.4, 10.3, 16.2, 24.2 |
| 2 Edit Appliance | 10.1, 16.1, 24.1 | 10.3, 16.2, 24.2 |
| 3 Delete Appliance | 11.2, 16.1, 24.1 | 11.4, 16.2, 23.3, 24.2 |
| 4 Duplicate Appliance | 8.2, 16.1, 24.1 | 8.4, 11.3, 16.2, 24.2 |
| 5 Appliance list and estimates | 11.1, 24.1 | 11.3, 24.2, 29.2 |
| 6 Appliance validation | 9.2, 10.1, 24.1 | 9.3, 9.4, 10.2, 10.3, 11.3, 24.2 |
| 7 Electricity settings | 12.1, 16.1, 16.3, 25.1 | 11.3, 12.3, 16.2, 23.3, 25.2 |
| 8 Settings validation | 10.1, 11.2, 25.1 | 10.2, 10.3, 11.4, 25.2 |
| 9 Energy calculation | 11.1, 11.5 | 11.3 |
| 10 Cost calculation | 11.1, 11.5 | 11.3 |
| 11 Precision and formatting | 12.1, 12.5 | 12.3, 21.4, 33.3 |
| 12 Estimate labels and disclaimers | 12.2, 21.2, 23.2, 24.1, 26.1, 29.1 | 12.4, 21.4, 24.2, 26.2, 29.2 |
| 13 Dashboard summary | 11.2, 23.2 | 11.4, 23.3 |
| 14 Dashboard charts | 11.2, 23.1, 29.1 | 11.4, 23.3, 29.2 |
| 15 What-if Simulator | 16.1, 26.1 | 16.2, 26.2, 35.1 |
| 16 Simulation results | 13.1, 26.1 | 13.2, 16.2, 26.2 |
| 17 Scenario management | 8.2, 16.1, 27.1 | 16.2, 27.2 |
| 18 Scenario comparison | 13.1, 27.1 | 12.4, 13.2, 27.2, 29.2 |
| 19 Scenario integrity | 13.1, 16.1, 27.1 | 13.2, 16.2, 27.2, 35.1 |
| 20 Local persistence | 14.1, 17.1, 18.1, 18.5, 22.1, 25.1 | 17.2, 18.2, 18.6, 22.5, 25.2 |
| 21 Loading and corruption | 17.1, 17.3, 17.5, 22.1, 22.4, T0 | 17.2, 17.4, 17.6, 18.6, 22.5, 22.6 |
| 22 JSON export | 14.1, 28.1 | 14.2, 28.2 |
| 23 JSON import validation | 9.1, 14.1, 28.1 | 14.2, 28.2, 29.2 |
| 24 Applying an import | 16.1, 28.1 | 14.2, 22.6, 28.2 |
| 25 Export/import round trip | 14.1, 28.1 | 14.2, 28.2, 33.1 |
| 26 Reset to Demo Data | 8.1, 16.1, 17.3, 17.5, 23.2, 24.1, 28.1, T0 | 10.2, 16.2, 22.6, 23.3, 24.2, 28.2 |
| 27 Navigation | 19.1, 22.1, 22.3 | 19.2, 22.3 (`app.test.tsx`), 26.2, 33.1 |
| 28 Runtime error handling | 17.3, 21.3, 22.3 | 17.4, 21.4 |
| 29 Reference cases | 11.1, 12.1, 12.5, 13.1, 23.2 | 11.3, 12.3, 13.2, 23.3, 33.1 |
| 30 Domain independence | 3.1, 3.2, 8.1–14.1 (domain modules) | 3.1, 13.3, 31.1 |
| 31 Performance | 13.1, 26.1, 35.2 | 13.3, 35.1, 35.2 |
| 32 Privacy and security | 3.2, 14.1, 28.1, 36.2 | 14.2, 31.1, 33.2, 35.3, 37 |
| 33 Accessibility | 21.1, 21.2, 22.1, 22.4, 30.1 | 21.4, 22.6, 30.2, 34.1; 38.1, 38.2 (R) |
| 34 Responsive layout | 22.1, 30.1 | 33.2 |
| 35 Browser support | 4.1, 35.2 | 33.1–33.3, 34.1, 35.1 (35.2, 35.3 via `npm run test:e2e`); 40.1 (R) for 35.1, 35.4, 35.5 |
| 36 Static hosting and build quality | 2.1, 3.2, 3.4, 5.1, 35.2 | 31.1, 35.2, 35.3, 37 |
| 37 Test coverage | 3.3, 8.3, 35.4 | every test sub-task; 15, 20, 32, 37 |
| 38 Documentation accuracy | 36.1, 39.1, 41.1, 42.1 | 37 (38.3–38.7); 39.1, 41.1, 43 (R) for 38.1, 38.2 |
| 39 Numeric safety and limits | 8.1, 10.1, 11.1, 11.5, 12.1, 29.1 | 10.2, 10.3, 11.3, 12.3, 29.2 |
| 40 Cross-tab integrity | 17.5, 18.3, 18.5, 22.2, T0 | 18.4, 18.6, 22.5, 22.6, 33.3 |

### Property traceability

Each property has exactly one property test (design §13.3), at least 100 runs.

| Property | Implemented by | Test task | Test file |
|----------|----------------|-----------|-----------|
| 1–9 | 11.1, 11.5 | 11.3 | `tests/unit/domain/energy.test.ts` (1–4), `tests/unit/domain/cost.test.ts` (5–8), `tests/unit/domain/guards.test.ts` (9) |
| 10 | 10.1, 12.1 | 10.3, 12.3 | `tests/unit/domain/validation-properties.test.ts` |
| 11, 12 | 10.1 | 10.3 | `tests/unit/domain/validation-properties.test.ts` |
| 13 | 8.2 | 8.4 | `tests/unit/domain/factories.test.ts` |
| 14, 15, 16, 17, 33 | 16.1 | 16.2 | `tests/unit/app/app-reducer.test.ts` |
| 18, 19, 20 | 11.2 | 11.4 | `tests/unit/domain/summary.test.ts` |
| 21 | 11.2 | 11.4 | `tests/unit/domain/chart-data.test.ts` |
| 22, 23 | 16.1 | 16.2 | `tests/unit/app/simulator-model.test.ts` |
| 24, 25, 26 | 13.1 | 13.2 | `tests/unit/domain/overrides.test.ts` |
| 27–31 | 13.1 | 13.2 | `tests/unit/domain/comparison.test.ts` |
| 32 | 12.2 | 12.4 | `tests/unit/domain/change-labels.test.ts` |
| 34 | 17.1 | 17.2 | `tests/unit/repositories/snapshot-repository.test.ts` |
| 35 | 18.1 | 18.2 | `tests/unit/services/persistence-controller.test.ts` |
| 36 | 17.3 | 17.4 | `tests/unit/services/bootstrap.test.ts` |
| 37–40 | 14.1 | 14.2 | `tests/unit/domain/data-set.test.ts` |
| 41, 42 | 12.1, 12.5 | 12.3 | `tests/unit/domain/formatter.test.ts` |
| 43 | 11.1, 12.1, 12.5 | 12.3 | `tests/unit/domain/exact-decimal.test.ts` |
| 44, 45 | 11.1, 11.2, 12.1, 13.1, 10.1 | 13.3 | `tests/unit/domain/determinism.test.ts` |
| 46 | 19.1 | 19.2 | `tests/unit/app/parse-hash.test.ts` |
| 47 | 17.5, 18.3 | 18.6 | `tests/unit/services/persistence-modes.test.ts` |
| 48 | 9.2 | 9.4 | `tests/unit/domain/decimal-input-property.test.ts` |

### Foundation risk traceability

| Foundation risk | Fixed by | Verified by |
|-----------------|----------|-------------|
| FR-1 Tailwind theme tokens | 2.1 | 7, 30.2, 35.3 |
| FR-2 Undefined `.card` | 2.1 | 7, 35.3 |
| FR-3 Playwright engines | 4.1 | 7, 37; 40.1 (R) |
| FR-4 Outdated versions in docs | 41.1 (R) | 43 (R) |
| FR-5 LICENSE / `license` field | 39.1 (R) | 43 (R) |
| FR-6 jsdom for domain / browser globals | 3.1, 3.2 | 3.1, 7, 31.1 |
| FR-7 Coverage provider | 1.2, 3.3 | 7, 15, 37 |
| FR-8 Property-testing library | 1.2 | 7, 15 |
| FR-9 Accessibility tooling | 1.2, 34.1 | 7, 37 |
| FR-10 `engines` | 1.2, 36.1 | 7, 37 |
| FR-11 Type check and lint scope | 1.1, 3.2, 3.4 | 7, 37 |
| FR-12 Dev audit findings | 6.1 | 7 (note recorded) |
| FR-13 Steering inconsistencies | 6.2, 21.3 | 7 (proposal exists, `.kiro/steering` unchanged) |
| FR-14 `@types/node` | 1.2, 3.4 | 7 |

### Decision traceability

| Decision | Implemented by | Verified by |
|----------|----------------|-------------|
| D-22 Startup backup failure: Recovery_Screen and Session_Lock (historical request label F-1; refined by Task 0) | 0.1, 17.3, 17.5, 18.3, 22.1, 22.2, 22.3, 22.4 | 17.4, 17.6, 18.6, 22.5, 22.6 |
| D-23 Labels from displayed rounding | 12.2, 21.2, 26.1 | 12.4, 21.4, 26.2, 29.2 |
| D-24 MIT license | 39.1 (R) | 43 (R) |
| D-25 Currency strings without whitespace ("Rp207.900"; historical request label F-2) | 0.2, 12.5 | 12.3, 23.3, 33.3 |
| A-51 Currency string question — Resolved (D-25) | 0.2, 12.5 | 12.3 |
| D-26 Judgment-call resolution (Session_Lock without controller or listeners; backup failure keeps the conflict unresolved; "Load Demo Data" is the confirmation; import/reset in memory with loss communicated) | 17.5, 18.3, 22.1, 22.2, 22.4, 28.1 | 17.6, 18.4, 18.6, 22.5, 22.6, 28.2 |
| A-33 a–d resolved by D-26; remainder Deferred | a–d: as D-26; remainder: 17.3, 18.1, 22.1 (DP-14, DP-15 defaults; 20.5 warning without dismiss control) | a–d: as D-26; remainder: 17.4, 18.2, 22.5 |

Coverage statement: every Requirement 1–40, every FR-1…FR-14, D-22…D-26 and Properties 1–48 map to at least one implementation task and at least one verification task. Criteria 33.13, 33.14, 35.1, 35.4, 35.5, 38.1 and 38.2 are verified only by [RELEASE-ONLY] tasks and Gate F because they are human actions or submission prerequisites. The Deferred items A-41, A-44 remainder and A-45 remainder have no behavior beyond the stated defaults.

## Dependency overview

- Phase 0: Task 0 (documentation, no code) is complete. It gates nothing.
- Phase A (critical path): Task 1 → Task 3 (3.1/3.2 → 3.3 → 3.4) and Tasks 2, 4, 5, 6 in parallel → Gate A (Task 7).
- Phase B critical path: models (8) → text and decimal parsing (9) → validators (10) → calculations (11) → Formatter (12) and scenario engine (13) with data-set serialization (14) → Gate B (Task 15) → reducer, selectors, services (16), repositories (17), controller (18), router (19) → Gate C (Task 20) → shared UI (21) → pages (23–28 in parallel) → sweep (29) → responsive (30) → wiring (22.3) → app-level tests and static checks (22.5, 22.6, 29.2, 31) → Gate D (Task 32).
- D-25 chain: 12.1 → 12.5 → 12.3 → 23.3. D-22 chain: 17.3 → 17.4; 16.1 + 17.3 → 17.5 → 17.6 (also after 17.4 and 18.1); 18.1 + 17.3 → 18.3 → 18.4 → 22.2; 18.3 + 17.5 → 18.6; 17.5 + 21.x → 22.4 → 22.3 → 22.6 (also after 17.6 and 28.1).
- Phase C: E2E, accessibility, performance and documentation tasks (33–36) run after Gate D, then 35.3 → 35.4, then Gate E (Task 37).
- Release-only tasks (38–42) and Gate F (Task 43) follow Gate E and block only the public submission.
