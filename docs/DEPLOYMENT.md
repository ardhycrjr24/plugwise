# PlugWise Deployment Guide

## Overview

PlugWise is a frontend-only single-page application. `npm run build` produces a `dist/` directory of plain static files. Deploying PlugWise means serving that directory from any static file host or CDN.

- No backend, database, serverless function, or environment variable is needed.
- Routing uses the URL hash (`#/dashboard`, `#/appliances`, `#/simulator`, `#/scenarios`, `#/settings`), so **no rewrite or redirect rules are needed** (decision D-8).
- All user data stays in the visitor's browser (LocalStorage). The PlugWise application code never sends it to the host. Scripts that the host injects are outside the application's control (open item B1, see below).

For local development see [DEVELOPMENT.md](./DEVELOPMENT.md). For the code structure see [ARCHITECTURE.md](./ARCHITECTURE.md).

## Prerequisites

- Node.js matching the `engines` field in `package.json`: `^22.22.2 || ^24.15.0 || >=26.0.0`
- npm (bundled with Node.js)

## Build

```bash
npm ci
npm run build
```

`npm run build` runs `tsc && vite build`. A type error or build error exits with a non-zero code. No `.env` file is needed.

Expected `dist/` contents (measured at the time of writing):

```
dist/
├── index.html
└── assets/
    ├── index-<hash>.css
    └── index-<hash>.js
```

## Verify the build

```bash
npm run check:build
```

This runs two checks:

- `npm run check:bundle` ([scripts/check-bundle-size.mjs](../scripts/check-bundle-size.mjs)): the JavaScript that `dist/index.html` loads at start-up must be at most 350 KB gzip (1 KB = 1000 bytes). At the time of writing it is about 211 KB gzip.
- `npm run check:dist` ([scripts/check-dist-files.mjs](../scripts/check-dist-files.mjs)): `dist/` may contain only static HTML, JavaScript, CSS, font, image, and JSON files. Server entry points, serverless function files, source maps, and host configuration files such as `_redirects` are rejected.

`npm run test:inventory` ([scripts/check-test-inventory.mjs](../scripts/check-test-inventory.mjs)) checks the test inventory without running any test. It confirms that the required test files exist, that Vitest (node and dom projects) and Playwright (chromium) collect them, and that Properties 1-48 are each tagged once with `numRuns` of at least 100. It lists tests only.

A slower check proves that the build works as plain static files:

```bash
npm run check:static
```

[scripts/check-static-serve.mjs](../scripts/check-static-serve.mjs) runs `npm ci` (this deletes and reinstalls `node_modules/`; set `PLUGWISE_STATIC_SKIP_INSTALL=1` to skip it for a partial local run), builds with no `.env` file, serves `dist/` with a plain Node server that has no rewrite rules, loads every hash route directly and after a reload in Chromium, and fails on any request to another origin or any non-`GET` request. It also checks that every static class name under `src/` matches a selector in the built CSS, and that a type error or a build error makes `npm run build` exit non-zero. It needs Chromium (`npx playwright install chromium`). It is not part of `check:build`, which stays fast.

To try the production build locally:

```bash
npm run preview
```

The end-to-end tests use `npm run preview -- --port 4173 --strictPort` (see [playwright.config.ts](../playwright.config.ts)). Run them with `npx playwright install chromium` once, then `npm run test:e2e`.

## Deploying to static hosting

Generic steps for any static file host or CDN:

1. Run `npm ci` and `npm run build` (locally or in the host's build step).
2. Upload the **contents** of `dist/` so that `index.html` is served at the site root.
3. Do not add rewrite, redirect, or single-page-app fallback rules. They are not needed.
4. Keep host-provided analytics and script injection disabled (see the next section).
5. Work through the [post-deploy checklist](#post-deploy-checklist).

If the host builds the project itself, use these generic settings:

| Setting          | Value                          |
| ---------------- | ------------------------------ |
| Build command    | `npm run build`                |
| Output directory | `dist`                         |
| Node version     | A version allowed by `engines` |

Cloudflare Pages, Netlify, Vercel, and GitHub Pages are examples of static hosts that can serve such a directory. **This repository does not configure, test, or verify deployment to any named host.** No host configuration files are included, and `check:dist` rejects `_redirects` and `_worker.js`.

### Base path

`vite.config.ts` does not set `base`, so Vite uses its default of `/`. The built `dist/index.html` therefore references its files with root-absolute URLs (`/assets/index-<hash>.js`, `/assets/index-<hash>.css`). Consequences:

- Deploy PlugWise at the **root of a domain or subdomain**.
- Serving it from a sub-path (for example `https://example.com/plugwise/`) would break the asset URLs. This repository does not support or test that setup. It would need a `base` change in `vite.config.ts` and a rebuild, which is outside this guide.
- `index.html` links `/favicon.svg`, and the repository provides it as `public/favicon.svg`, which Vite copies into `dist/`. A browser may still request `/favicon.ico` on its own, and the host may answer 404 or return the app's `index.html`. This does not affect the app. The favicon on the production site has not been verified yet, because this change is not deployed.

### Caching (recommendation)

The repository configures no cache headers. Files in `assets/` have content hashes in their names, so a host may cache them for a long time. `index.html` has no hash, so it should be revalidated on each visit so that users receive new asset names after an update.

## Host analytics and script injection must stay disabled

Host-provided analytics and script injection **must remain disabled** for every PlugWise deployment (requirement 32.10, decision D-12). This includes, for example:

- Cloudflare Web Analytics and its automatic beacon injection
- any other host or CDN feature that adds analytics, tracking, or scripts to the served HTML
- edge or worker script injection
- tag managers

PlugWise's application code contains no analytics, telemetry, or tracking code. Open item B1: a Cloudflare Web Analytics beacon was observed in production responses for the hosted demo, and its configuration is unresolved (see [SUBMISSION.md](SUBMISSION.md)). The statements below describe the repository build, not the hosted site. While running, it sends only same-origin `GET` requests for its own static files, and it sets no cookies. The test [tests/e2e/privacy.spec.ts](../tests/e2e/privacy.spec.ts) checks this against the production build, and `npm run check:build` checks the shape of `dist/`. PlugWise sends no application data and no analytics. Any static host or CDN can still see normal HTTP request metadata for the files it serves (IP address, user agent, requested URLs, timestamps) in its own logs. Application data in LocalStorage is never sent. A host that injects its own script would send data to a third party and break this guarantee, even though the repository's code is unchanged.

### How to verify after deploying

1. Open the site, then view the page source. The `<head>` should contain only the PlugWise module script (`/assets/index-<hash>.js`) and stylesheet (`/assets/index-<hash>.css`), with no additional `<script>` or `<link>` tags added by the host.
2. Open the browser's network tab in a private window with extensions disabled, and reload. The app itself sends only same-origin `GET` requests for its own static files (`index.html`, the one JS file, and the one CSS file). Ignore requests the app does not control, such as the browser's own favicon probe or extension traffic. Any request to another origin started by the page, or any request that is not `GET`, is a failure.
3. Check that the site sets no cookies.

If anything else appears, disable the host feature that adds it.

## Data and privacy notes

- PlugWise stores appliances, settings, and scenarios in the visitor's browser LocalStorage under the keys `plugwise:snapshot` and `plugwise:snapshot-backup`.
- Data is per browser and per origin. It is not shared between devices or between different domains.
- Clearing site data in the browser deletes the user's PlugWise data. Users can back it up with the app's JSON export.
- Opening PlugWise in several tabs of the same browser is handled by the app's cross-tab change detection (requirement 40), which protects against silently overwriting another tab's data.
- The PlugWise application code never sends user data to the host or anywhere else (host-injected scripts are the separate open item B1). It has no accounts and no backend. The host and any CDN in front of it can still see ordinary HTTP request metadata for the static files they serve (IP address, user agent, requested URLs, timestamps) and may keep it in their logs.

## Security headers (optional)

Response headers such as a `Content-Security-Policy` can be added by the host. **The repository does not configure any, and this guide does not prescribe a policy.** One fact that is relevant if you write one: the built `dist/index.html` contains no inline scripts, only one external module script (`/assets/index-<hash>.js`) and one stylesheet. Test any policy against the production build, including the charts, before relying on it.

## Post-deploy checklist

- [ ] The site root serves `index.html`, and the app shows the Dashboard.
- [ ] Opening `/#/appliances`, `/#/simulator`, `/#/scenarios`, and `/#/settings` directly works, and so does a browser reload on each.
- [ ] No rewrite or redirect rules are configured.
- [ ] Host analytics and script injection are disabled, and the checks in [How to verify after deploying](#how-to-verify-after-deploying) pass.
- [ ] Verify: no cookies are set and the page makes no requests to origins other than the hosting origin. Current status: not passing. The production site returns a Cloudflare Web Analytics beacon (open item B1), so this check fails until B1 is resolved and re-verified.
- [ ] Data survives a page reload (add an appliance, reload, and confirm it is still there).

## Limitations

PlugWise shows **estimates** calculated from user-provided inputs. It does not measure electricity, does not connect to meters or utility accounts, and does not predict an official electricity bill. Actual appliance power draw may differ from nominal ratings. Estimated savings are not realized savings.

## Updates and rollback

- An update is a new build uploaded over the old `dist/`. Rolling back means uploading a previous build.
- Because `assets/` files have hashed names, keep the old `assets/` files available briefly during an update if the host uploads files one at a time, so open tabs do not request missing files.
- Stored data carries a schema `version` (currently `"1.0"`). The migration registry in `src/repositories/migrations.ts` is empty because `"1.0"` is the first version. Users keep their LocalStorage data across deployments of the same schema version.
