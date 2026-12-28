#!/bin/bash
# Runs the app tests on a virtual Android phone. Start the API and Expo first.
#   npm run test:app                      all four
#   npm run test:app -- 2-get-paid.yaml   just one
set -euo pipefail
cd "$(dirname "$0")"

sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$sdk/platform-tools:$sdk/emulator:$HOME/.maestro-cli/maestro/bin:$HOME/.maestro/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
# Maestro sends usage data to its makers unless told not to.
export MAESTRO_CLI_NO_ANALYTICS=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

stop() { echo "$1" >&2; exit 1; }
curl -sf -m 5 localhost:4000/health >/dev/null || stop 'The API is not running. Start it with: npm run api'
curl -sf -m 5 localhost:8081/status >/dev/null || stop 'Expo is not running. Start it with: npm run mobile'
command -v maestro >/dev/null || stop 'Maestro is not installed. See https://docs.maestro.dev'

# Only ever a virtual phone, because the tests sign out whoever is using the app.
phone() { adb devices | awk '/^emulator-.*device$/ { print $1; exit }'; }
if [ -z "$(phone)" ]; then
  echo 'Starting the virtual phone'
  nohup emulator -avd chakam_test -no-audio -no-boot-anim -no-snapshot >/dev/null 2>&1 &
  for _ in $(seq 60); do
    [ -n "$(phone)" ] && [ "$(adb -s "$(phone)" shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break
    sleep 2
  done
fi
id="$(phone)"
[ -n "$id" ] || stop 'The virtual phone did not start.'
adb -s "$id" shell pm path host.exp.exponent >/dev/null || stop 'Expo Go is not on the virtual phone.'

# So the virtual phone finds Expo and the API on this computer.
adb -s "$id" reverse tcp:8081 tcp:8081 >/dev/null
adb -s "$id" reverse tcp:4000 tcp:4000 >/dev/null

[ $# -gt 0 ] || set -- [1-4]-*.yaml
failed=0
for test in "$@"; do
  # Keeps the computer awake. Closing the lid still sends it to sleep, and the test then fails.
  caffeinate -i maestro --udid "$id" test "$test" || failed=1
done
exit $failed
