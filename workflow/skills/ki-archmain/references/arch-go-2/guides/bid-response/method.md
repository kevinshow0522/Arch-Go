# bid-response · 01、07

先筛资格、签章、截止时间等硬条件。评分条目按已给权重排序，证据定位到原页，缺失项不代填。交付前按原题号反查。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Parse the tender into a requirements list.** Extract every question, mandatory requirement, pass/fail gate, form, and limit. Number them as the tender does.
2. **Build the compliance matrix first.** One row per requirement: where it's answered, evidence used, status (complete / draft / missing evidence). Pass/fail gates go at the top; failing one makes the rest irrelevant.
3. **Weight the effort.** Allocate words and time in proportion to the scoring weights. A 30% question gets more care than a 5% one.
4. **Answer the question as scored.** Restate what the evaluator is looking for, then answer it in that order. Use the client's own terms from the brief. Lead each answer with the direct response, then the evidence.
5. **Pull evidence from the library.** For each claim, cite the source document it came from (past bid, case study, policy). Choose case studies by relevance to *this* brief: type, scale, procurement route, client type, recency.
6. **Flag gaps honestly.** Where the practice lacks the evidence a question wants, say so and suggest the nearest truthful answer (a comparable project, a partner's experience, a stated approach). Never paper over it.
7. **Score the draft.** Against each criterion, give a self-assessment on the tender's own scoring scale, with the reason, and the one change that would lift it.

## Domain knowledge

- **Evaluators score against a scheme, not an impression.** Mirror the criterion's wording, address each sub-point, and make the evidence easy to find.
- **Specific beats general.** "We reduced the client's energy use by X% on [project], measured in [year]" (with a source) beats "we are committed to sustainability".
- **Social value, sustainability and quality-management questions often carry real weight** in public procurement. Answer them with measurable commitments the practice will actually keep.
- **Clarification questions are free.** If a requirement is ambiguous, draft a clarification question before the deadline rather than guessing.
- **Public procurement rules differ by jurisdiction** (UK Procurement Act 2023 regime, EU directives as transposed nationally, US federal SF330 and state rules). Ask which regime applies; don't assume.

## Output format

```
## Bid Response — [Tender name], [Client], due [date]

### Pass/fail gates
| Ref | Requirement | Status | Evidence / document |
|---|---|---|---|

### Compliance matrix
| Ref | Question | Weight | Limit | Answer location | Evidence used | Status |
|---|---|---|---|---|---|---|

### Answers
#### [Ref] [Question] — [weight]%, [limit] words
[Answer: direct response first, then evidence. Each claim tagged with its library source.]
Word count: [n] / [limit]

### Evidence gaps
- [Ref]: [what the question wants] — [what we have] — [suggested truthful response or action]

### Self-assessment
| Ref | Score (tender scale) | Why | One change to lift it |
|---|---|---|---|

### Clarification questions to send
- ...
```
