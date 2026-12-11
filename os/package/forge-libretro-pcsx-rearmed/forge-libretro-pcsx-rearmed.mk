################################################################################
#
# forge-libretro-pcsx-rearmed
#
################################################################################

FORGE_LIBRETRO_PCSX_REARMED_VERSION = 739260736b4d6ab22921ffd2391762476199c434
FORGE_LIBRETRO_PCSX_REARMED_SITE = $(call github,libretro,pcsx_rearmed,$(FORGE_LIBRETRO_PCSX_REARMED_VERSION))
FORGE_LIBRETRO_PCSX_REARMED_LICENSE = GPL-2.0+
FORGE_LIBRETRO_PCSX_REARMED_LICENSE_FILES = COPYING
FORGE_LIBRETRO_PCSX_REARMED_DEPENDENCIES = zlib

define FORGE_LIBRETRO_PCSX_REARMED_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,.,Makefile.libretro)
endef

define FORGE_LIBRETRO_PCSX_REARMED_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,pcsx_rearmed_libretro.so)
endef

$(eval $(generic-package))
