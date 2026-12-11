#!/usr/bin/env bash
# Proves A/B updates in QEMU: a good update takes over, a bad one rolls back, and a bundle signed
# with another key is refused.
#   os/scripts/test-update.sh <aarch64|x86_64>
#
# It builds three bundles from the current tree (each a few minutes), then leaves the build as
# it was: a normal image of the version in os/VERSION.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
target="${1:-}"
check_target "$target"

base="$(cat "$OS_DIR/VERSION")"
good="$base-update"
broken="$base-broken"
images="$FORGE_OS_HOME/out/$target/images"
bundles="$FORGE_OS_HOME/run/$target/bundles"
rm -rf "$bundles"
mkdir -p "$bundles"

"$OS_DIR/scripts/build.sh" "$target" --version "$good" >/dev/null
cp "$images/forge-$target-$good.raucb" "$bundles/good.raucb"
"$OS_DIR/scripts/build.sh" "$target" --version "$broken" --broken >/dev/null
cp "$images/forge-$target-$broken.raucb" "$bundles/broken.raucb"
rm -f "$images/forge-$target-$good.raucb" "$images/forge-$target-$broken.raucb"
# Back to the normal image; the test starts from it.
"$OS_DIR/scripts/build.sh" "$target" >/dev/null

# The same good bundle, signed again with a key the device has never seen.
other="$(mktemp -d)"
trap 'rm -rf "$other"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -subj "/O=Someone else/CN=Not Forge" \
	-keyout "$other/key.pem" -out "$other/cert.pem" 2>/dev/null
"$FORGE_OS_HOME/out/$target/host/bin/rauc" resign --keyring "$KEYS_DIR/cert.pem" \
	--signing-keyring "$other/cert.pem" \
	--cert "$other/cert.pem" --key "$other/key.pem" "$bundles/good.raucb" "$bundles/wrongkey.raucb"
head -c 1048576 /dev/urandom >"$bundles/garbage.raucb"
printf '{"base": "%s", "good": "%s", "broken": "%s"}\n' "$base" "$good" "$broken" >"$bundles/versions.json"

FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" test-update "$target" "$bundles"
