# KQPS Authentication and Session Compatibility Contract

**Branch:** `kotlin-migration`  
**Status:** Source-derived contract; no Kotlin authentication endpoint is implemented.  
**Primary source:** `server.js`, `tests/security-hardening.test.mjs`, `tests/backend-security-scope.test.mjs`.

## 1. Session storage and cookie contract

| Property | Existing Node service | Kotlin parity requirement |
|---|---|---|
| Store | PostgreSQL via `connect-pg-simple` | Must read/write compatible records only after format compatibility is proven against a disposable database |
| Table | `user_sessions` | Do not create, alter or truncate this table from Kotlin startup |
| Session payload | Express session JSON, including `authenticatedAt` and `user` object | Preserve fields and JSON representation needed by existing Node routes and revocation queries |
| Current cookie name | `kqps.sid` | Preserve exact name |
| Legacy cookie | `connect.sid` accepted as incoming alias; outgoing current cookie may be mirrored for older clients | Maintain compatibility during staged migration; do not remove alias without a client rollout plan |
| Cookie flags | `HttpOnly`, `Secure`, `SameSite=Lax`, 30-minute max age, rolling renewal | Preserve flags, expiry and renewal semantics |
| Session secret | Required, minimum 64 characters; sourced from deployment environment/private file | Keep outside Git; never print or expose it |
| Regeneration | Login regenerates session ID before setting authenticated identity | Regenerate on successful login to prevent fixation |
| Save | Login explicitly saves session before success response | Persist before responding success |
| Logout | Destroys current session after logout audit attempt | Invalidate server-side record and expire both cookie aliases |
| Password changes | Revoke all other sessions but preserve current session | Match exact current-session exception |
| Admin password reset | Revoke all sessions for target account | Revoke all sessions belonging to target identity |

**Critical implementation note:** Express session cookies are signed values, not opaque unsigned IDs. The lockfile resolves `express-session` 1.19.0, `cookie-signature` 1.0.7 and `cookie` 0.7.2. The reference signing algorithm is HMAC-SHA256 over the UTF-8 session ID, standard Base64 with trailing `=` removed, and the decoded cookie value is `s:<session-id>.<signature>`. The Kotlin verifier in `ExpressSessionCookie` accepts the already-decoded cookie value; the HTTP adapter must separately implement compatible cookie parsing and percent-decoding (not treating `+` as a space). The verifier is tested only with a synthetic fixture. PostgreSQL session row shape and URL-encoded header parsing still require dedicated compatibility tests before any shared-session rollout.

## 2. Authentication contract

### Password login — `POST /api/login`

- Accepts `identifier` (or legacy `username`) and `password`.
- Looks up account by username.
- Password hashing is Node `crypto.scryptSync(password, salt, 64)`, with the stored salt string passed as UTF-8 input and the resulting 64-byte key encoded as lowercase hex.
- Maximum submitted password length is 128 characters; over-limit values are rejected before hashing.
- Failed login counters are shared across processes and keyed by account and source IP. The current policy uses separate account and IP thresholds, a 15-minute temporary block and a `Retry-After` response.
- Failed and throttled attempts are audited.
- On success, clear both failure counters, clear temporary-password encrypted material when required, regenerate session ID, set session identity and save session before returning.
- Session user fields include `id`, `username`, `role`, `assigned_class`, `assigned_stream`, and `must_change_password`.
- Success response: `{ "ok": true, "mustChangePassword": boolean }`.
- Invalid account/password response: HTTP 401 with `{ "error": "Invalid username or password" }`.
- Rate-limited response: HTTP 429 with a 15-minute wait message and `Retry-After`.
- Unexpected failure returns a generic sign-in error and reference ID; raw stack details must not be sent to clients.

### Password changes

- Administrator self-change requires current password verification, new-password policy validation and a password different from the current password.
- Forced password change requires an authenticated session with `must_change_password === true`.
- Hashing format remains the existing scrypt format until a separate password-hash migration is approved.
- Password changes revoke other sessions while preserving the current session, clear the forced-change flag and update the session copy.
- Admin reset revokes every session for the target account.

### Native Google sign-in — `POST /auth/google/native`

- Requires a Google ID token; token length and JWT shape are bounded.
- Current source calls Google's token-info endpoint, then validates audience against configured server client ID, issuer, expiration, verified email and matching subject.
- Account is matched to an existing registered staff account by normalized email; Google sign-in does not auto-create staff accounts.
- Session ID is regenerated and explicitly saved before redirect.
- The native route has a narrow CSRF/origin middleware exception because it authenticates using a Google-signed ID token.
- Kotlin implementation should use a maintained Google token verification library with trusted signature/key validation and equivalent claim checks; do not trust unverified JWT payload decoding as proof of identity.
- Do not expose Google client secrets. The public server client ID may be returned by the dedicated native-config endpoint.

## 3. Request-origin and CSRF contract

- All `POST`, `PUT`, `PATCH`, and `DELETE` requests are checked against the trusted application origin.
- Origin is taken from the `Origin` header, or from the parsed `Referer` origin when Origin is absent.
- Mismatched or missing origin is denied with HTTP 403 and a generic official-application message.
- The native Google sign-in route is the only explicit exception observed in this middleware.
- API responses default to `Cache-Control: private, no-store` and `Pragma: no-cache`.
- Browser and Android clients have different header capabilities; preserve the currently documented native exception only where the route has independent authentication.

## 4. Password hashing migration warning

Do not replace scrypt with bcrypt, PBKDF2 or Argon2 as an incidental part of the Kotlin port. Existing password records must continue to verify. First implement a test-only verifier for Node's exact scrypt parameters and confirm it against synthetic fixtures generated by Node. A future stronger-hash migration should be a separate, versioned rehash-on-login plan with rollback and test coverage.

## 5. Required tests before enabling Kotlin authentication

1. Verify synthetic Node-generated scrypt hashes in Kotlin, including wrong password and 128/129-character boundary.
2. Verify Express-compatible session cookie signature and URL encoding against Node-generated synthetic values.
3. Read/write compatible `user_sessions` records in disposable PostgreSQL; verify expiry and rolling renewal.
4. Verify session regeneration on login and invalidation on logout.
5. Verify current-session preservation and other-session revocation after password changes.
6. Verify all-session revocation after administrator reset.
7. Verify account and IP rate limits are atomic across two service instances and fail closed when PostgreSQL is unavailable.
8. Verify CSRF origin behavior, including missing Origin/Referer and the narrowly scoped native Google exception.
9. Verify Google token signature and claims using test keys/fixtures; never use production OAuth secrets in tests.
10. Verify the same success/error JSON, HTTP status and cookie behavior as the Node reference.

## 6. Safe migration order

1. Implement pure Kotlin password-hash verification and cookie-signature test utilities, with synthetic fixtures only.
2. Add disposable PostgreSQL integration tests for the existing session table schema.
3. Implement a read-only session compatibility probe; do not issue production writes.
4. Add contract tests comparing Node and Kotlin behavior.
5. Only after passing tests, implement authentication routes behind a disabled feature flag in the migration branch.
6. Keep Node as the only production authentication service until a separately approved staging rollout demonstrates existing browser and Android clients remain signed in and can log out safely.

No production credentials, session rows, password hashes, or user records are included in this document.
