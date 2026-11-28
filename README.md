# WxVector

Model forecasts and observed radar in a mobile-first PWA for the United States. Open [WxVector](https://mefferso.github.io/WxVector/).

- **Models** opens the map with HRRR, RRFS, REFS, or GFS. Pick a published run, select a field, browse forecast valid times, and tap native model grids for values. Expand **Legend** to see the selected field's scale. A comparison pane uses the primary forecast's exact valid time when a matching frame is published.
- **Radar** opens the IEM national mosaic or an individual WSR-88D site. Tap a station marker or search by identifier or location. Site mode supports Level II REF, VEL, CC, and derived SRM. Distinct cuts, including repeated low-elevation sweeps, appear when the moment is present.
- **Install on iPhone or iPad** through Safari → Share → Add to Home Screen. The app shell has a service worker and Apple touch icon. Live map and weather data require network access. Physical iOS installation and GPU performance still need testing.

## Develop and verify

Use Node.js 24 and npm. `npm ci` installs pinned dependencies and applies the Level II decoder compatibility patch. Run `npm test` and `npm run build`. Serve `dist/` on localhost to test the production app and service worker. GitHub Actions validates pull requests and builds and deploys main to GitHub Pages.

WxVector uses public datasets and static hosting. It provisions no paid infrastructure and uses no accounts, API keys, or public CORS proxies to retrieve weather data.

[Requirements and roadmap](docs/requirements.md) · [Data sources, architecture, and validation](docs/implementation.md)
