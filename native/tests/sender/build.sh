#!/usr/bin/env bash
set -euo pipefail
unset SIGN_STORE SIGN_PASS
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:?set ANDROID_HOME}
bt=${BUILD_TOOLS:-$sdk/build-tools/35.0.0}
jar=$sdk/platforms/android-35/android.jar
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p out "$out/classes"
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$out/classes" src/*.java
"$bt/d8" --lib "$jar" --min-api 28 --output "$out" "$out"/classes/app/spliit/synthetic/*.class
"$bt/aapt2" compile --dir res -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest AndroidManifest.xml -o "$out/base.apk" "$out/res.zip"
(cd "$out" && zip -q base.apk classes.dex)
"$bt/zipalign" -f -p 4 "$out/base.apk" "$out/aligned.apk"
if [[ -z "${SIGN_STORE:-}" ]];then
 export SIGN_PASS=$(openssl rand -hex 24)
 SIGN_STORE=$out/temp.p12
 keytool -genkeypair -alias test -keyalg RSA -keysize 3072 -validity 730 -dname 'CN=Room Ledger Temporary Test' -storetype PKCS12 -keystore "$SIGN_STORE" -storepass:env SIGN_PASS
fi
"$bt/apksigner" sign --ks "$SIGN_STORE" --ks-pass env:SIGN_PASS --out out/room.apk "$out/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs out/room.apk
"$bt/zipalign" -c -p 4 out/room.apk
"$bt/aapt" dump badging out/room.apk
sha256sum out/room.apk
