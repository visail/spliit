bash native/build.sh qa >"$d/qa" 2>&1 || { head -c 1000 "$d/qa";exit 1; }
pkg=top.visail.flat.qa
for i in {1..8};do adb install --no-incremental -r native/artifacts/qa.apk && break;sleep 10;done
adb shell run-as "$pkg" mkdir -p files
adb shell run-as "$pkg" touch files/batchTest
adb shell am start -n "$pkg"/top.visail.flat.Main
for i in {1..55};do
 sleep 5
 adb exec-out run-as "$pkg" cat files/events >"$d/events" || true
 if grep -q 'back OK' "$d/events";then break;fi
done
cat "$d/events"
for f in preview batch;do adb exec-out run-as "$pkg" cat files/$f.png >native/artifacts/$f.png;done
grep -q 'back OK' "$d/events"
