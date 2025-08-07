# Vampire Survivor (Pixel)

Tiny pixel‑art survival game inspired by Vampire Survivors. Pure HTML5 Canvas, no dependencies.

### Run locally
- Python 3 comes with macOS. From this folder run:
  - `python3 -m http.server 5173`
- Open `http://127.0.0.1:5173` in your browser.

### Controls
- WASD / Arrow keys: move
- Auto-attacks nearest enemy
- Collect green gems to level up
- R: restart after death
 - 1/2/3: choose upgrade on level-up
 - M: mute/unmute SFX
 - P: pause
 - V/N/K: toggle vignette / day-night / shake
 - Music auto-plays after first key press; use system volume to adjust

### Notes
- Canvas renders at 320x180 and scales up with crisp pixel edges.
- Sprites are procedural to keep it lightweight.
- Visuals: vignette, subtle day/night cycle, screen shake.
- Mechanics: pickups (heart, magnet), garlic aura, upgrades (fire rate, projectiles, damage, speed, magnet, max HP, regen).
- Enemies: bats, ghouls, ghosts, wolves, and occasional boss.
