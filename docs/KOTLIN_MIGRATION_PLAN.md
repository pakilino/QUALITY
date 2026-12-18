# KQPS Kotlin Migration Plan

## Goal
Move KQPS application logic toward Kotlin while preserving the existing production service, database, user accounts, uploaded files, integrations, and security behavior until a replacement has passed parity testing.

## Safety rules
- Work only on the `kotlin-migration` branch until the migration is reviewed and approved.
- Do not deploy this branch to the live BasicDeploy service during development.
- Do not modify production database records, production environment variables, OAuth credentials, payment credentials, session secrets, or encryption keys.
- Do not copy production data or secrets into Git.
- Keep the current `main` branch and live Node.js service operational as the rollback path.
- Preserve existing API routes and response contracts during the transition, unless a documented compatibility change is approved.
- Never remove existing tests simply to make a new implementation pass.

## Current repository baseline
- Backend: Node.js 26 and Express, with PostgreSQL access and multiple application modules.
- Web interface: static HTML, CSS, and browser JavaScript in `public/`.
- Mobile sources: Flutter/Dart in `mobile/` and an Android WebView client in `mobile-webview/`.
- Database: PostgreSQL, with SQL migrations under `migrations/`.
- Tests: Node's built-in test runner under `tests/`.

## Target technology
- Backend: Kotlin/JVM with Ktor, PostgreSQL JDBC or a compatible Kotlin SQL layer, and explicit session, CSRF, authorization, rate-limit, and audit implementations.
- Android: native Kotlin Android application. Evaluate shared Kotlin Multiplatform modules only where they reduce duplicated business logic without compromising the existing Android experience.
- Browser application: migrate application behavior to Kotlin/JS in stages. HTML and CSS remain browser delivery formats; JSON remains an interchange/configuration format.
- Database: retain PostgreSQL. SQL schema and migration files remain SQL because that is the database's native migration format.
- Build and deployment metadata: retain required Gradle, JSON, YAML, and shell configuration formats.

## Migration phases

### Phase 1 — Baseline and compatibility inventory
- Inventory all backend modules, API routes, authorization checks, scheduled tasks, integrations, static assets, database migrations, and tests.
- Map each API route to its current request/response contract and role/scope rules.
- Record the security controls that must be preserved: authentication, session rotation/revocation, CSRF/origin validation, CSP/security headers, rate limits, input limits, secure password handling, audit logging, and private configuration handling.
- Establish reproducible build and test commands for the existing application.

### Phase 2 — Kotlin backend foundation
- Create an isolated Kotlin/JVM Gradle service using Ktor.
- Add health checks, structured logging with secret redaction, configuration validation, PostgreSQL connectivity, and integration-test infrastructure.
- Implement common middleware and security primitives before migrating business routes.
- Add contract tests comparing Kotlin responses with the existing service.

### Phase 3 — Domain and API migration
- Migrate features in small, testable groups: authentication/session handling; staff and class permissions; pupils and classes; attendance; assessments and grading; reports; finance and payment integrations; audit and recycle-bin workflows.
- Preserve transaction boundaries, constraints, role restrictions, class/stream scoping, and audit events.
- Use test databases and synthetic fixtures only.

### Phase 4 — Native Kotlin Android client
- Inventory both current mobile clients and their existing release/update behavior.
- Build the native Kotlin client against the existing API contracts.
- Preserve login, session compatibility, navigation, update checks, offline/error states, branding, and signing continuity.
- Do not publish an APK until regression tests and device testing pass.

### Phase 5 — Kotlin web client
- Migrate browser-side business logic incrementally to Kotlin/JS.
- Keep existing HTML/CSS assets where useful; generated browser output is not expected to be Kotlin source.
- Verify accessibility, responsive layouts, browser behavior, and API compatibility.

### Phase 6 — Verification and controlled cutover
- Run unit, integration, API contract, authorization, security, and end-to-end regression tests.
- Compare reports, grading calculations, finance totals, and exports against the existing implementation using synthetic/test data.
- Perform a staging deployment separate from production.
- Require explicit approval before any production cutover.
- Keep a tested rollback path to the current production service.

## Completion criteria
The migration is complete only when all required features have Kotlin implementations, API and data behavior match the existing system, security and authorization tests pass, Android and web regression testing passes, and a staged deployment is verified. Creating this plan or the branch alone does not mean the application has been converted.
