# KQPS security remediation rollout

This branch contains the first code-level remediation for the exposed first-administrator setup flow. It is intentionally not deployed to the live container.

## 1. One-time administrator bootstrap

The setup route now requires both:
- `KQPS_BOOTSTRAP_TOKEN`: a random secret of at least 32 characters.
- `KQPS_BOOTSTRAP_EXPIRES_AT`: an ISO-8601 expiry timestamp.

The token is accepted only in the `x-kqps-bootstrap-token` request header. The server compares fixed-length SHA-256 digests with a timing-safe comparison. The first-admin transaction records a hash of the consumed token and refuses a second setup. The public status response only advertises setup when a valid, unexpired token is configured and unused.

### Provider configuration required before rollout

Generate a token in a trusted terminal, for example:

```sh
openssl rand -hex 32
```

Set the result as the BasicDeploy secret/environment variable `KQPS_BOOTSTRAP_TOKEN`. Set `KQPS_BOOTSTRAP_EXPIRES_AT` to a short expiry (for example, 30 minutes after configuration) in ISO-8601 UTC format. Do not paste the token into chat, source control, deployment logs, or a public issue. After the first administrator has been created, remove both environment variables from the container. The database consumed-token record remains as a second one-time guard.

If the variables are not configured, first-run setup is deliberately unavailable; ordinary login continues to work.

## 1a. Preserve at least one administrator

Startup now installs a PostgreSQL trigger on `ct_users` that rejects deletion or demotion of the final `admin` / `Sole Administrator` account. A transaction-scoped advisory lock serializes concurrent attempts, so two simultaneous requests cannot both remove the last two administrators. This is defense in depth; the application-level restrictions remain in place. The trigger does not create an administrator and does not change existing accounts.

## 2. Database privilege separation — provider/admin action still required

The current runtime database login owns the application tables and cannot create/manage database roles. The database administrator/provider must provision:
- a migration/owner role used only for schema migrations;
- a runtime role with only the minimum required DML privileges on the application schema;
- no runtime ownership, schema creation, role creation, or unnecessary TRUNCATE privileges.

The runtime connection must then be changed to the restricted role after verifying all startup migrations and session-store operations. Do not revoke the current role's privileges until the replacement role has been tested.

## 3. Row-level security — application refactor and test gate

RLS is not enabled by this branch. Enabling it before the app sets request-scoped identity inside every transaction would break legitimate access or create pooled-connection context leakage. A follow-up must:
- centralize DB transactions and apply identity with transaction-local settings;
- define policies for school, class, stream, and finance boundaries;
- ensure every query path (including background jobs, exports, imports, and session storage) is covered;
- test connection reuse and rollback paths before enabling policies.

## 4. Non-root process — hosting capability check

The live process currently runs as root. BasicDeploy must confirm a supported non-root execution mechanism and writable locations for session secrets, OAuth files, temporary credential keys, and application logs. Do not change ownership or start the production process as another user until these paths and restart behavior are verified.

## 5. Payment-code hardening

Existing payment codes are eight-digit numeric bearer credentials and are rate-limited by IP, network, code, and a shared global bucket. Changing their format requires a coordinated database constraint, generator, migration, API validation, and UI compatibility change. This branch does not silently invalidate existing pupil codes. The regeneration audit event now records only whether a previous code was replaced and whether a new code was issued; it no longer copies either bearer code into audit details. Historical audit rows, if any, are not rewritten by this patch. A future migration should introduce a stronger format with a transition plan, preserve old codes only for a defined period, and add scheduled cleanup for expired lookup-attempt rows.

## 6. Verification and deployment gates

Before merge/deploy:
- run repository CI and JavaScript syntax checks;
- test first-run setup with valid, invalid, expired, and replayed tokens;
- verify no setup path is available when bootstrap variables are absent;
- verify ordinary login, logout, session renewal, password reset, Android WebView login, finance lookup, and all role/class/stream workflows;
- provision and test the restricted DB role and hosting non-root configuration separately;
- complete the RLS refactor and security regression suite before claiming row-level protection.

No live files, database records, accounts, permissions, or running processes are changed by this branch alone.
