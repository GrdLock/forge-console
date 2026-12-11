# Forge A/B slot selection for U-Boot, for RAUC's "uboot" backend (after RAUC's contrib/uboot.sh).
#
# BOOT_ORDER lists the slots, best first. BOOT_<slot>_LEFT is how many more times a slot may be
# tried. Every boot takes one try from the slot it picks; Linux gives the tries back
# ("rauc status mark-good") once the Forge shell is up. A system that never gets that far runs
# out of tries, and the next slot in the order boots instead.

test -n "${BOOT_ORDER}" || setenv BOOT_ORDER "A B"
test -n "${BOOT_A_LEFT}" || setenv BOOT_A_LEFT 3
test -n "${BOOT_B_LEFT}" || setenv BOOT_B_LEFT 3

setenv forge_slot
setenv forge_part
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

if test -n "${forge_slot}"; then
  saveenv
else
  echo "Forge: no slot has tries left, starting over with 3 each"
  setenv BOOT_A_LEFT 3
  setenv BOOT_B_LEFT 3
  saveenv
  reset
fi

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
