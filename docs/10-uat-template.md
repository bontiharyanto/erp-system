# Doc 10 — UAT Template

**Purpose.** Provide a repeatable structure for running User Acceptance
Testing with 2–3 real users before we declare the MVP shippable. Copy the
tables here into a Google Doc + Google Sheet for actual use so users can
edit in place; the versions here define the schema and the questions.

**Timing.** Run UAT after the E2E checklist (`docs/07`) passes internally.
Budget one week: 3 days shadow-observation + 3 days independent use + 1
day retrospective.

---

## 1. UAT plan on one page

| Field | Value |
|---|---|
| **App under test** | LA ITPS ERP, version `Config.VERSION` (see `Config.gs`) |
| **Deployment URL** | *fill in* |
| **UAT window** | *start date* → *end date* (7 calendar days) |
| **Participants** | 3 real users, one per role — Director, PM, Finance. Employee flow tested by 1 volunteer engineer for scale. |
| **Facilitator** | *product owner name + email* |
| **Success bar** | (a) each participant can complete their role's Top-8 tasks unassisted; (b) zero P0 bugs open at retro; (c) NPS ≥ 7/10 across participants |
| **Escape hatch** | If a P0 blocks a role for > 24 h and no workaround exists, the UAT window pauses; the fix ships as a hot patch, then the window resumes |

---

## 2. Participant roster

| # | Name | Role | Email | Started | Ended | Notes |
|---|---|---|---|---|---|---|
| 1 | | Director | | | | |
| 2 | | PM | | | | |
| 3 | | Finance | | | | |
| 4 | | Employee (volunteer) | | | | |

For each participant, record:
- What device / viewport they used most (phone, tablet, laptop)
- Whether they had system access via SSO or the temp password
- Any prior familiarity with ERP tools (helps interpret feedback)

---

## 3. Top-8 tasks per role (dry-run scripts)

Give each participant this list and time them. **Do not help unless they
verbally ask** — the goal is to catch what's non-obvious to a fresh user.

### 3.1 Director

1. Log in, land on the dashboard.
2. Identify which project is most over budget this month.
3. Approve the oldest pending budget in your inbox.
4. Reject an expense of your choosing with a plausible reason.
5. Navigate to the Employees list and find the on-call PM for a chosen project.
6. Change your own password and log back in.
7. Turn off email notifications for reminders only (keep approvals on).
8. Log out.

### 3.2 PM

1. Log in.
2. Create a new project for a chosen client.
3. Add 3 milestones with weights 40 / 30 / 30.
4. Assign 3 employees to the project (any allocation).
5. Create a budget with 4 MA line items summing to ~IDR 30 M.
6. Submit that budget for approval; verify it's visible in Finance's inbox.
7. Create an IDR 3 M expense against one of your project's MAs.
8. Log out.

### 3.3 Finance

1. Log in.
2. Approve the pending budget from PM's task 6.
3. Approve the pending expense from PM's task 7.
4. Mark that expense as Paid using bank transfer, reference "TEST-001".
5. Verify the budget's remaining balance decreased by the expense amount.
6. Filter expenses to the current month; identify the largest one by amount.
7. Reject a hypothetical expense with a rejection reason.
8. Log out.

### 3.4 Employee (volunteer)

1. Log in.
2. Confirm which projects you're assigned to.
3. Submit a reimbursement expense of IDR 250 000 with a photo of any
   receipt.
4. Watch it move through PM approval within the same UAT window.
5. Change your own password.
6. Turn on desktop notifications (if the browser supports it).
7. Log out.

---

## 4. Structured feedback form

Give this to each participant after their session. Store answers in the
UAT tracking sheet (§ 6 below).

**Prompt:** *"Rate the following on a scale of 1 (terrible) to 5 (great).
Add a comment for anything below 4."*

| # | Statement | Rating | Comment |
|---|---|---|---|
| Q1 | I was able to complete my tasks without help. | | |
| Q2 | The layout is easy to navigate. | | |
| Q3 | Error messages explain what to do next. | | |
| Q4 | The app responds quickly enough. | | |
| Q5 | The look and feel is professional. | | |
| Q6 | I trust the numbers I see. | | |
| Q7 | Notifications reach me in a useful way. | | |
| Q8 | I would recommend this app to a colleague. | | |

**Open-ended:**

- What was the single most confusing moment?
- What one feature, if added, would double the value for you?
- If you could delete one feature, which and why?
- On a scale of 0–10, how likely are you to keep using this daily? (**NPS**)

---

## 5. Bug / issue log

Every observed problem goes here. One row per unique problem. Duplicates
link to the original.

**Schema:**

| Column | Type | Notes |
|---|---|---|
| ID | text | `UAT-###` running counter |
| Reporter | text | Participant name |
| Role | enum | Director / PM / Finance / Employee |
| Timestamp | datetime | When observed (Asia/Jakarta) |
| Severity | enum | P0 (blocker) / P1 (workaround exists) / P2 (nice-to-have) / P3 (nit) |
| Category | enum | Correctness / Performance / Usability / Visual / Accessibility / Security |
| Screen / URL fragment | text | e.g. `#/expenses/EXP-2026-0042` |
| Description | text | What happened |
| Expected | text | What should happen |
| Repro steps | text | Numbered |
| Attachment | link | Screenshot or screen recording |
| Assignee | text | Engineer name |
| Status | enum | New / Triaged / In-progress / Fixed / Won't-fix / Deferred |
| Fix commit | text | Git SHA or PR number when landed |

**Severity definitions:**
- **P0** — user cannot complete a core task; no workaround; blocks release.
- **P1** — user is impeded but workaround exists (retry, refresh, use adjacent flow); should ship before external users.
- **P2** — user notices but proceeds; scheduled for the next sprint.
- **P3** — polish, wording, alignment; scheduled at team's discretion.

---

## 6. UAT tracking spreadsheet — schema

Recommend creating a Google Sheet named `LA ITPS ERP — UAT tracker` with
the following tabs.

### Tab 1: `Roster` (matches § 2)

| Name | Role | Email | Device | Consent to record? | Sessions completed | Notes |

### Tab 2: `Feedback` (matches § 4)

One row per participant per session. Columns:

| Timestamp | Participant | Role | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Confusing moment | Feature to add | Feature to remove | NPS |

Add a formula row at top: `AVERAGE` of Q1–Q8, and `NPS score` calculated as
`% promoters (9–10) − % detractors (0–6)`.

### Tab 3: `Bugs` (matches § 5)

Use the schema in § 5 verbatim. Freeze the header row. Add data validation
on `Severity`, `Category`, `Status`.

### Tab 4: `Metrics`

One-line summary for the retro:

| Metric | Target | Actual |
|---|---|---|
| Participants completed all tasks unassisted | 3 / 3 | |
| P0 bugs open at retro | 0 | |
| P1 bugs open at retro | ≤ 2 | |
| Average rating Q1–Q8 | ≥ 4.0 | |
| NPS | ≥ 30 | |

---

## 7. Retro agenda (60 min)

1. **(5 min)** Facilitator recaps the plan and metrics vs. targets.
2. **(15 min)** Each participant shares their #1 pain point and #1 highlight, uninterrupted.
3. **(15 min)** Team walks through open P0/P1 bugs; assigns owners.
4. **(15 min)** Open discussion — "what do we need to see before we open this to everyone?"
5. **(10 min)** Decision: **Ship / Fix-and-reship / Descope-and-ship**.

Record the decision in the UAT tracker's `Metrics` tab with date and
sign-offs.

---

## 8. Post-UAT: sign-off gate

Before flipping the deployment access from "UAT users only" to "everyone":

- [ ] All P0 bugs closed
- [ ] All P1 bugs either closed or explicitly deferred with a written owner and date
- [ ] `Config.VERSION` bumped
- [ ] Backups tested (restore rehearsal — copy a backup, open it, verify at least one query)
- [ ] Deployment identity confirmed (Execute as: Me; Access: Anyone in Workspace)
- [ ] `PASSWORD_PEPPER` verified set in Script Properties
- [ ] Drive root folder share scope verified (not `Anyone with the link`)
- [ ] Product owner + facilitator sign here:

| Role | Name | Date | Signature |
|---|---|---|---|
| Product owner | | | |
| Facilitator | | | |
| Eng lead | | | |
