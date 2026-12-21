# Launcher mockups

The owner's mockups for the launcher (sessions 17 and 18), copied from the claude.ai canvas "Forge home and game-making screens". Each `.dc.html` is one 1280 x 720 screen as a template: the markup and styles are the layout, and the `Component` class at the bottom holds the sample data and how selection changes the look. `canvas.json` has each board's title and the owner's notes.

- `Main.dc.html`: home. Player badge and mode top left, logo centre, Wi-Fi, battery and clock right; shelf tabs (My Games, Retro, Android, Kid's approved); a 3D carousel of square covers on a perspective floor with reflections, Make a game first (dashed accent border, talk icon); the selected game's title and details below; button hints (A Play, Y Change it, Hold to talk).
- `Create.dc.html`: step 1 of 4 (Type, Style, Your idea, Questions): pick 2D or 3D, then a game type, or Something else for any game.
- `Ask.dc.html`: the questions as tappable chips, all on one screen, beside the plan (title, pitch, the cast) and Make it.
- `Making.dc.html`: the plan's pitch, the stage list with a count, art appearing as it is drawn ("fresh from the art studio"), time left, and play something while you wait or change the idea.

The flame logo and Google fonts in the mockups are placeholders: the launcher uses the new logo (`assets/brand/`) and the library's fonts.
