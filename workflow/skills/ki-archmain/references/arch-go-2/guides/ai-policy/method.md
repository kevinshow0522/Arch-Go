# ai-policy · 01

先按是否含个人、客户或未公开设计信息分级。逐项确认能否离机、可否留存和人工验收责任。将客户披露稿与内部操作规则分开。

以下为[试点专业方法节选](../../README.md)。仅按当前任务取用。国外表式、示例条款、连接名称和流程不自动适用于本项目。合同、规范与变更以实际来源和相应授权为准。软件动作需先核本机能力。

## Process

1. **Draft the policy** using the sections below. Keep it to two or three pages. Practice-specific beats comprehensive.
2. **Make the approved-tools list concrete:** tool, permitted tier, permitted data class, permitted uses. Data classes: public; internal; client-confidential; personal data. Most risk comes from client-confidential and personal data going into tools without a contract that covers it.
3. **Draft the client disclosure note:** plain language, half a page, suitable for an appointment, fee proposal, or bid.
4. **List the review points** for the lawyer and the insurer. Don't resolve them yourself.

## Policy sections

1. **Purpose and scope.** Who it covers (staff, contractors, students), which tools, which work.
2. **Principles.** The architect stays responsible for everything issued. AI output is a draft until a competent person has checked it.
3. **Approved tools and data rules.** The table. No client-confidential or personal data in tools not on the list. No uploading of third-party drawings without the right to do so.
4. **Verification duties.** Before issue: check every figure, code reference, citation, precedent, and product claim against a primary source. AI-assisted regulatory or compliance content needs sign-off by a named qualified person.
5. **Client transparency and consent.** When AI use is disclosed, and when client consent is sought (e.g. before putting their data into a tool, or using AI imagery in their materials).
6. **Copyright and authorship.** Ownership and protection of AI-generated images and text vary by jurisdiction and are unsettled. For example, the US Copyright Office's 2025 guidance requires meaningful human authorship. Flag the practice's jurisdiction for legal review. Don't present AI images as the practice's original artwork in competitions or bids without checking the rules. Avoid prompts that imitate named living architects or artists.
7. **Professional indemnity insurance.** Some PI policies now carry AI exclusions or questions. Confirm with the insurer what is covered. Record that this was done, and when.
8. **Records.** Keep a note of significant AI-assisted work (what, which tool, who checked it) on the project file.
9. **Training and early-career development.** Staff are trained before use. Juniors still learn the underlying skill: AI drafts, people learn to check. The same RIBA 2026 report found 61% of respondents worried AI will make it harder for early-career staff to build skills.
10. **Review.** Owner, and a review date (six-monthly suggested, because tools change fast).

## Output format

```
# [Practice] AI-use policy (v1.0, [date])
[sections 1-10, specific to the practice]

## Approved tools
| Tool | Tier / contract | Data allowed | Uses allowed | Owner |
|---|---|---|---|---|

---
## Client disclosure note
[half a page, plain language]

---
## For review before adoption
- Lawyer: [copyright/authorship in jurisdiction, data-protection basis, client contract terms]
- PI insurer: [coverage of AI-assisted services, any exclusions]
- [Public-sector client rules, if any]

> **Disclaimer:** AI-generated analysis for preliminary purposes only. All figures, standards, and references must be verified by a qualified professional before use in design, permitting, costing, contracts, or regulatory submission.
<!-- architect:requires-disclaimer -->
```

Copy the disclaimer exactly as shown, including the `<!-- architect:requires-disclaimer -->` line. That line is the machine-readable marker the plugin checks for, so keep it even in a chat reply.
