# School Management System — Flutter Android app

This is the native Flutter mobile client for the existing BasicDeploy school management system.

## Backend
- Production API: `https://4ebwo9yw.basicdeploy.com`
- Uses the existing `/api/login`, `/api/me`, `/api/dashboard`, `/api/students`, and `/api/attendance` endpoints.
- Login is session-based. The app stores only the server session cookie using `flutter_secure_storage` with Android encrypted shared preferences (backed by Android Keystore); it does not persist cookies in an application-support file or store staff passwords. The cookie is deleted on logout.
- All class/stream permissions remain enforced by the existing server.

## Build
Install Flutter 3.24+ and Android SDK, then run:

```sh
flutter pub get
flutter create . --platforms=android
flutter build apk --release --dart-define=API_BASE_URL=https://4ebwo9yw.basicdeploy.com
```

The initial mobile foundation includes sign-in, session restoration, dashboard, pupil list, and the school's absent-only attendance workflow. Additional modules (assessments, marks, report cards, remarks, staff administration, imports, recycle bin, audit tools, and exports) will be implemented in subsequent screens against the existing API. No backend database or web-app files are changed by this Flutter project.
