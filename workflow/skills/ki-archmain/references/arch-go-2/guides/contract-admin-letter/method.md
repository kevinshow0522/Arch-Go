# contract-admin-letter · 变更、08

先确认权限、条款和时限起算口径。区分事实、请求与正式指令。缺依据时列待核项，函件仅作草稿，交有权限人员复核。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Confirm the frame.** Contract form, edition, role, clause. If any is missing, stop and list it; a letter against the wrong clause is worse than no letter.
2. **Check time.** Identify any period the user says the contract sets (notice periods, response periods, time-bars). Calculate the date with the basis shown ("notice dated 3 March + 14 days stated in clause [x] as supplied = 17 March; check whether the contract counts calendar or working days and excludes public holidays"). Put time-critical items at the top of the output.
3. **Draft the letter** in the order: reference line (project, contract, clause), what this letter is, the facts relied on, the instruction / decision / request, what the recipient must do and by when, reservation where appropriate, and enclosures.
4. **Keep decisions in the architect's words.** For an EOT or claim response, draft placeholders for the decision ("[grant / refuse / request further information]") and the reasoning the architect supplies. Do not decide entitlement, causation, or valuation.
5. **Use reservation language carefully.** Where the architect is requesting information rather than deciding, say so, and state that the response is without acceptance of the claim. Have the architect confirm such wording with the practice's usual advisers if in doubt.
6. **Cross-check references.** Every drawing, instruction number, certificate number, and date in the letter must come from the input. Unknowns stay as [placeholders] and are listed.
7. **Flag for review.** List anything that should be checked by the practice's contract adviser, legal adviser, or insurer before issue (e.g. disputes, termination, large claims, anything novel).

## Domain knowledge

- **Only the named administrator instructs** under most forms, and usually in writing. Instructions given by anyone else, or orally, may need confirming in a set way and within a set time.
- **Variation / change.** Most forms distinguish an instruction that changes the work from one that clarifies it. Whether a given instruction is a change, and how it is valued, is set by the contract and is the administrator's or QS's call.
- **Time-bars.** Many forms make notices a condition of entitlement if given late. Never advise that a time-bar applies or does not apply; flag the date and the risk.
- **Certificates are decisions,** not letters. This skill drafts the covering letter; the architect decides the certificate.
- **Duty of impartiality.** In many jurisdictions a contract administrator certifying or deciding between employer and contractor must act fairly. Keep tone neutral; don't write as the employer's advocate in a decision letter.
- **Jurisdiction.** Notice rules, payment legislation (e.g. UK Construction Act payment notices, US state prompt-payment laws), and adjudication rights vary by country. Ask; do not assume.

## Output format

```
TIME CHECK (top of output if anything is time-critical)
- [event / notice dated X] → [period, as supplied by user, clause ref] → [deadline] (basis: [calc]; confirm day-count rules)

MISSING BEFORE ISSUE
- [contract edition / clause text / drawing ref / architect's decision]

LETTER
[Practice letterhead]
[Date]   Our ref: [ ]
To: [Name, Organisation]
Project: [ ]   Contract: [form, edition]   Clause: [as supplied]

[Subject line: e.g. Architect's Instruction No. [ ] / Response to Notice of Delay dated [ ]]

[Body]

Enclosures: [ ]
[Signature block]

REVIEW BEFORE SENDING
- [items to check with contract or legal adviser / insurer]
```

End every output with:

```markdown
> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.

<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
