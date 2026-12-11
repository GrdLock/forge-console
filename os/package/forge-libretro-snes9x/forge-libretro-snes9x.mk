################################################################################
#
# forge-libretro-snes9x
#
################################################################################

FORGE_LIBRETRO_SNES9X_VERSION = f79edacc82d318420d463403b02bd7f4c2582566
FORGE_LIBRETRO_SNES9X_SITE = $(call github,libretro,snes9x,$(FORGE_LIBRETRO_SNES9X_VERSION))
FORGE_LIBRETRO_SNES9X_LICENSE = Snes9x license (non-commercial)
FORGE_LIBRETRO_SNES9X_LICENSE_FILES = LICENSE

define FORGE_LIBRETRO_SNES9X_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,libretro,Makefile)
endef

define FORGE_LIBRETRO_SNES9X_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,libretro/snes9x_libretro.so)
endef

$(eval $(generic-package))
