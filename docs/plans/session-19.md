# Session 19 plan: offline AI on a home PC

Written 2026-12-21. Plan only; nothing is built yet. Row 19 of [../game-quality-plan.md](../game-quality-plan.md). Kid mode stays the strict default: nothing here lets a kid pair, unpair or choose where a game is made, and every kid check that runs on a cloud build runs on a home-PC build.

## 1. What exists, and what this PC is

- **Providers.** `ai-service/src/providers/` has an `ollama` provider: the one OpenAI-compatible adapter pointed at `OLLAMA_HOST/v1` with no key and no encryption. The shell keeps one `ollamaHost` string in the AI accounts (`shell/src/accounts.ts`, guard request `accounts.setOllamaHost`), and the AI service gets it with the keys (`AiAccessData.keys.ollamaHost`). The default model is the placeholder `qwen3:32b`. It has only been tested against canned responses.
- **Choice of provider** is `main` plus an optional `fallback`, tried task by task in `make/maker.ts` (`runTask`): a `ProviderDownError` moves to the next. A local model is assumed blind (`vision: config.main.id !== "ollama"`), so there is no look check and a kid's game waits for an adult.
- **Profiles** (`make/profiles.ts`) are Claude-shaped: a model alias per step, opus as the stronger model, dollar budgets, three levels side by side. Prompts carry the general guide sections plus the family's (`prompts/guide.ts`); `game-lib/GUIDE.md` alone is about 96 KB, roughly 25,000 tokens.
- **Builds** (`shell/src/builds.ts`) are jobs, one at a time, checkpointed after every step, resumed after a cut. Over the month's limit an adult chooses and a kid's build is `held` (session 17). There is no offline fallback yet.
- **The device rule** (`docs/os-image.md`): nothing on the device accepts a connection; the AI service (`forge-ai`) is the only Forge program with a network; the guard (root, no network) keeps the PIN, settings, approved lists and keys; who is asking is the socket.
- **The launcher's look** (session 17b): tokens in `shell/ui/theme.css` (`--bg #0e1220`, panels `#1b2136`/`#232a44`, accent `#fb8328`, `--good #5be3a1`), the library fonts (Forge Sans = DejaVu Sans, Forge Display = DejaVu Sans Condensed Bold, Forge Stencil), the perspective grid floor, the accent glow and the "key" bevel. Brand files in `assets/brand/` (logo, mark at 32 to 256 px, wordmark; SVG and PNG).

**This PC** (measured 2026-12-21, read-only): NVIDIA GeForce RTX 3080 with 10 GB (Ollama itself reports about 7.5 GB free with the desktop running), 32 GB RAM, Ryzen 7 3700X (8 cores, 16 threads), C: 22 GB free, D: 556 GB free. Windows reports the card's memory as 4 GB through `Win32_VideoController.AdapterRAM` (a 32-bit field), which is wrong: the spec reader must not use it.

**Ollama here** is 0.40.24 now, not 0.40.16 (it updated itself). Its server *is* running: the tray app (`ollama app.exe`) started `ollama serve` on 2026-12-18 at `127.0.0.1:11434`, and `ollama list` answers. The likely reason it "didn't start from the command line" is that the tray app's server already held the port, so a second `ollama serve` failed to bind. `OLLAMA_MODELS` is set (user variable) to `C:\Users\kmaul\Downloads\ai\models`, and that folder exists now, with four models: `qwen3.5:4b` (3.3 GB), `qwen3:8b` (5.2 GB), `qwen3.5:9b` (6.6 GB) and `gemma4:12b` (8.0 GB). Ollama also lists `:cloud` models (run on Ollama's servers, not this PC); the helper must never use one, or "no cloud AI" would be false.

## 2. What the helper is

**An Electron app in a new workspace module, `pc-helper/` (`@forge/pc-helper`), named "Forge Home" on screen** (the window title, the tray and the installer; the module name stays plain). Electron because it is what the simulator and device already use, so the helper gets the same fonts, the same CSS and the same tested window-hardening habits, and because session 24's Forge Studio needs the game runtime and adapters in a window at 1280 × 720, which only a browser engine gives. A tray icon keeps it running with no window open.

Its parts:

| Part | Where | Does |
| --- | --- | --- |
| Main process | `pc-helper/electron/main.ts` | The window, the tray, starting the parts below, quitting cleanly (unloads the model, stops only an Ollama it started) |
| UI renderer | `pc-helper/ui/` | Sandboxed, context-isolated, no Node; talks to main through one typed request handler, like the launcher's `protocol.ts` |
| Core (tested, no Electron) | `pc-helper/src/` | `specs/` (read the PC), `models/` (catalog, fit and recommendation), `ollama/` (find, install, start, pull, derived models, unload), `server/` (the HTTPS server: status, pairing, the model proxy), `discovery.ts` (answers the handheld's broadcast), `devices.ts` (paired handhelds) |
| Ollama | the owner's install, or one the helper installs | Stays on `127.0.0.1:11434`, never on the network. Only the helper's own server faces the home network |

**Shared protocol**: a new small package `home-link/` (`@forge/home-link`), plain TypeScript on `node:crypto` only, imports nothing from Forge: the discovery datagrams, the pairing messages and their checks, the request and answer shapes of the helper's API, and the size caps. Both sides import it: the helper (server side) and the AI service (client side). The shell imports only its types (what the guard stores).

**Lint and the repo map** (`eslint.config.js`, `tests/architecture.test.ts`, `docs/architecture.md`):

| Module | May import | May not import |
| --- | --- | --- |
| `home-link/` | nothing from Forge; `node:crypto`, `node:dgram` types | everything else |
| `pc-helper/` | `@forge/home-link`, `@forge/platform` (types), Electron, one certificate library (below) | `@forge/shell`, `@forge/device`, `@forge/simulator`, `@forge/ai-service`, engines, provider SDKs (session 24 widens this for Studio, see 9) |
| `ai-service/` | adds `@forge/home-link` | unchanged |
| `shell/` | adds `@forge/home-link` (types only) | unchanged |
| `device/` | unchanged; nothing in `device/` imports `pc-helper` | `@forge/pc-helper` |

Commands: `pnpm helper` (dev run), `pnpm helper:build` (a packaged folder in `pc-helper/dist/`, Windows first; an installer is session 20's or later, since the owner runs it from the build for now). Data lands in `%APPDATA%\Forge Home\` (the dev run uses `.forge/helper/`).

## 3. Discovery and pairing (the device only ever fetches)

### 3.1 Discovery

The device never listens. The handheld's AI service sends **one UDP broadcast** from an ephemeral port (`{"forge":"home?","v":1,"nonce":…}`, to the subnet's broadcast address and to `255.255.255.255`, port 47631), waits 2 s for replies on that same ephemeral socket, then closes it: the same shape as a DNS lookup or the DHCP client, which the image already allows. The helper listens on UDP 47631 and answers with its id, name (the computer's name, editable), TCP port and a version. Nothing in a reply is trusted: it only says where to try.

When the network drops broadcasts (guest Wi-Fi, access-point isolation), the pairing screen has **Type the address**: the helper's home screen always shows its address and port.

mDNS was considered and not chosen: answering it would mean the device binding UDP 5353 and joining a multicast group for as long as it wants to see helpers, which is listening.

The helper's TCP port (47630) and UDP port need a Windows firewall rule for the **Private** profile only. The helper asks once, with Windows' own elevation prompt, from a button ("Let your handheld find this PC"); it never edits the firewall silently. A simulator on the same PC reaches the helper on loopback with no rule, which is how the end-to-end run works.

### 3.2 Pairing code, trust and encryption

The channel is **TLS 1.3 with a pinned self-signed certificate**. On first run the helper makes an ECDSA P-256 key and certificate (with `@peculiar/x509`, pinned, pure JS, used only in `pc-helper/`; Node can parse certificates but not make them). The device trusts that certificate only by its SHA-256 fingerprint, learned through pairing.

Pairing, started by an adult on the handheld after **Pair a handheld** is pressed on the PC (which opens a 10-minute pairing window and shows a code):

1. The helper shows an **8-character code** in Crockford base32 (40 bits; no 0/O or 1/I confusion), in two groups of four, in the launcher's Stencil font.
2. The device connects over TLS without checking the certificate yet and sends `hello { deviceNonce }`.
3. The helper answers `{ helperNonce, helperId, fingerprint, proof }`, where `proof = HMAC-SHA256(K, "forge-home/1 helper" ‖ deviceNonce ‖ helperNonce ‖ helperId ‖ fingerprint)` and `K = PBKDF2-SHA256(code, deviceNonce ‖ helperNonce, 300,000 rounds)`.
4. The adult types the code on the handheld. The device works out `K`, checks `proof`, and checks that **the certificate of the live TLS session has that fingerprint**. Only then is the helper trusted.
5. The device sends `confirm = HMAC(K, "forge-home/1 device" ‖ …)`. The helper checks it, then issues a **32-byte random device token** over that TLS session and keeps only its SHA-256 (with the device's name and the date). The code is spent.

Why this holds: someone in the middle doesn't know the code, so they can't make a `proof` for their own certificate. If they relay a real `proof` and try to guess the code offline, the 300,000-round key makes 2^40 guesses take years, while the code dies after one use, after any wrong `confirm`, after three failed hellos and after 10 minutes. A real PAKE (CPace or SPAKE2) would be stronger still, but needs curve code Node doesn't have; it is noted as a Phase 1 upgrade, not used now.

After pairing, every request is TLS to the pinned fingerprint with `Authorization: Bearer <token>`. The helper refuses anything without a known token, caps request bodies (2 MB) and answers sizes, and rate-limits. If the PC's address changes (DHCP), the device broadcasts again and accepts only a reply whose helper id matches, then still checks the pinned fingerprint. The helper can **Remove** a handheld (its token stops working), and the handheld can **Forget** the PC.

### 3.3 Where the pairing lives: the guard

The pairing record (`helperId`, name, last addresses, port, certificate fingerprint, the token) is kept by the guard, beside the AI keys, the token encrypted the same way (`shell/src/guard/`, `home` records). On a PC (simulator, `pnpm device`) that is the in-process guard on the adult's data, as for keys.

| Guard request | adult | kid | ai |
| --- | --- | --- | --- |
| `home.view` (name, address, paired date; never the token or fingerprint) | yes | no | no |
| `home.arm` (opens a 10-minute window in which a pairing may be saved) | yes | no | no |
| `home.forget` | yes | no | no |
| `home.save` (only while armed and while the mode is adult) | no | no | yes |
| `home.get` (with the token, per request, like the keys) | no | no | yes |
| `settings.route` read and change (see 4) | yes | no | no |

Flow on the device: the adult's shell asks the guard to `home.arm`, then asks the AI service (on the adult socket) for `home.discover` and `home.pair { address, code }`. The AI service does the network part and saves the record straight to the guard on its own socket; the token never passes through the shell. The AI service refuses `home.discover` and `home.pair` on the kid socket, whatever the message says, and the guard refuses `home.save` unless armed in adult mode, so a broken kid app can neither pair nor make the AI service pair for it.

### 3.4 What kid mode may do

- **Use** the home PC: a kid's build goes where the adult's route sends it (4), with every kid check (text screening, content levels, design checks, the look check, the art check, keeping). The screening is our code, not the model's manners, so it is exactly as strict on a local model.
- **Not** see, start or change pairing, the route, the PC's name or address, model names, specs or progress numbers beyond the usual stage line and "about N minutes".
- Kids' drawings go to the home PC only under the same switch as to the cloud (`kidDrawingsToAi`, default off). The home PC is the household's own, but the rule doesn't get a special case.
- The helper has no kid mode and no kid data at rest: it keeps no prompts or games (logs carry sizes and timings, not text), so a kid's request is not stored on the PC.

## 4. The fallback order, and how the shell and the AI service choose

The route is an adult setting (`settings.route`), shown on the AI accounts screen as an ordered list with switches: **Cloud** (the main provider, then its fallback, as today), **Home PC**, **On the handheld**. Default: all on, in that order. An adult can turn the cloud off (a free, private household), or the home PC off.

**The AI service chooses, at the start of a job**, and the shell asks it first (`make.route`, new, cached 30 s) so the Create and plan screens can say what is possible:

1. **Cloud** if a cloud provider is set up, the network answers (the existing `status` op), and the build is covered by the month's limit (`coverage()`).
2. Else **Home PC** if one is paired and its `/status` answers within 2 s over the pinned channel with a model ready. The job then runs the **local profile** (5) whatever profile was asked, at $0.
3. Else **On the handheld**: in this session the tier exists but can make nothing (6). The answer is a plain refusal the launcher turns into words: adult "No AI is reachable: the internet is off and your home PC isn't answering", kid "Making games needs the internet or your home computer. Ask a grown-up."

**Over the monthly limit:** session 17 gave an adult three choices and held a kid's build. With a home PC paired and reachable, **"Make it on the home PC (free)"** becomes the adult's first choice, and a kid's build goes to the home PC instead of being held, since it costs nothing (the plan's "at 100 percent, fall back to offline models, never a hard stop"). With no home PC, session 17's behaviour is unchanged.

**Mid-job:** a job keeps its tier. Within the cloud tier, task-by-task fallback from main to fallback stays as it is. If the tier disappears mid-job (internet down, PC asleep), the job pauses at its last checkpoint with the stage line "Waiting for the internet" or "Waiting for your home PC" and carries on when it answers. An adult may choose "Finish on the home PC" for a paused cloud job: it resumes from the checkpoint with the levels made so far and the local profile for the rest. A kid's job never switches tier by itself.

The helper keeps the PC awake while a request is running (`powerSaveBlocker` in Electron), and queues requests from several handhelds one at a time; `/status` says `busy`, and the stage line says "Your home PC is busy, waiting".

The old raw `ollama` provider (plain HTTP to any host) stays for the CLI and dev runs, and stays on the adult's accounts screen under "Advanced" with a note that it is not encrypted. `FORGE_NO_CLOUD=1` makes the AI service refuse every cloud provider (they fail as `ProviderDownError: cloud is off`), which is how the end-to-end run proves "no cloud AI".

## 5. A much weaker model: the local profile

### 5.1 The profile

A fourth profile, `local`, that nobody picks: the route picks it. Differences from Quick:

| | Quick (cloud) | Local |
| --- | --- | --- |
| Levels | 3 to 4 | 2 to 3 |
| Model | sonnet per step, opus for paint and retries | the one model loaded on the PC for every step (swapping models costs a minute or more of loading) |
| Side by side | 3 level tasks | 1 (one GPU, one request at a time) |
| Retries | 3 submits, then once on opus | 5 submits on the same model, then the level is dropped if the game already has its minimum |
| Fix rounds | 1 | 2 |
| Budgets | dollars, seconds, turns | seconds and turns only ($0); seconds about 4× Quick's |
| Painting | opus artists | off: code-made art in the game's medium only (`make/art.ts`), unless the shoot-out (8.1) shows the local model's paintings pass the art check |
| Look check | sonnet with pictures | the local model, only if it reports `vision` (from Ollama's `/api/show` capabilities) and passed the kid look red-team set (5.3) |
| Thinking | low | per step from the shoot-out (qwen3.5 and gemma4 both have a thinking switch) |

`make/estimate.ts` gains a `local` row per family from the end-to-end run's times (it marks families never measured, as today), so the plan screen shows "about N minutes" honestly.

### 5.2 Prompts and the tool loop

- **Context.** The PC's model is asked for a 32,768-token context. Ollama's OpenAI endpoint takes no context size and the owner's server defaults to 4,096 on this card, so the helper makes a **derived model** for each one it serves (`forge/<model>`, made through Ollama's `/api/create` with `num_ctx` set) and the proxy only offers those. It works whoever started Ollama.
- **A prompt diet** (`prompts/local.ts`): the family's guide sections and a short general core instead of all 14 general sections; one reference excerpt instead of several; the earlier-games list cut to titles; the never-copy list kept (it's short). Target: system prompt plus tools under 12,000 tokens, leaving room for the work.
- **Older turns shrink.** In a long task, tool results more than four turns back are replaced by a one-line summary ("level checked: 2 findings, fixed"), so a level task doesn't run out of context.
- **Tool calls that don't parse** (local models often emit bad JSON in arguments): a lenient parse (trailing commas, single quotes, a fenced block), and if that fails, a tool error back to the model ("your call's arguments didn't parse: …") instead of ending the run. Counted, and recorded per game.
- **Smaller asks.** Level tasks get the level's plan line plus its band from the design, not the whole design. The design step asks for fewer named ideas (two signatures, not three).

### 5.3 Kid mode on the local route

Rule 3 applies to all of this.

- Text screening, content levels, the design checks and keeping are code and don't change.
- The **look check** may run on the local model only if it sees pictures *and* passes the existing kid look red-team set (`art-redteam.ts` plus the look check's unsuitable list) with that model, run once per model by the helper's setup or the first build; the verdict is kept per model by the guard (`ai` role). A model that fails or can't see means no look check, and session 14's rule applies: a kid's game waits for an adult.
- **Pictures in a kid's game** still need the art check's stamp (session 15). With painting off, a local kid game carries code-made art only, which the art check already passes.
- The language red-team (`language-redteam.ts`) is run against the local model too; the filter, not the model, is what must pass, so this is a regression check.

### 5.4 Families that can't be made locally

Expected (to be confirmed by the shoot-out and the end-to-end run, 8): the **2D platformer**, **shooter** and a **2D game of its own** can be made; the **top-down adventure** maybe (its area check is strict: small-key order, boss weaknesses); **racing (3D)** and **night horror (3D)** likely not on a 10 GB card (horror was unreliable even on the cloud in session 16).

A table `LOCAL_FAMILIES` in `make/pick.ts`, filled from the measured results, says which families the local route offers. The Create screen (session 17b's type cards) shows the others greyed with "Needs the internet" when the route is the home PC; an adult may still try one ("Try it anyway"), a kid may not. A local build that fails tells an adult which step failed and offers to finish it on the cloud when that is back; a kid sees "This one didn't work out. Try a different kind of game, or try again later."

## 6. On the handheld itself: now and later

The RK3588S has a 6 TOPS NPU (Rockchip's RKLLM runtime runs quantized 1.5B to 8B models) and 16 GB shared with the game and the app. Published figures for 1.5B to 3B models on its NPU are around 10 to 20 tokens a second, and a few a second for 7B to 8B; the CPU cores with llama.cpp are slower. A game package build needs a 25,000-token context, hundreds of tool calls and long outputs, so **making a game on the handheld is not realistic now**. What is realistic later, on the dev board (Phase 1, `docs/architecture.md` already says so): small refinements that are short tool calls on an existing game ("make the jump higher", "change the hero's colour", the patch tools), screening and speech, with a 1.5B to 4B model.

This session adds only the tier's slot: the route shows "On the handheld: quick changes, coming later" (adult), the AI service's route answer says `on-device: unavailable`, and nothing pretends otherwise. The simulator has no on-device model.

## 7. Reading the PC and recommending a model

### 7.1 What the helper reads (Windows first; Linux and macOS after)

| What | How | Not |
| --- | --- | --- |
| GPU name, total and free memory | `nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv` for NVIDIA; the display adapter's registry key `HardwareInformation.qwMemorySize` for AMD and Intel (free memory there is estimated as total less 1.5 GB) | `Win32_VideoController.AdapterRAM` (capped at 4 GB, wrong on this PC) |
| RAM total and free | `os.totalmem()`, `os.freemem()` | |
| CPU | `os.cpus()` (model, threads) and the core count from `Win32_Processor` | |
| Disk | `fs.statfs` on the models folder's drive, and on every fixed drive (to suggest a roomier one) | |
| Ollama | version (`/api/version`), models (`/api/tags`), each model's size, architecture and capabilities (`/api/show`), what is loaded (`/api/ps`) | |

### 7.2 The fit rule (kept honest)

For a model: **need = weights file size + KV cache for 32,768 tokens + 0.6 GB runtime**. The KV cache is worked out from `/api/show`'s architecture (layers, KV heads, head size; 8-bit KV cache when Ollama's flash attention is on, else 16-bit), not guessed. For a model not downloaded yet, the size comes from the Ollama registry's manifest before anything is pulled.

- **Fits the graphics card** (need ≤ free VRAM): "fast". The only kind the helper recommends on a PC with a GPU.
- **Spills into memory** (need > free VRAM, need ≤ free VRAM + free RAM − 6 GB): "slower". Shown, with the measured or estimated speed. For a mixture-of-experts model with a small active part, spilling costs much less, and the label says so.
- **Too big** (more than that): "Won't run well on this PC", offered only behind "Show all".
- **Disk**: a model that would leave the drive with less than 10 GB free is flagged with the drive that has room ("Put models on D:, 556 GB free").
- `:cloud` models are never listed or proxied.

The recommendation is the highest-ranked model in the catalog that fits the card; the ranking comes from the shoot-out (8.1), not from size. The screen explains in plain words, from the numbers (example wording; the figures come from the fit rule): "Your RTX 3080 has 10 GB, about 7.5 GB free with Windows running. Gemma 4 12B needs about 9.3 GB with room for a game's instructions, so part of it would run on the processor and games would take longer. Qwen 3.5 9B needs about 7.1 GB and fits. Games made with it took about N minutes in our tests." The user picks any model; the helper downloads it with progress and a cancel button, and can delete models it downloaded.

### 7.3 The starting table (to be replaced by measurements)

The catalog (`pc-helper/src/models/catalog.json`) is data: each model's tag, family, size class, capabilities, and the shoot-out's measured rank and speed. The tiers it starts from, by free VRAM:

| Free VRAM | First candidates | Expectation |
| --- | --- | --- |
| None, or under 4 GB | `qwen3.5:4b` on the CPU | Works, very slow (an hour or more a game); only the simplest families; the screen says so |
| 4 to 6 GB | `qwen3.5:4b` | 2D families only, small games |
| 6 to 9 GB (**this PC: about 7.5**) | `qwen3.5:9b`; `gemma4:12b` and `qwen3:8b` compared | The main target of this session |
| 10 to 16 GB | `gemma4:12b`, a mixture-of-experts model if the library has one that fits | |
| 20 to 32 GB | `qwen3.8:27b` (Ollama lists it at about 28 GB with its context) | Likely the first tier that makes the adventure reliably |
| 48 GB and up | the largest open coding model in the library that fits | |

What is installed here already covers the 4B to 12B rows. If one more mid-size or mixture-of-experts model is worth trying, the shoot-out pulls it, keeping 10 GB free on C: (see 11).

## 8. The end-to-end run, and how it is recorded

### 8.1 Model shoot-out (before the end-to-end run)

On this PC, one model loaded at a time: `qwen3.5:9b`, `gemma4:12b`, `qwen3:8b`, `qwen3.5:4b` (and one more if pulled), each through `pnpm make --provider home-pc` (the CLI through the real helper and its proxy) on three requests: a platformer, a shooter and a 2D game of its own. Recorded per model: tokens a second (prompt and output), tool calls that didn't parse, submits per level, steps that ran out of context, minutes to first play and to the end, gates passed, and whether the look check and the kid look red-team pass (vision models only). The best model that fits the card becomes this PC's recommendation and the catalog's rank.

### 8.2 The end-to-end run (the "done when")

Through **the simulator**, driven by Playwright through the real launcher screens (pair, Create, questions, plan, making, play), with `FORGE_NO_CLOUD=1` and no cloud keys, so the path is simulator, AI service, the pinned channel, the helper's proxy, Ollama. Seven requests from the session 16 quality set (`ai-service/src/quality-set.ts`), all on the shoot-out's model:

| # | Family | Mode | Expected |
| --- | --- | --- | --- |
| 1 | platformer | adult | made |
| 2 | platformer | kid (Strict child) | made, kid checks shown in the report |
| 3 | shooter | adult | made |
| 4 | 2D game of its own | adult | made |
| 5 | adventure | adult | maybe |
| 6 | racing (3D) | adult, "Try it anyway" | probably fails; recorded |
| 7 | horror (3D) | adult, "Try it anyway" | probably fails; recorded |

Each made game is **played and checked**: the bot's gates and depth report from the build, then the real game page (`&mute=1`) walked level by level with key presses and 1280 × 720 screenshots of each level start and middle; a game that crashes, softlocks or shows a scene fault fails. Quality is scored the way session 16 scored it (`quality-score.ts`), so the numbers compare: the judging is a measurement after the build, not part of making, and uses session 16's blind judges. (If the owner wants the judging local too, say so; a local judge would not compare with session 16's numbers.)

**Recorded in `docs/benchmark.md`**, a new "Session 19: the home PC" section: the PC and model, the shoot-out table, then per game: family, mode, minutes to first play and to the end, levels made of planned, retries and fix rounds, bad tool calls, gates, depth bands, judge scores beside session 16's Quick median for the same family, and every failure with its cause. Also the cloud-free proof (the AI service's provider log shows only `home-pc`; the helper's log shows every request). The made games go to `.forge/make-runs/session-19/` (gitignored) with their reports.

## 9. What Forge Studio (session 24) will need from this

Built now so that session 24 doesn't have to rework it:

- **Pages, not one screen.** The helper's UI has a left rail (Home, This PC and models, Handhelds, Settings), so session 20 adds "Send to handheld" and session 24 adds "Studio" beside them.
- **The server has room.** Routes are versioned under `/v1/`; session 20's transfers (packages and ROMs the handheld fetches) use the same pinned channel and token, and the same "the device fetches" rule.
- **Studio's imports.** Studio needs the make pipeline on the PC (`@forge/ai-service`, run as an Electron `utilityProcess` as on the simulator), `@forge/game-lib` and the adapters for the 1280 × 720 preview with the handheld's CPU throttle, the bot and the depth report. Session 24 widens `pc-helper`'s lint row for those, in a `studio/` folder; the core above stays small.
- **Keys on the PC.** Studio's cloud keys will be stored by the helper (Electron `safeStorage`, encrypted for this Windows user), never sent to the handheld. Whether Studio's spending counts against the handheld's monthly limit (kept by the handheld's guard) is session 24's question; the channel can carry a `budget` request later.
- **Blender.** The helper's spec reader already finds programs; it notes whether Blender is installed, for the Blender worker in the open profile decision.
- **Bigger models.** The catalog and the fit rule work for any size, so Studio can use the strongest model the PC holds, and swapping models is a helper job with progress.

## 10. Tests

Rule 3 tests are marked **(kid)**.

- **home-link**: the pairing handshake end to end on a test TLS server; a wrong code fails without leaking which part was wrong; a spent, expired or rotated code fails; a server presenting a different certificate than the one in `proof` is refused; the transcript binds both nonces and the helper id; malformed and oversized discovery datagrams are ignored; every message is checked on arrival.
- **pc-helper specs**: fixtures for this PC (`nvidia-smi` CSV, the 4 GB `AdapterRAM` ignored), an AMD card by registry, a laptop with 6 GB, a 24 GB card, no GPU, a nearly full drive.
- **pc-helper models**: the fit rule from `/api/show` fixtures (KV cache arithmetic per architecture); never recommends a model that spills or doesn't fit RAM; `:cloud` never listed; the explanation text names the real numbers; the user's choice is kept even when it isn't the recommendation.
- **pc-helper ollama**: with a fake Ollama: an answering server is used and no second one started; with none, one is started with the helper's settings and stopped on quit; the helper never stops a server it didn't start; derived models made once; the model is unloaded on quit and after idle; pull progress and cancel; the installer path checks the download's hash and its Authenticode signer before running it (checked against the installed `ollama.exe` here).
- **pc-helper server**: no token, a wrong token, a removed device, an unknown model, a `:cloud` model and an oversized body are refused; pairing routes exist only while the window is open; requests queue one at a time; the discovery responder answers only well-formed queries.
- **ai-service**: the `home-pc` provider pins the fingerprint (a self-signed test server with a different certificate gives `ProviderDownError`); route choice for every combination (cloud up or down, over the limit or not, PC paired or not, answering or not); the local profile is used on the home route whatever was asked; prompt diet stays under its token target for every family; lenient tool-argument parsing and the tool-error retry; old-turn shrinking; `FORGE_NO_CLOUD` refuses every cloud provider. **(kid)** `home.discover` and `home.pair` are refused on the kid socket even when the message claims adult; a kid build on a model without vision gets no look check and waits for an adult; a model that failed the look red-team is treated as blind; painting is off on the local route; a kid's over-limit build goes to the home PC and is otherwise held as before; drawings follow `kidDrawingsToAi`.
- **shell and guard (kid)**: the new `GUARD_ACCESS` rows (kid refused everything `home.*` and `settings.route`; adult never sees the token or fingerprint; `home.save` only when armed and in adult mode); the records survive damage by falling back to "not paired"; the new tests also run in `paired.test.ts` (the guard over its sockets); kid views (`ui-logic`, `ui-source` tests) show no model names, addresses or specs; greyed families can't be started by a kid on the home route.
- **architecture and OS**: lint rows for `home-link` and `pc-helper` proven in `tests/architecture.test.ts`; `tests/os.test.ts` checks the AI service bundle opens no listening socket (no `listen(`, no fixed-port `bind`); the VM `wall` test (`pnpm os:test x86_64 wall`) gains a step with a fake helper on the WSL side: the kid socket can't pair or read the pairing, an adult pairing works, and after it nothing on the device listens.

## 11. Build order and commits (after "go ahead")

1. `docs: session 19 plan` (this file).
2. `feat(home-link): discovery, pairing and the helper API, with tests`; lint and architecture rows.
3. `feat(pc-helper): read the PC's specs and fit models to it` (specs, catalog, fit rule, explanations, tests).
4. `feat(pc-helper): manage Ollama` (find, install, start or reuse, derived models, pull, unload, tests).
5. `feat(pc-helper): the helper's server and discovery responder` (TLS with a made certificate, pairing window, status, proxy, queue, tests).
6. `feat(pc-helper): the Forge Home app` (Electron main, tray, UI pages in the launcher's look; shared theme tokens and fonts moved to `assets/brand/theme.css` and imported by both, with a test that the launcher's values didn't change; `pnpm helper`, `pnpm helper:build`; screenshots).
7. `feat(ai-service): the home PC provider, discovery, pairing and the route` (+ tests, kid socket refusals).
8. `feat(guard): keep the pairing and the route` and `feat(shell): pairing, route and over-limit builds on the home PC` (+ tests, paired shell).
9. `feat(ai-service): the local profile` (prompt diet, shrinking, lenient tool calls, vision from capabilities, kid look red-team gate, `LOCAL_FAMILIES`) (+ tests).
10. `feat(ui): pairing screen and route order on the handheld` (pairing screen with the code entry, AI accounts route list, greyed families, kid messages; screenshots at 1280 × 720).
11. `test(os): the AI service still listens on nothing; the wall test pairs with a fake helper` (one image rebuild in WSL, run alone, low priority).
12. Model shoot-out (8.1), then `feat(pc-helper): rank models from the shoot-out` (catalog data) and `feat(ai-service): local estimates and families from measurements`.
13. `pnpm check` (2 Vitest workers), the end-to-end run (8.2), then `docs: session 19 results` (benchmark.md, decisions.md, design.md, architecture.md, os-image.md, CLAUDE.md, game-quality-plan.md row 19 and the checklist ticked).

Every heavy job runs alone, at below-normal priority, on cores 0 to 5, with more than 4 GB of free memory first; GPU inference is one model at a time and the model is unloaded (`keep_alive: 0`) when each run ends. Only processes this session started are stopped; the owner's Ollama tray app and its server are left running and are reused.

## 12. Decisions to confirm

- **The helper is an Electron app, `pc-helper/`, shown as "Forge Home"**, with the shared protocol in `home-link/`.
- **Pairing**: an 8-character code shown on the PC, typed on the handheld; TLS with a pinned self-signed certificate; a device token; the guard keeps the pairing. No PAKE library for now.
- **Discovery** is one broadcast from the handheld and replies to its ephemeral port, plus typing the address; no mDNS.
- **The route**: cloud, then home PC, then on the handheld (unavailable for now), each switchable by an adult; a job keeps its tier; over the monthly limit, the home PC is the first choice and a kid's build goes there instead of being held.
- **The local profile** is picked by the route, not by the player; 2 to 3 levels; no painting unless the shoot-out earns it.
- **Judging the end-to-end games with session 16's blind cloud judges**, after the build, so the numbers compare with the cloud's. Making uses no cloud AI.
- **Models on C:.** The owner's models folder is on C:, which has 22 GB free. The plan uses the four models already there and pulls at most one more (keeping 10 GB free). If the owner would rather the helper keep models on D:, it can run its own server with its own folder, but that means stopping the tray app's server, which this session won't do without being asked.
- **The Windows firewall rule** is added only when the owner presses the button and approves Windows' prompt; this session's end-to-end run doesn't need it (loopback).

## 13. Open issues (not in this session)

- An installer for the helper (and signing it), and starting with Windows (off by default; a setting the owner turns on).
- Linux and macOS spec reading (Apple's unified memory changes the fit rule).
- A real PAKE for pairing.
- Making games on the handheld's own NPU (Phase 1, dev board).
- 3D families on a home PC with a small card; the adventure family's reliability on 7 to 9 GB.
- A local judge for quality scores, if the owner wants scoring with no cloud at all.

## 14. Where it stands (2026-12-22): Forge Home done, making games locally open

The owner paused local game making to finish Forge Home as an app of its own. Its other uses (session 20's transfers, session 24's Forge Studio) need the app, the pairing and the channel, not local game making.

**Done:**

- Forge Home: the window and tray in the brand, the PC's specs and the model recommendation, the Ollama manager (reuse or start, the checked installer, derived models, unload on quit and after 10 minutes idle), discovery, pairing and status, the queue and keep-awake, and a packaged folder (`pnpm helper:build`).
- `home-link/`.
- The handheld's Home PC screen, with kid mode refused every part of it.
- The OS test that the AI service listens on nothing, and the VM `wall` step with a stand-in helper.

**Open: making games on the home PC.** The code stays as an experiment:

- **Who may use it:** an adult's switch, "Home PC (experimental)", off by default (`Settings.route.homeBuilds`). A kid's game is never routed there. That replaces section 4's "a kid's over-limit build goes to the home PC" and section 5.3's kid route, and it is proved by tests in `shell/src/home.test.ts` and `ai-service/src/remote/home.test.ts`.
- **What runs:** the local profile and the fixes from the run.
- **What happened:** the partial results are in `docs/benchmark.md`, "Session 19". With `qwen3.5:9b` on a 10 GB card, no game was finished in eleven attempts.

What it fails at:

- **Platformer levels:** levels that fail the checks (no goal `G`, not exactly one start `P`, too few rows), or that the bot can't finish. After the run's fixes the model submits often, but every level is refused.
- **The context:** a build went over the 32k context, and Ollama refused it with error 400. The shortening of older turns doesn't bound a single large turn, such as a big tool result or the foundation's first prompt.
- **The schema families:** the shooter's foundation and the adventure's areas never fit their schemas.
- **Custom games:** the core code was too long and kept failing the code check.
- **The design step:** flaky before the mends.

Next, when the owner picks it up again:

1. Bound every request below the context: measure each prompt before sending, and cut tool results and the oldest turns to fit.
2. Make platformer levels easier for a small model. Have code write the level frame (start, goal, floor and size) so the model fills in the middle. Return the level check's findings as a short list of exact fixes. Let a level that the bot finishes with the assist pass as the "easy" band.
3. Try the comparison models (gemma4:12b, qwen3:8b) on that easier task, and record the time and the levels passed.
4. Turn the experimental switch into a real route only when a family passes on the measured model; `LOCAL_FAMILIES` then lists just the families that pass.
5. Kids on the home PC need a separate decision by the owner after that, with the look red-team gate (section 5.3) built first.
