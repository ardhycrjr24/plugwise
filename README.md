# PlugWise — Electricity Cost Simulator

**Understand your energy. Control your costs.**

**Live demo:** <https://plugwise.anakterubuk.tech>

In the browser tab and inside the app, the title is "PlugWise - Electricity Consumption Calculator".

PlugWise is a lightweight electricity consumption calculator and scenario simulator. It shows how your household appliances contribute to estimated electricity consumption and estimated cost, and lets you try alternative usage before you change anything at home.

> **Estimates only.** PlugWise is not a measuring tool. All results are **estimates** based on the values you enter. They are **not an official electricity bill**. Actual appliance power draw may differ from nominal ratings, and **estimated savings may differ from actual realized savings**. PlugWise does not promise any savings.

![License](https://img.shields.io/badge/license-MIT-blue)
![React](https://img.shields.io/badge/React-19.3-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue)

## Screenshots

Captured from the production build (`npm run build`) in Chromium at 1280 × 800, with the built-in sample appliances and the example tariff of Rp1.500 per kWh.

| Dashboard                                    | Appliances                                          |
| -------------------------------------------- | --------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Appliances](docs/screenshots/appliances.png)      |
| **Simulator** (sample data, no changes yet)  | **Scenarios** (saved scenario compared to baseline) |
| ![Simulator](docs/screenshots/simulator.png) | ![Scenarios](docs/screenshots/scenarios.png)        |
| **Settings**                                 |                                                     |
| ![Settings](docs/screenshots/settings.png)   |                                                     |

## Features

PlugWise has five pages: Dashboard, Appliances, Simulator, Scenarios and Settings.

- **Dashboard**: total estimated energy and cost, the highest estimated consumer, a consumption ranking, a breakdown by category, and charts with text alternatives.
- **Appliance management**: add, edit, delete and duplicate appliances, with validation of every field.
- **Cost estimation**: estimated cost from a tariff and billing period you configure.
- **What-if simulator**: change hours per day, days per period, quantity or inclusion for any appliance and compare the result with your saved data. Your saved appliances are not changed.
- **Scenario comparison**: save simulations as named scenarios, compare them with the baseline, open them again in the Simulator, rename or delete them.
- **Local persistence**: data is saved automatically in your browser's LocalStorage.
- **JSON export and import**, and a reset to the sample data.
- **Accessible, responsive layout**: keyboard operation, labelled controls, and a compact bottom navigation below 768 px.

## Usage

1. Open PlugWise. On the first visit it loads three sample appliances (AC, Laptop, LED lamp) and an example tariff so you can explore right away.
2. On **Settings**, enter your own tariff per kWh and billing period. The example tariff is not an official tariff.
3. On **Appliances**, edit or delete the samples and add your own appliances with their power rating (W), hours per day, days per period and quantity.
4. Read the totals, ranking and charts on the **Dashboard**.
5. On the **Simulator**, change usage values and compare the estimated energy and cost with your baseline. Use **Save as new scenario** to keep a plan.
6. On **Scenarios**, compare saved plans with the baseline.
7. On **Settings**, export your data to a JSON file regularly, import a file you exported earlier, or reset to the sample data.

### Worked example (from the sample data)

With the example tariff of Rp1.500 per kWh and a 30-day period, the three sample appliances use an estimated **138,60 kWh**, an estimated cost of **Rp207.900**. Reducing the AC from 8 to 4 hours per day in the Simulator gives an estimated **78,60 kWh** and an estimated cost of **Rp117.900**: an estimated difference of **-60,00 kWh** and **-Rp90.000** (**-43,3%**). PlugWise displays numbers in Indonesian format (`id-ID`).

## Calculation reference

All figures are estimates based on the values you enter.

```
Estimated energy (kWh) = (Power (W) × Hours per day × Days × Quantity) / 1000
Estimated cost         = Estimated energy (kWh) × Tariff per kWh
```

Example for the sample AC (500 W, 8 hours per day, 30 days, quantity 1):

- Estimated energy = (500 × 8 × 30 × 1) / 1000 = **120 kWh**
- Estimated cost at Rp1.500 per kWh = 120 × 1.500 = **Rp180.000** (estimated cost)

## Getting started

### Prerequisites

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` (the `engines` field in `package.json`)
- npm 10 or later. This is the npm version bundled with Node.js 22 and later. No tool in `package.json` requires a newer one.

### Installation and development

```bash
git clone https://github.com/ardhycrjr24/plugwise.git
cd plugwise

# Install dependencies (uses package-lock.json)
npm ci

# Start the development server
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser (the Vite default port).

### Production build

```bash
npm run build     # type-check, then create the production build in dist/
npm run preview   # serve the production build locally
```

`dist/` contains only static files. PlugWise needs no backend, database or environment variables. See the [Deployment Guide](docs/DEPLOYMENT.md) for static hosting.

### Tests

```bash
npm run test:run  # unit and integration tests once, with coverage
npm run test:e2e  # end-to-end tests (Playwright)
```

The end-to-end tests need a browser engine. Install it once before the first `npm run test:e2e`:

```bash
npx playwright install chromium
```

`npm run test:e2e` runs Chromium only. To also run Firefox and WebKit, install them (`npx playwright install firefox webkit`) and set `PW_ALL_BROWSERS=1`. The e2e run builds the app and starts its own preview server on port 4173.

### All commands

```bash
# Development
npm run dev              # Start dev server
npm run build            # Type-check and build for production
npm run preview          # Preview production build

# Code quality
npm run typecheck        # Type-check source and tests
npm run lint             # Run ESLint
npm run lint:fix         # Fix ESLint issues
npm run format           # Format src/ with Prettier
npm run format:check     # Check formatting of src/

# Testing
npm test                 # Vitest in watch mode
npm run test:quick       # Run tests once, without coverage
npm run test:run         # Run tests once, with coverage
npm run test:ui          # Open Vitest UI
npm run test:e2e         # Run Playwright E2E tests

# Build checks (after npm run build)
npm run check:build      # Bundle size and dist file checks
npm run check:static     # Check that dist/ is served correctly as static files
npm run test:inventory   # Check the test inventory (lists tests, does not run them)
```

## Technology stack

- **React 19.3**: UI framework
- **TypeScript 5.6**: type-safe development (strict mode)
- **Vite 8.3**: build tool
- **Tailwind CSS 4.3**: utility-first styling
- **Lucide React**: icons
- **Recharts 3.10**: charts
- **Vitest 5.1**: unit and integration tests
- **Playwright 1.65**: end-to-end tests

The calculation logic is a set of pure TypeScript functions in `src/domain/`, independent of React and browser APIs.

## Project structure

```
plugwise/
├── src/
│   ├── app/              # Application layer (contexts, hooks, routing)
│   ├── components/       # React components
│   ├── domain/           # Business logic (models, calculations, validation)
│   ├── hooks/            # Shared React hooks
│   ├── lib/              # Utility functions
│   ├── pages/            # Page-level components
│   ├── repositories/     # LocalStorage data access
│   ├── services/         # Workflows (startup, persistence, import/export)
│   └── styles/           # Global styles
├── tests/
│   ├── unit/             # Unit tests
│   ├── integration/      # Integration tests
│   ├── e2e/              # End-to-end tests
│   └── support/          # Shared test helpers
├── scripts/              # Build checks
└── docs/                 # Documentation and screenshots
```

## Privacy and data storage

PlugWise performs its electricity calculations locally in the browser and stores user scenarios in browser LocalStorage. However, the production site currently returns a Cloudflare Web Analytics beacon. Its configuration is still under investigation. We have not established that this beacon accesses LocalStorage contents, and we do not claim that the hosted site is free of analytics or third-party telemetry.

- **Application architecture**: PlugWise is frontend-only. Calculations and storage happen in the browser, and the application code contains no analytics code.
- **Hosting layer**: a Cloudflare Web Analytics beacon was observed in production responses. It is not part of this repository, and its configuration is unresolved (open item B1 in [SUBMISSION.md](docs/SUBMISSION.md)). Builds you host yourself do not include it unless your host adds one.
- **Stored in your browser**: your data is kept in this browser's LocalStorage under the keys `plugwise:snapshot` and `plugwise:snapshot-backup`.
- **Cookies**: the PlugWise application sets no cookies. The hosting layer is outside the application's control.
- **No accounts**: use it immediately without registration.

Browser storage has limits:

- Data belongs to one browser profile and one site address (origin). It is not synced between devices or browsers.
- You or your browser can clear it. Private browsing windows may not keep it.
- **Export your data regularly** (Settings → Export) so you always have a copy.

### Automatic backup of unreadable data

If PlugWise finds saved data it cannot read, it first copies that data to a backup before loading the sample data. This backup has limits:

- There is one backup copy only, kept in this browser under a separate LocalStorage key (`plugwise:snapshot-backup`).
- The MVP has no control to download or restore it.
- It can be read only with the browser's developer tools.
- A later unreadable value overwrites it.
- Browser storage can be cleared, so export your data regularly. Do not rely on the backup.

### Recovery screen

If saved data is unreadable and cannot be backed up, PlugWise leaves the saved data in place and shows a recovery screen. The screen has one action, **Load Demo Data**, which loads the sample data in memory only. PlugWise saves nothing until you reload the page.

## MVP scope

Included:

- Appliance create, edit, delete and duplicate
- Estimated energy consumption and estimated cost with a configurable tariff
- What-if simulator and scenario comparison
- Charts
- Local data persistence
- JSON import/export and reset to the sample data

Not included:

- Measuring real electricity use
- Smart meter or IoT integration
- Access to electricity provider accounts
- User accounts or authentication
- Cloud synchronization
- AI recommendations
- Real-time monitoring

## Testing and known limitations

**Automated testing (latest regression run).** 97 test files with 3,789 unit and integration tests (Vitest) passed, with 100% coverage of the calculation domain. Overall coverage: statements 98.08%, branches 94.79%, functions 99.27%, lines 98.47%. 120 end-to-end tests (Playwright) passed in Chromium against the production build. The test inventory lists 48 property tags across 70 files. Firefox and WebKit were not part of the latest regression run. Earlier WebKit runs of the responsive, accessibility and cross-tab suites passed, but they are not part of this result.

**Manual testing (2026-11-28, by the project owner).** The main workflow ran with zero console errors in Google Chrome 158 and Safari 27.0 on macOS 27.0, and in Safari on an iPhone 11 with iOS 27.2. Keyboard navigation of all pages, a 390 × 844 viewport and 200% browser zoom were checked in Chrome and Safari.

**Not yet verified:**

- Microsoft Edge, Mozilla Firefox and Chrome for Android have not been tested, nor previous major versions of the tested browsers.
- A fix for focused controls being partly covered by the bottom navigation in Firefox is applied but not verified in Firefox.
- The VoiceOver screen-reader check was done as a general pass, not item by item; several dialogs, Safari's text-only zoom and the largest iPhone text size were not checked manually.
- PlugWise does not claim full WCAG 2.2 AA conformance or full cross-browser verification.

Deploy at the root of a domain or subdomain; hosting under a sub-path has not been tested.

Details: [release readiness](docs/RELEASE_READINESS.md), [browser matrix](docs/browser-matrix.md), and the [accessibility audit](docs/accessibility-audit/2026-11-28.md).

## Documentation

- [Product Requirements Document](docs/PlugWise_PRD.md)
- [Architecture Documentation](docs/ARCHITECTURE.md)
- [Development Guide](docs/DEVELOPMENT.md)
- [Deployment Guide](docs/DEPLOYMENT.md): static hosting, plus the `check:build` and `check:static` checks
- [Release readiness](docs/RELEASE_READINESS.md)
- [Submission checklist](docs/SUBMISSION.md)

## Contributing

Contributions are welcome. Please read the [Development Guide](docs/DEVELOPMENT.md) before submitting a pull request.

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/your-feature`).
3. Make your changes.
4. Run the tests (`npm run test:run`).
5. Commit your changes (`git commit -m 'feat: describe your change'`).
6. Push the branch (`git push origin feature/your-feature`).
7. Open a pull request.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with [Kiro IDE](https://kiro.dev) for Kiroween 2026 Hackathon
- Category: Costume Contest (Haunted Energy Lab visual theme)
- Created from scratch during the hackathon period

## Support

- Open an issue for bug reports or feature requests.
- See the documentation above for usage and deployment guides.

## Status

The MVP described above is implemented. Further work is not scheduled.
