# AegisGate Landing Page

Landing page for **AegisGate** — a multi-tenant API security gateway and reverse proxy for microservices, providing centralized authentication, rate limiting, request filtering, SSRF protection, response caching, upstream failure isolation and asynchronous security telemetry.

## Links

- **Live Dashboard**: [aegis-gate.vercel.app/#/dashboard](https://aegis-gate.vercel.app/#/dashboard)
- **Main AegisGate Repository**: [github.com/RohitSirvi898/AegisGate](https://github.com/RohitSirvi898/AegisGate)
- **Landing Page Repository**: [github.com/RohitSirvi898/AegisGate_Landing_Page](https://github.com/RohitSirvi898/AegisGate_Landing_Page)
- **Phase 8 Local Verification Report**: [Improvements/PHASE_08_ACCEPTANCE_REPORT.md](https://github.com/RohitSirvi898/AegisGate/blob/c874976/Improvements/PHASE_08_ACCEPTANCE_REPORT.md)

## Architecture & Entry Point

The production landing page is implemented entirely in [`index.html`](index.html) using static HTML, CSS, vanilla JavaScript and Canvas. Vite (`vite.config.js`) builds `index.html` directly into `dist/index.html`.

A single canonical `PIPELINE_STAGES` configuration in `index.html` drives:

- The nine-stage data-plane ledger
- The simulated Canvas traffic corridor (gate numbering, labels, positions, cache-hit stage and denial scenarios)
- Synthetic request event log entries and counters

All traffic, counters, logs and dashboard readout numbers shown on the landing page are **simulated or illustrative**, not live production metrics.

### Tech Stack

- **Entry point**: Static HTML5, CSS3, ES2020+ JavaScript, HTML5 Canvas 2D
- **Build & Dev Server**: [Vite](https://vite.dev/) `8.2.x`
- **Linting**: [ESLint](https://eslint.org/) `10.8.x`
- **Fonts**: Barlow Condensed, Barlow, JetBrains Mono (Google Fonts)

### Unused Legacy Files & Dependencies

The previously unmounted React template (`src/`) containing obsolete descriptions has been removed, along with unused React/Tailwind dependencies and plugins from `package.json`, `vite.config.js`, and `eslint.config.js`. `package-lock.json` is kept synchronized with `package.json`.

## Prerequisites

- **Node.js**: `^20.19.0 || >=22.12.0` (required by the installed Vite `8.2.1`)
- **npm**: bundled with Node.js

## Local Development

```bash
# Install dependencies
npm install

# Start the local Vite dev server (default: http://localhost:5173)
npm run dev
```

## Build, Lint & Verification

```bash
# Lint JS/JSX files
npm run lint

# Build production bundle into dist/
npm run build

# Preview production build locally
npm run preview

# Run landing-page inline script & content regression checks
node scripts/verify-landing-page.mjs
```

## Author

**Rohit Sirvi** — [@RohitSirvi898](https://github.com/RohitSirvi898)

## License

No `LICENSE` file is currently present in this repository or in the reviewed AegisGate main repository. All rights remain reserved unless a license is explicitly added by the repository owner.
