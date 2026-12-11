################################################################################
#
# forge-libretro-fceumm
#
################################################################################

FORGE_LIBRETRO_FCEUMM_VERSION = fb919fb6fa881aaa6279b765d480220579e5c606
FORGE_LIBRETRO_FCEUMM_SITE = $(call github,libretro,libretro-fceumm,$(FORGE_LIBRETRO_FCEUMM_VERSION))
FORGE_LIBRETRO_FCEUMM_LICENSE = GPL-2.0+
FORGE_LIBRETRO_FCEUMM_LICENSE_FILES = Copying

define FORGE_LIBRETRO_FCEUMM_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,.,Makefile.libretro)
endef

define FORGE_LIBRETRO_FCEUMM_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,fceumm_libretro.so)
endef

$(eval $(generic-package))
