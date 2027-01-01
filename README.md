# Neon Quarantine 3D

Run a local HTTP server from the repository root, then open [localhost:8000](http://127.0.0.1:8000).

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

The game uses Three.js r160 and bundled fonts. The local game requires no network downloads.

| Action | Control |
|---|---|
| Move | WASD or arrow keys |
| Aim and fire | Mouse and left click |
| Quick slash, deflects acid | Right click or F |
| Adrenaline surge, when the meter is full | E |
| Select a weapon | 1–4, mouse wheel or the weapon bar |
| Dash | Space or Shift |
| Reload and time the active reload | R |
| Pause | Escape or P |
| Mute | M |
| Choose a wave upgrade | 1–3 or the card |
| Performance overlay | F3 |

## Blender assets

[Containment Noir.blend](assets/models/Containment%20Noir.blend) contains all editable meshes, packed PBR textures, rigs, and NLA takes. The Operator collection is visible by default. Enable other collections in Blender’s Outliner to edit or inspect them. Enable one NLA track at a time to preview that clip.

The Blender script generates the editable scene, a mesh budget manifest, and GLBs. Keep the two shared PNG atlases next to the GLBs. Their URLs are relative to each asset. The runtime loads the GLBs with GLTFLoader and instances repeated arena assets.

```sh
blender --factory-startup --background --python-exit-code 1 \
  --python tools/blender/build_assets.py -- --out assets/models
python3 tools/blender/optimize_glb.py assets/models
```

Blender 5.3.1 was used for the packaged build. The material atlas tool runs with Blender’s bundled NumPy. The build fails when an asset exceeds its triangle budget or is missing expected UVs, skin weights, animation tracks, or muzzle markers.

## Verification

```sh
node --test tests/*.test.mjs
```

With Playwright available and the web server running, exercise wave one using real browser input or start the Medium graphics stress fixture. Set `NEON_PLAYWRIGHT` to an existing Playwright installation if needed. `NEON_QA_URL` defaults to `http://127.0.0.1:8000`.

```sh
node tools/browser/encounter.cjs
node tools/browser/stress.cjs 600 performance.json
```

The stress fixture uses 50 simultaneous enemies and keeps at least 1,024 particles alive. It reports frame intervals, simulation CPU time, render submission CPU time, and periodic resource samples. The fixture is only loaded by the browser test.

Font licenses are located in [assets/fonts](assets/fonts). The Three.js license is located in [vendor/three](vendor/three).
