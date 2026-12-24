# material-palette · 05、06

先用同机位和同光照比较，近景再看拼接、转角与清洁维护。对替代料核色差、工艺和接口，性能依据回到产品文件。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. Identify the anchor material -- the one that sets the tone. If none given, derive from style and budget.
2. Select 2-4 supporting materials using the palette logic rules below.
3. Assign each material to a role: primary surface, secondary surface, accent, detail/hardware.
4. Check the palette against climate (will it weather well?), budget (is it buildable?), and maintenance reality.
5. Specify finish level: rough/honed/polished, treated/untreated, painted/natural.
6. Note aging characteristics -- how this palette will look in 5, 15, 50 years.

## Domain knowledge

### Material families

The full family reference — types, how each reads in light, how it ages, where it sits on cost — lives in [references/material-families.md](references/material-families.md). Load it when you need specifics for stone, timber, metal, ceramic/brick, plaster/lime, glass, or textile. Treat every performance and cost figure there as convention to verify against a real datasheet, not a specification.

### Palette logic

**The 3-material rule**: most successful architectural palettes use exactly 3 materials in a clear hierarchy -- one dominant (60%+ of surface area), one secondary (20-30%), one accent (5-10%). More than 5 materials usually means the palette lacks discipline.

**Contrast pairing**: pair one warm material with one cool. Timber + concrete. Brick + steel. Stone + glass. This creates visual tension that keeps a scheme alive.

**Texture gradient**: vary texture from rough to smooth across the palette. A scheme of all smooth materials feels sterile. All rough feels heavy. The gradient creates a reading order.

**Inside-outside continuity**: carry at least one material from exterior to interior (typically floor or wall) to dissolve the threshold. But change the finish -- exterior stone can be rough-split outside, honed inside.

**The "honest joint" test**: where two materials meet, the joint should be legible. Shadow gaps, expressed flashings, visible fixings, or deliberate reveals. Covering joints with sealant is a failure of detailing.

**Climate check**: in wet climates, avoid materials that stain from water runoff (pale render below Corten, soft stone below copper). In hot-arid climates, thermal mass materials (stone, concrete, rammed earth) outperform lightweight assemblies.

**Budget reality**: if budget is tight, spend money on what you touch (door handles, handrails, thresholds) and what catches light (window reveals, key wall surfaces). Use honest cheap materials (birch plywood, raw blockwork, painted steel) rather than fake versions of expensive ones.

## Output format

```
## Material Palette

### Anchor material
[Material + finish] — [role: primary surface]
[Why it sets the tone for this project]

### Supporting materials
| Material + finish | Role | Surface area | Why |
|---|---|---|---|
| ... | Secondary surface | ~25% | ... |
| ... | Accent / detail | ~5% | ... |
| ... | Hardware / joinery | Punctual | ... |

### Palette logic
[1-2 sentences on how these materials relate to each other]

### Aging forecast
- Year 1: [how it looks fresh]
- Year 5: [early patina]
- Year 20+: [mature character]

### Detailing notes
- [Key junction or joint to get right]
- [Maintenance regime]
```
