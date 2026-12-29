#!/bin/sh
# Runs after the packages are installed and before the system image is made. Buildroot passes the
# target folder; os/scripts/build.sh passes the rest in the environment:
#   FORGE_VERSION   version written to /etc/forge-release
#   FORGE_VARIANT   dev (serial root console for tests) or release (no console, no login)
#   FORGE_KEYS      folder with the update-signing certificate (cert.pem); the key never comes here
#   FORGE_BROKEN    1 makes a test image whose shell never starts (stands in for a bad update)
set -eu

TARGET_DIR="$1"
BOARD_DIR="$(dirname "$0")"
: "${FORGE_VERSION:?}" "${FORGE_VARIANT:?}" "${FORGE_KEYS:?}"

if grep -q '^BR2_aarch64=y' "$BR2_CONFIG"; then
	TARGET=aarch64
	COMPATIBLE=forge-qemu-aarch64
	BOOTLOADER=uboot
	BOOTLOADER_OPTIONS=""
	SERIAL=ttyAMA0
	# No KVM for ARM64 on a PC: everything is slow under emulation.
	BOOT_TIMEOUT="${FORGE_BOOT_TIMEOUT:-900s}"
else
	TARGET=x86_64
	COMPATIBLE=forge-x86-64
	BOOTLOADER=grub
	BOOTLOADER_OPTIONS="grubenv=/boot/efi/EFI/BOOT/grubenv"
	SERIAL=ttyS0
	BOOT_TIMEOUT="${FORGE_BOOT_TIMEOUT:-180s}"
fi

# Mount points on the read-only system.
mkdir -p "$TARGET_DIR/data" "$TARGET_DIR/boot/efi"

# Scripts and units from the overlay: fixed modes, whatever the checkout had.
chmod 0755 "$TARGET_DIR"/usr/libexec/forge/*
for dir in systemd/system systemd/network forge sysctl.d udev/rules.d; do
	find "$TARGET_DIR/etc/$dir" -type d -exec chmod 0755 {} +
	find "$TARGET_DIR/etc/$dir" -type f -exec chmod 0644 {} +
done
chmod 0644 "$TARGET_DIR/usr/lib/tmpfiles.d/forge.conf" "$TARGET_DIR/usr/share/forge/scrub-log.sed"
# The one-user shell of earlier builds is gone: two sessions, started by forge-guard.
rm -f "$TARGET_DIR/etc/systemd/system/forge-shell.service" \
	"$TARGET_DIR/etc/systemd/system/forge-boot-failed.service" \
	"$TARGET_DIR/etc/systemd/system/multi-user.target.wants/forge-shell.service"

cat >"$TARGET_DIR/etc/forge-release" <<RELEASE
NAME=Forge
VERSION=$FORGE_VERSION
TARGET=$TARGET
VARIANT=$FORGE_VARIANT
RELEASE

# --- updates -----------------------------------------------------------------------------------
mkdir -p "$TARGET_DIR/etc/rauc"
sed -e "s|@COMPATIBLE@|$COMPATIBLE|" -e "s|@BOOTLOADER@|$BOOTLOADER|" \
	-e "s|@BOOTLOADER_OPTIONS@|$BOOTLOADER_OPTIONS|" -e "s|@VERSION@|$FORGE_VERSION|" \
	"$BOARD_DIR/rauc/system.conf.in" >"$TARGET_DIR/etc/rauc/system.conf"
# A release image trusts its release certificate and no other: never the development one.
if [ "$FORGE_VARIANT" = release ]; then
	case "$(openssl x509 -noout -subject -in "$FORGE_KEYS/cert.pem" 2>/dev/null || true)" in
	*development*)
		echo "post-build: a release image must not trust the development certificate" >&2
		exit 1
		;;
	esac
fi
install -m 0644 "$FORGE_KEYS/cert.pem" "$TARGET_DIR/etc/rauc/keyring.pem"
if [ "$BOOTLOADER" = uboot ]; then
	# Where Linux finds U-Boot's environment: the file U-Boot keeps on the boot partition.
	echo "/boot/efi/uboot.env 0x0000 0x4000" >"$TARGET_DIR/etc/fw_env.config"
fi
sed -i "s|@BOOT_TIMEOUT@|$BOOT_TIMEOUT|" "$TARGET_DIR/etc/systemd/system/forge-boot-watchdog.timer"

# --- the shell ---------------------------------------------------------------------------------
# These targets are virtual machines with no GPU the guest can use: draw in software
# (LIBGL_ALWAYS_SOFTWARE is for RetroArch, which the app passes it on to).
cat >"$TARGET_DIR/etc/forge/shell.env" <<ENV
WLR_RENDERER=pixman
WLR_NO_HARDWARE_CURSORS=1
LIBGL_ALWAYS_SOFTWARE=1
FORGE_ELECTRON_FLAGS=--disable-gpu --enable-unsafe-swiftshader --enable-logging=stderr
ENV
chmod 0644 "$TARGET_DIR/etc/forge/shell.env"

# --- the wall around kid mode ------------------------------------------------------------------
# guardctl sends one request to a Forge socket: the VM tests use it to show what each user can
# and can't get. It has no powers of its own, and a release image still doesn't carry it.
if [ "$FORGE_VARIANT" != dev ]; then
	rm -f "$TARGET_DIR/opt/forge/app/guardctl.mjs"
fi

rm -f "$TARGET_DIR/etc/forge/broken"
if [ "${FORGE_BROKEN:-0}" = 1 ]; then
	touch "$TARGET_DIR/etc/forge/broken"
fi

enable() { # unit, target
	mkdir -p "$TARGET_DIR/etc/systemd/system/$2.wants"
	ln -sf "../$1" "$TARGET_DIR/etc/systemd/system/$2.wants/$1"
}
enable data.mount local-fs.target
enable boot-efi.mount local-fs.target
enable forge-data.service multi-user.target
# The guard starts the app session of the current mode itself; neither session is enabled.
enable forge-guard.service multi-user.target
for socket in forge-guard-adult forge-guard-kid forge-guard-ai forge-ai-adult forge-ai-kid; do
	enable "$socket.socket" sockets.target
done
enable forge-mark-good.path multi-user.target
enable forge-boot-watchdog.timer timers.target
mkdir -p "$TARGET_DIR/etc/systemd/system/multi-user.target.wants"
ln -sf /usr/lib/systemd/system/seatd.service \
	"$TARGET_DIR/etc/systemd/system/multi-user.target.wants/seatd.service"

# --- nothing that listens ------------------------------------------------------------------------
# CUPS comes along because Electron links its library. The device prints nothing: keep the
# library, drop the print server and its network socket.
rm -f "$TARGET_DIR"/usr/lib/systemd/system/cups* "$TARGET_DIR"/usr/lib/systemd/system/system-cups.slice \
	"$TARGET_DIR"/etc/systemd/system/*.wants/cups* \
	"$TARGET_DIR/usr/sbin/cupsd" "$TARGET_DIR/usr/lib/cups/daemon/cups-lpd"

# --- who can get in ----------------------------------------------------------------------------
GETTY_DROPIN="$TARGET_DIR/etc/systemd/system/serial-getty@.service.d"
GENERATORS="$TARGET_DIR/etc/systemd/system-generators"
rm -rf "$GETTY_DROPIN" "$GENERATORS/systemd-getty-generator"
for unit in getty@.service serial-getty@.service console-getty.service; do
	[ -L "$TARGET_DIR/etc/systemd/system/$unit" ] && rm -f "$TARGET_DIR/etc/systemd/system/$unit"
done
# The screen belongs to the shell: never a login prompt there, in any variant.
for unit in getty@.service console-getty.service; do
	ln -sf /dev/null "$TARGET_DIR/etc/systemd/system/$unit"
done
case "$FORGE_VARIANT" in
dev)
	# Root is logged in on the serial port, for os/scripts/vm.py. No password is involved.
	mkdir -p "$GETTY_DROPIN"
	cat >"$GETTY_DROPIN/autologin.conf" <<GETTY
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin root --noclear --keep-baud 115200 %I vt100
GETTY
	enable_serial="serial-getty@$SERIAL.service"
	mkdir -p "$TARGET_DIR/etc/systemd/system/getty.target.wants"
	ln -sf /usr/lib/systemd/system/serial-getty@.service \
		"$TARGET_DIR/etc/systemd/system/getty.target.wants/$enable_serial"
	;;
release)
	# No console anywhere and no account that can log in.
	ln -sf /dev/null "$TARGET_DIR/etc/systemd/system/serial-getty@.service"
	rm -f "$TARGET_DIR"/etc/systemd/system/getty.target.wants/*
	mkdir -p "$GENERATORS"
	ln -sf /dev/null "$GENERATORS/systemd-getty-generator"
	sed -i 's|^root:[^:]*:|root:*:|' "$TARGET_DIR/etc/shadow"
	;;
*)
	echo "post-build: unknown FORGE_VARIANT '$FORGE_VARIANT'" >&2
	exit 1
	;;
esac
