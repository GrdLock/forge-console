################################################################################
#
# forge-libretro-genesis-plus-gx
#
################################################################################

FORGE_LIBRETRO_GENESIS_PLUS_GX_VERSION = 51348f65738b0c75f4b8b4488fbc67645e3769af
FORGE_LIBRETRO_GENESIS_PLUS_GX_SITE = $(call github,libretro,Genesis-Plus-GX,$(FORGE_LIBRETRO_GENESIS_PLUS_GX_VERSION))
FORGE_LIBRETRO_GENESIS_PLUS_GX_LICENSE = Genesis Plus GX license (non-commercial)
FORGE_LIBRETRO_GENESIS_PLUS_GX_LICENSE_FILES = LICENSE.txt

define FORGE_LIBRETRO_GENESIS_PLUS_GX_BUILD_CMDS
	$(call FORGE_LIBRETRO_MAKE,.,Makefile.libretro)
endef

define FORGE_LIBRETRO_GENESIS_PLUS_GX_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,genesis_plus_gx_libretro.so)
endef

$(eval $(generic-package))
