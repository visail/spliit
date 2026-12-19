export ANDROID_SDK_ROOT=$ANDROID_HOME ANDROID_AVD_HOME=$ANDROID_HOME/avd ANDROID_I_WANT_MY_TCG=yes PATH="$ANDROID_HOME/platform-tools:$PATH"
node --import tsx native/tests/fixture.mjs --emulator >"$d/fixture" 2>&1 &
server=$!
adb start-server
timeout 1800 "$ANDROID_HOME/emulator/emulator" @Room -read-only -no-window -gpu swiftshader_indirect -accel off -no-audio -no-snapshot -no-boot-anim -cores 2 -memory 2048 >"$d/emu" 2>&1 &
pid=$!
trap 'kill "$pid" "$server" "$pg" || true;wait "$pg" || true; rm -rf "$d"' EXIT
for i in {1..145};do sleep 5;kill -0 "$pid" || { tail "$d/emu"; exit 1; }
if [ "$(adb shell getprop sys.boot_completed 2>/dev/null |tr -d '\r')" = 1 ];then break;fi;done
echo BOOTED
tail -c 350 "$d/fixture"
adb reverse tcp:3443 tcp:3443
for i in {1..80};do
 if adb shell service check input | grep -q ": found" && adb shell service check package | grep -q ": found" && adb shell input keyevent 82;then break;fi
 sleep 4
done
if [[ ${PRESET_QA:-} == 1 ]]; then source native/tests/preset.sh; exit; fi
if [[ ${CSV_QA:-} == 1 ]]; then source native/tests/csv.sh; exit; fi
if [[ ${MONTHLY_QA:-} == 1 ]]; then source native/tests/monthly.sh; exit; fi
if [[ ${BATCH_QA:-} == 1 ]]; then source native/tests/batch.sh; exit; fi
bash native/tests/sender/build.sh >"$d/sender"
adb install --no-incremental -r native/tests/sender/out/room.apk
test -f native/tests/run.sh
source native/tests/run.sh
