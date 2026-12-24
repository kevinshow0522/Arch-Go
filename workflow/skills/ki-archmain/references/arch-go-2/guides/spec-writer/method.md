# spec-writer · 06

先确认适用的规格体系和项目深度。要求尽量可检验，明确样板、相邻专业和验收证据。未确认性能参数保留待核。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Fix the system and the section.** Name the section reference in the practice's system (e.g. a Uniclass Ss code, a MasterFormat number). If you are not sure of a code, write "[section ref: confirm in master]". Never guess a code number.
2. **Write the design intent first,** in two or three lines: what this element must do and look like.
3. **Draft the clause** in the system's structure (see references). Typical parts: description/scope, performance requirements, products/materials, execution/workmanship, completion, submittals/samples/mock-ups.
4. **Mark every value and every standard.** A performance value (U-value, slip rating, fire classification, acoustic rating, durability class) or a standard number (EN, ISO, ASTM, BS, DIN) is written only if supplied in a source, with the source named. Otherwise write the requirement type and a placeholder: "Reaction to fire classification: [to confirm with fire engineer, against EN 13501-1 or local equivalent]".
5. **Products:** name a product only if the architect named it or you are working from its datasheet. When asked for alternatives, use web search if available and give the manufacturer URL for each. Otherwise say you can't verify products and give the selection criteria instead.
6. **Flag coordination.** List what the clause depends on: structural fixing design, fire strategy, acoustic report, M&E. Those are other people's decisions.

## Product comparison

Compare on the criteria that decide the choice for this project, not a generic list. Every cell is either sourced (datasheet, EPD, URL) or marked "not stated" or "to confirm". Include a "basis" column for cost or carbon figures (source and date), or leave them out.

## Domain knowledge

- **Performance vs proprietary.** Performance clauses keep competition open and push design responsibility to the contractor for that element. Say this so the architect chooses deliberately. Public procurement in many jurisdictions requires "or equivalent" wording with named products.
- **"Or equivalent"** needs the criteria for equivalence stated, or it is unenforceable in practice.
- **Samples, mock-ups, and benchmarks** belong in the clause for anything where appearance matters: stone, brick, timber finish, concrete finish.
- **Do not copy manufacturer marketing language** into a clause. "Premium", "high-performance", "eco" mean nothing in a contract.

## Output format

```
## Specification: [section title]
**System:** [NBS / MasterFormat / other] · **Section ref:** [code or "confirm in master"] · **Jurisdiction:** [ ]

**Design intent:** [2-3 lines]

### [Clause number / title]
- **Description:** ...
- **Performance:** [requirement, value only if sourced: (source)] / [to confirm against datasheet]
- **Products:** [named product + manufacturer URL] or "Performance-based: no product named"
- **Execution:** ...
- **Submittals / samples:** ...

**Depends on:** [fire strategy, structural design, acoustic report, ...]
**To confirm:** [every unsourced value and standard, in one list]

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
