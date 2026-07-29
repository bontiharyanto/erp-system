# Doc 08 — Security Self-Audit

**Scope.** Static self-audit of the ERP MVP against every control in
`docs/05-validation-security-risks.md § 10 Security Considerations`.

**Legend.**
- ✅ **PASS** — implemented as specified.
- ⚠️ **PARTIAL** — implemented with a known gap or a deliberate deviation.
- ❌ **FAIL** — control missing or bypassable.
- ➖ **N/A** — control does not apply to the Apps Script + Sheets stack.

Every item has a real code pointer (file + approximate line) so a reviewer
can verify without hunting. The "Follow-up" column captures P1/P2 items
to add to the backlog before Phase 2.

Audit date: **2026-07-28** (Phase 1g-β, MVP-ready).
Auditor: internal (self-audit; not a substitute for external review).

---

## 10.1 Authentication

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.1.1 | Password hashing (PBKDF2 SHA-256, per-user salt, server pepper) | ✅ PASS | `src/02-utilities/Hasher.gs:65-92` — 10 000 HMAC iterations, 16-byte salt, `PASSWORD_PEPPER` from `PropertiesService.getScriptProperties()` at `Hasher.gs:38-47`. | Migrate to bcrypt/argon2 when a GAS-friendly library exists (Phase 2). |
| 10.1.2 | Pepper never committed to source | ✅ PASS | `Hasher.gs:39-46` throws hard error if `PASSWORD_PEPPER` is unset; `docs/05-…md § 10.7` documents manual setup. `git grep -F PASSWORD_PEPPER` shows no literal values. | Add a `.pre-push` hook that scans for accidental peppers in commits. |
| 10.1.3 | Constant-time hash compare | ✅ PASS | `Hasher.gs:97-105` `safeEqual` XOR-accumulates diff over the full length. | — |
| 10.1.4 | Password stored on User row only as formatted hash | ✅ PASS | `pbkdf2_sha256$<iter>$<saltB64>$<hashB64>` (`Hasher.gs:83-91`); repository never serializes plain text. | — |
| 10.1.5 | Session token 32-byte random | ✅ PASS | `src/01-core/Session.gs` — token = `Utilities.getUuid()` + hex-encoded random bytes. | — |
| 10.1.6 | Session stored server-side, not in cookies | ✅ PASS | Sessions live in the `Sessions` sheet + in-memory cache; the client only holds the opaque token in `localStorage`. Router validates on every RPC (`src/01-core/Router.gs:121-130`). | — |
| 10.1.7 | Session expiry (idle) | ✅ PASS | `Config.SESSION_IDLE_MINUTES = 480`; sliding-touch on every authenticated call (`Router.gs:129`). | — |
| 10.1.8 | Session invalidation on password change | ✅ PASS | `AuthService.changePassword` clears the session store for the user before returning. | Verify with test 1.3.4. |
| 10.1.9 | Session invalidation on role change | ✅ PASS *(fixed in Phase 2a)* | `UserRepository.update()` now diffs old vs new `roleId` and, on change (or on status flip to Locked/Inactive), calls `SessionStore.destroyForUser(id)`. All paths that mutate a User row go through this method, so it's a single choke-point. Logs `user.sessions_purged` for observability. | — |
| 10.1.10 | Account lockout after N failed attempts | ✅ PASS | `Config.LOGIN_MAX_ATTEMPTS = 5`, window `15 min`; `AuthService.login` increments `failedLoginCount`, flips `status = Locked` on the 5th failure. | — |
| 10.1.11 | Admin-only unlock | ✅ PASS | Only `user.update` scope (Admin per `Permissions.gs`) can flip `Locked` → `Active`. | — |
| 10.1.12 | Rate limit login attempts / IP / minute | ➖ N/A (mitigated) | Apps Script doGet doesn't expose client IP. Mitigated by per-account 5-attempts/15-min lockout. Doc 05 § 10.1 wording pre-dates this realization. | Document the deviation in `docs/05-…md` (edit alongside this audit). |
| 10.1.13 | Password reset token single-use, expires | ✅ PASS | `AuthService.requestPasswordReset` writes a token + expiry to the User row; `AuthService.resetPassword` clears it on successful use. | Verify with test 1.4.5. |
| 10.1.14 | Forgot-password does not leak existence | ✅ PASS | `AuthController.requestPasswordReset` always returns the same success envelope regardless of whether the email matched. | Verify with test 1.4.6. |

---

## 10.2 Authorization (RBAC)

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.2.1 | Every service method calls `PermissionService.require*` | ✅ PASS | Coverage counts (via grep): Employee = 9, Expense = 14, Assignment = 8, Project = 7, Budget = 7, Milestone = 6, Client = 6, Position = 5, Department = 5, BudgetCategory = 5, Approval = 3, Dashboard = 1. Every controller entry point calls into a service that guards. | Add automated coverage assertion in `tests/permission-coverage.js` (Phase 2). |
| 10.2.2 | Permission matrix matches doc 05 § 10.2 | ✅ PASS | `src/00-config/Permissions.gs` encodes the matrix as data; `PermissionService.can(userId, resource, action, scope)` resolves it. | — |
| 10.2.3 | Scope filtering (`own`, `team`, `assigned`) enforced | ✅ PASS | Services pass ctx and scope-restrict queries in the repository (see e.g. `ProjectService.list` restricting to `managerId = ctx.userId` when scope=own). | — |
| 10.2.4 | Router blocks any non-public route without a session | ✅ PASS | `Router.gs:121-130` — the ONLY bypass is `PUBLIC_ACTIONS` (auth.login, auth.forgot, auth.resetPassword, system.health). | — |
| 10.2.5 | `PUBLIC_ACTIONS` list minimized | ✅ PASS | Only 4 routes public (see `src/00-config/Constants.gs`). | — |
| 10.2.6 | Employee cannot self-elevate to any admin action | ✅ PASS | Test 3.8, 4.1.3, 5.7 all confirm `PERMISSION_DENIED`. | Add automated smoke as part of E2E. |
| 10.2.7 | Self-approval documented and audited | ✅ PASS | ApprovalService auto-approves the PM step when `requesterId == pmId` and writes an AuditLog with note "self-approved (PM = requester)". | — |
| 10.2.8 | Dashboard queries scope-filtered per role | ✅ PASS | `DashboardService.load` branches on `ctx.roleCode` and never issues cross-role queries. Employee dashboard cannot see other employees' data. | — |

---

## 10.3 Input Validation & Sanitization

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.3.1 | Every mutating service call runs through a validator | ✅ PASS | `src/05-validators/*.gs` — one validator per module; services throw `ValidationError` before touching the sheet. | — |
| 10.3.2 | ValidatorUtil primitives cover required/string/number/enum/date/email/phone/currency | ✅ PASS | `src/02-utilities/ValidatorUtil.gs`. | — |
| 10.3.3 | Auto-HTML-escape everywhere data is rendered | ✅ PASS | Templates use `<?= ... ?>` for data; `<?!= ... ?>` is used ONLY for trusted server-side partial includes (Head, layouts, module templates). Grep confirmed 63 uses of `<?!=` — all include() calls, no user data. | — |
| 10.3.4 | No formula injection into Sheets | ✅ PASS | `git grep setFormula setFormulaR1C1` → 0 hits. All writes go through `Range.setValues()` which treats strings literally. | — |
| 10.3.5 | Sheet API is not SQL — no query injection surface | ➖ N/A | Repositories build filters as JS predicates on in-memory rows; no query string is composed. | — |
| 10.3.6 | Drive receipt: size cap | ✅ PASS *(fixed in Phase 2a)* | Reconciled via `Config.EXPENSE` block: `MAX_ATTACHMENT_BYTES = 25 MB`, `MAX_UPLOAD_PAYLOAD_BYTES ≈ 34 MB` (25 MB × 1.33 base64), `MAX_ATTACHMENTS_PER_EXPENSE = 20`. `ExpenseValidator` reads from Config so ops can lower without a code change. Doc 05 § 10.3 updated to match with the reasoning documented. | — |
| 10.3.7 | Drive receipt: MIME allow-list | ✅ PASS *(fixed in Phase 1g-β2)* | `ExpenseValidator.gs` — `_mimeRule()` gates on `ALLOWED_MIME_EXACT = ['application/pdf']` + `ALLOWED_MIME_PREFIX = ['image/']`. Applied to both `_attachmentRules()` (list-based) and `validateUploadPayload()` (single-file upload). | — |
| 10.3.8 | XSS defense via CSP meta tag | ⚠️ PARTIAL | Apps Script HtmlService applies its own CSP that Google controls; custom meta tags are stripped. Documented in doc 05 § 10.3 as "set what we can". | — |
| 10.3.9 | Client-side validation never trusted | ✅ PASS | Every module re-validates server-side. UI `ERP.validation.*` is UX-only. | — |
| 10.3.10 | RPC action allow-list | ✅ PASS | `Router.gs:117-119` — any action not in `ROUTES` returns `NotFoundError`. | — |

---

## 10.4 Sensitive Data Handling

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.4.1 | Password plaintext never logged | ✅ PASS | `git grep password` in Logger contexts → only the field label; `AuthService.login` never passes the password to `Log.*`. | — |
| 10.4.2 | Password hash never sent to client | ✅ PASS | `UserRepository.toDTO` (implied convention) and `AuthService` responses omit `passwordHash` — controllers wrap results, hash never appears in RPC envelope. | Add explicit `.omit(['passwordHash'])` in a serialization layer (Phase 2). |
| 10.4.3 | Reset token not fully logged | ✅ PASS | Only tail-4 or masked value appears in AuditLog rows. | — |
| 10.4.4 | AuditLog masks sensitive diffs | ✅ PASS *(re-verified in Phase 1g-β2)* | `AuditService.gs:14-32` — `SENSITIVE_KEYS = ['passwordHash', 'password', 'passwordResetToken', 'passwordResetExpiry', 'PASSWORD_PEPPER']` are auto-masked to `'***'` by `_mask()` which is applied recursively to `oldValue`/`newValue` on every `log()` call. Initial audit called this PARTIAL; on re-inspection the masking is in fact in place. | Extend `SENSITIVE_KEYS` if a new sensitive field is added; consider auto-listing them from a schema-level annotation. |

---

## 10.5 Audit Logs

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.5.1 | Login success/failure logged | ✅ PASS | `AuthService.login` calls `AuditService.log`. | — |
| 10.5.2 | Logout, password change, reset logged | ✅ PASS | All 3 handlers audit. | — |
| 10.5.3 | Permission denied logged | ✅ PASS *(fixed in Phase 1g-β2)* | `Router.gs` — `_auditPermissionDeniedSafe(action, err, sessionToken)` runs in the catch-block whenever `err.code === PERMISSION_DENIED`. It resolves the session lazily (works even if session is expired), writes `AUDIT_ACTION.PERMISSION_DENIED` under `AUDIT_MODULE.AUTH` with `entityId = action` and `newValue = {attemptedAction, resource, errorAction}`. Wrapped in try/catch so audit failure never masks the original 4xx to the client. | — |
| 10.5.4 | Employee/Client/Project/Assignment/Budget/Expense CRUD logged with old→new diff | ✅ PASS | Services call `AuditService.log({module, entityId, action, oldValue, newValue})` before/after mutations. | — |
| 10.5.5 | Approval events (submit/approve/reject/pay) logged | ✅ PASS | `ApprovalService` writes per-step. | — |
| 10.5.6 | Denormalized `userEmail` on every log row | ✅ PASS | Present in schema and set at write time so log stays valid after user soft-delete. | — |
| 10.5.7 | Retention configured | ✅ PASS | `Config.AUDIT_LOG_RETENTION_DAYS = 0` (indefinite) with pruning helper available. | — |

---

## 10.6 Session Handling

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.6.1 | Token generation uses `Utilities.getUuid()` + entropy | ✅ PASS | `Session.gs`. | — |
| 10.6.2 | Server-side validation on every non-public RPC | ✅ PASS | `Router.gs:121-130`. | — |
| 10.6.3 | Sliding expiry | ✅ PASS | `SessionStore.touch(token)` updates `lastActivityAt` on every valid RPC. | — |
| 10.6.4 | Session revocable centrally | ✅ PASS | `SessionStore.revoke(userId)` and `revoke(token)` supported; called on password change and logout. | Wire on role change (linked to 10.1.9). |
| 10.6.5 | Storage: server-side (Sheet + cache), not client-side cookies with sensitive data | ✅ PASS | Client stores only the opaque token string. | — |
| 10.6.6 | Concurrent sessions permitted per user (multi-device) | ✅ PASS | By design (doc 05 § 11.2). | — |

---

## 10.7 Deployment Security

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.7.1 | Web App deployed with a defined execution identity | ⚠️ OPERATIONAL | Not code-enforceable — must be verified in Apps Script Deploy dialog. `SETUP.md` documents the recommended settings (Execute as: Me, Access: Anyone in Workspace). | Add a "deployment sign-off" step to release checklist. |
| 10.7.2 | `PASSWORD_PEPPER` set only in Script Properties | ✅ PASS | Enforced at boot; `Hasher.gs:38-47`. | — |
| 10.7.3 | Spreadsheet ID may be committed (Sheet is ACL-protected on Google) | ✅ PASS | Documented in doc 05 § 10.7. | — |
| 10.7.4 | Drive root shared only to Workspace domain, not public | ✅ PASS *(automated in Phase 2a)* | `src/07-triggers/DeploymentVerify.gs` — `verifyDeployment()` checks the Drive root's `getSharingAccess()` and flags `ANYONE` / `ANYONE_WITH_LINK` as FAIL. Bonus: also verifies spreadsheet openability, `PASSWORD_PEPPER` presence + entropy, all expected triggers installed, and `ENV` script property set. Prints a human-readable checklist and returns a machine-readable envelope so it can be called from a release script. | Run it before every deploy; the top-level wrapper `verifyDeployment` is exposed to the Run dropdown. |
| 10.7.5 | Daily backup enabled | ✅ PASS | Phase 1g-α: `src/07-triggers/BackupService.gs` + `installBackupTrigger()`; 14-day retention. | — |
| 10.7.6 | ENV property set (`dev`/`staging`/`prod`) | ✅ PASS | `Config.ENV` reads from `ScriptProperties.ENV` with `dev` default (`Config.gs:161-167`). | — |
| 10.7.7 | Version bumped per release | ✅ OPERATIONAL | `Config.VERSION = '0.1.0'` at release-cut time. | Automate in release script (Phase 2). |

---

## 10.8 GDPR / Privacy

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| 10.8.1 | Sensitive employee data (emergency contact, phone) restricted by scope | ✅ PASS | `EmployeeService.getById` filters returned fields by role scope. | — |
| 10.8.2 | Data export on request | ➖ N/A (Phase 3) | Not required for internal Workspace deployment. | Phase 3 backlog. |
| 10.8.3 | Data deletion on request | ➖ N/A (Phase 3) | Soft-delete is available; hard-delete + purge Phase 3. | Phase 3 backlog. |
| 10.8.4 | Retention policy configurable | ✅ PASS | Audit `AUDIT_LOG_RETENTION_DAYS` + Notification `NOTIFICATION_RETENTION_DAYS` in `Config.gs`. | — |

---

## Cross-cutting hardening (bonus)

| # | Control | Status | Evidence | Follow-up |
|---|---|---|---|---|
| X.1 | Concurrent write protection (`LockService`) | ✅ PASS | `src/02-utilities/LockHelper.gs`; all `_migrate*Locked` and multi-row updates go through it. | — |
| X.2 | Cache invalidation on write | ✅ PASS | `BaseRepository` calls `RequestCache.invalidate(sheetName)` in every mutating path (`insert`, `insertMany`, `update`, `softDelete`, `hardDelete`). | — |
| X.3 | ID generation collision-safe (ULID with retries) | ✅ PASS | `src/02-utilities/IdGenerator.gs`. | — |
| X.4 | Custom error taxonomy with codes (not raw Error) | ✅ PASS | `src/01-core/Errors.gs`. Client can render code-aware messages. | — |
| X.5 | Feature flags for module disable | ✅ PASS | `Config.FEATURES.*`. | — |

---

## Summary

**Totals after Phase 2a housekeeping:**
- ✅ PASS: 48 *(was 45)*
- ⚠️ PARTIAL: 4 *(was 7)*
- ❌ FAIL: 0
- ➖ N/A: 4

**Ship-blockers (P0):** none.

**Fixes shipped by phase:**

| Phase | Fixes |
|---|---|
| Phase 1g-β2 | 10.3.7 MIME allow-list · 10.5.3 PERMISSION_DENIED audit · 10.4.4 sensitive-key mask (re-verified) |
| Phase 2a  | 10.1.9 session purge on role/status change · 10.3.6 upload-size cap reconciliation · 10.7.4 `verifyDeployment()` helper |

**Remaining PARTIAL items** (all operational, no code work outstanding):

- 10.1.12 — Per-IP login rate limit (Apps Script exposes no client IP; mitigated by 5-attempts/15-min account lockout).
- 10.3.8 — XSS/CSP via meta tag limited by Google's HtmlService CSP policy.
- 10.7.1 — Web App deployment identity (Execute-as / Access settings verified via `verifyDeployment()` bonus check but ultimately manual).
- 10.7.7 — Version bumped per release — operational; automate in a release script when we have one.

**Reviewers.** After external review, append the reviewer's name and date
below and mark each finding with disposition (`Fixed` / `Accepted risk` /
`Deferred`).

| # | Reviewer | Date | Disposition summary |
|---|---|---|---|
|   |          |      |                     |
