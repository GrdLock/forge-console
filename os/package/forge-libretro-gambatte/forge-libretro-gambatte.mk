################################################################################
#
# forge-libretro-gambatte
#
################################################################################

FORGE_LIBRETRO_GAMBATTE_VERSION = b14881d382d251c75dcf465ccc9e0f1e1bb39ca9
FORGE_LIBRETRO_GAMBATTE_SITE = $(call github,libretro,gambatte-libretro,$(FORGE_LIBRETRO_GAMBATTE_VERSION))
FORGE_LIBRETRO_GAMBATTE_LICENSE = GPL-2.0
FORGE_LIBRETRO_GAMBATTE_LICENSE_FILES = COPYING

define FORGE_LIBRETRO_GAMBATTE_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,.,Makefile.libretro)
endef

define FORGE_LIBRETRO_GAMBATTE_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,gambatte_libretro.so)
endef

$(eval $(generic-package))
