set +e
pkg=top.visail.flat.qa
events(){ adb exec-out run-as "$pkg" cat files/events; }
waitfor(){ for i in {1..24};do sleep 4;events | grep -q "$1" && return;done;events; }
launch(){ adb shell am start -n "$pkg"/top.visail.flat.Main; }
testapp(){
 bash native/build.sh qa >"$d/qa" 2>&1 || { head -c 800 "$d/qa";return; }
 adb install --no-incremental -r native/artifacts/qa.apk
 launch
 waitfor 'saved'
 events
 for f in home stats entry;do adb exec-out run-as "$pkg" cat files/$f.png >native/artifacts/$f.png;done
 adb shell am force-stop "$pkg"
 launch
 waitfor 'home 3'
 adb shell am force-stop "$pkg"
 node -e 'require("sharp")({create:{width:200,height:340,channels:3,background:"#427dcc"}}).png().toFile(process.argv[1])' "$d/fixture.png"
 adb push "$d/fixture.png" /sdcard/Pictures/fixture.png
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/fixture.png
 for n in 1 2;do
 adb shell am force-stop app.spliit.synthetic
 adb shell am start -n app.spliit.synthetic/.Send
 for i in {1..16};do sleep 4; [ "$(events|grep -c prefilled)" -ge "$n" ] && break;done
 events
 done
 sleep 12
 for attempt in {1..8};do
 timeout 30 adb shell uiautomator dump /sdcard/native-qa.xml
 adb exec-out cat /sdcard/native-qa.xml >"$d/ui"
 xy=$(python3 native/tests/pick.py "$d/ui")
 echo "picker $xy"
 if [ -n "$xy" ];then adb shell input tap $xy;sleep 8;fi
 if events | grep -q "picked image";then break;fi
 done
 if ! events | grep -q "picked image";then adb shell input keyevent 4;fi
 echo yes >"$d/revoke"
 waitfor 'login 3'
 tail -3 "$d/fixture"
 events
}
testapp
result=$(events)
for expected in 'saved 8' 'home 3' 'login 3';do
 grep -q "$expected" <<<"$result" || { echo "missing $expected";exit 1; }
done
test "$(grep -c prefilled <<<"$result")" = 2 || exit 1
grep -q 'picked image' <<<"$result" || { echo "System picker not verified";exit 2; }
