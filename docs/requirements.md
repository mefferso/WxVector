# WxVector requirements
Budget: $0 recurring costs. Priority: radar. Hybrid WeatherFront usability/professional tools. iPhone first, iPad/desktop, US initially.
## Selected scope
- Radar data: single-site NEXRAD, super-resolution Level II, Level III, national mosaic, TDWR.
- Products: REF, VEL, SRM, CC, echo tops, VIL/VIL density, MRMS 1/3/6/12/24-hour rainfall.
- Advanced radar: all available tilts, synchronized dual pane, portrait/landscape, gate interrogation, distance/bearing, beam height.
- Animation: automatic new scans, play/pause/step, slider, speed and duration, pause on latest, individual timestamps, latency.
- Satellite: GOES visible, GLM, CONUS and mesoscale sectors, animation.
- Hazards: NWS warnings, watches/advisories, tap details, SPC days 1–8 outlooks and tornado/wind/hail probabilities, MDs, watches, LSRs, WPC ERO/QPF, NHC tracks/cones.
- Models: HRRR, GFS, HREF, RRFS subject to availability, run selection, forecast hour animation, interactive model Skew-T/hodographs, observed soundings.
- Surface: METAR plots, temperature, dewpoint, wind/gusts, pressure.
- Map: dark/light, state/county/parish lines, major highways, cities, opacity, custom radar palettes, GPS/follow, favorite locations and radars.
- Tools: AFDs, USGS/NWPS gauges, river forecasts.
- Experience: installed PWA, iPad/desktop, persisted settings, configurable toolbar, favorite product combinations, gestures, fullscreen, source health.
## Roadmap
0.1 shell and mosaic; 0.2 native-resolution radar; 0.3 radar interaction/animation; 0.4 hazards and QPE; 0.5 satellite/obs; 0.6 models; 0.7 hydrology/AFDs; 1.0 integration and device validation.
## Architecture
Static GitHub Pages, MapLibre WebGL, browser-side data adapters. Prototype uses pinned CDN library and native ES modules; TypeScript/Vite may follow when radar modules warrant build tooling. No paid services or credentials. Keep data acquisition, decoding, rendering and UI separate. Test Unidata public Level II bucket CORS, latency, bandwidth and decoder correctness before promising native radar. IEM imagery is a mosaic preview, not raw gates; never infer exact gate values from colors. Latest alias is not a scan timestamp; use timestamped frames for animation. Level III products/TDWR availability varies. Use actual sweep angles, units, missing values and scan times. SRM requires explicit motion vector and sign convention. Beam height requires site elevation and refraction assumption. Check provider terms and source availability. No background radar processing or paid infrastructure assumed.
Sources: https://registry.opendata.aws/noaa-nexrad/ ; https://mesonet.agron.iastate.edu/GIS/ridge.phtml ; https://openfreemap.org/quick_start/ .
