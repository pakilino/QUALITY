# KabaleQuality Android app

This Flutter Android app opens the live KabaleQuality school management system:
https://g2ltnqu5.basicdeploy.com

The web application remains the source of truth for accounts, permissions, features, and data. The APK does not create a second database or store staff passwords.

## Build locally
Install Flutter 3.24.5 and the Android SDK, then run:

```sh
cd mobile-webview
flutter create . --platforms=android
flutter pub get
flutter build apk --release
```

## Automated APK build
Open the **Actions** tab in this private repository, select **Build KabaleQuality Android APK**, and choose **Run workflow**. The completed APK is uploaded as a workflow artifact named `kabalequality-android-apk`.

The app currently provides a branded Android wrapper around the live web application. The native Flutter screens in the separate `mobile/` prototype are not included in this APK.
