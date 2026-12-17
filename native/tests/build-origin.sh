#!/usr/bin/env bash
# Build only in a throwaway directory. Never reuse developer signing material.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ANDROID_HOME:?Set ANDROID_HOME to an absolute SDK path}"
unset SIGN_STORE SIGN_PASS APP_ORIGIN
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/native" "$work/room"
cp -r native/{build.sh,configure.mjs,AndroidManifest.xml,res,src} "$work/native"
cp room/origin.mjs "$work/room"
cd "$work"
reject(){
 if bash native/build.sh >check.log 2>&1; then echo "Invalid origin accepted"; exit 1; fi
 grep -q 'APP_ORIGIN' check.log
 test ! -e native/artifacts/ledger.apk
}
reject
for APP_ORIGIN in 'http://ledger.example.com' 'https://name:pass@example.org' 'https://example.org/sub' 'https://example.org?' 'https://example.org#' 'https://example.org:65536'; do
 export APP_ORIGIN
 reject
done
echo 'Build entry rejected missing and invalid origins'
check(){
 APP_ORIGIN="$1" bash native/build.sh >build.log 2>&1 || { tail -20 build.log; exit 1; }
 grep -q 'Verified using v3 scheme.*true' build.log
 grep -q "package: name='top.visail.flat'" build.log
 unzip -p native/artifacts/ledger.apk classes.dex | strings >dex.txt
 grep -Fq "$2/api" dex.txt
 grep -Fq "$2/capabilities" dex.txt
 if grep -Eq 'qa-login|127\.0\.0\.1:3443' dex.txt; then exit 1; fi
 echo "Verified signed build for $2"
}
check 'HTTPS://LEDGER.Example.com:443/' 'https://ledger.example.com'
export SIGN_PASS=$(openssl rand -hex 24)
export SIGN_STORE="$work/test.p12"
keytool -genkeypair -alias ledger -keyalg RSA -keysize 3072 -validity 2 -dname 'CN=Disposable Build Test' -storetype PKCS12 -keystore "$SIGN_STORE" -storepass:env SIGN_PASS
check 'https://rent.example.org:8443' 'https://rent.example.org:8443'
if grep -Fq 'ledger.example.com' dex.txt; then exit 1; fi
