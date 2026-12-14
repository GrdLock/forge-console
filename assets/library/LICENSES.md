# Built-in asset library: sources and licences

Every model, sound and music file in this folder comes from a CC0 (public domain) pack or was made for Forge; the fonts are listed at the end. CC0 asks for nothing, but we
credit the makers anyway. `manifest.json` names the source of each file by the keys below.
`scripts/import-assets.ts` rebuilds the folder from the downloaded packs.

| Key | Pack | Author | Where | Licence |
| --- | --- | --- | --- | --- |
| quaternius-platformer | Ultimate Platformer Pack | Quaternius | https://quaternius.itch.io/ultimate-platformer-pack | CC0 1.0 |
| quaternius-cat | Cat | Quaternius | https://poly.pizza/m/qKICY6xla2 | CC0 1.0 (public domain) |
| quaternius-slime | Slime Enemy | Quaternius | https://poly.pizza/m/eSLKTsbl7F | CC0 1.0 (public domain) |
| kaykit-adventurers | KayKit Adventurers Character Pack 2.0 | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 |
| kenney-platformer | Platformer Kit 4.1 | Kenney | https://kenney.nl/assets/platformer-kit | CC0 1.0 |
| kenney-nature | Nature Kit | Kenney | https://kenney.nl/assets/nature-kit | CC0 1.0 |
| kenney-car | Car Kit | Kenney | https://kenney.nl/assets/car-kit | CC0 1.0 |
| kenney-toy-car | Toy Car Kit | Kenney | https://kenney.nl/assets/toy-car-kit | CC0 1.0 |
| kenney-survival | Survival Kit | Kenney | https://kenney.nl/assets/survival-kit | CC0 1.0 |
| kenney-digital-audio | Digital Audio | Kenney | https://kenney.nl/assets/digital-audio | CC0 1.0 |
| kenney-interface-sounds | Interface Sounds | Kenney | https://kenney.nl/assets/interface-sounds | CC0 1.0 |
| kenney-impact-sounds | Impact Sounds | Kenney | https://kenney.nl/assets/impact-sounds | CC0 1.0 |
| kenney-rpg-audio | RPG Audio | Kenney | https://kenney.nl/assets/rpg-audio | CC0 1.0 |
| kenney-music-jingles | Music Jingles | Kenney | https://kenney.nl/assets/music-jingles | CC0 1.0 |
| oga-flowerbed-fields | Flowerbed Fields (loop) | Zane Little Music | https://opengameart.org/content/flowerbed-fields-loop | CC0 1.0 |
| oga-pure-raceway | Pure Raceway | MintoDog | https://opengameart.org/content/pure-raceway | CC0 1.0 |
| forge-made | Forge synthesised sounds, ambience, chiptune loops and period loops (scripts/make-sounds.ts) | Forge | this repository | CC0 1.0 |
| oga-calm-track | Calm Track | pmiller | https://opengameart.org/content/calm-track | CC0 1.0 |

CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/

Changes we made: kept only the clips the kit uses and renamed them, recoloured a few models
(golden fish, green and red gems, seashell, boost pad, thorn bush), quantized the meshes and
re-encoded the music at 96 kbit/s.

## Fonts (`fonts/`, session 13d)

Nothing here was downloaded for Forge. The DejaVu files are the ones the OS image installs
(Buildroot's `dejavu` 2.37 package, copied from the image's build so the PC simulator draws the
same letters as the device); the Forge fonts were drawn for Forge as glyph data and are written by
`scripts/make-fonts.ts`.

| Files | Font | Licence |
| --- | --- | --- |
| `DejaVuSans*.ttf`, `DejaVuSerif*.ttf`, `DejaVuSansMono*.ttf`, `DejaVuSansCondensed*.ttf`, `DejaVuSerifCondensed-Bold.ttf` | DejaVu 2.37 (https://dejavu-fonts.github.io) | Bitstream Vera Fonts licence and Arev licence, with DejaVu's changes in the public domain; the full text is `fonts/DejaVu-LICENSE.txt` |
| `ForgeStencil.ttf` | Forge Stencil | CC0 1.0 (made for Forge) |
| `ForgePixel.ttf` | Forge Pixel | CC0 1.0 (made for Forge) |
