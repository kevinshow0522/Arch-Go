# Algorithm & MCP Tool Reference

Executable handles for the map types. Read when you are about to build. **Verify
everything against the running QGIS / the client's actual tool list** — provider and
MCP versions differ. Algorithm IDs were checked against QGIS source; MCP tool names
against `nkarasiak/qgis-mcp`. Treat both as "expected," not guaranteed.

## 1. QGIS MCP Tool Surface

The QGIS MCP plugin exposes (granular API). Use these instead of guessing:

**Connection / project**
- `ping`, `diagnose`, `get_qgis_info`, `get_project_info`
- `create_new_project(path)`, `load_project(path)`, `save_project(path?)`

**Layers**
- `add_vector_layer(...)`, `add_raster_layer(...)`, `create_memory_layer(...)`
- `get_layers`, `find_layer(name_pattern)`, `remove_layer(layer_id)`
- `get_active_layer`, `set_active_layer(layer_id)`
- `set_layer_visibility(layer_id, visible)`, `move_layer_to_group(...)`, `zoom_to_layer(layer_id)`
- `get_layer_crs(layer_id)`, `get_raster_info(layer_id)`

**Data / attributes**
- `get_layer_features(...)`, `get_field_statistics(layer_id, field)` ← use for classification breaks
- `add_features`, `update_features`, `delete_features`
- `select_features`, `get_selection`, `clear_selection`

**Styling / labels**
- `set_layer_style(...)` ← simple styling
- `get_layer_labeling(layer_id)`, `set_layer_labeling(...)`

**Analysis**
- `execute_processing(algorithm, parameters)` ← run any Processing algorithm (the IDs below)
- `list_processing_algorithms(...)`, `get_algorithm_help(algorithm_id)` ← verify IDs at runtime
- `execute_code(code)` ← run arbitrary PyQGIS (full renderer control, layout export)

**Canvas / output (QA + export)**
- `get_canvas_extent`, `set_canvas_extent(...)`, `get_canvas_scale`, `set_canvas_scale(...)`
- `get_canvas_screenshot` ← the QA loop: screenshot back and inspect
- `render_map(...)` ← render to image

> **Gotcha (verified live):** `get_canvas_screenshot` uses `canvas.grab()` — it captures
> the canvas *as currently painted*, with no re-render. QGIS renders asynchronously, so a
> screenshot taken immediately after a style/extent/layer change returns a **blank white**
> image (looks like a failure, isn't). Before grabbing, force completion via `execute_code`:
> ```python
> from qgis.PyQt.QtWidgets import QApplication
> from qgis.utils import iface
> import time
> c = iface.mapCanvas(); c.refresh()
> t = time.time()
> while c.isDrawing() and time.time() - t < 15:
>     QApplication.processEvents(); time.sleep(0.05)
> for _ in range(6):
>     QApplication.processEvents(); time.sleep(0.1)
> ```
> Also mind layer order before grabbing: an opaque polygon/raster added last sits on top and
> hides points — set visibility/order per `SKILL.md §9` (basemap/surface bottom, points/labels top).

> Some MCP builds also expose a **compound, action-based API**: `project(action=...)`,
> `layer(action=...)`, `style(action=...)`, `processing(action=...)`, `code(action=...)`,
> `render(action=...)`, `canvas(action=...)`, `batch(action=...)`, `plugins(action=...)`,
> etc. If the client lists those instead of the granular tools, use them with the same
> intent. Always go by the client's actual tool list.

## 2. Processing Algorithm IDs (→ run via `execute_processing` / `processing.run`)

For analysis that creates a NEW layer.

| Map type | Algorithm ID | Key params |
|---|---|---|
| KDE heatmap (2.1) | `qgis:heatmapkerneldensityestimation` | RADIUS, PIXEL_SIZE, WEIGHT_FIELD, KERNEL |
| Hexbin: make grid (2.2) | `native:creategrid` | TYPE=4 (hexagon), HSPACING/VSPACING |
| Hexbin: count points (2.2) | `native:countpointsinpolygon` | POLYGONS, POINTS, FIELD |
| IDW surface (3.1) | `qgis:idwinterpolation` | INTERPOLATION_DATA, DISTANCE_COEFFICIENT=P, PIXEL_SIZE, EXTENT |
| TIN surface (3.2) | `qgis:tininterpolation` | INTERPOLATION_DATA |
| Kriging (3.3) | `saga:...` | not core; verify exact id on your install |
| Contours (3.4) | `gdal:contour` | INTERVAL; mesh: `native:meshcontours` |
| Hillshade (4.2) | `native:hillshade` | Z_FACTOR, AZIMUTH=315, ALTITUDE=45 |
| Slope / Aspect (4.2) | `native:slope` / `native:aspect` | from a DEM |
| Buffer (5.1) | `native:buffer` | DISTANCE, DISSOLVE, SEGMENTS |
| Voronoi / Thiessen (5.2) | `native:voronoipolygons` | BUFFER to extend past hull |
| Service area (5.3) | `native:serviceareafrompoint` | network input required |
| Shortest path (6.2) | `native:shortestpathpointtopoint` | network input required |
| Hotspot Gi* (2.3) | — | no core algorithm; install the **Hotspot Analysis** plugin |
| Clip raster to mask | `gdal:cliprasterbymasklayer` | for IDW/KDE study-area clipping |

## 3. PyQGIS Renderer Classes (→ set via `execute_code` or `set_layer_style`)

For restyling an EXISTING layer (no new layer created).

| Map type | Renderer class |
|---|---|
| Categorized (1.2) | `QgsCategorizedSymbolRenderer` |
| Graduated / choropleth (1.3) | `QgsGraduatedSymbolRenderer` (+ `QgsClassificationJenks` / `Quantile` / `EqualInterval`) |
| Proportional symbol (1.4) | `QgsGraduatedSymbolRenderer` size-graduated, or data-defined size |
| Rule-based (1.5) | `QgsRuleBasedRenderer` |
| Live heatmap (point layer) | `QgsHeatmapRenderer` (screen-space; raster KDE in §2 is for export) |
| Point cluster / displacement | `QgsPointClusterRenderer` / `QgsPointDisplacementRenderer` |
| Chart / diagram overlay (1.7) | `QgsPieDiagram` / `QgsStackedBarDiagram` + `QgsDiagramRenderer` |
| Raster pseudocolor (4.1) | `QgsSingleBandPseudoColorRenderer` (+ `QgsColorRampShader`) |
| Raster RGB (4.3) | `QgsMultiBandColorRenderer` |

Importing tabular points and exporting are not Processing algorithms: import a CSV with
`QgsVectorLayer("file://...?delimiter=,&xField=lon&yField=lat&crs=EPSG:4326", name,
"delimitedtext")`; export a layout via `QgsLayoutExporter`. Save reusable styles as `.qml`.
