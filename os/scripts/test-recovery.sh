#!/usr/bin/env bash
# Proves recovery and factory reset in QEMU (session 22): the recovery buttons, a console whose
# both slots fail, refused updates, a reinstall from the card, a new PIN with the recovery code,
# Try again changing nothing, a factory reset that leaves nothing readable, and a data partition
# that won't mount.
#   os/scripts/test-recovery.sh <aarch64|x86_64> [--rebuild]
#
# It uses the update test's bundles when they were built for this version (test-update.sh makes
# them); otherwise, or with --rebuild, it builds them (a few minutes each) and leaves the build as
# it was: a normal image of the version in os/VERSION.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
target="${1:-}"
check_target "$target"
rebuild="${2:-}"

base="$(cat "$OS_DIR/VERSION")"
good="${base%.*}.$((${base##*.} + 1))"
older="0.0.1"
images="$FORGE_OS_HOME/out/$target/images"
bundles="$FORGE_OS_HOME/run/$target/bundles"

have() {
	[ -f "$bundles/versions.json" ] && grep -q "\"base\": \"$base\"" "$bundles/versions.json" &&
		[ -f "$bundles/good.raucb" ] && [ -f "$bundles/older.raucb" ] &&
		[ -f "$bundles/wrongkey.raucb" ] && [ -f "$bundles/garbage.raucb" ]
}

if [ "$rebuild" = "--rebuild" ] || ! have; then
	rm -rf "$bundles"
	mkdir -p "$bundles"
	"$OS_DIR/scripts/build.sh" "$target" --version "$older" >/dev/null
	cp "$images/forge-$target-$older.raucb" "$bundles/older.raucb"
	"$OS_DIR/scripts/build.sh" "$target" --version "$good" >/dev/null
	cp "$images/forge-$target-$good.raucb" "$bundles/good.raucb"
	rm -f "$images/forge-$target-$older.raucb" "$images/forge-$target-$good.raucb"
	"$OS_DIR/scripts/build.sh" "$target" >/dev/null

	other="$(mktemp -d)"
	trap 'rm -rf "$other"' EXIT
	openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -subj "/O=Someone else/CN=Not Forge" \
		-keyout "$other/key.pem" -out "$other/cert.pem" 2>/dev/null
	"$FORGE_OS_HOME/out/$target/host/bin/rauc" resign --keyring "$KEYS_DIR/cert.pem" \
		--signing-keyring "$other/cert.pem" \
		--cert "$other/cert.pem" --key "$other/key.pem" "$bundles/good.raucb" "$bundles/wrongkey.raucb"
	head -c 1048576 /dev/urandom >"$bundles/garbage.raucb"
	printf '{"base": "%s", "good": "%s", "older": "%s"}\n' "$base" "$good" "$older" >"$bundles/versions.json"
else
	echo "Using the bundles in $bundles (built for $base)"
fi

FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" test-recovery "$target" "$bundles"
