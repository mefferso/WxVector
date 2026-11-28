# WxVector
Personal radar-first meteorological PWA. See [requirements and architecture](docs/requirements.md).
## v0.1 preview
MapLibre map, IEM national reflectivity mosaic, theme, opacity, GPS, saved map preferences and PWA shell. No native radar decoder yet. Latest mosaic alias does not provide verified scan timestamps. External map/radar sources require network access. SVG icon may not be honored by all iOS versions; PNG touch icons are a follow-up. Not operationally validated.
## Run
Serve this directory with a local HTTP server (e.g. python -m http.server 8000). GitHub Pages workflow deploys the static shell; select GitHub Actions as Pages source. No paid backend.
