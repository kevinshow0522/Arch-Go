# Examples

## sample_points.csv

A small **synthetic** point dataset (20 fictional places, fake coordinates near
lon 120.15 / lat 30.26) so you can try the whole workflow without your own data.

Columns map onto the skill's normalized schema (`§2` of `SKILL.md`):

| Column | Role |
|---|---|
| `id` | unique id |
| `name` / `english_name` | place name (CN / EN) |
| `group` | community / study-area grouping (A/B/C) |
| `category` | qualitative type (park, education, retail, ...) — for categorized maps |
| `value` | quantitative attribute 1–10 — for choropleth / IDW / graduated symbol |
| `votes` | count / weight — for proportional symbols or weighted density |
| `status` | hot / cold / blank — for hot-cold maps (note: some blanks, on purpose) |
| `lon` / `lat` | WGS84 longitude / latitude |

Try prompts:

```text
Use the qgis-map-workflow skill. Inspect examples/sample_points.csv, confirm
lon/lat, and tell me which map types from the router I can make from it.
```

```text
Use the qgis-map-workflow skill. From examples/sample_points.csv make
(1) a graduated choropleth on `value`, and (2) a KDE heatmap. QGIS is open and
the MCP server is started.
```

## areas.geojson

Three **synthetic** polygons (District A/B/C) matching the `group` field in
`sample_points.csv`, each with a `mean_value` and count `n`. Use it to demo a **polygon
choropleth** (the point CSV alone only supports point-based maps):

```text
Use the qgis-map-workflow skill. Load examples/areas.geojson and make a choropleth on
`mean_value` (natural breaks), then overlay examples/sample_points.csv as graduated symbols.
```

All data here is invented for demonstration. Replace with your own dataset for real work.
