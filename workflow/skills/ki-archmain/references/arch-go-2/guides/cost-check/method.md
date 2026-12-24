# cost-check · 02、06

把各方案换到同一范围、基数和币种。逐项列工程量乘单价及调整依据，另列未含项，逐笔排查重复计费，缺单价时保留空项。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Line up the bases.** Is the budget construction-only or all-in? Is the rate per GIA or GFA? Does it include external works, demolition, preliminaries, contingency, tax? Mismatched inclusions are the main source of false comfort. List the inclusions and exclusions side by side.
2. **Adjust openly**, if the rate is from another year or place:
   - Inflation: rate x (index now / index at rate date), with the index named and both values shown. If no index is available, don't adjust. Report the rate's date instead.
   - Location: a published location factor, named. Otherwise none.
3. **Compute.** Area x adjusted rate, per element or whole building. Show the arithmetic line by line.
4. **Add the allowances the rate excludes**, each as a stated percentage chosen by the architect or consultant, e.g. contingency or design development risk. Ask; don't pick the percentage for them.
5. **Give a range.** Low / likely / high, from the rate source's own range, or ±% agreed with the architect. Early-stage estimates are wide. Say so.
6. **Compare to budget**, on matching inclusions only.

## Domain knowledge

- **Elemental breakdowns** follow a standard such as NRM 1 (UK, RICS), UniFormat (US), or the ICMS (International Construction Measurement Standards) framework. Use the one the cost consultant uses.
- **What moves cost most at concept:** wall-to-floor ratio (envelope area per floor area), storey count and basements, structural spans, envelope specification, and services intensity. Name the driver when two options differ.
- **Rates go stale fast** in volatile markets. A rate more than a year old without an index adjustment should be flagged prominently.
- **Units:** convert ft2 to m2 at 1 ft2 = 0.092903 m2 (exact definition: 1 ft = 0.3048 m). Show the conversion.

## Output format

```
## Cost check: [project / option]

**Area:** [x m2 GIA] ([source, measurement basis])
**Rate source:** [publisher, edition/date, location, inclusions]
**Adjustments:** [inflation: index name, values, factor] · [location: factor, source] · [none]

| Item | Area / qty | Rate (adjusted) | Basis | Cost |
|---|---|---|---|---|

**Allowances (architect / consultant set):** [contingency x%, ...]
**Range:** low [ ] · likely [ ] · high [ ]  ([basis for the range])
**Against budget:** [budget, inclusions] -> [within / over by / under by], [like-for-like / not comparable because ...]
**Main cost driver:** [one line]

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
