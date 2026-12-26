#!/bin/sh
# The real release build: an app bundle for Google Play and the same app as an APK, signed with the owner's own key.
# Usage: SOTTO_API_URL=https://... scripts/build-store.sh [folder with sotto.jks and password.txt, default ~/.sotto-signing]
set -e
KEYS="${1:-$HOME/.sotto-signing}"; [ -f "$KEYS/sotto.jks" ] && [ -f "$KEYS/password.txt" ] || { echo "No signing key in $KEYS" >&2; exit 1; }
cd "$(dirname "$0")/../apps/mobile"
export JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" SOTTO_RELEASE=1
unset SOTTO_ALLOW_HTTP
# Keeps the builder's name out of the app: see build-android.sh.
ROOT="$(cd ../.. && pwd)"; export CCC_OVERRIDE_OPTIONS="# +-ffile-prefix-map=$HOME=/home +-ffile-prefix-map=${ROOT%% *}=/src"
if [ -n "$GOOGLE_SERVICES_JSON" ]; then cp "$GOOGLE_SERVICES_JSON" google-services.json; export GOOGLE_SERVICES_JSON=./google-services.json; fi
npx expo prebuild -p android --clean
cd android
# In a file that is only there during the build, so the password does not appear in the list of running programs.
cp gradle.properties gradle.properties.plain; chmod 600 gradle.properties
trap 'mv -f gradle.properties.plain gradle.properties' EXIT INT TERM
PW="$(cat "$KEYS/password.txt")"; I=android.injected.signing
printf '\n%s\n' "$I.store.file=$KEYS/sotto.jks" "$I.store.password=$PW" "$I.key.alias=sotto" "$I.key.password=$PW" >> gradle.properties
./gradlew :app:bundleRelease :app:assembleRelease -PreactNativeArchitectures="${SOTTO_ABIS:-arm64-v8a,armeabi-v7a}" --console=plain --build-cache
