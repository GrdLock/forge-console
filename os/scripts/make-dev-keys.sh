#!/usr/bin/env bash
# Makes the development update-signing key, once. It lives outside the repo and is never
# committed. The image carries only the certificate; a device accepts only bundles signed with
# this key. A real device gets its own key, kept offline (Phase 1).
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if [ -f "$KEYS_DIR/key.pem" ] && [ -f "$KEYS_DIR/cert.pem" ]; then
	exit 0
fi
mkdir -p "$KEYS_DIR"
chmod 0700 "$KEYS_DIR"
(
	umask 077
	openssl req -x509 -newkey rsa:4096 -nodes -sha256 -days 3650 \
		-subj "/O=Forge/CN=Forge development update signing" \
		-keyout "$KEYS_DIR/key.pem" -out "$KEYS_DIR/cert.pem" 2>/dev/null
)
echo "Made a development signing key in $KEYS_DIR (keep it out of the repo)"
