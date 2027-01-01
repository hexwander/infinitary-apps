#!/bin/bash
# Starts the drag server, runs one measuring script against it, then ends it.
T="$(cd "$(dirname "$0")" && pwd)"; U=$(cat "$T/udid"); S="${LAB_SCRIPT:-measure.py}"; rm -f "$T/io/stop-serve" "$T/io/serve" "$T/io/js.in" "$T/io/js.out" "$T/io/drag.in"
for try in 1 2 3; do
TEST_RUNNER_LAB_IO="$T/io" TEST_RUNNER_LAB_APP="${LAB_APP:-lab.room.host}" xcodebuild test-without-building -project "$T/touch/Touch.xcodeproj" -scheme Touch -only-testing:TouchUITests/ServeTests -destination "platform=iOS Simulator,id=$U" -derivedDataPath "$T/touch-dd" CODE_SIGNING_ALLOWED=NO > "$T/serve.log" 2>&1 & X=$!
for i in $(seq 900); do [ -f "$T/io/serve" ] && break; kill -0 $X 2>/dev/null || break; sleep 1; done
[ -f "$T/io/serve" ] && break; echo "the drag server did not start, try $try"; sleep 20; done
if [ -f "$T/io/serve" ]; then ( cd "$T" && python3 "$S" ); echo "script exit $?"; else echo "server did not start"; tail -20 "$T/serve.log"; fi
touch "$T/io/stop-serve"; wait $X; echo "serve exit $?"
