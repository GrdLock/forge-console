# Decisions log

Newest first. When a decision changes, add a new entry rather than editing the old one.

| Date | Decision | Notes |
| --- | --- | --- |
| 2026-12-10 | The repo `.md` files are the **master docs** | The claude.ai design doc is retired; the claude.ai Project is linked to the GitHub repo and reads the files from there |
| 2026-12-10 | Repo is **public** on GitHub: GrdLock/forge-console | Commits use the GrdLock noreply email; secrets stay in `.env` (gitignored) |
| 2026-12-10 | Name: **Forge** | |
| 2026-12-10 | Android games through **Waydroid** | Stores: Google Play (self-registered device), Aurora Store, F-Droid. Kid mode shows only adult-approved apps. Prove out on the dev board in Phase 1 |
| 2026-12-09 | No Claude or AI attribution anywhere in git | Rule 1 in CLAUDE.md; enforced in `.claude/settings.json` |
| 2026-12-09 | Build everything on a **PC simulator first** (Phase 0), then QEMU/VM for the OS, then the dev board | See testing-without-hardware.md |
| 2026-12-09 | Engine: **Babylon.js first**, behind an engine-neutral recipe format and adapter | Three.js (easy swap) and Godot (bigger port) are fallbacks, decided by the 20-request benchmark |
| 2026-12-09 | AI accounts per device: Claude subscription sign-in, or Claude / OpenAI / xAI API keys; main + fallback | Keys encrypted on device. Subscription sign-in is for the owner's own use only |
| 2026-12-09 | Emulator: **RetroArch**, available in both modes | Kid mode shows only adult-approved games |
| 2026-12-09 | AI-generated 3D models | Cloud first; built-in low-poly library as fallback |
| 2026-12-09 | **Single touchscreen** | |
| 2026-12-09 | AI online from the start, plus a strong offline mode | Small on-device model + bigger model on a home PC over Wi-Fi |
| 2026-12-09 | **Adult and kid modes** | Kid mode: PIN to leave, strict filters, time limits, approved content only. Separate Linux users |
| 2026-12-09 | **Personal hobby build** | No certifications, no outside engineer review; extra care on the battery circuit |
| 2026-12-09 | Must run **decent 3D games** | Drove the switch to RK3588S, 16 GB RAM, fan, bigger battery |
| 2026-12-09 | Processor: **RK3588S compute module**, 16 GB RAM | Raspberry Pi CM5 rejected as too weak for 3D |
| 2026-12-09 | AI builds from a hand-tuned **game kit**, never whole games from scratch | Plus an auto-test bot on every game |
