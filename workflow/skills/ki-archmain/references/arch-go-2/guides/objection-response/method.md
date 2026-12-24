# objection-response · 03、07

保留每条意见和原始编号。相近意见可归组但需反查覆盖。分别说明已采纳、待研究和不采纳的理由，个人信息不进公开版。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Log every representation.** Number each, record who it is from (neighbour, amenity society, statutory consultee) and the date, and extract each distinct point.
2. **Group by theme.** Typical themes: scale and massing, design and character, heritage, overlooking and privacy, daylight and sunlight, noise, traffic and parking, trees and ecology, flood and drainage, construction impacts, need or use. Count how many representations raise each.
3. **Separate material from non-material considerations.** What counts as a material planning consideration depends on the jurisdiction. Flag points that are usually outside planning (property values, private views, boundary disputes, competition) for a planning professional to confirm, but don't dismiss residents' concerns in the response itself.
4. **Run citation-check** on every appeal decision, policy, or case quoted by objectors and on every reference the response will use. AI-written objection letters have been found citing decisions that don't exist; respond to fabricated citations factually.
5. **Draft responses per theme.** For each: summary of the concern, the relevant policy (with reference), the evidence in the submission (drawing number, report section), and the response. Where the point is fair, propose a specific amendment.
6. **Identify evidence gaps.** If a concern needs a technical report the application doesn't have (daylight, noise, transport, ecology), say so. Don't argue it without evidence.
7. **Prepare committee lines.** Three or four short statements a speaker could make, tied to policy.

## Domain knowledge

- **Volume is not weight.** Fifty identical letters on one point raise one point. Respond to the substance, and acknowledge the strength of local feeling.
- **Statutory consultees carry particular weight.** A highways authority, heritage body, environment agency, or similar objection often needs a technical response, not a design argument.
- **Amend early.** A small, specific amendment (lowering a parapet, obscure-glazing a window, moving a balcony) often resolves a theme. Show it on a drawing.
- **Tone.** Respectful, factual, no sarcasm. The audience is the case officer and committee, not the objector.

## Output format

```
## Objection Response — [Application ref], [Site]

### Representations received
| # | From (type) | Date | Points raised (themes) |
|---|---|---|---|

### Themes
| Theme | No. of reps | Material? (confirm) | Response approach |
|---|---|---|---|

### Citation check on cited references
| Reference | Cited by | Status | Note |
|---|---|---|---|

### Responses
#### [Theme]
- **Concern:** ...
- **Policy:** [ref, plan, adopted date]
- **Evidence in submission:** [drawing no. / report section]
- **Response:** ...
- **Proposed amendment (if any):** ...

### Evidence gaps
- ...

### Committee lines
- ...

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
