# Building Forge with Claude

## Where work happens

- **claude.ai Project "AI Handheld":** planning, research, drawings, design reviews, schematic and CAD reviews.
- **Claude Code** in this repo: all building. Reads `CLAUDE.md` every session.
- **Design doc:** `docs/design.md` in this repo is the master copy. The earlier claude.ai Claude Doc is retired. The claude.ai Project is linked to the GitHub repo, so it reads the pushed files directly; push changes to `main` for the Project to see them.

## Rules

- **No Claude or AI attribution in git.** See rule 1 in `CLAUDE.md`. Enforced in `.claude/settings.json` (`attribution.commit` and `attribution.pr` empty, `sessionUrl` false). Set your own `git config user.name` and `user.email` before the first commit; GitHub lists contributors from those.
- One task per session. Plan mode for every new module.
- End each session: update `CLAUDE.md` / docs, commit, then `/clear`.

## Which model for what

| Work | Model |
| --- | --- |
| Architecture, recipe format, game kit core, auto-test bot | Opus (plan mode) |
| Big features (Babylon adapter, templates, reference games) | Opus in plan mode; once the plan is agreed, `/model sonnet` to build |
| UI screens, settings, provider connectors, RetroArch, tests | Sonnet |
| Quick helper jobs, file cleanup, small scripts, search subagents | Haiku |
| Linux image and driver problems | Opus at high effort; Fable only when truly stuck (may bill to usage credits) |
| Design questions, research, schematic and CAD reviews | Opus in the claude.ai Project |

Switch with `/model <alias>`; set effort with `/effort`. Leave effort at medium unless edge cases matter.

## Phase 0 session order (simulator on the PC)

1. Repo, CLAUDE.md and architecture
2. Game recipe format and game kit core
   - 2b. Kit part registry
3. Babylon adapter and the first 3 templates
4. AI service with Claude, OpenAI, xAI and home-PC providers
5. Launcher, adult and kid modes, settings
6. Simulator window, controller and mic input
7. Auto-test bot and the 20-request benchmark (plus stretch requests)
   - 7b. Recipe format v2: variables, levels, save data, scripts
8. RetroArch integration
9. Linux image in QEMU (ARM64) and a fast x86 VM
   - 9b. OS wall for kid mode: separate Linux users, AI service process, RetroArch in the image

Later: dev board bring-up (Opus, Fable for hard driver problems), Waydroid on the dev board, KiCad schematic and CAD reviews in the Project.

## Saving usage

- `/clear` between tasks, `/compact` in long sessions
- Paste the relevant part of a log, not the whole thing
- Haiku for background helper agents
- Use the benchmark to compare cost per game across Haiku, Sonnet and Opus for the device's own generation; the cheapest that passes wins
