# KQPS API and Security Inventory for Kotlin Migration

**Branch:** `kotlin-migration`  
**Status:** Source-level inventory from the checked-in implementation; not yet a runtime/API integration test.  
**Production impact:** None. No production service, database, environment variable, or stored file was changed.

## 1. Architecture confirmed

- Backend: Node.js 26, Express 4, ES modules. The main `server.js` is approximately 1,400 lines / 290 KB.
- Additional backend modules: `manage-subjects-grading.js`, `finance-foundation.js`, `finance-ledger.js`, `mtn-sandbox.js`, `manage-subjects-grading.js`, `headteacher-remarks.js`, `request-rate-limit.js`, and `request-body-limits.js`.
- Database: PostgreSQL using `pg`; schema search path is `general_school_system`. Sessions are persisted in PostgreSQL table `user_sessions`.
- Web client: browser HTML/CSS/JavaScript under `public/`.
- Mobile: two Flutter/Dart projects (`mobile/` companion client and `mobile-webview/` WebView wrapper); neither is Kotlin today.
- Tests: Node built-in test runner under `tests/`.
- Other integrations visible in source: Google OAuth, S3-compatible object storage dependency, MTN sandbox payment integration, Excel workbook import/export, and GitHub release manifest lookup for Android updates.

## 2. Main API route inventory

The route declarations below were extracted from `server.js`. This is a route inventory, not a claim that each route has already passed a contract test.

### Authentication, registration, and sessions
- GET `/api/auth/google/native-config`
- POST `/auth/google/native`
- GET `/auth/google`
- GET `/auth/google/callback`
- GET `/auth/google/complete`
- GET `/api/status`
- POST `/api/setup`
- POST `/api/login`
- POST `/api/admin/change-password`
- POST `/api/change-password`
- POST `/api/logout`
- GET `/api/registration/:token`
- POST `/api/complete-registration`
- GET `/api/me`

### Dashboard, data export, and imports
- GET `/api/dashboard`
- GET `/api/admin-dashboard`
- POST `/api/export/xlsx`
- POST `/api/students/import-preview`
- POST `/api/students/import-confirm`
- POST `/api/students/marks-import-preview`
- POST `/api/students/marks-import-confirm`

### Pupils and attendance
- GET / POST `/api/students`
- PUT / DELETE `/api/students/:id`
- GET / POST `/api/attendance`
- GET `/api/attendance/records`

### Assessments, marks, and performance
- GET / POST `/api/assessments`
- GET `/api/assessments/:id/marks`
- POST `/api/assessments/:id/marks`
- DELETE `/api/assessments/:id/marks/:studentId`
- GET `/api/weekly-results`
- GET `/api/subject-performance`
- GET `/api/p7-progressive/sets`
- POST `/api/p7-progressive/create`

### Subjects, grading, departments, and teacher assignments
- GET `/api/academic-subjects`
- GET `/api/manage-subjects-grading/config`
- PUT `/api/manage-subjects-grading/subjects`
- PUT `/api/manage-subjects-grading/grading`
- PUT `/api/manage-subjects-grading/promotion-threshold`
- POST `/api/manage-subjects-grading/restore`
- GET `/api/departments`
- GET `/api/departments/:department/teachers`
- POST `/api/departments`
- POST `/api/departments/teachers`
- PUT / DELETE `/api/departments/teachers/:id`
- GET `/api/manage-subjects-grading/teachers`
- PUT `/api/manage-subjects-grading/subject-teachers`

### Report cards, remarks, promotion, and school reports
- GET / PUT `/api/headteacher-remark-settings` (PUT includes `:section`)
- POST `/api/headteacher-remarks-preview`
- GET / POST `/api/report-card-remarks`
- PUT / DELETE `/api/report-card-remarks/:id`
- GET `/api/report-card-remarks/history`
- GET / POST `/api/report-remark-configs`
- PUT `/api/report-remark-configs/:id`
- POST `/api/report-remark-configs/:id/preview`
- POST `/api/report-remark-configs/:id/activate`
- POST `/api/report-remark-configs/:id/deactivate`
- POST `/api/report-cards/regenerate-headteacher`
- GET `/api/report-cards`
- PUT `/api/report-card-saved-remarks/:id`
- GET `/api/promotion`
- GET `/api/reports`
- GET `/api/management`

### Fees and finance
- GET / PUT `/api/fees/settings`
- GET `/api/fees/overview`
- POST `/api/fees/charges`
- POST `/api/fees/payments` — deliberately returns HTTP 410; manual mobile-money recording is disabled.
- PUT `/api/fees/payments/:id/verify` — deliberately returns HTTP 410; manual verification is disabled.
- GET `/api/finance/payment-codes`
- POST `/api/finance/payment-codes/:studentId/regenerate`
- POST `/api/finance/payment-codes/:studentId/deactivate`
- POST `/api/finance/contacts/:studentId`

### Finance ledger module (`finance-ledger.js`)
- POST `/api/public/finance/test-payment`
- GET `/api/public/finance/test-payment/:reference`
- POST `/api/public/finance/lookup`
- GET `/receipt/:token`
- GET `/api/finance/receipts/:id/pdf`
- GET `/api/finance/receipts`
- POST `/api/finance/receipts/:id/resend`
- POST `/api/finance/receipts/:id/revoke`
- GET `/api/finance/pupils`
- GET / POST `/api/finance/fees/schedules`
- POST `/api/finance/fees/schedules/:id/approve`
- GET `/api/finance/fees/overview`
- POST `/api/finance/cash-payments`
- GET `/api/finance/cash-register`
- POST `/api/finance/cash-register/:id/close`
- POST `/api/finance/cash-payments/:id/reverse`
- POST `/api/finance/bursaries/manual`
- GET `/api/finance/bursaries`
- GET / POST `/api/finance/deadlines`

### MTN sandbox module (`mtn-sandbox.js`)
- GET `/api/finance/mtn-sandbox/config`
- POST `/api/finance/mtn-sandbox/credentials`
- POST `/api/finance/mtn-sandbox/request-to-pay`
- GET `/api/finance/mtn-sandbox/transactions`
- GET `/api/finance/mtn-sandbox/transactions/:referenceId`

### Support reports
- POST `/api/support/reports`
- GET `/api/support/my-reports`
- GET `/api/support/reports`
- POST `/api/support/reports/clear-selected`
- GET `/api/support/reports/:id`
- GET `/api/support/reports/:id/screenshot`
- PATCH `/api/support/reports/:id`

### Announcements, progressive assessments, archives
- GET / POST `/api/announcements`
- DELETE `/api/announcements/:id`
- GET `/api/progressive/subjects`
- GET `/api/progressive`
- GET `/api/progressive/comparison`
- GET `/api/progressive/archives`
- GET `/api/progressive/archives/:id`
- POST `/api/progressive/archive`
- POST `/api/progressive/restore`

### Staff administration, recycle bin, audit
- GET / POST `/api/users`
- GET / PUT / DELETE `/api/users/:id`
- POST `/api/users/:id/reset-password`
- GET `/api/users/:id/credentials`
- POST `/api/users/:id/registration-link`
- GET `/api/recycle-bin`
- POST `/api/recycle-bin/:id/restore`
- GET `/api/audit-logs`
- POST `/api/audit-logs/clear`

### Public/static and operational routes
- GET `/register/:token`
- GET `/app-version.json`
- GET `/`
- GET `/health`
- Static assets served from `public/`

## 3. Security controls that Kotlin must preserve

1. **HTTP security headers and CSP:** nosniff, frame denial, strict referrer policy, permissions policy, HSTS, CSP with hashes/nonces, and cross-origin opener policy.
2. **Proxy trust:** Express trusts one HTTPS-terminating proxy hop. The Kotlin deployment must be configured for the actual proxy topology; it must not blindly trust arbitrary forwarded headers.
3. **Session security:** PostgreSQL-backed sessions; cookie name `kqps.sid`; legacy `connect.sid` cookie compatibility; HttpOnly, Secure, SameSite=Lax, rolling 30-minute expiry.
4. **Session secret:** requires a configured secret of at least 64 characters; startup refuses a weak/missing value. Never commit the secret or its value.
5. **CSRF/origin protection:** state-changing requests are restricted to the configured official application origin, with a specific native Google sign-in exception.
6. **Rate limits:** shared PostgreSQL counters, HMAC-hashed client IPs, 15-minute windows, general/write/login/setup/registration buckets; fail closed with 503 if rate-limit storage is unavailable.
7. **Request size limits:** JSON default 1 MB; selected bulk import/export endpoints have larger fixed limits; URL-encoded bodies limited to 64 KB; XLSX preflight has a 15 MB cap.
8. **Private API caching:** API responses are marked private/no-store.
9. **Authorization:** route-level roles and scoped class/stream checks, including administrator, director, bursar, finance, teacher, and report-remarks permissions. The exact policy must be mapped route-by-route during service extraction.
10. **Audit and deletion controls:** state-changing API activity is audited; sensitive deletion/restore actions require password confirmation; recycle-bin expiry cleanup runs periodically.
11. **Password/session lifecycle:** password changes and administrator resets revoke other active sessions.
12. **Payment integrity:** manual mobile-money recording/verification endpoints are intentionally disabled; provider-confirmed flows and sandbox credentials/transactions have separate guarded endpoints.
13. **Sensitive logging:** credentials, session cookies, tokens, payment details, and pupil/staff personal data must not be written to logs.

## 4. Important database migration hazard

The current Node startup path calls initialization routines that execute DDL and data work:
- `initManageSubjectsGrading(pool, app)`
- `initFinanceFoundation(pool)`
- creates MTN sandbox configuration and transaction tables
- runs recycle-bin cleanup and schedules periodic cleanup

In particular, `initFinanceFoundation` alters/creates tables, indexes, functions, triggers, and backfills payment codes for existing pupils. The Kotlin service must **not** copy these routines into automatic startup. Existing schema ownership and any required SQL migrations must be separated, reviewed, and explicitly applied through a controlled migration process. No production database migration is authorized by this branch work.

## 5. Kotlin migration sequence

1. Finish route-to-permission, route-to-table, transaction, integration, and test mapping.
2. Create a standalone Kotlin/JVM + Ktor service skeleton on this branch only.
3. Add configuration validation, health endpoint, structured redacted logging, PostgreSQL connection support, and automated tests.
4. Establish API contract tests against documented existing behavior before migrating business routes.
5. Migrate one bounded domain at a time; retain the Node service as production and rollback reference.
6. Build native Kotlin Android clients only after API contracts and session compatibility are verified.
7. Evaluate Kotlin/JS for browser logic in a separate incremental workstream; do not assume HTML, CSS, browser APIs, or static assets become Kotlin source.

## 6. Remaining evidence needed

- Full route-to-table and role/permission matrix.
- Inventory of all environment variable **names** (values excluded), object-storage call sites, Google OAuth token verification, and payment-provider behavior.
- Existing test coverage mapped to each domain and baseline test results.
- Runtime verification of the current production contract in a safe staging environment.

**This document records source inspection only. No Kotlin application code has been created yet, and no production resources have been modified.**
