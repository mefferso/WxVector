# WxVector

Model forecasts, sounding analysis, lightweight observed radar comparison, and official hazard outlooks in a mobile-first PWA for the United States. Open [WxVector](https://mefferso.github.io/WxVector/).

- **Models** opens the map with HRRR, RRFS (15-min and Hourly), REFS, or GFS. Pick a published run, select a field, browse forecast valid times, and tap native model grids for values. Fields include simulated reflectivity, QPF, CAPE/CIN, SRH, shear, UH, and fixed-layer STP (Thompson et al.). Expand **Legend** to see the selected field's scale. A comparison pane uses the primary forecast's exact valid time when a matching frame is published.
- **Soundings** — open the dedicated Soundings tab, tap a purple RAOB site dot for the latest observed sounding (IEM RAOB, SPC/IGRA data), or select a location, model, run and hour directly in Soundings (also available from the Models map) to get a native HRRR / RRFS Hourly Skew-T and hodograph with SB/ML/MU parcel traces and an indices table (CAPE/CIN, LCL/LFC/EL, shear, SRH, Bunkers motion, PWAT; effective-layer STP, SCP, and DCAPE are labeled provisional pending fuller validation). One case checked against MetPy agreed on surface-based CAPE within 0.4%.
- **Observed radar comparison** remains available via Model + radar mosaic. Native Level II radar is retired from the active application and preserved in `archive/level2-radar`.
- **Hazards** overlays official NOAA GIS layers on the same map: SPC Day 1–3 categorical outlooks, Day 1–2 tornado/wind/hail probabilities, Day 3 and Day 4–8 severe probabilities, mesoscale discussions, and active tornado/severe-thunderstorm watch areas; WPC Day 1–3 excessive rainfall outlooks and 24-h QPF; and NHC forecast positions, track, cone, and wind radii — requested only when a tropical cyclone is active. The panel groups layers by day/product with collapsible sections, per-section On/Off, a filter box, and an All off button. Tap a feature for its issue/valid times and details.
- **Obs** plots live surface observations (temperature, dewpoint, wind barbs/gusts, sea-level pressure) from Synoptic. This one feature needs a free Synoptic public token, entered once under Display & tools → API credentials and stored only in your browser on that device — never sent anywhere but Synoptic.
- **More** (Display & tools) holds the live-observations overlay toggle, opacity controls, API credentials, and Satellite (planned, currently disabled). The RAOB sounding-site toggle remains available in the Obs panel.
- **Install on iPhone or iPad** through Safari → Share → Add to Home Screen. The app shell has a service worker and Apple touch icon. Live map and weather data require network access. The point model sounding flow was confirmed working on the owner's iPhone on November 28, 2026; broader GPU/thermal performance under long loops is still being characterized.

## Develop and verify

Use Node.js 24 and npm. `npm ci` installs pinned dependencies and applies the Level II decoder compatibility patch. Run `npm test` and `npm run build`. Serve `dist/` on localhost to test the production app and service worker. GitHub Actions validates pull requests and builds and deploys main to GitHub Pages.

WxVector uses public datasets and static hosting. It provisions no paid infrastructure and uses no public CORS proxies to retrieve weather data. The only credential anywhere in the app is the optional, local-only Synoptic public token described under **Obs** above.

[Requirements and roadmap](docs/requirements.md) · [Data sources, architecture, and validation](docs/implementation.md)
