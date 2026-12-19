#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:?set ANDROID_HOME}
bt=${BUILD_TOOLS:-$sdk/build-tools/35.0.0}
jar=$sdk/platforms/android-35/android.jar
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p artifacts "$out/classes"
cp -r res AndroidManifest.xml "$out/"
dest=artifacts/ledger.apk
apk="$out/signed.apk"
flavor="$out/Flavor.java"
if (( $# > 1 )) || [[ $# == 1 && $1 != qa ]]; then
 echo 'Usage: bash native/build.sh [qa]' >&2
 exit 2
fi
if [[ ${1:-} == qa ]];then
 unset SIGN_STORE SIGN_PASS
 dest=artifacts/qa.apk
 flavor=tests/Flavor.java
 sed -i 's/package="top.visail.flat"/package="top.visail.flat.qa"/;s/top.visail.flat.csv/top.visail.flat.qa.csv/;s/<application /<application android:debuggable="true" android:networkSecurityConfig="@xml\/qa" /' "$out/AndroidManifest.xml"
 mkdir -p "$out/res/xml" "$out/res/raw"
 cp "$ROOM_TLS_DIR/ca.pem" "$out/res/raw/ca.pem"
 echo '<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="@raw/ca"/></trust-anchors></base-config></network-security-config>' >"$out/res/xml/qa.xml"
else
 node configure.mjs "$flavor"
fi
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$out/classes" src/*.java "$flavor"
"$bt/d8" --lib "$jar" --min-api 28 --output "$out" "$out"/classes/top/visail/flat/*.class
"$bt/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest "$out/AndroidManifest.xml" -o "$out/base.apk" "$out/res.zip"
(cd "$out" && zip -q base.apk classes.dex)
"$bt/zipalign" -f -p 4 "$out/base.apk" "$out/aligned.apk"
if [[ -z "${SIGN_STORE:-}" ]];then
 export SIGN_PASS=$(openssl rand -hex 24)
 SIGN_STORE=$out/temp.p12
 keytool -genkeypair -alias test -keyalg RSA -keysize 3072 -validity 730 -dname 'CN=Room Ledger Temporary Test' -storetype PKCS12 -keystore "$SIGN_STORE" -storepass:env SIGN_PASS
fi
"$bt/apksigner" sign --ks "$SIGN_STORE" --ks-pass env:SIGN_PASS --out "$apk" "$out/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$apk"
"$bt/zipalign" -c -p 4 "$apk"
"$bt/aapt" dump badging "$apk"
mv "$apk" "$dest"
sha256sum "$dest"
