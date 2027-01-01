#!/bin/bash
# Builds the throwaway web view app and the drag test, boots the throwaway simulator.
T="$(cd "$(dirname "$0")" && pwd)"; U=$(cat "$T/udid")
xcrun simctl bootstatus "$U" -b | tail -1
mkdir -p "$T/host/Room.app"; cp "$T/host/Info.plist" "$T/host/Room.app/Info.plist"
xcrun -sdk iphonesimulator swiftc -swift-version 5 -target arm64-apple-ios26.0-simulator "$T/host/main.swift" -o "$T/host/Room.app/Room" || exit 1
for n in 1 2 3 4; do
  ( cd "$T/touch" && xcodebuild build-for-testing -project Touch.xcodeproj -scheme Touch -destination "generic/platform=iOS Simulator" -derivedDataPath "$T/touch-dd" CODE_SIGNING_ALLOWED=NO ONLY_ACTIVE_ARCH=NO ARCHS=arm64 > "$T/touch-build.log" 2>&1 ) && break
  [ $n = 4 ] && { tail -30 "$T/touch-build.log"; exit 1; }; sleep 20
done
xcrun simctl install "$U" "$T/host/Room.app" && echo installed
