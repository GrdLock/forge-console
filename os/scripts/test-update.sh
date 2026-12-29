#!/usr/bin/env bash
# Proves updates in QEMU through the Updates screen: a good update takes over, a bad one rolls
# back, and bundles that are unsigned, cut short or older are refused.
#   os/scripts/test-update.sh <aarch64|x86_64>
#
# It builds three bundles from the current tree (each a few minutes), then leaves the build as
# it was: a normal image of the version in os/VERSION.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
target="${1:-}"
check_target "$target"

base="$(cat "$OS_DIR/VERSION")"
# the two after the image's own version
good="${base%.*}.$((${base##*.} + 1))"
broken="${base%.*}.$((${base##*.} + 2))"
older="0.0.1"
images="$FORGE_OS_HOME/out/$target/images"
bundles="$FORGE_OS_HOME/run/$target/bundles"
rm -rf "$bundles"
mkdir -p "$bundles"

"$OS_DIR/scripts/build.sh" "$target" --version "$older" >/dev/null
cp "$images/forge-$target-$older.raucb" "$bundles/older.raucb"
"$OS_DIR/scripts/build.sh" "$target" --version "$good" --notes "The update test's new version." >/dev/null
cp "$images/forge-$target-$good.raucb" "$bundles/good.raucb"
"$OS_DIR/scripts/build.sh" "$target" --version "$broken" --broken >/dev/null
cp "$images/forge-$target-$broken.raucb" "$bundles/broken.raucb"
rm -f "$images/forge-$target-$older.raucb" "$images/forge-$target-$good.raucb" \
	"$images/forge-$target-$broken.raucb"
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
head -c 8388608 "$bundles/good.raucb" >"$bundles/truncated.raucb"

# What the development key signed does not pass a release image's keyring.
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -subj "/O=Forge/CN=Forge release update signing" \
	-keyout "$other/release-key.pem" -out "$other/release-cert.pem" 2>/dev/null
if "$FORGE_OS_HOME/out/$target/host/bin/rauc" info --keyring "$other/release-cert.pem" \
	"$bundles/good.raucb" >/dev/null 2>&1; then
	die "a release keyring accepted a development-signed bundle"
fi
echo "ok: a release keyring refuses the development-signed bundle"
printf '{"base": "%s", "good": "%s", "broken": "%s", "older": "%s"}\n' "$base" "$good" "$broken" "$older" >"$bundles/versions.json"

FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" test-update "$target" "$bundles"
