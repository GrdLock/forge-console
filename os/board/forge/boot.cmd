# Forge A/B slot selection for U-Boot, for RAUC's "uboot" backend (after RAUC's contrib/uboot.sh),
# and the way into recovery (session 22).
#
# BOOT_ORDER lists the slots, best first. BOOT_<slot>_LEFT is how many more times a slot may be
# tried. Every boot takes one try from the slot it picks; Linux gives the tries back
# ("rauc status mark-good") once the Forge shell is up. A system that never gets that far runs
# out of tries, and the next slot in the order boots instead.
#
# Recovery (partition 4, the factory system as a squashfs) starts instead of a slot when:
#  1. FORGE_RECOVERY is set: a factory reset an adult asked for, which recovery carries out;
#  2. the recovery buttons are held at power-on. In these virtual machines the buttons are a
#     stand-in: a second disk holding the file forge-held-select-l-r (os/scripts/vm.py --hold).
#     The device's own boot script reads Select + L + R (Phase 1);
#  3. no slot has a try left.
# Starting recovery takes no slot's tries. If recovery itself won't load, both slots get their
# tries back, as before there was a recovery.

test -n "${BOOT_ORDER}" || setenv BOOT_ORDER "A B"
test -n "${BOOT_A_LEFT}" || setenv BOOT_A_LEFT 3
test -n "${BOOT_B_LEFT}" || setenv BOOT_B_LEFT 3

setenv forge_why
if test -n "${FORGE_RECOVERY}"; then
  setenv forge_why reset
fi
if test -z "${forge_why}"; then
  if load virtio 1 ${scriptaddr} forge-held-select-l-r; then
    setenv forge_why buttons
  fi
fi

setenv forge_slot
setenv forge_part
if test -z "${forge_why}"; then
  for BOOT_SLOT in "${BOOT_ORDER}"; do
    if test "x${forge_slot}" = "x" -a "x${BOOT_SLOT}" = "xA" -a 0x${BOOT_A_LEFT} -gt 0; then
      echo "Forge: slot A, ${BOOT_A_LEFT} tries left"
      setexpr BOOT_A_LEFT ${BOOT_A_LEFT} - 1
      setenv forge_slot A
      setenv forge_part 2
    fi
    if test "x${forge_slot}" = "x" -a "x${BOOT_SLOT}" = "xB" -a 0x${BOOT_B_LEFT} -gt 0; then
      echo "Forge: slot B, ${BOOT_B_LEFT} tries left"
      setexpr BOOT_B_LEFT ${BOOT_B_LEFT} - 1
      setenv forge_slot B
      setenv forge_part 3
    fi
  done
  if test -z "${forge_slot}"; then
    echo "Forge: no slot has tries left"
    setenv forge_why failed
  fi
fi

if test -n "${forge_slot}"; then
  saveenv
  if test "${forge_slot}" = "A"; then
    setenv forge_root "PARTLABEL=rootfs_a"
  else
    setenv forge_root "PARTLABEL=rootfs_b"
  fi
  setenv bootargs "root=${forge_root} ro rootwait console=ttyAMA0 quiet rauc.slot=${forge_slot}"
  if load virtio 0:${forge_part} ${kernel_addr_r} /boot/Image; then
    booti ${kernel_addr_r} - ${fdtcontroladdr}
  fi
  echo "Forge: slot ${forge_slot} did not start"
  reset
fi

echo "Forge: recovery (${forge_why})"
setenv bootargs "root=PARTLABEL=recovery rootfstype=squashfs ro rootwait console=ttyAMA0 quiet rauc.external forge.recovery=${forge_why} systemd.unit=forge-recovery.target"
if load virtio 0:4 ${kernel_addr_r} /boot/Image; then
  booti ${kernel_addr_r} - ${fdtcontroladdr}
fi
echo "Forge: recovery did not start, starting over with 3 tries each"
setenv FORGE_RECOVERY
setenv BOOT_A_LEFT 3
setenv BOOT_B_LEFT 3
saveenv
reset
