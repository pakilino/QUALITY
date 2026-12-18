# Kotlin Migration — Route, Permission, Data and Test Matrix

**Branch:** `kotlin-migration`  
**Status:** Source inspection only. No Kotlin route has been implemented or runtime-tested.  
**Inspected:** `server.js`, `finance-ledger.js`, `mtn-sandbox.js`, `manage-subjects-grading.js`, and `tests/`.

## 1. Guardrails

- Keep Node production code on `main` unchanged as reference and rollback.
- Keep Kotlin work isolated on `kotlin-migration`, initially in `backend-kotlin/`.
- Do not connect this foundation to the production database, deploy it, or change production configuration.
- Never run DDL, backfills, seed operations or cleanup timers automatically at Kotlin startup. Database changes require separate reviewed SQL migrations and an explicit operator step.
- Keep secrets outside Git; never expose OAuth, session, payment, encryption or Android signing credentials.
- Preserve API paths, request/response shapes, status codes, session compatibility, role scopes, error messages and audit behavior.
- Every successful mutation must retain its transaction and wait for the required audit write before returning success.

## 2. Shared authentication and security contract

| Area | Source-observed behavior | Kotlin parity requirement |
|---|---|---|
| Sessions | PostgreSQL-backed Express sessions in `user_sessions`; new cookie `kqps.sid`; legacy `connect.sid` alias accepted | Preserve cookie/session serialization, expiry, revocation and legacy-client compatibility |
| Login | Password login; Google browser OAuth and native Google sign-in | Verify Google ID tokens server-side; never trust client-supplied identity or role |
| Passwords | Password policy; login throttling by account and IP; password changes/resets revoke sessions | Port policy and throttling; revoke other sessions after password changes and all sessions after admin reset |
| CSRF/origin | State-changing requests require trusted app origin, with a specific native Google sign-in exception | Reproduce exact trusted-origin policy and documented native exception |
| API rate limits | Shared atomic PostgreSQL counters; distinct write budgets; fail closed if shared counter DB unavailable | No per-process-only limiter; preserve fail-closed behavior |
| Public payment limits | IP/network/code/global throttling using secret HMAC keys | Keep HMAC-derived identifiers private; preserve layered limits |
| Request limits | Bounded JSON/form bodies; route-specific bulk limits; XLSX ZIP/XML preflight | Port body limits, parameter limits and workbook preflight before parsing |
| Browser security | CSP nonce/hash handling, security headers, static asset cache handling | Preserve CSP and security headers for web-facing routes |
| Cache policy | Sensitive API responses private/no-store; limited explicit cache exceptions | Default to private/no-store; allowlist brief cache exceptions |
| Audit | Actor, role, action, scope and details logged; bounded transient retries; mutation waits for audit | Central audit service with bounded retries and awaited completion |

## 3. Authorization model

These are policy concepts visible in source. The actual middleware and in-handler checks must be verified for every route before implementation.

- **Public:** health/version/static pages, login, OAuth entry/callbacks, registration-token flow, public receipt token and carefully restricted public payment lookup/test endpoints.
- **Authenticated:** session required; role and class/stream rules still apply.
- **Unrestricted Sole Administrator:** whole-school administrator access.
- **Scoped Sole Administrator:** administrator role does not remove assigned-class/stream restrictions; must not receive unrestricted pupil-write bypass.
- **Class Teacher:** restricted to assigned class and valid stream. Missing/invalid assignment must deny access, not widen scope.
- **Headteacher, Director, Secretary, Bursar and other staff:** permissions are domain-specific; preserve route gates and data masking rather than inferring rights from role names.
- **Destructive operations:** selected delete/restore actions require current-password confirmation.

Central helpers to port and unit-test include `actorFor`, `scopedReadClass`, `scopedReadStream`, `hasScopedAdminAssignment`, `hasScopedWriteAssignment`, `isUnrestrictedSoleAdmin`, `canWritePupil`, `matchesAssignedClassStream`, `requireDeletionPassword`, and the administrator/teacher/report-remark gates.

## 4. Route-family matrix

There are **139 explicit HTTP route declarations** across the four inspected files: 99 in `server.js`, 21 in `finance-ledger.js`, 5 in `mtn-sandbox.js`, and 14 in `manage-subjects-grading.js`.

| Domain and route families | Authorization boundary | Main data / transaction concerns | Existing tests |
|---|---|---|---|
| Authentication: `/api/status`, `/api/setup`, `/api/login`, Google OAuth/native, logout, password changes, registration | Public only where intended; one-time setup serialized; session required for password changes; admin reset restricted | `ct_users`, `ct_login_attempts`, invites, resets, `user_sessions`; advisory lock and session revocation | administrator-access, backend-security-scope, security-hardening |
| Dashboard/export: `/api/dashboard`, `/api/admin-dashboard`, `/api/export/xlsx` | Session required; aggregates/export must honor role visibility and class/stream scope | Users, pupils, attendance, assessments, marks, fees; potentially large exports | security-hardening and scope tests |
| Pupils/imports: `/api/students` CRUD, import preview/confirm, marks import | Assigned class/stream on reads and writes; unrestricted admin distinct from scoped admin; password recheck on destructive delete | `ct_students`, `ct_marks`, `ct_assessments`, recycle bin and audit; atomic multi-row import | backend-security-scope, security-hardening |
| Attendance: `/api/attendance`, `/api/attendance/records` | Assigned class/stream enforced on reads and writes | `ct_attendance`, `ct_students`; date/year/term consistency and bulk writes | security-hardening |
| Assessments/marks/performance: `/api/assessments`, marks, weekly results, subject performance, P7 progressive | Class/stream checks; P7-specific permissions; unsupported weekly-test class/category combinations rejected | `ct_assessments`, `ct_marks`, `ct_students`, academic snapshots; transactional marks changes | backend-security-scope, security-hardening |
| Report cards/remarks: remark settings, banks/history/configs, preview/activate/deactivate, report cards, saved remarks | Dedicated report-remarks admin gate; report rows scoped by class/stream | `ct_report_card_remarks`, `ct_report_remark_configs`, saved remarks, headteacher settings; version and activation invariants | headteacher-remarks, security-hardening |
| Promotion/management/reports: `/api/promotion`, `/api/management`, `/api/reports` | Assigned class/stream applied to pupil rows and aggregates | Pupils, assessments, marks, attendance and promotion thresholds; no cross-stream aggregate leakage | security-hardening, backend-security-scope |
| Fees/school payments: `/api/fees/*`, payment codes, contacts | Bursar/admin gates and applicable student/class scope; payment verification restricted | `ct_fee_charges`, `ct_fee_payments`, fee settings and payment codes; amount/status/reference constraints | finance-credit-rules, finance-receipt, security-hardening |
| Finance ledger/receipts: receipts, pupils, schedules, cash payments/register, bursaries, deadlines; public lookup/test payment; `/receipt/:token` | Finance role/approval gates; public token routes reveal minimal data; lookup must not disclose pupil names or payment codes | Schedules, receipts, cash-register records, bursaries, deadlines; close/reversal/approval transactions | finance-credit-rules, finance-receipt, security-hardening |
| MTN sandbox: `/api/finance/mtn-sandbox/*` | Finance/admin gate; never return/log provider credentials | Sandbox config and transactions; external timeout, redaction and idempotency | No dedicated MTN integration test identified; add mocked provider tests |
| Departments/teacher assignments: `/api/departments/*`, academic teacher routes | Dedicated teacher-admin gate; validate teacher class/stream and active-subject assignments | `ct_departments`, `ct_teachers`, `ct_teacher_classes`, `ct_subject_teacher_assignments`; atomic teacher/assignment update | No dedicated domain test identified; add authorization, validation and rollback tests |
| Subjects/grading: `/api/academic-subjects`, `/api/manage-subjects-grading/*` | Admin-only config routes; subject lookup requires valid actor and class/year | Subject/grading config versions, promotion thresholds, academic config audit; advisory locks | Partial security/scope coverage; add full contract tests |
| Progressive/archive: `/api/progressive/*`, archive list/detail/create/restore | Class and stream restrictions apply to archive rows and restore | `ct_progressive_archives`, pupils, assessments, marks; atomic snapshot/restore | security-hardening |
| Support reports: `/api/support/reports*`, `/api/support/my-reports` | Reporter sees own reports; support review separately gated; screenshot access authorized | `ct_support_reports`, screenshot bytes/MIME, status/admin notes; destructive clear audited | No dedicated workflow test identified; add ownership and screenshot authorization tests |
| Users/recycle/audit/announcements: `/api/users/*`, recycle bin, audit logs, announcements | Staff administration admin-only; recycle visibility depends on role/ownership; audit clearing restricted | `ct_users`, `user_sessions`, `ct_recycle_bin`, `ct_audit_logs`, `ct_announcements`; session revocation and transactional restore/delete | administrator-access, security-hardening |
| Health/version/static: `/health`, `/app-version.json`, `/`, registration and static pages | No secret or internal config exposure | Static CSP/cache behavior and version manifest | security-hardening covers CSP/static cache |

## 5. Existing test suite and parity gaps

| Test file | Source behavior covered |
|---|---|
| `tests/administrator-access.test.mjs` | Administrator access rules; individual test cases must be inspected and ported |
| `tests/backend-security-scope.test.mjs` | Teacher class/stream isolation, invalid assignment denial, promotion filtering, query scoping, login throttling, safe registration serialization |
| `tests/csp-event-bridge.test.mjs` | Browser CSP and event/style bridge |
| `tests/finance-credit-rules.test.mjs` | Credit carry-forward and P7 finance rules |
| `tests/finance-receipt.test.mjs` | PDF receipt structure and details |
| `tests/headteacher-remarks.test.mjs` | Remark generation, progress comparison, nursery/primary wording and concise output |
| `tests/p6-end-term-renderer.test.mjs`, `tests/p6-end-term.test.mjs` | P6 end-term rendering and business rules |
| `tests/security-hardening.test.mjs` | Session revocation, password policy, scoped archives/reports/promotion/attendance, login throttling, audit, CSP, payment privacy, Android session/WebView restrictions, body limits, API throttling and setup locking |

These are Node tests, not Kotlin tests. Re-express business rules as Kotlin unit/integration tests and add Node-vs-Kotlin API contract tests. Missing dedicated coverage identified during this pass includes support-report ownership/screenshots, MTN provider behavior, teacher assignment lifecycle, finance approvals/reversals, report-remark configuration lifecycle, imports, and a complete role-by-route matrix.

## 6. Database and transaction families

- **Identity/security:** `ct_users`, `user_sessions`, `ct_login_attempts`, `ct_api_rate_limits`, registration invites and password resets.
- **School records:** `ct_students`, `ct_attendance`, `ct_assessments`, `ct_marks`.
- **Academic configuration:** subject/grading configs, promotion thresholds, academic config audit, teacher and department assignments.
- **Reporting:** report-card remark banks/configs/saved remarks and headteacher remark settings.
- **Finance:** fee settings/charges/payments, schedules, receipts, cash register/payments, bursaries, deadlines and payment-code records.
- **Operations:** recycle bin, audit logs, support reports, announcements and progressive archives.
- **Integrations:** MTN sandbox transactions/configuration, Google OAuth, S3-compatible object storage and GitHub release-manifest lookup.

Preserve atomicity and locking for initial administrator setup; subject/grading version writes; pupil/assessment deletion with dependent records moved to recycle bin; staff deletion with session deletion; teacher assignment updates; finance approval/close/reversal; archive restore; and bulk import confirmation.

## 7. Startup hazard

The Node startup path performs DDL and data work: table creation, `ALTER TABLE`, index/constraint changes, updates/backfills, seeded reference records and cleanup timers. This includes the main `init()` path and imported finance/academic initialization functions.

Ktor startup must **not** reproduce this behavior. First inventory the deployed schema and migration history. Put reviewed changes in ordered SQL migration files, apply them only through an explicit operator-controlled step with backup/restore planning, and keep application startup to configuration validation, connection-pool setup, route registration and health checks. Use only a disposable test database during foundation development.

## 8. Acceptance gates before replacing any Node route

1. **API:** method/path, validation, JSON shape, status codes and error text.
2. **Authorization:** role plus class/stream scope, including negative tests.
3. **Data:** joins, ordering, null/numeric/date behavior and aggregate privacy.
4. **Transactions:** atomicity, rollback, locking, idempotency and audit ordering.
5. **Integrations:** timeouts, retries, redaction and sandbox/live separation.
6. **Clients:** browser JavaScript, Flutter clients, Android WebView wrapper and older installed Android versions.
7. **Tests:** Kotlin unit tests, disposable-PostgreSQL integration tests, Node-vs-Kotlin contract tests and security regressions.
8. **Deployment:** staging soak, observability, verified backup and tested rollback.

## 9. Next implementation slice

Create a standalone Kotlin/JVM + Ktor skeleton under `backend-kotlin/` on this branch. Start with health, safe environment validation, structured redacted logs and tests. PostgreSQL support must remain disabled unless an explicit non-production test database URL is supplied. Do not add production authentication or domain routes until the session and API contracts are covered by tests.
