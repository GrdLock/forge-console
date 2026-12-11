################################################################################
#
# forge-retroarch
#
################################################################################

FORGE_RETROARCH_VERSION = 1.22.2
FORGE_RETROARCH_SITE = $(call github,libretro,RetroArch,v$(FORGE_RETROARCH_VERSION))
FORGE_RETROARCH_LICENSE = GPL-3.0+
FORGE_RETROARCH_LICENSE_FILES = COPYING
FORGE_RETROARCH_DEPENDENCIES = host-pkgconf host-wayland alsa-lib libegl libgles \
	libxkbcommon udev wayland wayland-protocols zlib

# No networking code of any kind: this line is the point of building RetroArch ourselves.
# tests/os.test.ts checks it stays, and the VM test asks the built program.
FORGE_RETROARCH_CONF_OPTS = --disable-networking

# What goes with networking, said outright so a changed default can't bring it back.
FORGE_RETROARCH_CONF_OPTS += \
	--disable-online_updater \
	--disable-update_cores \
	--disable-update_assets \
	--disable-netplaydiscovery \
	--disable-command \
	--disable-cheevos \
	--disable-discord \
	--disable-translate \
	--disable-ssl

# The screen: Wayland (the cage compositor) with OpenGL ES. No X11, no direct KMS, no Vulkan.
FORGE_RETROARCH_CONF_OPTS += \
	--enable-wayland \
	--disable-libdecor \
	--enable-egl \
	--enable-opengles \
	--disable-opengl1 \
	--disable-opengl_core \
	--disable-vulkan \
	--disable-slang \
	--disable-glslang \
	--disable-spirv_cross \
	--disable-cg \
	--disable-x11 \
	--disable-xrandr \
	--disable-xinerama \
	--disable-xvideo \
	--disable-kms \
	--disable-caca \
	--disable-sixel \
	--disable-videocore \
	--disable-crtswitchres

# Sound and input: ALSA and udev, nothing else.
FORGE_RETROARCH_CONF_OPTS += \
	--enable-alsa \
	--disable-tinyalsa \
	--disable-oss \
	--disable-pulse \
	--disable-pipewire \
	--disable-jack \
	--disable-al \
	--disable-rsound \
	--disable-roar \
	--disable-microphone \
	--enable-udev \
	--disable-libusb \
	--disable-hid \
	--disable-parport \
	--disable-bluetooth

# The rest of what a handheld that starts one game at a time has no use for. RGUI is the
# built-in menu that needs no asset files (kid mode has no menu at all).
FORGE_RETROARCH_CONF_OPTS += \
	--enable-rgui \
	--disable-xmb \
	--disable-ozone \
	--disable-materialui \
	--disable-qt \
	--disable-sdl \
	--disable-sdl2 \
	--disable-ffmpeg \
	--disable-mpv \
	--disable-v4l2 \
	--disable-cdrom \
	--disable-freetype \
	--disable-imageviewer \
	--disable-langextra \
	--disable-accessibility \
	--disable-dbus \
	--disable-systemd \
	--enable-zlib \
	--disable-builtinzlib

# RetroArch has its own configure script (not autoconf). It finds the compiler in the
# environment and the libraries through pkg-config.
define FORGE_RETROARCH_CONFIGURE_CMDS
	cd $(@D) && \
		$(TARGET_MAKE_ENV) $(TARGET_CONFIGURE_OPTS) \
		PKG_CONF_PATH="$(PKG_CONFIG_HOST_BINARY)" \
		./configure --prefix=/usr --host=$(GNU_TARGET_NAME) $(FORGE_RETROARCH_CONF_OPTS)
endef

define FORGE_RETROARCH_BUILD_CMDS
	$(TARGET_MAKE_ENV) $(TARGET_CONFIGURE_OPTS) $(MAKE) -C $(@D)
endef

# Only the program. No desktop entry, no global configuration, no helper tools.
define FORGE_RETROARCH_INSTALL_TARGET_CMDS
	$(INSTALL) -D -m 0755 $(@D)/retroarch $(TARGET_DIR)/usr/bin/retroarch
endef

$(eval $(generic-package))
