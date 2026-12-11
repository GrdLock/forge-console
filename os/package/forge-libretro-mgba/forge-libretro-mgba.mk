################################################################################
#
# forge-libretro-mgba
#
################################################################################

FORGE_LIBRETRO_MGBA_VERSION = 0756cfb071bf1031b60777cfa02efa360a015c32
FORGE_LIBRETRO_MGBA_SITE = $(call github,libretro,mgba,$(FORGE_LIBRETRO_MGBA_VERSION))
FORGE_LIBRETRO_MGBA_LICENSE = MPL-2.0
FORGE_LIBRETRO_MGBA_LICENSE_FILES = LICENSE

# Only the libretro core: no program of its own, no window, and none of the optional libraries.
FORGE_LIBRETRO_MGBA_CONF_OPTS = \
	-DBUILD_LIBRETRO=ON \
	-DSKIP_LIBRARY=ON \
	-DBUILD_QT=OFF \
	-DBUILD_SDL=OFF \
	-DBUILD_GL=OFF \
	-DBUILD_GLES2=OFF \
	-DBUILD_GLES3=OFF \
	-DBUILD_LTO=OFF \
	-DUSE_EPOXY=OFF \
	-DUSE_FFMPEG=OFF \
	-DUSE_DISCORD_RPC=OFF \
	-DUSE_EDITLINE=OFF \
	-DUSE_ELF=OFF \
	-DUSE_LUA=OFF \
	-DUSE_LIBZIP=OFF \
	-DUSE_MINIZIP=OFF \
	-DUSE_SQLITE3=OFF \
	-DUSE_PNG=OFF \
	-DUSE_ZLIB=OFF \
	-DUSE_LZMA=OFF \
	-DUSE_JSON_C=OFF \
	-DUSE_FREETYPE=OFF

define FORGE_LIBRETRO_MGBA_INSTALL_TARGET_CMDS
	$(call FORGE_LIBRETRO_INSTALL,mgba_libretro.so)
endef

$(eval $(cmake-package))
