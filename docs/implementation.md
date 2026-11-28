# WxVector implementation

## Model data

| Adapter | Source | Fields and time coverage |
| --- | --- | --- |
| HRRR | NOAA Open Data, `noaa-hrrr-bdp-pds`, CONUS surface product | Native composite reflectivity, QPF, SBCAPE/CIN, 90-hPa MLCAPE, 0–1 and 0–3 km SRH, 0–6 km shear magnitude, 2–5 km maximum UH, 2 m temperature/dewpoint, 10 m wind speed, MSLP, 500 hPa height and wind speed. Hourly inventory. |
| HRRR imagery | IEM `hrrr::REFD` and `hrrr::REFP` TMS | Quarter-hourly simulated reflectivity and precip-type imagery through +18 h for the latest IEM-verified run. Explicit timestamp in tile keys. IEM WMS was evaluated, and TMS was selected for pan/zoom and independent tile caching. No native point queries on these tiles. |
| RRFS | NOAA Open Data, `noaa-rrfs-ops-pds`, CONUS `2dfld.3km.subh` | Composite reflectivity, QPF, temperature, dewpoint, wind speed, and sea-level pressure. Quarter-hourly, with forecasts through the last published frame. Each hourly file holds four forecast times. f001 contains +15, +30, +45 and +60 min as verified in its index. Byte-range selection checks the specific lead. |
| REFS | NOAA Open Data, `noaa-rrfs-ops-pds`, CONUS `ensprod/…prob` | Neighborhood REFC >40 dBZ, 90-hPa MLCAPE >1000 J/kg, neighborhood 2–5 km UH >75 m²/s², and neighborhood QPF >1 in. Provider-encoded percentages. |
| GFS | NOAA Open Data, `noaa-gfs-bdp-pds`, atmospheric 0.25° GRIB2 | Composite reflectivity, QPF, SBCAPE/CIN, 0–3 km SRH, temperature, dewpoint, wind speed, MSLP, and 500 hPa height and wind speed. Available leads depend on run and forecast range. |

Sources: [NOAA HRRR](https://registry.opendata.aws/noaa-hrrr-pds/), [GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/), [RRFS/REFS](https://registry.opendata.aws/noaa-rrfs-ops/), [NWS SCN 26-48](https://forecast.weather.gov/product.php?format=TXT&glossary=1&issuedby=WSH&product=PNS&site=RNK&version=1), [IEM HRRR GIS](https://mesonet.agron.iastate.edu/GIS/model.phtml).

NODD listings, .idx files, and representative GRIB ranges respond to unauthenticated browser-origin requests. The browser reads the index first and requires HTTP 206 for field retrieval. A distinct next offset handles multi-field messages. The worker checks the selected cycle and index lead and decodes native GRIB2 with the MIT-licensed `@azohra/meteo.grib`. Tests used native complex spatial differencing and simple packing. A small JPEG 2000 decoder is available for supported codestreams, though it was not needed for the verified feeds. NOMADS production URLs returned HTTP 403 from the development environment. The app uses confirmed AWS objects.

Model processing uses a worker, then transfers typed arrays to the main thread. The WebGL layer uses the source projection, a subdivided Mercator mesh, nearest texture filtering, and a palette texture. The model popup samples a native grid cell and reports its coordinates. Each frame keeps the data source's grid, missing values, unit conversions, and valid time. QPF uses the shortest accumulation interval ending at the selected valid time when an index offers more than one, and displays the interval. Wind and shear show vector magnitude and are converted to knots. Dual pane synchronizes center, zoom and bearing. The second model pane requires an exact valid-time match. The radar comparison is the latest observed IEM mosaic with unknown composite time. Model forecasts and observed radar retain separate labels.

Run discovery checks published objects, including still-growing runs. Manual runs stay pinned while available. Parameter changes preserve the run and valid time where the product permits. Adjacent native forecast hours are preloaded with a 66 MiB decoded-frame cache. Forecast requests are canceled when the selection moves away. Loop speed depends on network and decode time for a cold cache. GFS has a coarser world grid and uses its provider's forecast cadence.

## Radar and device behavior

Public Unidata Level II archive `unidata-nexrad-level2` uses `YYYY/MM/DD/ICAO/` in us-east-1. Complete volumes are CORS accessible. The observed KHDC V06 volume at 13:08:19Z on November 28 was 5,208,143 bytes, published at 13:13:14Z, and downloaded in 4.38 s on the command-line probe. Publication lag was 4 min 55 s from the filename's volume start. The archive is not a partial-volume streaming feed. Current samples also downloaded for KMOB, KLCH, and KDGX. No current KLIX volume was found, and KLIX was absent from the live NWS WSR-88D catalog. TDWR TMSY V08 and Level III MSY TV0 were listed but remain outside the supported Message 31 browser pipeline. KHDC Level III N0B, N0G, NVL, and NVW were listed. A representative N0B object downloaded with CORS. These listings alone do not establish full Level III or TDWR support. NOAA's MRMS index lists the desired MultiSensor QPE intervals, but the tested index had no cross-origin response header.

The Level II worker uses MIT-licensed `nexrad-level-2-data` with pinned patches to retain raw gate codes, correct signed first-gate range and site elevation, and bundle BZip2 WebAssembly. Code 0 is below threshold and code 1 is range folded. Valid codes convert with (code − offset) / scale. The GPU samples radial geometry and integer gate positions. Gate tap uses measured radial azimuth/elevation, native gate ranges, and a standard 4/3 effective Earth radius. Beam center height is reported MSL using the volume block's ground elevation plus feedhorn height. SRM subtracts the beam-projected user-supplied horizontal motion toward a true bearing. Velocity is not dealiased by the app.

The IEM mosaic latest alias remains available. Tested tiles were valid PNG responses with a five-minute HTTP cache and no scan timestamp. The observed rectangular discontinuity's cause was not established. A fresh tile request does not imply a fresh mosaic composite. A timestamped diagnostic event and matching raw tiles would be needed to isolate the discontinuity.

The Vite build emits the commit revision in `build.json` and a versioned service worker with a precached application shell. Users rely on browser networking for map and weather data. A new worker activates after old controlled tabs close, avoiding forced reload during use. Physical iOS installation, iOS cache limits, thermal behavior, and performance still need validation.

Sources: [Unidata NEXRAD](https://registry.opendata.aws/noaa-nexrad/), [NOAA Message 31 ICD](https://www.roc.noaa.gov/public-documents/icds/2620002W.pdf), [NWS radar station API](https://api.weather.gov/radar/stations), [IEM radar](https://mesonet.agron.iastate.edu/current/radar.phtml), [NOAA MRMS distribution](https://mrms.ncep.noaa.gov/data/2D/).

## Validation snapshot

On November 28, 2026, independent ecCodes results matched the decoded model fields tested near 30.3°N, 90.1°W. The HRRR 12Z F01 2 m temperature was 286.681213 K (56.36 °F) at native cell 422104. RRFS 10Z +15 min composite reflectivity was −20 dBZ at that cell. The test also checked HRRR composite reflectivity, SBCAPE, QPF, and REFS reflectivity/CAPE probabilities.

A Chromium desktop browser at mobile viewport sizes loaded and sampled the 1799 × 1059 HRRR grid. Sampled request sizes were roughly 0.40 MB for composite reflectivity and 1.24–1.26 MB for temperature. On the test connection, the observed HRRR requests and index handling took roughly 0.14–0.44 s, and decode plus grid preparation roughly 0.13–0.25 s. The recorded KHDC browser test retrieved 5.53 MB and took about 2.13 s to prepare a reflectivity frame, including 1.69 s for decode. These are desktop development measurements. They exclude native iOS frame rate, GPU memory, and cold network conditions.

## Costs and remaining work

The app uses public data and the existing public-repository GitHub Pages workflow, with no metered backend or paid subscription. GitHub Pages has a soft 100 GB/month bandwidth limit for this site. Public atmospheric fields are downloaded directly from upstream and never transit Pages. See [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

Next: validate profiles and hodographs using efficient native subsets. Expand the RRFS pressure-level and severe parameter inventory, wind direction display, and derived STP validation. Improve smoothness for long loops and verify real-device PWA behavior. Native Level II radar/model comparison, Level III and TDWR rendering, warning overlays, and the other requirements remain in the roadmap.
