# PlugWise release readiness checkpoint — 2026-11-29

Risk-based release checkpoint for the Kiroween 2026 submission. It summarizes the evidence that already exists. The checkpoint was written on 2026-11-29. Test statistics and status lines were updated afterwards from the Task 6 regression run (baseline commit `cbc2bc4`); other evidence is as of 2026-11-29. Sources:

- Accessibility: [accessibility-audit/2026-11-28.md](accessibility-audit/2026-11-28.md) (manual, owner) and [accessibility-audit/2026-11-28-agent-precheck.md](accessibility-audit/2026-11-28-agent-precheck.md) (automated).
- Browsers: [browser-matrix.md](browser-matrix.md).
- Submission: [SUBMISSION.md](SUBMISSION.md).
- Tasks: `.kiro/specs/plugwise/tasks.md`.

## Summary

- **Product:** the MVP described in the PRD is implemented and passed Gate E (Task 37). It runs as plain static files and keeps data in the browser's LocalStorage. The application code sends no data anywhere and contains no analytics code. Host-injected scripts are a separate open item (B1 below).
- **Release blockers:** **B1 is OPEN** (privacy): the production site currently returns a Cloudflare Web Analytics beacon, and its configuration is unresolved. No other blocker was found. Every core function has automated end-to-end evidence and owner checks in Google Chrome, Safari on macOS and Safari on iPhone.
- **Regression checks:** **PASS** (Task 6, Chromium only; WebKit and Firefox were not run).
- **Gate F (Task 43):** **NOT PASS** under its written criteria. The manual audit record (Task 38.2) and the browser matrix (Task 40.1) are incomplete.
- **Deployment:** requires the owner's explicit approval. Nothing here approves a deployment, and B1 should be resolved or knowingly accepted first. Public submission with Gate F open also needs the owner's explicit risk acceptance, recorded below.

## Core functions and evidence

"Automated" means the Playwright Chromium suite against the production build, plus the Vitest unit and integration suites. "Owner" means the manual runs of 2026-11-28.

| Core function                      | Automated evidence                                                                                                                                                                                                                                                                       | Manual evidence (owner, 2026-11-28)                                | Risk    |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------- |
| Dashboard and navigation           | `prd-workflow.spec.ts`, `routing.spec.ts` (every hash route, direct load and reload), `responsive.spec.ts`                                                                                                                                                                               | All 6 pages by keyboard in Chrome and Safari; 390 × 844; 200% zoom | Low     |
| Appliance CRUD and validation      | `appliance-crud.test.tsx`, `appliances-page.test.tsx`, PRD workflow e2e                                                                                                                                                                                                                  | PRD workflow in Chrome, Safari, iPhone; Edit dialog by keyboard    | Low     |
| Electricity cost calculation       | Domain coverage 100% (historical counts 773/773 statements, 185/185 functions, 508/508 branches from the earlier audit on cbc2bc4, Task 2; not re-measured in Task 6, which confirmed only that the 100% domain threshold passed); Properties 1–48 with ≥ 100 runs; PRD reference values | Reference values in the PRD workflow                               | Low     |
| Simulation and scenario comparison | `simulator.test.tsx`, `scenarios-comparison.test.tsx`, PRD workflow e2e                                                                                                                                                                                                                  | PRD workflow steps 5–7                                             | Low     |
| LocalStorage persistence           | `persistence-reload.test.tsx`, `cross-tab.test.tsx`, `cross-tab.spec.ts`, Property 47                                                                                                                                                                                                    | Reload step of the PRD workflow                                    | Low     |
| Import, export and recovery        | `export-import.test.tsx`, `import-rejections.test.tsx`, `export-import.spec.ts`, `recovery-screen.test.tsx`, Recovery_Screen e2e (incl. empty hash)                                                                                                                                      | Not run manually                                                   | Low     |
| Privacy and static hosting         | `privacy.spec.ts`; `check:static` (no rewrites, same-origin GET only, no `.env`); `check:dist`. These cover the application build, not host-injected scripts (B1)                                                                                                                        | —                                                                  | B1 open |

### Latest automated results

| Command                                                        | Last result                                                                                                                                            | When                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| `npm run typecheck`, `lint`, `format:check`                    | Exit 0                                                                                                                                                 | After the last source change (label text) |
| `npm run test:run`                                             | Exit 0; 97 files, 3,789 tests passed; domain coverage 100%; overall coverage 98.08 / 94.79 / 99.27 / 98.47 (statements / branches / functions / lines) | Task 6 regression run, baseline `cbc2bc4` |
| `npm run build`                                                | Exit 0 (Task 6)                                                                                                                                        | Task 6 regression run                     |
| `npm run test:e2e` (Chromium)                                  | 120 / 120 passed                                                                                                                                       | Task 6 regression run                     |
| WebKit and Firefox                                             | NOT run in Task 6                                                                                                                                      | Not part of the latest regression run     |
| Earlier: Chromium + WebKit, responsive and accessibility specs | 114 passed (historical)                                                                                                                                | After the A-2 fix                         |
| Earlier: Chromium + WebKit, cross-tab spec                     | 18 passed (historical)                                                                                                                                 | After the empty-hash Recovery fix         |
| `npm run test:inventory`                                       | Exit 0; 70 files, 48 property tags                                                                                                                     | Task 6 regression run                     |
| `npm run check:build`                                          | Exit 0; initial JS 212,252 B gzip (budget 350,000 B)                                                                                                   | Task 6 regression run                     |
| `npm run check:static` (with `npm ci`)                         | Exit 0, all 9 steps                                                                                                                                    | Task 6 regression run                     |

`check:static` checks the shape of the built files. It does not detect scripts that the hosting layer injects into responses, so it does not resolve B1.

## Release blockers

**B1 (OPEN, privacy).** A Cloudflare Web Analytics beacon was observed injected into the production HTML. It is not part of this repository, and its configuration is unresolved. We have not established that it accesses LocalStorage contents, and we do not claim that the hosted site is free of analytics or third-party telemetry. B1 stays open until it is fixed at the hosting layer and re-verified, or the owner knowingly accepts it. Gate F is NOT PASS.

Criteria used for the other issues: a defect that breaks a core function, loses or corrupts data, sends data off the device, or prevents a keyboard or screen-reader user from completing the PRD workflow. Apart from B1, no open issue meets them:

- A-1 (navigation labels), A-2 (select height in WebKit) and A-3 (focus after "Load Demo Data") are fixed and covered by regression tests.
- The empty-hash Recovery defect is fixed and covered by integration and e2e tests.
- Zero console errors in every browser run, manual and automated.

## Deferred tests

These tests are part of Tasks 38.2 and 40.1 but are not run now. The table explains why. Each one stays NOT TESTED or BLOCKED in the source records.

| Test                                                                                       | Status              | Reason for deferral                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VoiceOver per item (6 pages, 10 dialogs, 2 Recovery_Screen states, charts, announcements)  | NOT TESTED          | Owner reported VoiceOver as generally fine. The automated semantics proxy passed on every page (titles, one `h1`, landmarks, labels, live regions, chart text alternatives). Per-item recording is a large manual effort. |
| Keyboard for 9 dialogs (all except Edit Appliance) and both Recovery_Screen states         | NOT TESTED (manual) | 6 of these dialogs and both Recovery_Screen states passed the automated keyboard checks in Chromium and WebKit. All dialogs share one `Modal` component, tested in `dialogs-a11y.test.tsx`.                               |
| Error and warning states by hand (unreadable-data banner, cross-tab banner, import errors) | NOT TESTED (manual) | Covered by integration and e2e tests.                                                                                                                                                                                     |
| Safari "Zoom Text Only" 200%; iPhone largest text size                                     | NOT TESTED          | Browser zoom 200% passed manually in Chrome and Safari; 200% root text size passed in the automated run.                                                                                                                  |
| Dialogs at 390 × 844 and at 200% zoom                                                      | NOT TESTED          | Pages passed at both settings; dialogs use the same layout tokens.                                                                                                                                                        |
| Microsoft Edge (latest and previous)                                                       | NOT TESTED          | Not installed; same Chromium engine as Chrome, which passed.                                                                                                                                                              |
| Mozilla Firefox (160 and 159)                                                              | NOT TESTED          | Not installed. The Playwright Firefox build passed the PRD workflow on 2026-11-23 but does not launch now (OI-1).                                                                                                         |
| Chrome for Android (latest and previous)                                                   | BLOCKED             | No Android device available.                                                                                                                                                                                              |
| Chrome 159, Safari previous, iOS Safari previous                                           | NOT TESTED          | Only the installed versions were available.                                                                                                                                                                               |

## Known limitations

| ID or topic             | Limitation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OI-1                    | Playwright Firefox does not launch on this Mac (macOS 27 permission issue, microsoft/playwright#42768). Environment limitation, not an app defect.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A-4 / OI-4              | A focus-scroll fix for Firefox at 320 px is applied but not verified in Firefox. If it does not work, a focused control is about 12 px behind the bottom bar; it is never fully hidden (WCAG 2.4.11 Minimum is still met).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Safari and iOS rows     | Which Safari and iOS versions are the "latest two" was not determined, so their matrix rows are provisional.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Estimates only          | Results are estimates from user inputs, not an official bill; estimated savings may differ from actual savings (shown in the UI and README).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Browser storage         | Data stays in one browser profile and origin, can be cleared by the user or browser, and is not synced. One automatic backup slot exists, readable only with developer tools. Users should export regularly.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Hosting path            | The build assumes deployment at a domain or subdomain root (Vite `base` is `/`). Sub-path hosting was not tested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Performance timing test | `tests/unit/domain/performance.test.ts` (a 50 ms median budget for the scenario comparison) failed once during the dependency-update validation on 2026-11-29, with a median of 50.75 ms against the 50 ms budget. A full `npm run test:run` re-run passed, and the test file passed three times when run alone. **The cause is not proven.** No link to the dependency update was found, because the test uses only the domain calculator. The machine was heavily loaded when the failure was investigated, but the load at the moment of the failure was not recorded, so load is not established as the cause. The threshold, the test and the calculator were not changed, and the test is not declared stable. See section 5 of [DEPENDENCY_REMEDIATION_REPORT.md](DEPENDENCY_REMEDIATION_REPORT.md). |
| Formatting              | `npx prettier --check` reports style differences in `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md` and `docs/PlugWise_PRD.md`; the committed versions of these three files fail it too. The differences are cosmetic. `npm run format:check` covers `src/` only and passes. `README.md`, `docs/SUBMISSION.md`, `docs/DEPLOYMENT.md` and the other documents pass.                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Gate F (Task 43)

| Criterion                                   | Status  | Detail                                                                                          |
| ------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| Manual WCAG 2.2 AA audit record (Task 38.2) | BLOCKED | Record exists; per-item VoiceOver and dialog results missing (A-5); release gate not signed     |
| Browser matrix complete (Task 40.1)         | BLOCKED | Edge, Firefox, Chrome for Android and previous majors not run                                   |
| LICENSE and `license` field (Task 39.1)     | PASS    |                                                                                                 |
| Documentation versions (Task 41.1)          | PASS    |                                                                                                 |
| Submission materials (Task 42.1)            | PASS    | Owner-supplied items still open (video, description, pre-existing work disclosure, rules check) |

Task checkboxes are unchanged: 38.2 in progress, 40.1 and 43 open.

## Decision

**Regression checks: PASS (Task 6). B1: OPEN. Gate F: NOT PASS. Deployment: requires explicit owner approval.** The README is prepared. Every core function has automated and manual evidence, but the open privacy item B1 means this document does not approve a deployment.

**Public submission:** Gate F is not passed. Submitting before the deferred tests are done is a deviation from requirements 33.13, 33.14 and 35.1, and needs the owner's explicit acceptance of the deferred tests and known limitations above.

### Owner risk acceptance

**Decision: ACCEPTED WITH DOCUMENTED LIMITATIONS.** Statement provided by the owner, recorded verbatim in substance:

The owner acknowledges that PlugWise does not formally pass Gate F because the manual accessibility audit (Task 38.2) and the browser compatibility matrix (Task 40.1) remain incomplete. The owner accepts the documented residual risks for proceeding with README preparation, deployment and public hackathon submission, subject to these conditions:

1. No known release-blocking defects remain in the core MVP functionality.
2. Automated test results and completed manual checks remain documented and reproducible.
3. All untested and blocked checks retain their actual status and are not represented as passed.
4. Known limitations, including the unverified Firefox A-4 fix, are disclosed.
5. No new major functionality is introduced during release preparation.

This acceptance is a project release decision. It does not constitute formal completion of Gate F or a claim of full WCAG 2.2 AA compliance and cross-browser verification.

| Field    | Value                                |
| -------- | ------------------------------------ |
| Decision | Accepted with documented limitations |
| Owner    | Ardiansyah                           |
| Date     | 2026-11-29                           |

Consequences: Gate F (Task 43) stays NOT PASS and its checkbox stays unchecked. Tasks 38.2 and 40.1 keep their statuses. Every deferred test above keeps its NOT TESTED or BLOCKED status.

## Before deployment

Current baseline: `main` and `origin/main` at `cbc2bc4`. The Haunted Energy Lab theme, mobile fixes, regenerated screenshots, `public/favicon.svg` and these document updates are uncommitted.

1. Resolve B1 at the hosting layer and re-verify the production HTML, or record the owner's explicit acceptance of it.
2. The owner decides whether to commit and push the working tree, including the untracked `public/favicon.svg`.
3. The owner approves and performs any deployment, then runs a post-deploy smoke check (see [DEPLOYMENT.md](DEPLOYMENT.md)), including the favicon.
4. Complete the owner-supplied items in [SUBMISSION.md](SUBMISSION.md).
