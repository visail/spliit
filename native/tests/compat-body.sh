export COMPAT_OLD=$OLD
node --import tsx native/tests/fixture.mjs --emulator >"$d/fixture" 2>&1 &
server=$!
pkg=top.visail.flat.qa
waitdb(){
 for i in {1..60};do
  if [[ -f $d/$1 ]]; then echo "$1 OK"; return 0;fi
  kill -0 "$server" || { tail -20 "$d/fixture";return 1; }
  sleep 2
 done
 return 1
}
expect(){
 for i in {1..65};do
  sleep 4
  adb exec-out run-as "$pkg" cat files/events >"$d/events" || true
  if grep -q "$1" "$d/events";then tail -5 "$d/events";return 0;fi
  if grep -q Exception "$d/events";then break;fi
 done
 cat "$d/events";return 1
}
launch(){ adb shell am start -n "$pkg"/top.visail.flat.Main; }
share(){ adb shell am force-stop app.spliit.synthetic;adb shell am start -n app.spliit.synthetic/.Send; }
flag(){ adb shell run-as "$pkg" mkdir -p files;adb shell run-as "$pkg" touch "files/$1"; }
capture(){ adb exec-out run-as "$pkg" cat "files/$1.png" >"native/artifacts/compat-$1.png"; }
waitdb legacyReady
bash native/build.sh qa >"$d/newbuild" 2>&1 || { tail -20 "$d/newbuild";exit 1; }
sha256sum native/artifacts/qa.apk
adb install --no-incremental -r native/tests/sender/out/room.apk
adb install --no-incremental -r "$OLD/native/artifacts/qa.apk"
launch
expect 'saved 8'
adb shell am force-stop "$pkg"
touch "$d/upgrade"
waitdb upgraded
launch
expect 'home 3'
adb shell pm clear "$pkg"
launch
expect 'saved 9'
adb shell am force-stop "$pkg"
share
expect 'prefilled'
adb shell pm clear "$pkg"
flag batchTest
launch
expect 'back OK'
grep 'confirmed 1' "$d/events"
capture batch
touch "$d/checkOld"
waitdb oldOK
adb uninstall "$pkg"
adb install --no-incremental -r native/artifacts/qa.apk
flag categoryTest
launch
expect 'ready for share'
adb shell am force-stop "$pkg"
share
expect 'ready for repeat'
share
expect 'category saved OK'
capture suggested
capture corrected
adb shell pm clear "$pkg"
touch "$d/reverse"
waitdb reversed
flag legacyTest
launch
expect 'ready for share'
adb shell am force-stop "$pkg"
share
expect 'category saved OK'
capture uncertain
touch "$d/done"
waitdb bothOK
tail -10 "$d/fixture"
