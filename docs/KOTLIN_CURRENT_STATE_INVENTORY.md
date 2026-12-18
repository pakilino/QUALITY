# Kotlin Migration — Current-State Inventory

**Status:** Initial inventory; not a complete route-by-route audit.  
**Branch:** `kotlin-migration`  
**Production impact:** None. This document records repository structure only; it does not change the live service, database, or credentials.

## Confirmed architecture

| Area | Current implementation | Migration implication |
|---|---|---|
| Backend | Node.js 26, Express 4, ES modules; `server.js` is approximately 290 KB | Large monolithic server needs route/domain mapping before safe extraction into Kotlin/Ktor |
| Backend modules | Separate JavaScript modules for finance, grading, remarks, rate limiting, request limits, and other domain logic | Each module needs dependency and contract analysis before translation |
| Database | PostgreSQL via `pg`; session storage uses PostgreSQL | Retain the existing database and schema; do not run schema changes during code migration |
| Browser application | Large HTML/CSS/JavaScript application in `public/`; `public/index.html` is approximately 611 KB | Kotlin/JS can replace selected application logic, but HTML/CSS and browser APIs remain web technologies |
| Companion Android app | Flutter/Dart under `mobile/`; API client uses Dio and Android Keystore-backed secure storage for the session cookie | Replace with native Kotlin/Android while preserving API contracts and secure session handling |
| Android WebView app | Flutter/Dart wrapper under `mobile-webview/` | Replace wrapper with Kotlin Android WebView only after matching navigation, error, and external-link behavior |
| Tests | Node built-in test runner under `tests/` | Existing tests become behavioral references; add Kotlin unit and API contract tests |
| Database migrations | SQL files under `migrations/` | SQL remains SQL; review and preserve existing migration history |

## Confirmed mobile behavior and constraints

- The Flutter companion app authenticates against the existing API and restores a server session.
- It stores the session cookie in secure Android storage, not staff passwords.
- The API client calls login, current-user, dashboard, pupil, and attendance endpoints.
- The WebView wrapper restricts navigation to HTTPS, keeps approved hosts in-app, sends other HTTPS links to the external browser, supports Android back navigation, and displays a retry screen for main-frame load failures.
- Both mobile projects currently depend on the existing production service; neither has a separate database.

## Security and compatibility requirements

- Keep production credentials, OAuth secrets, session secrets, payment credentials, and signing material outside Git.
- Preserve server-side authorization and class/stream permissions; client-side checks are not a substitute.
- Preserve session-cookie compatibility during any client or server transition.
- Preserve API request/response shapes until the Kotlin replacement passes contract tests.
- Do not copy production data into test fixtures.
- Do not deploy, alter production environment variables, or change the production database as part of this inventory.

## Work still required before backend implementation

1. Enumerate every Express route, HTTP method, middleware chain, and response contract in `server.js` and imported modules.
2. Map each route to its database tables, transaction boundaries, permission checks, and audit behavior.
3. Inventory scheduled/background tasks, file uploads/downloads, object-storage operations, exports, and third-party integrations.
4. Map existing automated tests to the routes and domains they protect.
5. Identify configuration variables by name only; never record their values.
6. Establish baseline test/build results and identify missing test coverage.

## Recommended migration order

1. Complete route, data-access, permission, and integration inventory.
2. Add a Kotlin/JVM + Ktor service skeleton on this branch, with health checks, configuration validation, safe logging, PostgreSQL connectivity, and automated tests.
3. Migrate one low-risk, well-tested API domain at a time behind contract tests.
4. Build the native Kotlin Android client against the stable API contract.
5. Migrate browser application logic incrementally to Kotlin/JS where it provides clear value.
6. Run staging and rollback verification before considering any production cutover.

**No application code has been converted by this inventory.** The current Node.js service remains the production reference and rollback path.
