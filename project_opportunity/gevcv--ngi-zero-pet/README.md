# ClimateViewer3D — NGI Zero PET

## Fit Assessment

ClimateViewer3D (fork of God's Eye View integrating ClimateViewer 3D functionality) contributes to NGI's 'data sovereignty' and 'local-first software' themes. The app runs entirely in-browser with localhost server — no cloud backend, user data never leaves the machine unless user adds API keys. All geospatial data sources are public (OpenSky, AISStream, CelesTrak, NASA FIRMS, USGS, OSM). However, it's a consumer application, not internet infrastructure. NGI Zero PET prioritizes protocol/library contributions over end-user apps. This edge reframes ClimateViewer3D as a reference implementation of local-first geospatial data integration — demonstrating how public data streams can be fused without central collection.

## Ultimate Potential

ClimateViewer3D becomes a reference architecture for local-first geospatial data integration: a portable, privacy-preserving platform where every public Earth-signal (satellite, ships, aircraft, fires, floods) is fused into a single, auditable reality. The ClimateViewer 3D integration adds high-resolution climate and ecosystem data layers — storms, ocean heat, vegetation indices, air quality — alongside existing transportation and satellite feeds. The voice-controlled AI agent becomes the universal interface to the planet: "what's the flood risk along this coast?" or "how has vegetation changed in this region since 2020?" Local-only execution means privacy-preserving climate exploration — no data leaves the browser. For NGI Zero PET, the compelling story is not just a visualization tool but a reference implementation of data sovereignty: a protocol that proves public geospatial data can be fused without central collection, with user-controlled keys and no telemetry.

## Progress

- 2026-11-01: Edge created. Strength 0.55.
- 2026-11-02: Refined profile — project renamed from Gevcv to ClimateViewer3D; reframed as local-first geospatial data integration.

## Blockers

- Not a protocol or library — NGI prefers reusable components (data-fusion library, federated annotations).
- No federated/multi-user sync (share links are static snapshots).
- Cesium ion dependency for 3D tiles (commercial, not open).
