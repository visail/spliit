#!/bin/bash
set -eu
export CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1 DO_NOT_TRACK=1 npm_config_update_notifier=false
: "${PG_BIN:?set PG_BIN for temporary PostgreSQL}"
export ROOM_TEST=disposable
export ROOM_TLS_DIR=$(mktemp -d)
d=$ROOM_TLS_DIR
"$PG_BIN/initdb" -D "$d/db" -A trust -U room -E UTF8 > /dev/null
"$PG_BIN/postgres" -D "$d/db" -k '' -p 5456 >"$d/db.log" 2>&1 &
pg=$!
trap 'kill "$pg";wait "$pg"; rm -rf "$d"' EXIT
export POSTGRES_PRISMA_URL=postgres://room@127.0.0.1:5456/postgres
unset POSTGRES_URL_NON_POOLING
npm run build
node_modules/.bin/prisma migrate deploy >/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Native QA' -keyout "$d/ca.key" -out "$d/ca.pem" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' -keyout "$d/leaf.key" -out "$d/leaf.csr" 2>/dev/null
printf 'subjectAltName=IP:127.0.0.1\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' >"$d/ext"
openssl x509 -req -in "$d/leaf.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" -CAcreateserial -out "$d/leaf.pem" -days 1 -extfile "$d/ext"
export NODE_EXTRA_CA_CERTS="$d/ca.pem"
if [[ ${1:-} == compat ]];then
 source native/tests/compat.sh
elif [[ ${1:-} == emulator ]];then
 source native/tests/emulator.sh
elif [[ ${1:-} == notices ]];then
 node --import tsx native/tests/fixture.mjs --notices
elif [[ ${1:-} == presets ]];then
 node --import tsx native/tests/fixture.mjs --presets
elif [[ ${1:-} == web ]];then
 bash native/tests/https.sh
else
 node --import tsx native/tests/fixture.mjs
fi
