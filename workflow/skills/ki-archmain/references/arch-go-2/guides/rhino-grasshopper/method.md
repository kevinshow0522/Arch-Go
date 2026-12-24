# rhino-grasshopper · 05、06

先核 Rhino 与连接版本，检查单位、控制点、已知长度和公差。固定输入，核数据树分支与对象数，先预览再在专用图层烘焙。保留旧对象和参数记录。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Read the document state first.** In live mode, query units (`ModelUnitSystem`), absolute tolerance, angle tolerance, and existing layers before creating anything. Report them back: "Model is in millimetres, tolerance 0.01 mm." A metre-sized building in a millimetre file, or the reverse, is the most common silent failure.
2. **Confirm the plan in one line:** what will be created, on which layer, in what units. For anything that deletes or modifies existing objects, list the affected object IDs or layer names and wait for a yes.
3. **Work on a named layer.** Create `AI::<task>` (or a name the architect gives) and put every new object there. Never draw onto their working layers unasked.
4. **Batch, then verify.** Make changes in batches of a few operations. After each batch, take a viewport capture if the MCP supports it, or query the result: object count, bounding box, area or volume. Compare with what was intended. Fix before continuing.
5. **Report with numbers.** End with what was made: object count, layer, key dimensions, areas or volumes computed from the geometry (state that they came from Rhino's `AreaMassProperties` / `VolumeMassProperties`, not estimated).

## Scripting rules

- **Never invent an API method.** RhinoCommon and rhinoscriptsyntax are large and LLMs routinely hallucinate members. Use methods you are confident exist (`rs.AddBox`, `rs.ExtrudeCurveStraight`, `Rhino.Geometry.Brep.CreateFromBox`, `Rhino.Geometry.AreaMassProperties.Compute`). If unsure, say so and point to the docs: developer.rhino3d.com/api. In live mode, test on one object before looping.
- **Guard every call that can return None.** Rhino geometry operations fail quietly. Check results and print a clear message.
- **Wrap model changes in an undo record** (`sc.doc.BeginUndoRecord` / `EndUndoRecord`) so one Ctrl+Z reverts the whole script.
- **Disable redraw during big loops** (`rs.EnableRedraw(False)`), and re-enable it in a `finally` block.
- **Units in code are document units.** Convert explicitly with `Rhino.RhinoMath.UnitScale` when inputs come in other units.
- **Grasshopper:** describe definitions as an ordered list of components, with their exact names as they appear in the component search, their inputs and wiring, and slider ranges. Prefer native components over plugins; name any plugin required (e.g. Ladybug, Kangaroo) and say it must be installed.

## Domain knowledge

- **Tolerance matters for booleans and joins.** Typical: 0.001 m in a metre file, 0.01 to 0.1 mm in a millimetre file. Booleans that fail usually mean open breps or bad tolerance. Check `IsSolid` before booleans.
- **Massing:** extrude closed planar curves, not surfaces. Floor plates come from `Brep` sections at storey heights (contour by floor-to-floor height), and GFA from summing the areas of those curves. State the floor-to-floor height used.
- **Facade panelisation:** divide the surface by UV or by a rule driven by real dimensions (panel module, mullion spacing). Report panel count and how many unique panels there are. Uniqueness drives cost.
- **Site models:** import context (OSM, survey DXF) onto locked reference layers. Never edit survey geometry.

## Output format

```
## Rhino: [task]

**Document:** [units] · tolerance [value] · Rhino [version] · mode [live MCP / script]
**Layer:** AI::[name]

**Done:**
- [what was created or changed, with counts and key dimensions]

**Measured from geometry:**
- [areas / volumes / counts, and the Rhino method used]

**Check:** [what you verified: viewport capture, bounding box, IsSolid]
**Not done / to check:** [anything uncertain, any API call you weren't sure of]
```

For script mode, give the script in one fenced block, then "How to run" (where to paste it, which Python), then "What it does" in three lines.
