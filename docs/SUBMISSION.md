# PlugWise — Electricity Cost Simulator: Submission Checklist

Submission materials and demo script for PRD §18 and §19 (Task 42.1; requirements 38.4; assumption A-45). It records what the repository proves and what only the project owner can supply.

**Status values**

- **Done**: evidenced by a file or command in this repository.
- **Owner-supplied**: the PRD and the repository do not specify it. The owner must provide or confirm it. Nothing here is invented.
- **Owner action**: a step only the owner can do (for example publishing or recording).

All results in PlugWise, and every cost quoted in this document, are **estimates** based on user-provided inputs. They are not an official electricity bill. Estimated savings may differ from actual realized savings.

## 1. Submission checklist (PRD §19)

| #   | Item                                                      | Status                                 | Evidence / what is open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Public GitHub repository                                  | Owner-verified                         | `origin` is `https://github.com/ardhycrjr24/plugwise.git`. The owner verified that the repository is public. Four commits are pushed (`origin/main` equals the local `main`). See §2.                                                                                                                                                                                                                                                                                                                                                    |
| 2   | Open-source license                                       | Done (owner to confirm notice)         | [`LICENSE`](../LICENSE) (MIT License) and `"license": "MIT"` in [`package.json`](../package.json) (Task 39.1, D-24). The copyright line reads "Copyright (c) 2026 ardhycrjr24". The owner confirms holder and year are intended.                                                                                                                                                                                                                                                                                                         |
| 3   | Complete `.kiro` directory                                | Done                                   | [`.kiro/steering/`](../.kiro/steering) (3 files) and [`.kiro/specs/plugwise/`](../.kiro/specs/plugwise) (`requirements.md`, `design.md`, `tasks.md` and the Kiro spec configuration `.config.kiro`). There is no `.kiro/hooks/` directory, so no hooks are claimed. `tasks.md` is the public development record. Two local working files in that folder, `tasks.meta.json` (internal session metadata) and `steering-edit-proposal.md` (an unapplied internal proposal), are intentionally NOT published and stay untracked.             |
| 4   | Working application URL                                   | Done, with a privacy caveat            | https://plugwise.anakterubuk.tech. Open privacy item B1: a Cloudflare Web Analytics beacon on the hosted site is UNRESOLVED, so the "no analytics, no external requests" statements describe the repository build and are not confirmed for the hosted site. The production site currently returns a Cloudflare Web Analytics beacon. We have not established that it accesses LocalStorage contents, and we do not claim that the hosted site is free of analytics or third-party telemetry. See [`docs/DEPLOYMENT.md`](DEPLOYMENT.md). |
| 5   | English project description                               | Owner action                           | The README introduction and [`docs/PlugWise_PRD.md`](PlugWise_PRD.md) can be the basis. The submission-form text is _owner-supplied_.                                                                                                                                                                                                                                                                                                                                                                                                    |
| 6   | Public YouTube demonstration video under three minutes    | Owner action                           | Not recorded or linked in the repository. Video link: _owner-supplied_. Script: §3.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 7   | Explanation of how Kiro was used                          | Done for repository-evidenced features | §4. The owner confirms and adds any other Kiro feature actually used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 8   | Testing instructions                                      | Done                                   | §5 and the README "Tests" section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9   | Disclosure of pre-existing work                           | Owner-supplied                         | §6. The repository cannot show what existed before the project. The owner writes the disclosure.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 10  | Target category                                           | Costume Contest                        | The owner chose the Kiroween 2026 Costume Contest (a haunting, polished user interface) and the "Haunted Energy Lab" visual theme was added for it. The PRD still names Frankenstein; it is not edited here.                                                                                                                                                                                                                                                                                                                             |
| 11  | Official Kiroween new-project and submission-period rules | Owner-supplied                         | The PRD requires compliance but does not quote the rules. The owner checks the official rules (project start, submission period, required fields). The README statement "Created from scratch during the hackathon period" is the owner's claim and is not verified here.                                                                                                                                                                                                                                                                |

## 2. Repository state

Contents of the `.kiro` directory intended for the public repository (the two files named in §1, item 3, are excluded):

```
.kiro/specs/plugwise/   design.md, requirements.md, tasks.md, .config.kiro
.kiro/steering/         architecture.md, coding-standards.md, product.md
```

- `git log` shows four commits, the latest `cbc2bc4 chore(deps): update eslint toolchain to patched minimatch 11`; they are pushed to `origin/main`. The owner verified that the repository is public.
- The Haunted Energy Lab theme changes, the regenerated screenshots and `public/favicon.svg` are uncommitted until the owner commits them.
- `.kiro/specs/plugwise/tasks.meta.json` and `steering-edit-proposal.md` are untracked and are not published.

## 3. Demo script (PRD §18)

Story: "Most people do not know how much electricity their everyday appliances consume. PlugWise makes those costs visible and lets users explore alternative usage scenarios."

The demo must use the real application and real calculations. Do not use mock-ups. Target length: under three minutes.

Numbers below use the Demo_Data and the example tariff (Rp1.500 per kWh, 30-day billing period). The app formats numbers in Indonesian style (comma as decimal separator, dot as thousands separator), so `138,60 kWh` means 138.6 kWh. All costs are **estimated costs**.

| Appliance | Power | Hours per day | Days | Quantity | Estimated energy                | Estimated cost |
| --------- | ----- | ------------- | ---- | -------- | ------------------------------- | -------------- |
| AC        | 500 W | 8             | 30   | 1        | (500 × 8 × 30 × 1) / 1000 = 120 | Rp180.000      |
| Laptop    | 65 W  | 8             | 30   | 1        | 15,6                            | Rp23.400       |
| LED lamp  | 10 W  | 10            | 30   | 1        | 3                               | Rp4.500        |

Steps, using the real UI labels:

1. **Introduce the problem.** Say the story sentence above.
2. **Open PlugWise** at https://plugwise.anakterubuk.tech, or `npm run preview` locally. On first launch with empty storage the app loads Demo_Data, which contains the AC, Laptop and LED lamp above. To show adding them by hand instead, use **Appliances → Add appliance** and the values in the table (fields: Name, Category, Power (W), Hours per day, Days per billing period, Quantity; then **Save appliance**).
3. **Show the Dashboard.** The Summary shows:
   - Total estimated energy (kWh): `138,60 kWh` (estimated for 30 days)
   - Total estimated cost: `Rp207.900`
   - Appliance records: `3`
   - Highest estimated consumer: `AC 120,00 kWh · Rp180.000`
4. **Open Simulator** from the navigation.
5. **Reduce AC usage from 8 to 4 hours per day.** Set the field labelled **Hours per day: AC** to `4`. The saved appliances are not changed.
6. **Show the difference.** The Simulator shows these estimates:

   | Card                   | Baseline     | Simulated   | Difference   | Estimated percentage change |
   | ---------------------- | ------------ | ----------- | ------------ | --------------------------- |
   | Estimated energy (kWh) | `138,60 kWh` | `78,60 kWh` | `-60,00 kWh` | `-43,3%`                    |
   | Estimated cost         | `Rp207.900`  | `Rp117.900` | `-Rp90.000`  | `-43,3%`                    |

   The "Change in estimate" rows read `60,00 kWh` and `Rp90.000`, labelled "Estimated savings". The app adds: "Actual realized savings may differ from the estimate."

7. **Optional.** Press **Reset simulation** (AC returns to 8 hours). Or **Save as new scenario**, enter a **Scenario name**, press **Save scenario**, then open **Scenarios** and tick **Compare** to show the baseline next to the scenario.
8. **Conclude with the practical benefit.** Say: "In this example, running the AC 4 hours less per day lowers the estimated monthly consumption by 60 kWh and the estimated cost by Rp90.000. These are estimates from the values entered, not an official bill, and real savings may differ."

### How the numbers were computed and checked

- **By hand:** AC at 4 hours = (500 × 4 × 30 × 1) / 1000 = 60 kWh. Simulated total = 60 + 15,6 + 3 = 78,6 kWh; × 1.500 = Rp117.900. Baseline total = 120 + 15,6 + 3 = 138,6 kWh; × 1.500 = Rp207.900. Difference = −60 kWh and −Rp90.000. Percentage = 60 / 138,6 = 43,29% (shown as `-43,3%`).
- **By the domain code:** `compareScenario` with `DEMO_DATA` (`src/domain/models/demo-data.ts`) and the override `hoursPerDay: 4` on the AC, formatted with `formatEnergy`, `formatCost` and `formatPercentageChange` from `src/domain/formatting/format.ts`, returned the strings in the table.
- **By the running app:** the production build (`npm run build`, then `vite preview`), loaded in Playwright Chromium with empty storage, displayed the same strings after setting **Hours per day: AC** to 4. The automated test `tests/e2e/prd-workflow.spec.ts` covers the same flow with a changed tariff.

If you change the tariff or the data before recording, the numbers change. Recompute them or read them from the screen.

## 4. How Kiro was used

Only features evidenced in this repository are listed. PRD §17 says not to claim a Kiro feature that was not used.

- **Kiro IDE** (owner to confirm).
- **Spec-driven development.** [`.kiro/specs/plugwise/`](../.kiro/specs/plugwise) holds `requirements.md`, `design.md` and `tasks.md`. The tasks file records numbered implementation tasks and verification gates.
- **Steering files.** [`.kiro/steering/`](../.kiro/steering) holds `product.md`, `architecture.md` and `coding-standards.md`.
- **Property-based testing with fast-check.** The test inventory lists 48 property tags across 70 files.
- **Not claimed:** agent hooks (no `.kiro/hooks/` directory), MCP servers, powers, custom agents, Crew, the Kiro CLI, Kiro Web, and any other Kiro feature.

_Owner to confirm any additional Kiro features actually used, and to describe how they were used, before submission._

## 5. Testing instructions

Requirements: Node.js matching the `engines` field in `package.json` (`^22.22.2 || ^24.15.0 || >=26.0.0`) and npm. See the [README](../README.md).

```bash
npm ci                              # install from package-lock.json
npx playwright install chromium     # one-time browser for the end-to-end tests
npm run typecheck                   # type-check source and tests
npm run lint                        # ESLint
npm run format:check                # Prettier check of src/
npm run test:run                    # unit and integration tests once, with coverage
npm run test:inventory              # checks that the required test files and properties exist and are collected
npm run build                       # type-check and production build into dist/
npm run check:build                 # bundle size and dist file checks (after the build)
npm run test:e2e                    # Playwright end-to-end tests against a preview server on port 4173
```

- `npm run test:quick` runs the Vitest tests once without coverage.
- `npm run check:static` is slower and runs `npm ci`. See [`docs/DEPLOYMENT.md`](DEPLOYMENT.md).
- To try the app by hand: `npm run dev` (port 5173) or `npm run preview` after a build.

## 6. Disclosure of pre-existing work

**Owner-supplied.** The owner must state what existed before the submission period (code, assets, libraries, templates, earlier projects) as the official rules require, and must not present reused work as newly created.

Facts the repository can show:

- The git history has four commits, the first being `9cb57c4 2026-11-12 chore: initialize PlugWise project`.
- Third-party libraries are listed in `package.json` and `package-lock.json` (React, Vite, Tailwind CSS, Recharts, Lucide React, Vitest, Playwright and others). They are dependencies, not project code.
- The repository does not show whether any code or design was brought in from another project.

## 7. Release status (Gate F)

**Gate F (Task 43) is NOT PASS**, and privacy item B1 is open. Two of its five criteria are not met, so this document does not complete it. The project owner accepted the remaining risks on 2026-11-29 in [`docs/RELEASE_READINESS.md`](RELEASE_READINESS.md) ("Accepted with documented limitations"). That acceptance is a release decision. It does not complete Gate F, and it is not a claim of full WCAG 2.2 AA conformance or of cross-browser verification.

| Gate F input                                        | Status  | Record                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual accessibility audit (WCAG 2.2 AA, VoiceOver) | Not met | [`docs/accessibility-audit/2026-11-28.md`](accessibility-audit/2026-11-28.md) is an incomplete dated record. Owner-reported manual checks: keyboard on all six pages in Chrome and Safari, one dialog (Edit Appliance), a 390 × 844 viewport in Chrome, 200% zoom, and a general VoiceOver pass. VoiceOver per page, dialog and state is NOT TESTED. The release gate is not signed. An automated pre-check is in [`2026-11-28-agent-precheck.md`](accessibility-audit/2026-11-28-agent-precheck.md). |
| Browser compatibility matrix                        | Not met | [`docs/browser-matrix.md`](browser-matrix.md): owner-reported manual runs with 0 console errors in Google Chrome 158.0.8127.38 and Safari 27.0 on macOS 27.0, and Safari on an iPhone 11 (iOS 27.2). Playwright Chromium, WebKit and Firefox engine builds are recorded separately and are not consumer browsers. Edge, Mozilla Firefox and Chrome for Android are not run (Android is BLOCKED).                                                                                                      |
| LICENSE and `license` field                         | Done    | See checklist item 2 (Task 39.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Documentation version accuracy                      | Done    | Task 41.1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Submission and demo materials                       | Done    | This checklist (Task 42.1). Owner-supplied items in §1 and the demo video are open.                                                                                                                                                                                                                                                                                                                                                                                                                   |

Release evidence and decisions:

- [`docs/RELEASE_READINESS.md`](RELEASE_READINESS.md): evidence per core function, open blocker B1 (privacy, unresolved), the deferred tests, the known limitations and the owner risk acceptance dated 2026-11-29.
- Automated checks passed in the latest regression run (Task 6): 97 test files with 3,789 Vitest tests, 100% coverage of the calculation domain (overall statements 98.08%, branches 94.79%, functions 99.27%, lines 98.47%), and 120 Chromium end-to-end tests. The test inventory lists 48 property tags across 70 files. WebKit and Firefox were not run in that regression run. An earlier WebKit run of the accessibility and responsive specs (77 tests, after the Haunted Energy Lab theme change) is historical and not part of the latest result.

Deferred tests (NOT TESTED or BLOCKED, not represented as passed): VoiceOver item by item, keyboard checks of nine dialogs and the Recovery_Screen states, Safari text-only zoom and the largest iPhone text size, Microsoft Edge, Mozilla Firefox, Chrome for Android, and previous major versions of every browser.

Known limitations: the Firefox focus-scroll fix (A-4) is applied but unverified in Firefox, because Playwright Firefox does not launch on the development machine (OI-1). The latest two Safari and iOS versions were not determined, so those matrix rows are provisional. Deploy at the root of a domain or subdomain; sub-path hosting is untested.
