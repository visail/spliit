# Disposable emulator only. Archive the pinned client and server without edits.
export ANDROID_SDK_ROOT=$ANDROID_HOME ANDROID_AVD_HOME=$ANDROID_HOME/avd ANDROID_I_WANT_MY_TCG=yes PATH="$ANDROID_HOME/platform-tools:$PATH"
export OLD="$d/old"
mkdir -p "$OLD"
git archive 9bb4b5ee1a346d6da8a8e08eae9dc6b6c06c970d | tar -x -C "$OLD"
ln -s "$PWD/node_modules" "$OLD/node_modules"
adb start-server
if adb devices | grep -q "[[:space:]]device$";then echo "Use an isolated emulator host";exit 1;fi
timeout 2400 "$ANDROID_HOME/emulator/emulator" @Room -read-only -no-window -gpu swiftshader_indirect -accel off -no-audio -no-snapshot -no-boot-anim -cores 2 -memory 2048 >"$d/emu" 2>&1 &
pid=$!
trap 'kill "$pid" ${server:-} "$pg" || true;wait "$pg" || true; rm -rf "$d"' EXIT
(cd "$OLD"; npm run build; bash native/build.sh qa) >"$d/oldbuild" 2>&1 || { tail -20 "$d/oldbuild";exit 1; }
sha256sum "$OLD/native/artifacts/qa.apk"
bash native/tests/sender/build.sh >"$d/sender"
for i in {1..160};do sleep 5;kill -0 "$pid" || { tail -20 "$d/emu"; exit 1; }
if [ "$(adb shell getprop sys.boot_completed 2>/dev/null |tr -d '\r')" = 1 ];then break;fi;done
[[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]
echo BOOTED
adb reverse tcp:3443 tcp:3443
for i in {1..80};do
 if adb shell service check input | grep -q ": found" && adb shell service check package | grep -q ": found" && adb shell input keyevent 82;then break;fi
 sleep 4
done
source native/tests/compat-body.sh
