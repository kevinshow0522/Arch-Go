# citation-check · 01–08

分别核存在性、实际支持内容和现行有效性。核不到原文记未核；标题相符但范围不符单列。给出可重新打开的位置。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Extract every reference.** Include explicit citations (case numbers, policy references, clause numbers, DOIs, URLs) and implicit claims that need a source ("studies show", "the council has consistently refused", "this material achieves X"). Number them.
2. **Classify each.** Appeal or court decision, planning policy, code clause or standard, academic or industry source, precedent project, product or performance claim, statistic.
3. **Check existence.** Search for the reference in an authoritative source: the official appeals or court database, the authority's plan documents, the publisher, the manufacturer's datasheet, the project architect's own published material. Record exactly where you looked.
4. **Check content.** Does the source actually say what the document claims? Compare the claim with the source text. A real decision cited for the opposite point is a misquote.
5. **Check currency.** Is the policy still adopted? Has the code edition been superseded? Was the decision quashed or overturned? Is the product still made with that specification?
6. **Grade it.**
   - **Verified:** exists, supports the claim, current.
   - **Misquoted:** exists, but doesn't say what's claimed.
   - **Outdated:** exists, but superseded, withdrawn or quashed.
   - **Not found:** no trace in the sources checked. This is not proof of fabrication; state where you looked.
   - **Unverifiable:** behind a paywall or needs access you don't have. Say what access is needed.
7. **Summarise the risk.** How much of the document's argument depends on references that failed?

## Domain knowledge

- **Appeal decisions have formal references.** In England, the Planning Inspectorate appeal references follow a set format and are searchable. Other jurisdictions have their own registers. A reference in the wrong format is a red flag, not proof.
- **Fabrications cluster.** A document with one invented reference often has more. If one fails, check the rest more carefully.
- **"Not found" needs the search log.** List the databases and queries used so a person can repeat or extend the search.
- **Secondary sources are pointers.** A news article about a decision isn't the decision. Go to the primary record where possible.

## Output format

```
## Citation Check — [document], checked [date]

**Summary:** [n] references: [v] verified, [m] misquoted, [o] outdated, [x] not found, [u] unverifiable.
**Risk:** [which parts of the argument rest on failed references]

| # | Reference as cited | Type | Status | What the source actually says | Where checked (link) |
|---|---|---|---|---|---|

### Claims needing a source
- [unsupported claim] → [suggested source to look for, or "remove"]

### Search log
- [database / site] — [query] — [result]
```
