# Game engine comparison

**Decision:** start with Babylon.js behind an engine-neutral recipe format and adapter. Revisit at the end of Phase 1 using the 20-request benchmark.

## The main three

### Babylon.js (JavaScript) — chosen to start

- **Pros:** a complete game engine (physics, audio, GUI, scene tools built in). AI models write JavaScript well. Already familiar from earlier projects.
- **Cons:** runs inside a browser engine, so somewhat slower than native and uses more memory. Less training material than Three.js.

### Three.js (JavaScript) — easy fallback

- **Pros:** the most AI-familiar 3D library (huge amount of example code). Lightweight, huge community.
- **Cons:** a renderer only; physics, audio and UI must be added (e.g. Rapier for physics), so more work in the game kit. Also runs in a browser engine.
- **Switching cost from Babylon:** low. Same language; recipes carry over, custom scripts mostly carry over.

### Godot 4 (GDScript / C#) — bigger fallback

- **Pros:** a full native engine with an editor; fastest on the RK3588; strong built-in 3D, physics and animation.
- **Cons:** AI writes GDScript noticeably worse (earlier experiments produced poor games); harder to edit games on the device itself.
- **Switching cost from Babylon:** high. The kit must be rebuilt in GDScript and custom scripts rewritten. Recipes still carry over.

## Others considered

| Engine | Language | Notes |
| --- | --- | --- |
| PlayCanvas | JavaScript | Complete, fast web 3D engine; a cleaner alternative to Babylon |
| Panda3D / Ursina | Python | AI writes Python very well; Ursina makes simple 3D games very short. Less impressive graphics. Dark horse if reliability beats looks |
| Defold | Lua | Very light and fast, mainly 2D |
| Raylib | C | Small and fast; AI-written C crashes more often |
| Unity, Unreal, Bevy, O3DE | — | Too heavy, licensing issues, or AI writes them poorly |

## 2D (session 10)

**Decision:** PixiJS 8 (MIT) draws 2D games, behind `adapters/pixi/`. Game logic lives in the Forge game library, so the 2D engine only has to draw: PixiJS is a renderer (170 KB gzipped for a minimal bundle), while Phaser 4 (429 KB) is a whole framework whose loop, physics and scenes would fight the library, and Babylon's 2D lacks tilemaps and good text. Phaser, as a renderer only, is the fallback. Details: [plans/session-10.md](plans/session-10.md#2-2d-engine-pixijs-8).

## How the swap works

1. The AI never writes engine code directly. It writes **recipes**: level layout, which kit parts to use, their settings, and "when X happens, do Y" rules.
2. One **adapter** per engine turns recipes into a running game (`adapters/babylon/`, later `adapters/three/` or `adapters/godot/`).
3. Custom logic is kept to small, separate functions that use only the kit's own commands.
4. The **20-request benchmark** (fixed prompts like "a 3D platformer with a cat", "a kart race on a beach") scores how many games come out playable and how good they feel. Run it against each adapter to decide.
