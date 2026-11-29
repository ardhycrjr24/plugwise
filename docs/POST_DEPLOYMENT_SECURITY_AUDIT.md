# PlugWise post-deployment dependency security audit

> **Status update: remediated.** The `minimatch` finding described below was remediated after this audit by a lockfile-only update (`minimatch` 10.2.6 to 11.0.9, with `eslint` and the typescript-eslint packages). `npm audit` then reported 0 vulnerabilities. The checks that were run, the one test failure seen, and the remaining risks are in [DEPENDENCY_REMEDIATION_REPORT.md](DEPENDENCY_REMEDIATION_REPORT.md).
>
> **The rest of this document is the audit as performed before the fix.** Its versions, dependency paths and statements such as "It has not been applied" describe the state at that time. They are kept unchanged on purpose.

Read-only audit of the 9 moderate vulnerabilities that Cloudflare reported during the production build.

| Item                       | Value                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Audit date                 | 2026-11-29                                                                                                               |
| Repository state audited   | `main` at `3d867a3` (the dependency files are unchanged since the first release commit)                                  |
| Tools                      | Node.js 26.4.0, npm 11.17.0, `npm audit`, `npm audit --omit=dev`, `npm ls`, `npm view`                                   |
| Changes made by this audit | None to dependencies, `package.json`, `package-lock.json` or any Cloudflare configuration. Only this document was added. |

## 1. Executive summary

- **One root cause.** All 9 findings come from a single advisory in `minimatch` ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), CVE-2026-118764). The other 8 packages are listed only because they depend on it.
- **Development tooling only.** Every affected package is a development dependency of the lint toolchain (ESLint and typescript-eslint). `npm audit --omit=dev` reports 0 vulnerabilities, `npm ls --omit=dev minimatch` is empty, and the production bundle in `dist/` does not contain `minimatch`.
- **Not relevant at runtime.** PlugWise ships static files. No affected code runs in a browser or on Cloudflare. The only exposure is a build-time or lint-time CPU and memory spike if an attacker could supply a crafted glob pattern to the linter.
- **A safe fix exists.** The patched `minimatch` (11.0.1 and later) is already used by the current releases of ESLint 10.16.0 and typescript-eslint 8.74.0, and both fall inside the version ranges in `package.json`. The fix needs a lockfile refresh only. It has not been applied.
- **Recommendation: SCHEDULE FIX.** See section 8.

## 2. Vulnerability inventory

`npm audit` reports 9 moderate, 0 low, 0 high and 0 critical, across 353 packages (45 production, 308 development, 52 optional, 8 peer).

| #   | Package                                | Severity | Direct or transitive | Affected range           | Installed | Why it is flagged                                              | Patched version available                    |
| --- | -------------------------------------- | -------- | -------------------- | ------------------------ | --------- | -------------------------------------------------------------- | -------------------------------------------- |
| 1   | `minimatch`                            | moderate | transitive           | 7.0.0 – 11.0.0           | 10.2.6    | **Root cause**: the advisory itself                            | 11.0.1 (latest 11.0.9)                       |
| 2   | `@eslint/config-array`                 | moderate | transitive           | 0.23.0 – 0.23.5          | 0.23.5    | depends on vulnerable `minimatch` (`^10.2.4`)                  | 0.23.6 and later (uses `minimatch ^11.0.5`)  |
| 3   | `eslint`                               | moderate | **direct**           | 10.0.0-alpha.0 – 10.14.0 | 10.14.0   | depends on vulnerable `minimatch` (`^10.2.6`)                  | 10.15.0 and later (uses `minimatch ^11.0.5`) |
| 4   | `@typescript-eslint/typescript-estree` | moderate | transitive           | 6.16.0 – 8.72.2          | 8.72.2    | depends on vulnerable `minimatch` (`^10.2.2`)                  | 8.73.0 and later (uses `minimatch ^11.0.1`)  |
| 5   | `@typescript-eslint/utils`             | moderate | transitive           | 6.16.0 – 8.72.2          | 8.72.2    | depends on `typescript-estree`                                 | 8.73.0 and later                             |
| 6   | `@typescript-eslint/type-utils`        | moderate | transitive           | 6.16.0 – 8.72.2          | 8.72.2    | depends on `typescript-estree` and `utils`                     | 8.73.0 and later                             |
| 7   | `@typescript-eslint/parser`            | moderate | **direct**           | 6.16.0 – 8.72.2          | 8.72.2    | depends on `typescript-estree`                                 | 8.73.0 and later                             |
| 8   | `@typescript-eslint/eslint-plugin`     | moderate | **direct**           | 6.16.0 – 8.72.2          | 8.72.2    | depends on `type-utils` and `utils`                            | 8.73.0 and later                             |
| 9   | `typescript-eslint`                    | moderate | **direct**           | <= 8.72.2                | 8.72.2    | depends on the plugin, parser, `typescript-estree` and `utils` | 8.73.0 and later                             |

Registry state on the audit date: `minimatch` 11.0.9, `eslint` 10.16.0, `@eslint/config-array` 0.23.7, typescript-eslint packages 8.74.0.

### The advisory

- **Issue:** `minimatch` 7.0.0 up to (not including) 11.0.1 can be driven into excessive CPU and memory use by a crafted glob pattern. Pre-processing generates extra pattern entries, then compares them pairwise, which grows quadratically (CWE-405, asymmetric resource consumption). It applies when the pattern optimization level is 2 or higher.
- **Severity:** GitHub rates it medium. The CVSS v4 vector is `AV:N/AC:L/AT:N/PR:N/UI:N` with **no confidentiality or integrity impact** (`VC:N/VI:N`) and only a **low availability impact** (`VA:L`), score 6.9. npm shows a CVSS v3 score of 0.0, which is why the severity is moderate.
- **Fixed in:** `minimatch` 11.0.1. Published 2026-10-30.
- **Precondition:** the attacker must be able to supply the glob pattern that `minimatch` evaluates.

## 3. Dependency paths

From `npm ls minimatch` (a single installed copy, 10.2.6, deduplicated):

```
plugwise@1.0.0
├─┬ @typescript-eslint/parser@8.72.2            (direct, dev)
│ └─┬ @typescript-eslint/typescript-estree@8.72.2
│   └── minimatch@10.2.6 deduped
└─┬ eslint@10.14.0                              (direct, dev)
  ├─┬ @eslint/config-array@0.23.5
  │ └── minimatch@10.2.6 deduped
  └── minimatch@10.2.6
```

Declared dependency ranges in `package.json`: `eslint ^10.14.0`, `typescript-eslint ^8.72.2`, `@typescript-eslint/parser ^8.72.2`, `@typescript-eslint/eslint-plugin ^8.72.2`. In `package-lock.json`, `minimatch` and all 8 other packages are marked `dev: true`.

## 4. Production impact assessment

| Question                                                 | Finding                                                                                                                                                                                                                                                                |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is any affected package a production dependency?         | No. All 9 are development dependencies.                                                                                                                                                                                                                                |
| Does `npm audit --omit=dev` report anything?             | No: "found 0 vulnerabilities" (exit 0).                                                                                                                                                                                                                                |
| Is `minimatch` in the production dependency tree?        | No. `npm ls --omit=dev minimatch` is empty.                                                                                                                                                                                                                            |
| Is `minimatch` in the shipped bundle?                    | No. `dist/assets/*` contains no `minimatch`, and no file under `src/`, `tests/`, `scripts/` or the config files imports it.                                                                                                                                            |
| Does any of this code run on Cloudflare at request time? | No. PlugWise is a static frontend. The repository has no Worker script and no `wrangler` configuration file (`wrangler.toml`, `wrangler.json` and `wrangler.jsonc` are absent), so the Cloudflare project settings live outside the repository and were not inspected. |
| Which pipeline stage can reach the vulnerable code?      | Only `npm run lint`, which runs ESLint and typescript-eslint. The production build (`npm run build`, which is `tsc && vite build`) does not run ESLint. The reported message appears because `npm install` prints an audit summary.                                    |
| Who controls the glob patterns?                          | The patterns come from repository files such as `eslint.config.js`, `tsconfig*.json` and ESLint ignore settings. They are controlled by the repository maintainers, not by visitors to the site.                                                                       |
| Impact if it were exploited                              | Temporary CPU and memory exhaustion of the lint or CI process. No data exposure, no data modification, no effect on the deployed site's availability.                                                                                                                  |
| Does it touch user data?                                 | No. PlugWise keeps data in the browser's LocalStorage and has no server component.                                                                                                                                                                                     |

**Relevance to the architecture:** the risk is a theoretical build-environment denial of service. It would need a malicious change to a lint configuration to be merged or built. It does not affect the deployed application, its visitors or their data.

## 5. Remediation options

| Option                           | What it involves                                                                                                                                                                                                            | Verdict         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| **A. Safe, non-breaking update** | Refresh the lockfile so ESLint, `@eslint/config-array` and the typescript-eslint family move to releases that use `minimatch` 11. All target versions are inside the current `^` ranges, so `package.json` does not change. | Recommended     |
| B. Potentially breaking update   | Moving to a new major of ESLint or typescript-eslint, or overriding `minimatch` to 11 with an npm `overrides` entry while keeping the old ESLint. Neither is needed.                                                        | Not recommended |
| C. Dependency replacement        | Replacing ESLint, typescript-eslint or `minimatch`. Not justified for one development-only advisory.                                                                                                                        | Not needed      |
| D. No safe fix available         | Not applicable: patched releases exist.                                                                                                                                                                                     | Not the case    |

### Compatibility of option A (from registry metadata, not yet installed)

- **`minimatch` 11** requires Node.js `20 || >=22`. The project's `engines` field is `^22.22.2 || ^24.15.0 || >=26.0.0`, so it complies. The Node.js version used by the Cloudflare build is **not verified**, and the repository has no `.nvmrc` or `.node-version`. The lint step is not part of the production build, so a lower Node version would not stop the deployment, but it should be at least 20.
- **`eslint` 10.16.0** keeps the same engine range as 10.14.0 (`^20.19.0 || ^22.13.0 || >=24`).
- **`typescript-eslint` 8.74.0** declares peer ranges `eslint ^8.57 || ^9 || ^10` and `typescript >=4.8.4 <6.1.0`. The project uses `typescript ~5.6.0`, which fits.
- **Residual risk:** a newer ESLint or typescript-eslint can add or change rules, so the lint results could differ slightly. The lint step already enforces zero warnings, so a rule change would show up immediately.

## 6. Proposed fix plan

The plan was derived from registry metadata. I did **not** run `npm audit fix`, even as a dry run, so no simulated result exists. Nothing below has been applied.

### Safe changes (lockfile only, expected)

1. Update the packages inside their existing ranges: `eslint`, `@typescript-eslint/parser`, `@typescript-eslint/eslint-plugin`, `typescript-eslint` and the transitive `@eslint/config-array`, `@typescript-eslint/typescript-estree`, `@typescript-eslint/utils` and `@typescript-eslint/type-utils`. Use `npm update` for the named packages, or `npm audit fix` without `--force`, after approval.
2. Confirm that only `package-lock.json` changed, and that `package.json` is untouched.
3. Verify:
   - `npm ls minimatch` shows only 11.x.
   - `npm audit` reports 0 vulnerabilities.
   - `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run test:run`, `npm run build`, `npm run check:build`, `npm run check:static`, `npm run test:inventory` and `npm run test:e2e` all pass.
4. Review the lockfile diff for unrelated version bumps before committing.
5. Rollback: revert the lockfile commit and run `npm ci`.

### Potentially breaking changes

None are required. If a future update to ESLint or typescript-eslint changes a rule enough to fail the lint step, fix the code or pin the earlier minor version. Do not use `npm audit fix --force`.

## 7. What was not verified

- The Cloudflare build log itself. The summary of 9 moderate findings was reported by the project owner, and it matches the local `npm audit` output.
- The Node.js version and install command (`npm ci` or `npm install`) used by the Cloudflare build.
- Whether Cloudflare also builds branches or pull requests, which would decide whether anyone other than the maintainers could change the lint configuration.
- The result of applying the fix. The plan has not been executed.

## 8. Recommendation

**SCHEDULE FIX.**

- **Not FIX NOW:** the deployed site is unaffected, nothing in production uses the vulnerable code, and the owner asked to preserve the current production baseline. There is no reason to change the lockfile before the next planned release.
- **Not ACCEPT:** the fix is small, within the current version ranges and has no expected breaking changes. Applying it removes the warning from every install and Cloudflare build, and keeps future audits clean.
- **Suggested timing:** apply option A in a separate, small commit before or together with the next release, after running the full verification in section 6.
- **Priority:** low to medium.
