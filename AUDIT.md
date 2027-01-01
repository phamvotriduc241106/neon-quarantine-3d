# Neon Quarantine 3D: audit and v0.5 changes

Audited 31 December 2026 against `feature/containment-noir` (785af07) plus the uncommitted operator and muzzle-flash work.

Findings marked **measured** were reproduced in the running game, then re-tested after the fix. Automated runs used a software renderer, so no frame rate here comes from a real GPU.

Your source files as they were before this change are in `backup-before-v0.5.zip`.

## Bugs fixed

| # | Problem | Evidence before | After |
|---|---|---|---|
| 1 | Pressing Space (dash) as a wave ended picked the first upgrade card, because Space activates the focused button. Keys 1–3, also weapon keys, picked instantly too. | Measured: Space on the upgrade screen started wave 2 | Space is ignored there; cards unlock after 0.45 s |
| 2 | The Warden's 1.5 s death never played when it died last. The upgrade screen froze it on the first frame. | Measured: death timer stuck at 1.5 | Every wave ends with a short slow-motion beat, longer for bosses |
| 3 | Aiming at an enemy's head missed. The aim ray hit the floor behind the target. | Measured: 40% miss at head height | 0% miss from feet to head, all guns |
| 4 | An exploder that blew itself up paid the player a kill, 250 score, combo, healing and 999 "damage dealt". | Measured | No credit |
| 5 | Several enemies could hit on the same tick. | Measured: 8 shamblers took 100 HP in 1/60 s | 0.2 s grace after each hit |
| 6 | The Warden's shockwave was drawn as a stretched ellipse while its damage was circular. | Scale applied to the wrong axis | Drawn at its true radius |
| 7 | Phantoms could stand inside crates, where bullets cannot reach them. | Measured: 16 ticks inside | 0 ticks |
| 8 | Explosions stalled the game. Switching a light on changes the light count, so three.js rebuilt every lit shader. | Measured: 16 shaders rebuilt on the first explosion | 0 |
| 9 | Switching to the sword did the same, because the muzzle light was attached to the hidden gun. | Measured: 14 rebuilt | 2 small ones on first use; the rest compile behind the loading screen |
| 10 | Medium and High had no antialiasing. Post-processing bypasses the canvas's own. | Measured: 0 samples | 4x MSAA |
| 11 | Dragging a volume slider rebuilt all render targets on every step. | Measured: 20 rebuilds for 20 steps | 0 |
| 12 | Movement stuck after using Cmd while holding a key. macOS sends no key-up in that case. | Measured with the same event order | Keys released with Cmd |
| 13 | Controls depended on keyboard layout and input method (AZERTY, Telex). | Code review | Bound to physical keys |
| 14 | Right-click opened the browser menu mid-fight. | Measured | Blocked, and now used for quick slash |
| 15 | Runners outran the player from about wave 8 in Overdrive Swarm, with no upper limit. | Speed formula | Growth flattens and is capped |
| 16 | "Epic" and "common" upgrades were equally likely. | Code review | Weighted 10 : 6 : 3 |
| 17 | Overkill counted as damage dealt. Health pickups were wasted at full health. | Code review | Fixed |
| 18 | The generated puddle map was never used, so puddles were flat dark blobs. | Code review | Drives real reflections |

The operator model cost 99 draw calls per copy, and each dash showed up to five copies. Pieces that share a material are now merged: 37 meshes including all weapons. In the same 30-enemy scene, Medium went from 316 to 243 draw calls and Low from 168 to 119.

## Graphics

- Wet floor with live reflections, sharp in puddles and smeared across asphalt, plus rain ripples
- Rain, distant lightning, neon tubes, lamp shafts and faulty flickering lights
- Weapon torch that throws the horde's shadows
- Rim light and glowing infection veins, so enemies read at a glance
- GPU-simulated sparks, droplets, smoke and embers; brass and debris that bounce and settle
- Glowing splats and scorch marks; bodies fall with the shot, then burn away
- New danger zones, breach portals and charge lanes
- Blast waves that bend the picture, colour grading, film grain, and distinct low-health and adrenaline looks
- Camera sits closer and leans towards your aim

## Gameplay

- **Adrenaline (E):** kills release motes that fill a meter. Spend it for 6 s of infinite ammo, faster fire, slowed enemies and double score. Each use costs more.
- **Quick slash (right-click or F):** works with any gun, even while reloading, and deflects acid back at spitters.
- **Sword chain:** two cuts, then a wide finisher.
- **Phase dodge:** dash through an attack for slow motion and adrenaline.
- **Explosive barrels** that chain, and exploders with a visible fuse.
- **Warden:** a telegraphed charge that you can bait into a crate to stun it, plus reinforcements at each phase.
- **Packs** instead of a trickle of single enemies.
- **Four new upgrades:** Arc Rounds, Split Chamber, Sentry Drone, Adrenal Pump.
- Multi-kill callouts, rising kill notes, running damage totals, a reload ring around the cursor, and hit direction markers.
- Louder, deeper guns with reverb, a rain bed, a heartbeat at low health, and music that muffles on the upgrade screen.

## Balance

The same bot played both versions at the same skill.

| | Original, average wave | v0.5, average wave |
|---|---|---|
| Normal | 9.7 (6 runs) | 11.0 (4 runs) |

The first version of these changes was far too easy: the bot survived all six 14-minute runs. Enemy health and damage now climb faster in late waves. Earlier tuning runs on Hardcore averaged wave 13.8 against 5.5 originally, before upgrade rarity was weighted. Hardcore may still be easier than it was and is worth a playtest.

## Still open

1. **Frame rate on your Mac is unmeasured.** Medium does noticeably more GPU work than before. The game lowers its own resolution if frames run slow; F3 shows the current scale. Low keeps the lightweight path.
2. The operator GLB is 9.4 MB and dominates load time. 1K textures would cut most of it.
3. Personal best is shared between Normal and Hardcore, although Hardcore pays 1.5x.
4. `.git` is 100 MB, and `assets/characters` holds eight Blender versions (about 48 MB). Move old versions out before committing that folder.
5. `assets/models/operator.glb` is no longer loaded.
6. `game.js` is about 3,000 lines. The new systems are separate modules, but combat and enemy AI would be easier to maintain split out.
7. No gamepad or touch support.

## Checks run

- 41 unit tests pass, 13 of them new
- `tools/browser/encounter.cjs` passes with real mouse and keyboard input, on Low at a small window size
- Over 3 hours of simulated play across the tuning versions, about 17 minutes of it on the final one, with no errors or invalid values
