# How every libretro emulator core is built and installed: with the core's own makefile, for a
# plain Linux target, and the one library it makes goes where RetroArch looks for cores.
FORGE_LIBRETRO_DIR = /usr/lib/libretro

# $(1): folder in the source, $(2): makefile
define FORGE_LIBRETRO_MAKE
	$(TARGET_MAKE_ENV) $(TARGET_CONFIGURE_OPTS) $(MAKE) -C $(@D)/$(1) -f $(2) platform=unix
endef

# $(1): the built core, as a path in the source folder
define FORGE_LIBRETRO_INSTALL
	$(INSTALL) -D -m 0644 $(@D)/$(1) $(TARGET_DIR)$(FORGE_LIBRETRO_DIR)/$(notdir $(1))
endef

include $(sort $(wildcard $(BR2_EXTERNAL_FORGE_PATH)/package/*/*.mk))
