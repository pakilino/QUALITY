# Kabale Quality Primary School Management System (KQPS)

This repository contains the application source exported from the running KQPS production system. The production database, object storage, and credentials remain in BasicDeploy and are deliberately not stored in GitHub.

## Components

- **Web application:** Node.js 26 and Express (`server.js`), with the school management interface and static assets in `public/`.
- **Mobile clients:** Flutter source in `mobile/` and the Android WebView client in `mobile-webview/`.
- **Tests:** Node's built-in test runner under `tests/`.
- **Database migration:** reviewed SQL migration files under `migrations/`.

## Run the web application

```sh
npm ci
npm start
```

The server must listen on `0.0.0.0:8080` when hosted on BasicDeploy. Configure the platform-provided `DATABASE_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, and `S3_BUCKET` environment variables in the hosting platform. Supply any other required authentication or payment credentials through secure environment settings. Never commit `.env` files, API keys, session secrets, or production data.

## Run tests

```sh
node --test tests/*.test.mjs
```

## Flutter clients

See `mobile/README.md` and `mobile-webview/README.md` for their respective build instructions. Both clients connect to the existing KQPS web service; they do not contain a separate production database.

## Production data and deployment

This repository is a source-code mirror. Updating GitHub does not by itself deploy changes to the BasicDeploy production container. Keep database contents, uploaded files, environment variables, and private backups managed separately from source control.