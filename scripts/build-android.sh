#!/bin/sh
# Release-mode build that may talk to the local http server. For testing only: signed with Expo's public debug key.
set -e
cd "$(dirname "$0")/../apps/mobile"
export JAVA_HOME="${JAVA_HOME:-$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" SOTTO_ALLOW_HTTP=1
[ "$1" = --clean ] && npx expo prebuild -p android --clean
[ -d android ] || npx expo prebuild -p android
cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain --build-cache
