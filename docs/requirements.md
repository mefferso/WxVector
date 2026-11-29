# WxVector requirements
Budget: $0 recurring costs. Priority: numerical weather prediction visualization with integrated observed radar. Independent, mobile-first interface for professional weather workflows. iPhone first, iPad/desktop, US initially.
Default view decision (owner, 2026-11-29): the app opens on Models. This supersedes the original radar-first framing — the owner's primary radar app remains RadarScope, and WxVector's differentiator is the model viewer; Radar stays a first-class section one tap away. First-run model coverage defaults to the central Gulf Coast region and the Performance cache profile.
## Selected scope
- Radar data: single-site NEXRAD, super-resolution Level II, Level III, national mosaic, TDWR.
- Products: REF, VEL, SRM, CC, echo tops, VIL/VIL density, MRMS 1/3/6/12/24-hour rainfall.
- Advanced radar: all available tilts, synchronized dual pane, portrait/landscape, gate interrogation, distance/bearing, beam height.
- Animation: automatic new scans, play/pause/step, slider, speed and duration, pause on latest, individual timestamps, latency.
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
3. Retain and refine observed radar. Improve Level II latency, Level III and TDWR product support, MRMS, native radar/model comparisons, and source health. Keep IEM mosaic available.
4. Operational overlays, then satellite, surface observations, and hydrology/AFDs.
5. Integrated release with field validation, customization, favorites, and device testing.

The current and historical project requirements above remain in scope. NWS Service Change Notice 26-48 made RRFS and REFS operational effective November 3, 2026 and retired HREF with NAM, SREF and HiresW. WxVector uses live inventories to establish which cycles and forecasts are actually published.

[Implementation status, scientific conventions, and source details](implementation.md)
