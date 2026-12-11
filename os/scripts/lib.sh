# Shared by the os/ scripts. Source it; don't run it.
# Everything big lives outside the repo, on the Linux disk: FORGE_OS_HOME (default ~/forge-os).
#   buildroot-<version>/   Buildroot itself
#   dl/                    downloads, shared by both targets
#   keys/                  the dev update-signing key (never in the repo)
#   src/                   a copy of os/ and the built app, with clean file modes
#   out/<target>/          the build; images land in out/<target>/images/
#   run/<target>/          the VM's working disk and firmware state

set -eu

# Buildroot refuses a PATH with spaces, which WSL's Windows entries have.
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH

OS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$OS_DIR/.." && pwd)"
FORGE_OS_HOME="${FORGE_OS_HOME:-$HOME/forge-os}"

# shellcheck source=../buildroot.version
. "$OS_DIR/buildroot.version"
BUILDROOT_DIR="$FORGE_OS_HOME/buildroot-$BUILDROOT_VERSION"
KEYS_DIR="$FORGE_OS_HOME/keys"
SRC_DIR="$FORGE_OS_HOME/src"

die() {
	echo "error: $*" >&2
	exit 1
}

check_target() {
	case "${1:-}" in
	aarch64 | x86_64) ;;
	*) die "target must be aarch64 or x86_64" ;;
	esac
}

case "$FORGE_OS_HOME" in
/mnt/*) die "FORGE_OS_HOME must be on the Linux disk, not under /mnt (too slow, and no file modes)" ;;
esac
