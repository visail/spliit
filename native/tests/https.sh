#!/usr/bin/env bash
# Run from repository root, only against a fresh disposable DB with migrations applied.
set -euo pipefail
test "${ROOM_TEST:-}" = disposable
export ROOM_TLS_DIR=$(mktemp -d)
trap 'rm -rf "$ROOM_TLS_DIR"' EXIT
d=$ROOM_TLS_DIR
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Disposable Room Test Root' -keyout "$d/ca.key" -out "$d/ca.pem" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' -keyout "$d/leaf.key" -out "$d/leaf.csr" 2>/dev/null
printf 'subjectAltName=IP:127.0.0.1\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n' >"$d/ext"
openssl x509 -req -in "$d/leaf.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" -CAcreateserial -out "$d/leaf.pem" -days 1 -extfile "$d/ext"
for db in "$d/.pki/nssdb" "$d/.local/share/pki/nssdb";do
 mkdir -p "$db"
 certutil -N --empty-password -d "sql:$db"
 certutil -A -d "sql:$db" -n RoomTest -t 'C,,' -i "$d/ca.pem"
done
HOME="$d" NODE_EXTRA_CA_CERTS="$d/ca.pem" node --import tsx room/test.mjs
