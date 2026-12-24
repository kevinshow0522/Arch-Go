# value-engineering · 05、06

锁定功能与性能底线，按同基准比较初投资、运营、碳与工期。把成本转移和连带改动写清楚，建议与批准分开。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Name the non-negotiables.** From the parti and brief, list the three to five elements the scheme depends on, and why. These are tested first.
2. **Log each option.** What changes, the stated saving, who proposed it, and what it affects (element, drawing, spec clause).
3. **Assess each option** on the criteria below. Use evidence where it exists; where an impact needs a specialist (structure, fire, acoustics, energy), mark it "specialist to confirm" instead of guessing.
4. **Check for knock-ons.** Planning conditions (a material approved by condition may need re-approval), building regulations and fire performance of substitutes, warranties, maintenance and lifecycle cost, programme effects of redesign, and carbon.
5. **Classify.** Accept (saves cost, keeps value). Accept with conditions (e.g. an equivalent product with confirmed performance). Resist (removes design intent or shifts cost to the client later). Needs information.
6. **Look for better savings.** Where an option removes intent, suggest an alternative that saves similar money elsewhere, if one exists. Simplifying a junction often beats downgrading a material.
7. **Draft the response** to the QS or contractor: decisions, conditions, and information requested.

## Assessment criteria

- **Saving:** as stated, with its source. Note whether it is net of redesign fees and programme cost.
- **Design intent:** effect on the non-negotiables (none / minor / major / removes).
- **Quality and durability:** lifespan, appearance, robustness.
- **Performance:** thermal, acoustic, fire (specialist to confirm), daylight.
- **Embodied carbon:** direction of change, with the basis if a figure is given.
- **Programme:** lead times, redesign time, resubmissions.
- **Risk:** planning (condition re-approval), regulatory, warranty, maintenance, reputation.

## Output format

```
## Value Engineering Review — [Project], [date]

**Target reduction:** [amount] | **Options reviewed:** [n] | **Stated savings total:** [amount, source]

### Non-negotiables (from the concept)
1. [element] — [why the scheme depends on it]

### Options
| # | Option | Stated saving (source) | Design intent | Quality | Performance | Carbon | Programme | Risk | Verdict |
|---|---|---|---|---|---|---|---|---|---|

### Knock-on checks
- [option]: [planning condition / regs / warranty / maintenance] → [action]

### Alternatives proposed
- Instead of [option], [alternative] — [estimated saving to be priced by QS]

### Summary
Accepted: [amount] | Conditional: [amount] | Resisted: [amount] | Gap to target: [amount]

### Draft response to QS / contractor
...

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
