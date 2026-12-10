# AI providers and accounts

## Summary

Nothing about the AI account is built into the device. In adult mode, an **AI accounts** screen lets the device's owner set up any of these, then pick a main provider and a fallback:

| Option | How it works | Notes |
| --- | --- | --- |
| Sign in with Claude (subscription) | The device shows a link or code; the owner finishes signing in on their phone through Anthropic's own sign-in page | Runs the unmodified Claude Code / Agent SDK. For the owner's own personal use only (see below) |
| Claude API key | Pay-as-you-go key from the Claude Console | Set a monthly spending cap |
| OpenAI API key | Pay-as-you-go | OpenAI's own tool may also allow ChatGPT plan sign-in; check its current rules before relying on it |
| xAI API key | Pay-as-you-go | |
| Home PC | A local model (e.g. via Ollama) on a PC on the same Wi-Fi | Free; much stronger than the on-device model |
| On-device model | Small quantized model on the RK3588 NPU | Offline tweaks and simple edits only |

Keys are stored encrypted on the device and only ever sent to their own provider. Passwords never touch the device.

## Using a Claude subscription (checked 2026-12-09)

- Anthropic's Claude Code legal and compliance page does not prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription. Signed in this way, Agent SDK and `claude -p` usage draws from the subscription's limits.
- The same page says developers may not offer Claude.ai login in their own applications or route requests through Free, Pro, Max or Ultra plan credentials on behalf of their users. So subscription sign-in works for each owner's own device (yours, or your brother's with his own account), but not for a device that is sold.
- As of 2026-10-07, Max, Ultra and Team plans include monthly API credits that can cover an API-key setup.
- These rules change; re-check before relying on them:
  - https://code.claude.com/docs/en/legal-and-compliance
  - https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan

## Provider layer design

- `ai-service/providers/` has one connector per provider (`claude`, `openai`, `xai`, `ollama`) behind one interface.
- The game kit's instructions and docs are sent the same way to every provider; prompt caching is used where the provider supports it.
- Game quality differs by provider, so the 20-request benchmark is run against each one.
- Kid-mode requests add kid-specific instructions and pass the on-device filter first, whatever the provider.
