################################################################################
#
# forge-app
#
################################################################################

FORGE_APP_VERSION = local
FORGE_APP_SITE = $(BR2_EXTERNAL_FORGE_PATH)/../app
FORGE_APP_SITE_METHOD = local
FORGE_APP_LICENSE = Forge app: see the repo; asset library: CC0-1.0
FORGE_APP_DEPENDENCIES = forge-electron

# Electron runs the app it finds as resources/app next to itself: link ours there.
define FORGE_APP_INSTALL_TARGET_CMDS
	test -f $(@D)/main.mjs || (echo "forge-app: no built app; run pnpm device:build first" >&2; exit 1)
	rm -rf $(TARGET_DIR)/opt/forge/app
	mkdir -p $(TARGET_DIR)/opt/forge/app
	rsync -a --exclude='/.*' $(@D)/ $(TARGET_DIR)/opt/forge/app/
	find $(TARGET_DIR)/opt/forge/app -type d -exec chmod 0755 {} +
	find $(TARGET_DIR)/opt/forge/app -type f -exec chmod 0644 {} +
	ln -sfn ../../app $(TARGET_DIR)/opt/forge/electron/resources/app
endef

$(eval $(generic-package))
