#!/bin/bash
# The simulator check: an isolated app's paired page in a web view at three sizes, then in Safari.
T="$(cd "$(dirname "$0")" && pwd)"; cd "$T" || exit 1
t() { echo "-- $(date +%T) $*"; }
t "$(sw_vers -productVersion), $(xcodebuild -version | tr '\n' ' ')"
RT=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys;r=[x for x in json.load(sys.stdin)["runtimes"] if x["isAvailable"] and x.get("platform","iOS")=="iOS"];r.sort(key=lambda x:[int(n) for n in x["version"].split(".")]);print(r[-1]["identifier"],r[-1]["version"])')
DT=$(xcrun simctl list devicetypes -j | python3 -c 'import json,sys;n={d["name"]:d["identifier"] for d in json.load(sys.stdin)["devicetypes"]};print(next(n[k] for k in ("iPhone 17 Pro","iPhone 16 Pro","iPhone 17","iPhone 16") if k in n))')
U=$(xcrun simctl create room "$DT" "${RT% *}") || exit 1; echo "$U" > udid; t "$DT on iOS ${RT#* }"
trap 'xcrun simctl shutdown "$U"; xcrun simctl delete "$U"' EXIT
chmod +x ./*.sh; rm -f io/url; ./build-ios.sh || exit 1
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
P=$(cat part)
if [ "$P" = room ]; then t "web view"; LAB_SCRIPT=room.py ./serve.sh
else t "Safari"; xcrun simctl openurl "$U" "$(cat io/link.txt)"; sleep 40; LAB_SCRIPT=safari.py LAB_APP=com.apple.mobilesafari ./serve.sh; fi
t end
