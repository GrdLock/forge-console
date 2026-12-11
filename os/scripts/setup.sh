#!/usr/bin/env bash
# One-time setup: fetch the pinned Buildroot release, check its hash, and make the dev signing key.
# Safe to run again. The packages it needs from Ubuntu are listed in os/README.md.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

for tool in make gcc g++ cpio unzip rsync bc file wget curl openssl python3 qemu-system-aarch64 qemu-system-x86_64; do
	command -v "$tool" >/dev/null || die "'$tool' is missing: install the packages listed in os/README.md"
done

mkdir -p "$FORGE_OS_HOME/dl"
if [ ! -f "$BUILDROOT_DIR/Makefile" ]; then
	tarball="$FORGE_OS_HOME/dl/buildroot-$BUILDROOT_VERSION.tar.xz"
	[ -f "$tarball" ] || curl -fL -o "$tarball" "https://buildroot.org/downloads/buildroot-$BUILDROOT_VERSION.tar.xz"
	echo "$BUILDROOT_SHA256  $tarball" | sha256sum -c - >/dev/null ||
		die "the Buildroot download does not match the pinned hash (os/buildroot.version)"
	tar -xf "$tarball" -C "$FORGE_OS_HOME"
	echo "Buildroot $BUILDROOT_VERSION is in $BUILDROOT_DIR"
fi

"$OS_DIR/scripts/make-dev-keys.sh"
echo "Setup done. Next: os/scripts/build.sh x86_64"
