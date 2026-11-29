# WxVector requirements
Budget: $0 recurring costs. Priority: numerical weather prediction visualization with integrated observed radar. Independent, mobile-first interface for professional weather workflows. iPhone first, iPad/desktop, US initially.
Default view decision (owner, 2026-11-29): opens on Models, Gulf Coast coverage and Performance cache. Native Level II radar is retired in favor of a dedicated Soundings workspace; RadarScope is the primary radar application. Retain simulated reflectivity and observed mosaic comparison.
## Selected scope
- Observed radar: lightweight IEM mosaic for model verification only. Native radar archived in `archive/level2-radar`.
- Soundings: independent observed/forecast selection, Skew-T and hodograph, validated diagnostics; future profile comparison, animation, time-height sections and ensemble profiles.
- Satellite: GOES visible, GLM, CONUS and mesoscale sectors, animation.
- Hazards: NWS warnings, watches/advisories, tap details, SPC days 1–8 outlooks and tornado/wind/hail probabilities, MDs, watches, LSRs, WPC ERO/QPF, NHC tracks/cones.
- Models: HRRR, GFS, RRFS, REFS, legacy HREF access where useful, run selection, forecast hour animation, interactive model Skew-T/hodographs, observed soundings.
- Surface: METAR plots, temperature, dewpoint, wind/gusts, pressure.
- Map: dark/light, state/county/parish lines, major highways, cities, opacity, custom radar palettes, GPS/follow, favorite locations and radars.
- Tools: AFDs, USGS/NWPS gauges, river forecasts.
- Experience: installed PWA, iPad/desktop, persisted settings, configurable toolbar, favorite product combinations, gestures, fullscreen, source health.
## Roadmap

1. Core model viewer. HRRR, RRFS, REFS, and GFS with published run discovery, forecast valid-time controls, native grid interrogation, field-specific legends, and synchronized maps.
2. Expand model science. Add derived STP only after selecting and validating ingredients and formula. Broaden RRFS hourly/pressure-level products and REFS probabilities, wind vectors, upper-air analysis, vertical profiles, interactive Skew-T diagrams, and hodographs. Validate forecast cache and GPU use on real iOS hardware.
3. Expand dedicated sounding analysis: profile comparisons, forecast evolution, custom parcels and storm motion, time-height sections, subject to data and scientific validation.
4. Operational overlays, then satellite, surface observations, and hydrology/AFDs.
5. Integrated release with field validation, customization, favorites, and device testing.

The active scope above supersedes the historical radar roadmap. NWS Service Change Notice 26-48 made RRFS and REFS operational effective November 3, 2026 and retired HREF with NAM, SREF and HiresW. WxVector uses live inventories to establish which cycles and forecasts are actually published.

[Implementation status, scientific conventions, and source details](implementation.md)
