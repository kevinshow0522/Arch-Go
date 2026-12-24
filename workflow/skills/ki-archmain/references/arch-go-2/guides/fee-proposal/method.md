# fee-proposal · 01

按交付件估算人力，再核费率、外协、税费和变更触发点。将设计服务费和建设投资分列。付款安排保留为建议。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Fix the stages and scope.** List the stages in scope in the client's framework. For each, write the services in plain language (what the client gets), not a code ("Stage 3").
2. **Build the deliverables matrix.** For each stage: drawings, reports, models, meetings, applications. Count meetings and site visits explicitly. They are where fees leak.
3. **Resource it.** Estimate hours per stage per grade. Show the build-up as a table: hours x rate = cost. Mark every hour figure as the practice's estimate to confirm. Ask for their timesheet history on similar jobs and use it if given.
4. **Set the fee basis.**
   - *Time-charge:* the resourced total, with a cap or estimate if the client wants certainty.
   - *Lump sum:* the resourced total plus risk and margin, stated as separate lines.
   - *Percentage:* convert to a percentage of construction cost only if the construction cost is given. Show the arithmetic, then compare it with the resourced total. If they diverge by more than about 15%, say so; one of them is wrong.
   - If the practice cites a fee survey, quote the figure with its source and date. Never supply a "typical percentage" from memory.
5. **Write assumptions and exclusions.** Assumptions: number of design iterations, meetings, planning route, drawing scales, information the client supplies. Exclusions: other consultants' work, surveys, statutory fees, specialist reports, additional services. Then define how variations are charged.
6. **Payment terms and appointment.** Stage-based or monthly invoicing; the appointment form the practice uses (RIBA Professional Services Contract, AIA B101, a national standard form, or a bespoke letter of appointment). Flag that the appointment terms, liability cap, and PI requirements need the practice's own review.

## Domain knowledge

- **Fee leakage lives in meetings, iterations, and planning.** Cap design iterations per stage and price extra rounds. Define the planning route (pre-application, full application, conditions discharge) and price each.
- **Construction-phase services are the most underpriced.** Site visit frequency drives cost: price visits as a number, not "as required".
- **Percentage fees float with cost.** If the budget is uncertain, a percentage fee is uncertain too. Say whether the percentage applies to the budget, the tender sum, or the final account.
- **Statutory and third-party fees are pass-through.** Planning application fees, building control fees, and survey costs are the client's, not part of the architect's fee.
- **Stage frameworks differ.** HOAI Leistungsphasen carry statutory fee tables in Germany (check current status and applicability). RIBA and AIA frameworks do not set fees. Never present any framework's fee as mandatory without a current source.

## Output format

```
## Fee Proposal — [Project], [Location]

**Scope in one line:** [stages and services, e.g. "Concept to planning approval, RIBA Stages 0–3"]

### Services by stage
| Stage | Services | Key deliverables | Meetings / visits |
|---|---|---|---|

### Resource build-up (practice estimate — confirm)
| Stage | Grade | Hours | Rate | Cost |
|---|---|---|---|---|
| | | | **Total** | |

### Fee
- Basis: [time-charge / lump sum / percentage / hybrid]
- Fee: [amount, with arithmetic shown]
- Cross-check: [percentage vs resourced total, and the variance]
- Expenses: [included / charged at cost / fixed allowance]

### Assumptions
- ...

### Exclusions
- ...

### Additional services and variations
[How extra work is charged: rates, notice, written instruction.]

### Payment and appointment
[Invoicing schedule; proposed appointment form; liability and PI to be confirmed by the practice.]

**To confirm before issue:** [every figure or assumption that is the practice's estimate]

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
