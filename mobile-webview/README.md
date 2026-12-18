# Kabale Quality Primary School — Android WebView app

This Android app opens the existing production school management system at:
https://4ebwo9yw.basicdeploy.com

It uses the live web application, so the existing server-side accounts, permissions, features and database remain authoritative. It does not create a second database or copy staff passwords into the APK.

## Build the APK

With Flutter 3.24.5 and Android SDK installed:

```sh
cd mobile-webview
flutter create . --platforms=android
flutter pub get
flutter build apk --release
```

The APK is created at `build/app/outputs/flutter-apk/app-release.apk`.
