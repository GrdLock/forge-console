#!/bin/sh
# Runs after the system image (rootfs.ext4) is made: builds the boot partition, the whole disk
# (forge-<target>.img) and the signed update bundle (forge-<target>-<version>.raucb).
set -eu

BINARIES_DIR="$1"
BOARD_DIR="$(dirname "$0")"
: "${FORGE_VERSION:?}" "${FORGE_KEYS:?}"

if grep -q '^BR2_aarch64=y' "$BR2_CONFIG"; then
	TARGET=aarch64
	COMPATIBLE=forge-qemu-aarch64
	"$HOST_DIR/bin/mkimage" -A arm64 -O linux -T script -C none -n "Forge boot" \
		-d "$BOARD_DIR/boot.cmd" "$BINARIES_DIR/boot.scr" >/dev/null
else
	TARGET=x86_64
	COMPATIBLE=forge-x86-64
	EFI_BOOT="$BINARIES_DIR/efi-part/EFI/BOOT"
	install -m 0644 "$BOARD_DIR/grub.cfg" "$EFI_BOOT/grub.cfg"
	# A new disk: both slots hold the same good system, A first.
	rm -f "$EFI_BOOT/grubenv"
	"$HOST_DIR/bin/grub-editenv" "$EFI_BOOT/grubenv" create
	"$HOST_DIR/bin/grub-editenv" "$EFI_BOOT/grubenv" set ORDER="A B" A_OK=1 B_OK=1 A_TRY=0 B_TRY=0
fi

rm -f "$BINARIES_DIR/boot.vfat" "$BINARIES_DIR/data.ext4" "$BINARIES_DIR/forge.img"
# Buildroot runs this script from its own top folder.
support/scripts/genimage.sh -c "$BOARD_DIR/genimage-$TARGET.cfg"
mv "$BINARIES_DIR/forge.img" "$BINARIES_DIR/forge-$TARGET.img"

# The update bundle: the same system image, in a squashfs with a signed manifest. RAUC on the
# device checks the signature against /etc/rauc/keyring.pem before it writes anything.
BUNDLE_DIR="$BINARIES_DIR/bundle"
BUNDLE="$BINARIES_DIR/forge-$TARGET-$FORGE_VERSION.raucb"
rm -rf "$BUNDLE_DIR" "$BUNDLE"
mkdir -p "$BUNDLE_DIR"
# rootfs.ext4 is a link to rootfs.ext2: take the file itself.
cp --reflink=auto -L "$BINARIES_DIR/rootfs.ext4" "$BUNDLE_DIR/rootfs.ext4"
sed -e "s|@COMPATIBLE@|$COMPATIBLE|" -e "s|@VERSION@|$FORGE_VERSION|" \
	"$BOARD_DIR/rauc/manifest.raucm.in" >"$BUNDLE_DIR/manifest.raucm"
# The release notes are part of the signed manifest: the updates screen shows them.
if [ -n "${FORGE_NOTES:-}" ]; then
	awk -v notes="$FORGE_NOTES" '{ print } /^version=/ { print "description=" notes }' \
		"$BUNDLE_DIR/manifest.raucm" >"$BUNDLE_DIR/manifest.new"
	mv "$BUNDLE_DIR/manifest.new" "$BUNDLE_DIR/manifest.raucm"
fi
"$HOST_DIR/bin/rauc" bundle --cert "$FORGE_KEYS/cert.pem" --key "$FORGE_KEYS/key.pem" \
	"$BUNDLE_DIR" "$BUNDLE"
rm -rf "$BUNDLE_DIR"

echo "Forge $FORGE_VERSION for $TARGET:"
echo "  disk image     $BINARIES_DIR/forge-$TARGET.img"
echo "  update bundle  $BUNDLE"
