# KQPS Kotlin backend foundation

This is an isolated Kotlin/JVM + Ktor service scaffold for the migration branch. It does not replace the Node.js service.

## Current scope

- Ktor/Netty application with a basic `GET /health` endpoint.
- Environment validation for `KQPS_ENV` and `PORT`.
- Database configuration is disabled by default. If explicitly enabled, this foundation accepts configuration only for `local` or `test` environments and requires a PostgreSQL JDBC URL.
- No database driver, connection pool, production authentication routes, domain routes, schema migration runner, or startup DDL is included yet.
- A testable legacy Node scrypt password verifier is included, using the existing UTF-8 inputs and scrypt parameters. It verifies only; it does not create or update user password records.
- Health output reports only whether database configuration is disabled/configured; it never includes a URL or credential.

## Run locally

Requires JDK 17 and Gradle 8.x installed locally:

```sh
gradle test
gradle run
```

The service listens on port 8080 by default. Set `PORT` to change it.

## Safety

Do not set `KQPS_ENABLE_DATABASE=true` for staging or production. Do not use production connection strings for this scaffold. Database connectivity will be introduced only after a disposable test database and explicit migration strategy are ready.

This directory is a foundation only. It is not yet a replacement backend and must not be deployed as the live KQPS service.


## Continuous integration

The `Kotlin backend checks` GitHub Actions workflow runs `gradle clean test` on pushes and pull requests that change this directory. A successful workflow run is required before this scaffold is treated as build-verified.
