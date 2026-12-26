#!/bin/sh
# Release-mode build that may talk to the local http server. For testing only: signed with Expo's public debug key.
set -e
cd "$(dirname "$0")/../apps/mobile"
export JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
case "$SOTTO_API_URL" in https:*) unset SOTTO_ALLOW_HTTP;; *) export SOTTO_ALLOW_HTTP=1;; esac
# The compiler writes source paths into the app, and with them the name of whoever builds it. (Cut at the first space, which flags can't hold.)
ROOT="$(cd ../.. && pwd)"; export CCC_OVERRIDE_OPTIONS="# +-ffile-prefix-map=$HOME=/home +-ffile-prefix-map=${ROOT%% *}=/src"
# The app carries a copy of its settings, so an absolute path would tell the builder's name. The copy here is ignored by git.
if [ -n "$GOOGLE_SERVICES_JSON" ] && [ "$GOOGLE_SERVICES_JSON" != ./google-services.json ]; then cp "$GOOGLE_SERVICES_JSON" google-services.json; export GOOGLE_SERVICES_JSON=./google-services.json; fi
[ "$1" = --clean ] && npx expo prebuild -p android --clean
[ -d android ] || npx expo prebuild -p android
cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures="${SOTTO_ABIS:-arm64-v8a}" --console=plain --build-cache
