#!/usr/bin/env bash
# Builds the Forge OS image for one target.
#
#   os/scripts/build.sh <aarch64|x86_64> [--version V] [--variant dev|release] [--broken]
#
#   --version V   the version in /etc/forge-release and the bundle (default: os/VERSION)
#   --variant     dev (default): root console on the serial port, for the VM tests
#                 release: no console and no login
#   --broken      a test build whose shell never starts; its bundle stands in for a bad update
#
# The app must be built first, on the PC: pnpm device:build. The first build of a target
# downloads and compiles everything and takes an hour or two; later builds take minutes.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

target="${1:-}"
check_target "$target"
shift
version="$(cat "$OS_DIR/VERSION")"
variant=dev
broken=0
while [ $# -gt 0 ]; do
	case "$1" in
	--version) version="$2"; shift 2 ;;
	--variant) variant="$2"; shift 2 ;;
	--broken) broken=1; shift ;;
	*) die "unknown option '$1'" ;;
	esac
done
case "$variant" in dev | release) ;; *) die "variant must be dev or release" ;; esac
case "$version" in *[!A-Za-z0-9._-]* | "") die "version may only use letters, digits, '.', '_' and '-'" ;; esac

[ -f "$BUILDROOT_DIR/Makefile" ] || "$OS_DIR/scripts/setup.sh"
"$OS_DIR/scripts/make-dev-keys.sh"
[ -f "$REPO_DIR/device/dist/app/main.mjs" ] ||
	die "no built app in device/dist/app: run 'pnpm device:build' on the PC first"

# A copy on the Linux disk with clean modes: a Windows checkout marks every file executable.
mkdir -p "$SRC_DIR"
rsync -a --delete --exclude='/scripts/__pycache__' "$OS_DIR/" "$SRC_DIR/os/"
rsync -a --delete "$REPO_DIR/device/dist/app/" "$SRC_DIR/app/"
# A release image has no test hook at all: the preload file isn't in it.
[ "$variant" = release ] && rm -f "$SRC_DIR/app/game-test-preload.cjs"
find "$SRC_DIR" -type d -exec chmod 0755 {} +
find "$SRC_DIR" -type f -exec chmod 0644 {} +
chmod 0755 "$SRC_DIR"/os/board/forge/*.sh "$SRC_DIR"/os/scripts/*.sh "$SRC_DIR"/os/scripts/*.py

out="$FORGE_OS_HOME/out/$target"
mkdir -p "$out"
br() {
	make -C "$BUILDROOT_DIR" O="$out" BR2_EXTERNAL="$SRC_DIR/os" BR2_DL_DIR="$FORGE_OS_HOME/dl" "$@"
}

# The configuration: the shared file plus the target's, completed by Buildroot.
fragments=("$SRC_DIR/os/configs/forge_common.config" "$SRC_DIR/os/configs/forge_$target.config")
cat "${fragments[@]}" >"$out/forge.config"
br defconfig BR2_DEFCONFIG="$out/forge.config" >/dev/null

# Buildroot drops a setting whose requirements aren't met without saying so. Say so.
missing=0
while IFS= read -r line; do
	if ! grep -qxF "$line" "$out/.config"; then
		echo "error: not in the final configuration: $line" >&2
		missing=1
	fi
done < <(grep -hE '^BR2_[A-Z0-9_]+=' "${fragments[@]}" |
	# A later file replaces an earlier one: keep the last value given for each name.
	awk -F= '{ last[$1] = $0 } END { for (k in last) print last[k] }')
[ "$missing" = 0 ] || die "fix os/configs so every setting takes effect"

export FORGE_VERSION="$version" FORGE_VARIANT="$variant" FORGE_BROKEN="$broken" FORGE_KEYS="$KEYS_DIR"

# The app is a local folder: have Buildroot take the current copy.
[ ! -d "$out/build/forge-app-local" ] || br forge-app-dirclean >/dev/null

# Nor does a changed kernel fragment rebuild a kernel that is already built.
kernel_sum="$(cat "$SRC_DIR"/os/board/forge/linux*.fragment | sha256sum)"
if compgen -G "$out/build/linux-[0-9]*" >/dev/null &&
	[ "$(cat "$out/forge-kernel.sum" 2>/dev/null)" != "$kernel_sum" ]; then
	br linux-reconfigure >/dev/null
fi

label="$variant"
[ "$broken" = 0 ] || label="$variant, broken on purpose"
echo "Building Forge $version ($label) for $target in $out"
br
echo "$kernel_sum" >"$out/forge-kernel.sum"
