# Session 23 plan: Claude sign-in in the device app

Written 2026-12-30. Row 23 of [../game-quality-plan.md](../game-quality-plan.md). The talk button waits for the dev board.

## 1. What exists

- The `claude-subscription` provider runs the Agent SDK with whatever Claude Code login the PC already has. The device build swaps the SDK for a stub, so the image says sign-in isn't available.
- AI keys: sealed by the shell (PC) or guard (device), passed to the AI service per request, never back.
- The home PC pairing already does "the AI service obtains a secret, the guard keeps it" (`home.arm`, then `home.save` from the AI socket).

Found while looking (CLI 2.1.341, SDK 0.3.341):

- `claude auth login --claudeai` needs no terminal: it prints a sign-in URL and reads the pasted code from stdin.
- The login is a file, `.credentials.json` in `CLAUDE_CONFIG_DIR`, with an access token and a refresh token. Refreshing **replaces** both, so a copy that isn't written back goes dead.
- When a refresh fails, the CLI blanks the tokens in that file.
- "Not logged in" and "session expired" come back as a result marked `success` with `is_error`, then a throw. Today's runner reads that as over budget and never tries the fallback. That is a bug, fixed here.

## 2. The flow

Anthropic's own, unmodified: the CLI's `auth login`, run by the AI service.

1. Adult, AI accounts, **Sign in to Claude**. The shell tells the guard an adult is signing in (10 minutes) and asks the AI service to start.
2. The AI service runs `claude auth login --claudeai` in an empty private folder and returns the URL. Only an `https` URL on an Anthropic host is passed on.
3. The screen shows a **QR code** of the URL and the URL itself. The adult signs in on a phone and gets a code.
4. The adult types the code. The AI service writes it to the CLI, which finishes the sign-in.
5. The AI service hands the credential file to the guard (device) or back to shell main (PC) and deletes the folder.

Not used: `setup-token` (needs a terminal; no pseudo-terminal in the image), and the SDK's internal `claude_authenticate` messages (undocumented).

## 3. Where the sign-in lives

The store of record is the one for keys: sealed (AES-256-GCM), in the guard's root-only folder on the device and the shell's store on a PC. It travels only towards the AI service, in `ai.access`, and never to a launcher.

The CLI wants a file, so while it runs (a sign-in or a game task) the AI service writes it to a `0700` folder in memory (`/run/forge-signin`, the unit's `RuntimeDirectory`) and deletes it when the last run ends. Parallel runs share one folder, so the CLI's own lock orders refreshes.

A refreshed credential is written back **only if the stored one is still the one it came from** (compare by hash). So a sign-out or a new sign-in during a build is never undone. Blanked tokens mark the sign-in *ended* instead.

Keeping it in the AI service's own area was rejected: the service has nothing persistent and nothing under `/data`, and giving it some would weaken the wall for no gain.

## 4. Who may do what

| Where | Requests | Who |
| --- | --- | --- |
| Shell `ACCESS` | `claude.start`, `claude.code`, `claude.cancel`, `claude.signOut` | adult |
| AI service | the same four | adult socket (refused on the kid's whatever it says) |
| Guard `GUARD_ACCESS` | `signin.arm`, `signin.forget` | adult |
| | `signin.save` (only while armed, adult mode), `signin.update` (hash must match) | ai |

A kid's build still **uses** the adult's account, as with keys. Kid mode sees nothing about it.

## 5. Sign out and expiry

- **Sign out** runs `claude auth logout` (best effort) and then deletes the stored credential whatever happened.
- **Ended sign-in**: the run fails as *provider down*, so the fallback provider takes over; the accounts screen and the adult menu say "Your Claude sign-in has ended. Sign in again."; the dead credential isn't sent out again.
- PC dev hosts with no Forge sign-in keep using the PC's own Claude Code login, as before. The device has none.

## 6. The image

A new Buildroot package, `forge-claude`, installs Claude Code's program from Anthropic's npm package `@anthropic-ai/claude-agent-sdk-linux-<arch>`, at the SDK's version and with the sha512 in `pnpm-lock.yaml` (a test keeps them equal). `/opt/forge/claude/claude`, not stripped (stripping would destroy it). About 230 MB in each slot (580 of 1280 MB used today) and about 80 MB compressed in recovery (235 of 512 MB). The AI bundle takes the real SDK again; the stub goes.

The program is Anthropic's, under Anthropic's terms: fine for the owner's own console, not to be handed on in an image ([../ai-providers.md](../ai-providers.md)).

## 7. Tests

- Unit: runner auth failure to fallback; sign-in store (materialise, write back, blanked, delete); login driver against a fake CLI; server ops per mode; accounts sealing; guard access table and arm/compare rules; shell `ACCESS`; nothing secret in any response or log; QR encoder.
- VM (`os:test x86_64 wall`): the real program starts as `forge-ai`; a stand-in CLI drives a whole sign-in through the screen and guard; the kid user and socket are refused; the stored file is not readable and not plain text; sign-out removes it.
- Owner: one real sign-in in the simulator or VM.

## 8. Limits

There is still no on-screen keyboard, so the code (about 90 characters) needs a real one, in the VM and on a PC fine. On the handheld that is open, with API keys and every other text field.

## 9. Results (2026-12-30)

Built as planned, with one change: the guard keeps the adult's "I am signing in" for 15 minutes, not 10.

- `pnpm check`'s parts pass: 239 test files, 2591 tests, 16 skipped.
- x86-64 VM: `wall` (215 checks), `boot`, `update` and `recovery` pass.
- In the VM the real program (2.1.341) runs as `forge-ai`, gives an address on claude.ai and, given a made-up sign-in, has it refused by Anthropic, which shows as ended. A whole sign-in was driven through the AI socket and the guard with a stand-in program.
- While `auth login` waits, the program listens on one loopback port. Nothing on the network; the app's sessions have a network namespace of their own and can't reach it.
- Sizes (x86-64): target 870 MB in the 1024 MB filesystem, recovery squashfs 380 of 512 MB, bundle 388 MB.

Not done: a sign-in with a real account (the owner's), the QR code scanned by a phone from the device screen, and an aarch64 build.
