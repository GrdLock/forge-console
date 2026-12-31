################################################################################
#
# forge-claude
#
################################################################################

# The Agent SDK's version in ai-service/package.json; tests/os.test.ts keeps them equal and
# checks that the hashes are the lockfile's own.
FORGE_CLAUDE_VERSION = 0.3.341
FORGE_CLAUDE_ARCH = $(if $(BR2_aarch64),arm64,x64)
FORGE_CLAUDE_SOURCE = claude-agent-sdk-linux-$(FORGE_CLAUDE_ARCH)-$(FORGE_CLAUDE_VERSION).tgz
FORGE_CLAUDE_SITE = https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-$(FORGE_CLAUDE_ARCH)/-
FORGE_CLAUDE_LICENSE = Proprietary (Anthropic)
FORGE_CLAUDE_LICENSE_FILES = LICENSE.md
FORGE_CLAUDE_REDISTRIBUTE = NO

# Not stripped (BR2_STRIP_EXCLUDE_DIRS): the program's own code is appended to the binary.
define FORGE_CLAUDE_INSTALL_TARGET_CMDS
	$(INSTALL) -D -m 0755 $(@D)/claude $(TARGET_DIR)/opt/forge/claude/claude
endef

$(eval $(generic-package))
