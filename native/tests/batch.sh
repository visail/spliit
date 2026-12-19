bash native/build.sh qa >"$d/qa" 2>&1 || { head -c 1000 "$d/qa";exit 1; }
pkg=top.visail.flat.qa
for i in {1..8};do adb install --no-incremental -r native/artifacts/qa.apk && break;sleep 10;done
# Software emulators can report boot completion before user storage unlocks.
for i in {1..40}; do
 if adb shell run-as "$pkg" mkdir -p files && adb shell run-as "$pkg" touch files/batchTest; then
  break
 fi
 sleep 5
 adb shell input keyevent 82 || true
done
adb shell run-as "$pkg" ls files/batchTest
if [[ $(adb shell getprop ro.build.version.sdk | tr -d "\r") -ge 33 ]]; then adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS; fi
if [[ ${FOREGROUND_ONLY:-0} == 0 ]]; then adb shell run-as "$pkg" touch files/jobTest; fi
adb shell am start -n "$pkg"/top.visail.flat.Main
for i in {1..90};do
 sleep 5
 adb exec-out run-as "$pkg" cat files/events >"$d/events" || true
 if grep -q 'background ready' "$d/events" && [[ ! -f "$d/forced" ]]; then
   touch "$d/forced"
   adb shell cmd jobscheduler run -f "$pkg" 715
   for attempt in {1..25};do
     sleep 3
     if adb shell dumpsys notification | grep -E 'NotificationRecord.*pkg=top[.]visail[.]flat[.]qa .*id=715 ' >/dev/null; then
       echo 'Background notification found before resume'
       break
     fi
   done
   adb shell am start -n "$pkg"/top.visail.flat.Main
 fi
 if grep -q 'back OK' "$d/events";then break;fi
done
cat "$d/events"
for f in preview batch monthlyReport inbox noticeDetail;do adb exec-out run-as "$pkg" cat files/$f.png >native/artifacts/$f.png;done
grep -q 'back OK' "$d/events"
