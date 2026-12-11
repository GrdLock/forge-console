################################################################################
#
# forge-libretro-pce-fast
#
################################################################################

FORGE_LIBRETRO_PCE_FAST_VERSION = 2e08e70fdb558ad865b738d48ffab5b03c4716e7
FORGE_LIBRETRO_PCE_FAST_SITE = $(call github,libretro,beetle-pce-fast-libretro,$(FORGE_LIBRETRO_PCE_FAST_VERSION))
FORGE_LIBRETRO_PCE_FAST_LICENSE = GPL-2.0
FORGE_LIBRETRO_PCE_FAST_LICENSE_FILES = COPYING

define FORGE_LIBRETRO_PCE_FAST_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,.,Makefile)
endef

define FORGE_LIBRETRO_PCE_FAST_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,mednafen_pce_fast_libretro.so)
endef

$(eval $(generic-package))
