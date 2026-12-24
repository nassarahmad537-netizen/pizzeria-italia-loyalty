# Android-App „Pizzeria Italia Augustfehn“

Schlanke Hülle (Trusted Web Activity), die die bestehende Treuekarte unter
https://pizzeria-italia-treue.de öffnet. Änderungen an der Website sind ohne neue APK sofort in der App.

## Voraussetzung für die Vollbildanzeige

`/.well-known/assetlinks.json` muss auf der Domain online sein und den SHA-256-Fingerabdruck des
Signaturschlüssels enthalten. Sonst zeigt der Browser eine Adressleiste an.

## Signaturschlüssel

* Datei `treuekarte.p12` (PKCS12, Alias `treuekarte`), gespeichert in Netlify Blobs, Store `android-signing`.
* Passwort: Variable `ANDROID_KEYSTORE_PASSWORD` (vom Betreiber selbst gewählt).
* Beides **nie** in dieses öffentliche Repository legen. Ohne Schlüssel und Passwort sind keine Updates möglich.

Sicherungskopie herunterladen (im verknüpften Projektordner, angemeldet mit der Netlify CLI):

    netlify blobs:get android-signing treuekarte.p12 --output treuekarte.p12

## Neue Version bauen

Benötigt JDK 17 oder neuer und das Android SDK (Plattform 36, Build-Tools 36.0.0).
In `app/build.gradle` `versionCode` erhöhen und `versionName` anpassen, dann:

    export ANDROID_HOME=/pfad/zum/sdk
    export ANDROID_KEYSTORE_FILE=/pfad/zu/treuekarte.p12
    export ANDROID_KEYSTORE_PASSWORD=...
    ./gradlew assembleRelease

Ergebnis: `app/build/outputs/apk/release/app-release.apk`. Ohne `ANDROID_KEYSTORE_FILE` entsteht eine
unsignierte APK.
