"""Run via Blender in background. Authoring scene and optimized GLBs share this source."""
import argparse
import json
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from characters import TYPES, character
from meshcraft import create_materials
from props import PROPS, gun, prop
from optimize_glb import optimize, validate

def build(destination):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    destination.mkdir(parents=True,exist_ok=True)
    for atlas in destination.glob("noir-*.png"):
        atlas.unlink()
    bpy.context.preferences.filepaths.save_version = 0
    mats = create_materials()
    stats = {}
    all_collections = []
    for kind, function, names in (
        ("character", character, TYPES),
        ("weapon", gun, ("sword","smg","sniper","shotgun")),
        ("environment", prop, PROPS),
    ):
        for name in names:
            print(f"Building {kind}/{name}", flush=True)
            collection = bpy.data.collections.new(name)
            bpy.context.scene.collection.children.link(collection)
            all_collections.append(collection)
            count = function(name, collection, mats)
            cap = {"operator":6000,"brute":3500,"boss":7500,
                   "sword":600,"smg":1200,"sniper":1600,"shotgun":1400,"crate":1200}.get(
                       name,2500 if kind=="character" else None)
            if cap and count > cap:
                raise RuntimeError(f"{name}: {count} triangles exceeds budget {cap}")
            target = destination / f"{name}.glb"
            bpy.ops.object.select_all(action="DESELECT")
            rigs = [obj for obj in collection.objects if obj.type=="ARMATURE"]
            for obj in collection.objects:
                obj.select_set(True)
            for rig in rigs:
                for track in rig.animation_data.nla_tracks:
                    track.mute = False
            bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", use_selection=True,
                                     export_animation_mode="NLA_TRACKS", export_animations=bool(rigs),
                                     export_force_sampling=True, export_skins=True,
                                     export_optimize_animation_size=True, export_negative_frame="CROP")
            for rig in rigs:
                for track in rig.animation_data.nla_tracks:
                    track.mute = True
            optimize(target)
            stats[name] = {"category":kind, "triangles":count, "bytes":target.stat().st_size}
    for col in all_collections:
        col.hide_viewport = col.name != "operator"
        col.hide_render = col.name != "operator"
    bpy.ops.wm.save_as_mainfile(filepath=str(destination / "Containment Noir.blend"), compress=True)
    (destination / "manifest.json").write_text(json.dumps(stats,indent=2) + "\n")
    validate(destination)

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    build(args.out.resolve())
