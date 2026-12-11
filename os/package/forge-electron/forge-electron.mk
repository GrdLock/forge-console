################################################################################
#
# forge-electron
#
################################################################################

FORGE_ELECTRON_VERSION = 45.7.0
FORGE_ELECTRON_ARCH = $(if $(BR2_aarch64),arm64,x64)
FORGE_ELECTRON_SOURCE = electron-v$(FORGE_ELECTRON_VERSION)-linux-$(FORGE_ELECTRON_ARCH).zip
FORGE_ELECTRON_SITE = https://github.com/electron/electron/releases/download/v$(FORGE_ELECTRON_VERSION)
FORGE_ELECTRON_LICENSE = MIT (Electron), BSD-3-Clause and others (Chromium)
FORGE_ELECTRON_LICENSE_FILES = LICENSE LICENSES.chromium.html

define FORGE_ELECTRON_EXTRACT_CMDS
	$(UNZIP) -q -d $(@D) $(FORGE_ELECTRON_DL_DIR)/$(FORGE_ELECTRON_SOURCE)
endef

# Left out: the demo app, the setuid sandbox helper (the kernel's user namespaces do that job,
# with no setuid program in the image) and every language but English.
define FORGE_ELECTRON_INSTALL_TARGET_CMDS
	rm -rf $(TARGET_DIR)/opt/forge/electron
	mkdir -p $(TARGET_DIR)/opt/forge/electron
	rsync -a \
		--exclude='/.*' \
		--exclude='/LICENSE*' \
		--exclude='/chrome-sandbox' \
		--exclude='/resources/default_app.asar' \
		--exclude='/locales/*' \
		$(@D)/ $(TARGET_DIR)/opt/forge/electron/
	cp $(@D)/locales/en-US.pak $(TARGET_DIR)/opt/forge/electron/locales/
	echo $(FORGE_ELECTRON_VERSION) >$(TARGET_DIR)/opt/forge/electron/version
endef

$(eval $(generic-package))
