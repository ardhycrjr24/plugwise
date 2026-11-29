# PlugWise dependency remediation report

Remediation of the `minimatch` advisory GHSA-g3hv-75wg-m249 described in [POST_DEPLOYMENT_SECURITY_AUDIT.md](POST_DEPLOYMENT_SECURITY_AUDIT.md).

| Item                              | Value                                                                                                                                        |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Date                              | 2026-11-29                                                                                                                                   |
| Base commit                       | `3d867a3` on `main`                                                                                                                          |
| Status                            | **Verified locally. Not committed, not pushed, not deployed.**                                                                               |
| Command that changed dependencies | `npm update eslint typescript-eslint` (no `--force`, no `overrides`, no manual edits)                                                        |
| Files changed                     | `package-lock.json` and `docs/RELEASE_READINESS.md` (modified). New untracked documents: this report and `POST_DEPLOYMENT_SECURITY_AUDIT.md` |

## 1. Before and after

| Measure                        | Before                                     | After                                 |
| ------------------------------ | ------------------------------------------ | ------------------------------------- |
| `npm audit` (all dependencies) | 9 moderate vulnerabilities                 | **0 vulnerabilities**                 |
| `npm audit --omit=dev`         | 0 vulnerabilities                          | 0 vulnerabilities                     |
| Installed `minimatch`          | 10.2.6 (vulnerable range 7.0.0 – 11.0.0)   | **11.0.9** (patched in 11.0.1)        |
| `package.json` SHA-1           | `ef2a1c225257ca438c8779409af511ec8f147bc8` | unchanged                             |
| `package-lock.json` SHA-1      | `f9f1f56ea72075569b3a0e8f431b1ecc403c2259` | changed (94 insertions, 76 deletions) |

`npm ls minimatch` now shows a single copy, 11.0.9, reached through `eslint`, `@eslint/config-array` and `@typescript-eslint/typescript-estree`. No vulnerable copy remains.

## 2. Advisory addressed

GHSA-g3hv-75wg-m249 (CVE-2026-118764): `minimatch` 7.0.0 up to 11.0.1 (exclusive) can be pushed into excessive CPU and memory use by a crafted glob pattern (CWE-405). It is fixed in 11.0.1. The other 8 findings were packages that depended on the vulnerable version. All 9 were development dependencies of the lint toolchain; none shipped in the production bundle.

## 3. Dependency versions before and after

All entries are development dependencies (`dev: true` in the lockfile). Every new version lies inside the range already declared in `package.json`, so no declared range was edited.

| Package                                | Before  | After                      |
| -------------------------------------- | ------- | -------------------------- |
| `minimatch`                            | 10.2.6  | 11.0.9                     |
| `eslint`                               | 10.14.0 | 10.16.0                    |
| `@eslint/config-array`                 | 0.23.5  | 0.23.7                     |
| `typescript-eslint`                    | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/parser`            | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/eslint-plugin`     | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/typescript-estree` | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/utils`             | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/type-utils`        | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/project-service`   | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/scope-manager`     | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/tsconfig-utils`    | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/types`             | 8.72.2  | 8.74.0                     |
| `@typescript-eslint/visitor-keys`      | 8.72.2  | 8.74.0                     |
| `@isaacs/nonrecursive-glob-match`      | absent  | 1.1.0 (new, see section 6) |

That is 14 changed entries and 1 added entry in `package-lock.json`. No production dependency changed.

## 4. Verification results

Commands ran one at a time after the update, using only scripts defined in `package.json`.

| Command                                          | Result                                                                                                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ls minimatch`                               | Only 11.0.9                                                                                                                                                       |
| `npm audit`                                      | found 0 vulnerabilities (exit 0)                                                                                                                                  |
| `npm audit --omit=dev`                           | found 0 vulnerabilities (exit 0)                                                                                                                                  |
| `npm run typecheck`                              | exit 0                                                                                                                                                            |
| `npm run lint`                                   | exit 0 (0 errors, 0 warnings)                                                                                                                                     |
| `npm run format:check`                           | exit 0                                                                                                                                                            |
| `npm run test:run`, first run                    | **exit 1**: 3,787 of 3,788 tests passed; 1 failure, explained in section 5                                                                                        |
| `npm run test:run`, re-run                       | exit 0: 97 files, 3,788 tests; 98.11% statements, 94.83% branches, 99.27% functions, 98.51% lines; domain 773/773 statements, 185/185 functions, 508/508 branches |
| `npm run build`                                  | exit 0                                                                                                                                                            |
| `npm run check:build`                            | exit 0; initial JavaScript 211,789 bytes gzip against the 350,000 byte budget                                                                                     |
| `npm run check:static`                           | exit 0; all 9 steps, including `npm ci` from the new lockfile and 198 class tokens matched                                                                        |
| `npm run test:inventory`                         | exit 0; 70 files, 48 property tags                                                                                                                                |
| `npm run test:e2e -- --reporter=line` (Chromium) | 114 passed                                                                                                                                                        |

`npm run test:e2e` was run through its `package.json` script, with `--reporter=line` added so that a failure cannot leave an HTML report server running. The script uses Chromium only.

## 5. The one test failure

`tests/unit/domain/performance.test.ts` ("compares all Scenarios with a median under 50 ms") failed once with a median of 50.75 ms against the 50 ms budget, 1.5% over. No link to this change was found, but the cause was not proven. What the evidence shows:

- The test exercises only the domain calculator, which does not import ESLint, typescript-eslint or `minimatch`.
- The machine load average was 45 to 64 when it was investigated, which is high. The load at the moment of the failure was not recorded.
- Re-running the full `npm run test:run` passed, and running the test file alone three times also passed. Four passing runs after one failure do not show that the test is stable. It is a timing test with a 50 ms budget, so a slow or busy machine can push it over the limit.
- The same test was also seen failing under heavy machine load in earlier validation sessions of this project. That earlier observation is not written down in the repository documentation. This failure is recorded in the Known limitations table of `docs/RELEASE_READINESS.md`.

The budget, the test file and the calculator are unchanged (`performance.test.ts` and `src/` are identical to the last commit). The failure is reported as observed, and the test is not declared stable.

## 6. Remaining risks and notes

- **New transitive package.** `minimatch` 11 depends on `@isaacs/nonrecursive-glob-match` 1.1.0. It is development-only, licensed BlueOak-1.0.0, and published by `isaacs`, who also maintains `minimatch`. It adds one more package to the development supply chain.
- **Lockfile root entry synchronized.** npm also added the `license` ("MIT") and `engines` fields to the root entry of `package-lock.json`. They already existed in `package.json`; the lockfile had not recorded them. No `package.json` value changed.
- **Node.js compatibility.**
  - **Minimums of the changed packages.** `minimatch` 11.0.9 and `brace-expansion` 5.0.13 need `20 || >=22`. `eslint` 10.16.0 and `@eslint/config-array` 0.23.7 need `^20.19.0 || ^22.13.0 || >=24`, the same range as the previous `eslint` 10.14.0. The typescript-eslint 8.74.0 packages need `^18.18.0 || ^20.9.0 || >=21.1.0`. `@isaacs/nonrecursive-glob-match` 1.1.0 declares no engine range.
  - **Effective minimum.** The highest minimum in the lint toolchain is Node 20.19.0, set by `eslint`, and it is unchanged by this update. The only change is that `minimatch` dropped Node 18 (10.2.6 allowed `18 || 20 || >=22`), and ESLint 10 already excluded Node 18.
  - **Production build.** The build chain already needs Node 20.19.0 or later (`vite` 8.3.8 and `@vitejs/plugin-react` 6.3.0 both need `^20.19.0 || >=22.12.0`), so this update raises no minimum for the Cloudflare build. The project's own `engines` range (`^22.22.2 || ^24.15.0 || >=26.0.0`) is stricter than all of them, and the build does not run ESLint.
  - **Not verified.** The repository has no `.nvmrc` or `.node-version`, so the Node version Cloudflare builds with was not confirmed.
- **Cloudflare build not re-run.** The 0-vulnerability result is local. It has not been confirmed in a Cloudflare build log.
- **Unrelated npm notice.** npm prints a warning that `fsevents` has install scripts not covered by `allowScripts`. It appeared in the dry run before the update and is not caused by this change.
- **Lint rules.** ESLint 10.16.0 and typescript-eslint 8.74.0 passed with zero warnings on the existing code, so no rule change affected the project.

## 7. Files changed

| File                                     | Change                                                                                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package-lock.json`                      | Modified: 14 entries changed, 1 added                                                                                                                                                   |
| `docs/RELEASE_READINESS.md`              | Modified: one row added to the Known limitations table (performance timing test, section 5 of this report), and the Formatting row corrected to name the files that still fail Prettier |
| `docs/POST_DEPLOYMENT_SECURITY_AUDIT.md` | New, untracked. It carries a status note that points to this report. The audit content itself is the historical text, unchanged                                                         |
| `docs/DEPENDENCY_REMEDIATION_REPORT.md`  | New, untracked (this report)                                                                                                                                                            |

Not changed: `package.json`, source code and tests (including `tests/unit/domain/performance.test.ts` and its 50 ms threshold), Vite and Wrangler configuration, Cloudflare settings, `requirements.md`, and the two excluded local files in `.kiro/specs/plugwise/`. Nothing is staged.

The two new documents are untracked because they were created after the last commit. They have not been committed yet.

## 8. Recommended next steps

1. Review the `package-lock.json` diff and this report.
2. Commit these four files together: `package-lock.json`, `docs/RELEASE_READINESS.md`, `docs/POST_DEPLOYMENT_SECURITY_AUDIT.md` and this report, in one commit, for example `chore(deps): update eslint toolchain to patched minimatch 11`. Do not include the two excluded `.kiro/specs/plugwise/` files.
3. After approval, push, and check the next Cloudflare build log for "found 0 vulnerabilities".
4. Optionally add an `.nvmrc` or `.node-version` file so the build Node version is explicit. That is a separate change and was not made here.
