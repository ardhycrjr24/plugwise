# PlugWise Submission Checklist

Submission materials and demo script for PRD §18 and §19 (Task 42.1; requirements 38.4; assumption A-45). It records what the repository proves and what only the project owner can supply.

**Status values**

- **Done**: evidenced by a file or command in this repository.
- **Owner-supplied**: the PRD and the repository do not specify it. The owner must provide or confirm it. Nothing here is invented.
- **Owner action**: a step only the owner can do (for example publishing or recording).

All results in PlugWise, and every cost quoted in this document, are **estimates** based on user-provided inputs. They are not an official electricity bill. Estimated savings may differ from actual realized savings.

## 1. Submission checklist (PRD §19)

| #   | Item                                                      | Status                                 | Evidence / what is open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | --------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Public GitHub repository                                  | Owner-supplied                         | `git remote -v` lists `origin` as `https://github.com/ardhycrjr24/plugwise.git`. That is the configured remote only. The owner confirms the repository is public and holds the final code. See "Repository state" below.                                                                                                                                                                                                                                                                                                                                |
| 2   | Open-source license                                       | Done (owner to confirm notice)         | [`LICENSE`](../LICENSE) (MIT License) and `"license": "MIT"` in [`package.json`](../package.json) (Task 39.1, D-24). The copyright line reads "Copyright (c) 2026 ardhycrjr24". The owner confirms holder and year are intended.                                                                                                                                                                                                                                                                                                                        |
| 3   | Complete `.kiro` directory                                | Done in the working tree (see §2)      | [`.kiro/steering/`](../.kiro/steering) (3 files) and [`.kiro/specs/plugwise/`](../.kiro/specs/plugwise) (`requirements.md`, `design.md`, `tasks.md` and the Kiro spec configuration `.config.kiro`). There is no `.kiro/hooks/` directory, so no hooks are claimed. Two local working files in that folder, `tasks.meta.json` (internal session metadata) and `steering-edit-proposal.md` (an unapplied internal proposal), are intentionally kept out of the public release. `.kiro/specs/` is untracked in git until the owner commits and pushes it. |
| 4   | Working application URL                                   | Owner-supplied                         | Hosting provider and URL are not specified. [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) explains how to serve `dist/` from any static host. URL: _owner-supplied_.                                                                                                                                                                                                                                                                                                                                                                                            |
| 5   | English project description                               | Owner action                           | The README introduction and [`docs/PlugWise_PRD.md`](PlugWise_PRD.md) can be the basis. The submission-form text is _owner-supplied_.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 6   | Public YouTube demonstration video under three minutes    | Owner action                           | Not recorded or linked in the repository. Video link: _owner-supplied_. Script: §3.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 7   | Explanation of how Kiro was used                          | Done for repository-evidenced features | §4. The owner confirms and adds any other Kiro feature actually used.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 8   | Testing instructions                                      | Done                                   | §5 and the README "Tests" section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9   | Disclosure of pre-existing work                           | Owner-supplied                         | §6. The repository cannot show what existed before the project. The owner writes the disclosure.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 10  | Target category (PRD §19: Frankenstein)                   | Owner-supplied                         | The PRD makes this "subject to final confirmation against the official category definitions". The README Acknowledgments also say "Category: Frankenstein". The owner confirms against the official definitions.                                                                                                                                                                                                                                                                                                                                        |
| 11  | Official Kiroween new-project and submission-period rules | Owner-supplied                         | The PRD requires compliance but does not quote the rules. The owner checks the official rules (project start, submission period, required fields). The README statement "Created from scratch during the hackathon period" is the owner's claim and is not verified here.                                                                                                                                                                                                                                                                               |

## 2. Repository state

Contents of the `.kiro` directory intended for the public repository (the two files named in §1, item 3, are excluded):

```
.kiro/specs/plugwise/   design.md, requirements.md, tasks.md, .config.kiro
.kiro/steering/         architecture.md, coding-standards.md, product.md
```

- `git log` shows one commit: `9cb57c4 2026-11-12 chore: initialize PlugWise project`.
- At the time of writing the working tree has many uncommitted changes. Most of `src/` and `tests/`, `LICENSE`, `docs/SUBMISSION.md` and `.kiro/specs/` are untracked. The public repository shows only what the owner commits and pushes.
- The remote URL above is configuration, not proof that the repository is public.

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
2. **Open PlugWise** at the application URL (_owner-supplied_), or `npm run preview` locally. On first launch with empty storage the app loads Demo_Data, which contains the AC, Laptop and LED lamp above. To show adding them by hand instead, use **Appliances → Add appliance** and the values in the table (fields: Name, Category, Power (W), Hours per day, Days per billing period, Quantity; then **Save appliance**).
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

- **Spec-driven workflow.** [`.kiro/specs/plugwise/`](../.kiro/specs/plugwise) holds `requirements.md`, `design.md` and `tasks.md`. The tasks file records numbered implementation tasks and verification gates.
- **Steering files.** [`.kiro/steering/`](../.kiro/steering) holds `product.md`, `architecture.md` and `coding-standards.md`.
- **Not evidenced in the repository and therefore not claimed:** agent hooks (no `.kiro/hooks/` directory), MCP servers, powers, and any other Kiro feature.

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

- The git history has one commit: `9cb57c4 2026-11-12 chore: initialize PlugWise project`.
- Third-party libraries are listed in `package.json` and `package-lock.json` (React, Vite, Tailwind CSS, Recharts, Lucide React, Vitest, Playwright and others). They are dependencies, not project code.
- The repository does not show whether any code or design was brought in from another project.

## 7. Release status (Gate F)

**Gate F (Task 43) is NOT PASS.** Two of its five criteria are not met, so this document does not complete it. The project owner accepted the remaining risks on 2026-11-29 in [`docs/RELEASE_READINESS.md`](RELEASE_READINESS.md) ("Accepted with documented limitations"). That acceptance is a release decision. It does not complete Gate F, and it is not a claim of full WCAG 2.2 AA conformance or of cross-browser verification.

| Gate F input                                        | Status  | Record                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual accessibility audit (WCAG 2.2 AA, VoiceOver) | Not met | [`docs/accessibility-audit/2026-11-28.md`](accessibility-audit/2026-11-28.md) is an incomplete dated record. Owner-reported manual checks: keyboard on all six pages in Chrome and Safari, one dialog (Edit Appliance), a 390 × 844 viewport in Chrome, 200% zoom, and a general VoiceOver pass. VoiceOver per page, dialog and state is NOT TESTED. The release gate is not signed. An automated pre-check is in [`2026-11-28-agent-precheck.md`](accessibility-audit/2026-11-28-agent-precheck.md). |
| Browser compatibility matrix                        | Not met | [`docs/browser-matrix.md`](browser-matrix.md): owner-reported manual runs with 0 console errors in Google Chrome 158.0.8127.38 and Safari 27.0 on macOS 27.0, and Safari on an iPhone 11 (iOS 27.2). Playwright Chromium, WebKit and Firefox engine builds are recorded separately and are not consumer browsers. Edge, Mozilla Firefox and Chrome for Android are not run (Android is BLOCKED).                                                                                                      |
| LICENSE and `license` field                         | Done    | See checklist item 2 (Task 39.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Documentation version accuracy                      | Done    | Task 41.1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Submission and demo materials                       | Done    | This checklist (Task 42.1). Owner-supplied items in §1 and the demo video are open.                                                                                                                                                                                                                                                                                                                                                                                                                   |

Release evidence and decisions:

- [`docs/RELEASE_READINESS.md`](RELEASE_READINESS.md): evidence per core function, no release blockers found, the deferred tests, the known limitations and the owner risk acceptance dated 2026-11-29.
- Automated checks passed at the last run: 3,774 Vitest tests with 100% coverage of the calculation domain, 97 Chromium end-to-end tests, and 194 Chromium and WebKit tests.

Deferred tests (NOT TESTED or BLOCKED, not represented as passed): VoiceOver item by item, keyboard checks of nine dialogs and the Recovery_Screen states, Safari text-only zoom and the largest iPhone text size, Microsoft Edge, Mozilla Firefox, Chrome for Android, and previous major versions of every browser.

Known limitations: the Firefox focus-scroll fix (A-4) is applied but unverified in Firefox, because Playwright Firefox does not launch on the development machine (OI-1). The latest two Safari and iOS versions were not determined, so those matrix rows are provisional. Deploy at the root of a domain or subdomain; sub-path hosting is untested.
