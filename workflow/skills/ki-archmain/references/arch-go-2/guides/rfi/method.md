# rfi · 06、协作

一项冲突一问，标明图纸和说明的冲突位置、影响及需答时间。建议和正式答复分栏，回写版本可追溯后再关闭。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Restate the question precisely.** One RFI, one question. If the query bundles three issues, split them (RFI-041a, b, c) so each can close separately.
2. **Locate the conflict.** Cite exactly which documents say what: "Drawing A-201 rev C shows 100 mm insulation; spec section 07 21 00 cl. 2.3 calls for 120 mm." If the documents do not conflict and the answer is already in them, say so and point to it.
3. **Answer the design intent, not the method.** The architect states what the design requires. Means, methods, and temporary works usually belong to the contractor; do not take them on.
4. **Run the change test.** Before finalising a response, check whether it:
   - adds, removes, or alters work shown or specified;
   - changes a specified product, performance, or standard;
   - is likely to change cost or time;
   - moves design responsibility (e.g. "contractor to design the fixing" where the documents did not say so, or the architect designing what was contractor-designed);
   - needs input from another consultant (structure, MEP, fire) before it can be answered.
   If any is true, flag it in the response box and the log: "This response may constitute a change. Recommend issue as a formal instruction / change order under [contract clause, to be confirmed] before work proceeds." Hand to `contract-admin-letter`.
5. **Route specialist questions.** Structural, fire, acoustic, MEP, and accessibility answers come from the responsible consultant. Draft the forwarding note; do not answer it yourself.
6. **Update the log.** Number, date raised, raised by, subject, references, date due, date answered, status, change flag, cost/time flag.

## Domain knowledge

- **Terminology varies.** RFI (US, international), Technical Query or TQ (UK, some EU), Request for Clarification. The log works the same way.
- **Response times.** Some contracts or specifications set a period for answering information requests; late answers can support a delay claim. Ask for the period and track it; do not assume one.
- **Contract forms differ** on who can instruct and how: e.g. JCT and NEC (UK), AIA A201 (US), FIDIC (international), and many national forms. Under some, an RFI response is not itself an instruction; under others it can be treated as one. Ask which applies and flag the uncertainty.
- **Design-intent wording.** "The design intent is X. Contractor to propose a detail achieving X for architect's comment" keeps the responsibility where it already sits. "Contractor to install X" may instruct.
- **Volume is a signal.** A cluster of RFIs on one area often means the information there is incomplete. Note patterns in the log summary.

## Output format

```
RFI [No.]   Project: [ ]   Date raised: [ ]   Raised by: [ ]
Subject: [ ]
References: [drawing no. rev, spec section, model ID, previous RFI]

QUESTION
[One precise question, with the conflicting or missing information cited.]

RESPONSE (Architect)
[Design intent, referenced. Or: answer is in [doc] — see [ref].]

CHANGE CHECK
- Alters scope/specification: [Y/N — why]
- Likely cost or time effect: [Y/N/Unknown]
- Design responsibility affected: [Y/N — why]
- Needs consultant input: [who]
Recommendation: [Close as clarification / Issue formal instruction under [clause tbc] / Forward to [consultant]]

RFI LOG
| No. | Date raised | From | Subject | Refs | Due | Answered | Status | Change? |
```

End every response that contains a change flag, a contractual reference, or a performance statement with:

```markdown
> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.

<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
