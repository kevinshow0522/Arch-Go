# revit-mcp · 06

先读活动文档、工作共享、链接与单位。明确范围后在副本做小批测试，以构件标识回读数量和关键值。未连通时可用已导出的 IFC 做只读核查。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Establish the model context.** Version, worksharing state, active document name, project units. If workshared and the request involves writes, stop and ask them to work on a detached copy or confirm they have synchronised and backed up.
2. **Read first.** Answer from the model with the tool or a read-only script. Report the counts and the filter used ("Doors category, Level = 'Level 2', parameter 'Fire Rating' empty: 14 elements"). Numbers come from the model, never from estimates.
3. **Writes: dry run, then confirm.** Before any modification, produce a table of element ID, category, current value, and proposed value. Wait for an explicit yes. Then apply inside a single transaction (or the MCP's equivalent) so one undo reverts it.
4. **Verify after writing.** Re-query the changed elements and report before and after.
5. **Report what you could not check.** Linked models, design options, phases, and worksets can hide elements. Say which filters you did and didn't apply.

## Scripting rules

- **Never invent API members.** The Revit API is large and version-specific. Use well-known classes (`FilteredElementCollector`, `BuiltInCategory`, `BuiltInParameter`, `Transaction`, `SpatialElement`). If unsure, say so and point to the docs: revitapidocs.com (community index) or Autodesk's API reference for the version.
- **One transaction per logical change**, named clearly, so the undo history reads well.
- **Handle units.** Revit stores lengths in decimal feet and areas in square feet internally. Convert with `UnitUtils.ConvertFromInternalUnits` (API 2021+ uses `UnitTypeId`). State the conversion.
- **Rooms:** an unplaced or unbounded room has zero area. Exclude it and report it separately, never silently.
- **Dynamo:** list nodes by their exact names, packages required (name and version), and the wiring. Prefer out-of-the-box nodes.

## Domain knowledge

- **Room vs Area vs Space.** Rooms (architectural) are bounded by walls and room separators. Areas belong to area schemes (gross, rentable). Spaces are MEP. Ask which the brief means.
- **Area measurement rules differ** by jurisdiction and scheme (e.g. RICS / IPMS in the UK and internationally, BOMA in the US, DIN 277 in Germany). Revit computes geometry; whether it matches the measurement standard is a separate check: hand to `area-check`.
- **Warnings** cluster: overlapping walls, room separation lines on walls, duplicate marks, and elements slightly off axis. Report counts by warning type, and the top offenders by element ID.
- **Sheets:** sheet number, name, current revision, and "Appears in Sheet List" are the fields that drive an issue. Hand register checks to `drawing-register-qa`.

## Output format

```
## Revit: [question]

**Model:** [file] · Revit [version] · [central / local / detached] · units [project units]
**Mode:** [live MCP: server name / script]

**Answer:**
[table or counts, with the filter used]

**Excluded / not checked:** [unplaced rooms, linked models, design options, phases]

**Proposed changes (only if writing):**
| Element ID | Category | Current | Proposed |
|---|---|---|---|
Awaiting your confirmation before applying.
```

After a confirmed write: the same table with an "Applied" column and the transaction name.
