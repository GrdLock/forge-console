#!/usr/bin/env bash
# Boots the built image in QEMU and checks that it comes up in the Forge shell.
#   os/scripts/test-boot.sh <aarch64|x86_64>
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
check_target "${1:-}"
FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" test-boot "$1"
