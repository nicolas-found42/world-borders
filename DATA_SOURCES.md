# Data attribution and limitations

The application code is licensed GPL-3.0-only. Bundled data is separately licensed
as listed below. No CShapes or other noncommercial-only data is a required part of
this bundle. UI icons are provided by lucide-react; locally served fonts come from
Fontsource (DM Sans and Manrope, SIL Open Font License).

## Historical Basemaps

- Author: André Ourednik and upstream contributors. Preserve the full credits in
  the [upstream project](https://github.com/aourednik/historical-basemaps).
- License: [GPL-3.0](https://github.com/aourednik/historical-basemaps/blob/master/LICENSE).
- Files: `snapshot-1880.geojson` (US, Mexico, Hawaii), `snapshot-1938.geojson`,
  `snapshot-1960.geojson`, `snapshot-2010.geojson`.
- Modifications: geographic/polity selection for the pilot; compact properties;
  common identity/color metadata;
  official replacement of the 1880 Canada and Newfoundland polygons.
- Coordinates are generalized world/continent-scale reference shapes. The
  upstream precision field is not treated as independent evidence of accuracy.
  These reference shapes are not a verified effective-control dataset.

## Natural Resources Canada

- Dataset: [Territorial Evolution of Canada, 1867 to 2003](https://open.canada.ca/data/dataset/e88ce995-b69a-4595-a752-bb06b061b5a3).
- Author: Natural Resources Canada / Government of Canada.
- License: [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- Service: [Political Divisions, layer 8](https://maps-cartes.services.geo.ca/server_serveur/rest/services/NRCan/territorial_evolution_en/MapServer/8).
- Files: Canada/Newfoundland in `snapshot-1880.geojson` and Canada in `snapshot-1949.geojson`.
- Modifications: query the 1880 records in EPSG:4326; request 0.03-degree server
  simplification; dissolve provincial divisions within each political grouping;
  add display/source metadata. This is generalized official historical geometry,
  not a survey-grade boundary or an assertion about day-by-day control.
- For 1949: request all fourteen divisions without service simplification
  (`maxAllowableOffset=0`), dissolve the national outline, then simplify rings
  starting at 0.03 degrees using Douglas–Peucker, with finer or unsimplified fallback until canonical self-union preserves every component, hole and ring boundary. The published tolerance is 0.01 degrees. Retain source boundary points. Small
  rings remain intact. Simplifying provinces separately created seams and was rejected.
- The 1949 snapshot is an annual post-entry **legal-affiliation reference**,
  including Newfoundland/Labrador. US/Mexico remain unavailable. It is not
  effective-control reconstruction, independently validated boundaries, a
  full-year interval or March 31 day-valid geometry.
- Contains information licensed under the Open Government Licence – Canada.
- This application is not endorsed by the Government of Canada.

## Natural Earth

- Authors: Natural Earth contributors.
- License: [Public domain](https://www.naturalearthdata.com/about/terms-of-use/).
- File: `land.geojson`, from the 1:110 million physical land layer.
- Modern physical land is neutral context, with no sovereignty implications.
  Historic rivers and coastlines are not reconstructed.

## Independent ownership checks

- Evidence: US National Archives, [Joint Resolution to Provide for Annexing the
  Hawaiian Islands to the United States (1898)](https://www.archives.gov/milestone-documents/joint-resolution-for-annexing-the-hawaiian-islands).
- This primary document supports checking Hawaii is outside the US in 1880 and
  inside it in 1938. It is not the source for the island polygon coordinates.
- Parks Canada, [Newfoundland's Entry into Confederation](https://parks.canada.ca/culture/designation/evenement-event/terre-neuve-confederation-newfoundland), supports checking Newfoundland is separate in 1880 and 1938, and Canadian in 1960 and 2010.

## Excluded snapshots

- 1783, 1800 and 1815: polygon containment puts Jacksonville within the US before
  the [1821 Florida transfer](https://history.state.gov/milestones/1801-1829/florida).
- 1815 and 1900: polygon containment puts Newfoundland within Canada before 1949.
- Exclusion is conservative: small checks reveal demonstrable errors; they do not
  locate every error or license replacing whole boundaries with guesses.

## Provenance

`public/data/manifest.json` records every original geometry input URL and SHA-256
hash, corrections, source licenses and coverage. Original downloads are kept in
an ignored local cache. The distributed GeoJSON contains the actual coordinate
arrays used by the renderer; its winding adapter preserves those points.

Snapshot files describe only the selected calendar year. No validity interval is
inferred from spacing between snapshots. Coverage from 1776 through the present,
fully vetted geometry, effective-control reconstruction and dispute overlays are
not yet complete.

## Publication disposition and research

The owner authorized bounded reference review and an explicit 1776 gap. The
[Canada1949 disposition](data/curation/canada-1949.json) binds approval to the exact
source SHA-256; changed inputs, unknown licensing or unresolved conflicts require
new review. Reference approval does not confer independently verified status.
The [research](research/HISTORICAL_SLICE_RESEARCH.md),
[initial Jev ledger](research/jev-historical-slice-records.json) and
[Labrador extent ledger](research/jev-labrador-review-records.json) retain cited
passages, hashes, real judgments and held outcomes. The
[Terms of Union](https://www.legislation.gov.uk/ukpga/Geo6/12-13-14/22/enacted)
establish legal affiliation and the 1927 extent; the separately recorded March 31
event does not validate polygon coordinates. The Declaration supplies no 1776
polygons; neither 1715 nor 1783 is backcast to fill the gap.

The Canada 1949 curator record binds both raw input and the proposed publication scope by SHA-256. Changing time, representation, coverage, limitations, evidence or transformation requires renewed review even when upstream geometry is unchanged.

## Seshat Cliopatria (world atlas, 3400 BCE – 2024 CE)

- Dataset: [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria), Seshat Global History
  Databank; Bennett et al., “Cliopatria: a geospatial database of world-wide political entities from
  3400BCE to 2024CE”, _Scientific Data_ (2025), [doi:10.1038/s41597-025-04516-9](https://doi.org/10.1038/s41597-025-04516-9).
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (`LICENSE.md` in the dataset repository).
  The data stays CC BY 4.0 as separate files under `public/data/atlas/`; it is an aggregate with, not part of,
  the GPL-3.0 application code. This application is not endorsed by the dataset authors.
- Input: `cliopatria.geojson` v0.2.2, SHA-256 `b099e8dd…d9` (full hash in `public/data/atlas-index.json`).
- Provenance: polygons were redrawn by hand from printed historical atlases and regional sources (about 210
  references listed in the paper) and reviewed by Seshat historians. No proprietary or non-commercial upstream
  was found, but the paper makes no copyright statement about the atlases; this residual risk is accepted by the
  owner and recorded here.
- Modifications (indicated as CC BY 4.0 requires): Douglas–Peucker simplification with a tolerance of
  0.015–0.12° scaled to ring size (median area change 0.07–1.6% by polity size), coordinates rounded to two
  decimals, umbrella aggregates and relation rows omitted, polities regrouped into era shards. Reproduce with
  `npm run atlas:build`.
- What the rows are: one hand-drawn frame per source map (508 frame years), which the dataset carries forward to
  the year before the next frame (median 8 years, up to 977). Most years are therefore carried, not drawn. Early
  years have few polities and cover only part of the world; later years cover most land. Territory is a claim of
  extent, not effective control, and the source encodes no uncertainty or disputes.
- Conflicts: umbrella rows (named in parentheses, with `Components`) and RELATION rows (alliances, nominal
  subjection) are not drawn, because their members are. Remaining overlaps paint largest first.
- Known disagreements with the reviewed pilot (see `docs/adr/0003-world-atlas-scholarly-reconstruction.md`):
  Cliopatria has no Canada row in 1880 (67% of the NRCan 1880 Canada polygon is unassigned) and shows all of
  1949 as Canada including Newfoundland; Philadelphia is in no polity in 1775; Florida is Spanish through 1821.
- Years outside the source: 3500–3401 BCE (before the earliest writing, c. 3350–3200 BCE) are not covered; the
  timeline starts at 3400 BCE. 2025–2026 reuse the 2024 frame and are labelled as such.
