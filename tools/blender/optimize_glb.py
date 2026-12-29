"""Deduplicate PBR textures and strip tracks that only repeat the bind pose."""
import json
import struct
from pathlib import Path

JSON, BIN = 0x4E4F534A, 0x004E4942
WIDTH = {"SCALAR":1,"VEC2":2,"VEC3":3,"VEC4":4}
ATLAS_NAMES = {"Noir Color Atlas":"noir-color.png", "Noir Surface Atlas":"noir-surface.png"}
REST = {"rotation":[0,0,0,1],"translation":[0,0,0],"scale":[1,1,1]}

def read(path):
    payload = path.read_bytes()
    magic,version,length,jlen,jtype = struct.unpack_from("<4sIIII",payload)
    assert magic==b"glTF" and version==2 and length==len(payload) and jtype==JSON
    return json.loads(payload[20:20+jlen]),payload[28+jlen:]

def optimize(path):
    doc, data = read(path)
    views, accessors = doc["bufferViews"], doc["accessors"]
    def rest_track(channel, sampler):
        target = channel["target"]
        prop = target["path"]
        acc = accessors[sampler["output"]]
        if prop not in REST or acc["componentType"] != 5126:
            return False
        rest = doc["nodes"][target["node"]].get(prop, REST[prop])
        view = views[acc["bufferView"]]
        offset = view.get("byteOffset",0) + acc.get("byteOffset",0)
        length = WIDTH[acc["type"]]
        stride = view.get("byteStride",length*4)
        for index in range(acc["count"]):
            sample = struct.unpack_from("<" + "f"*length,data,offset+index*stride)
            sign = -1 if prop=="rotation" and sum(a*b for a,b in zip(sample,rest))<0 else 1
            if any(abs(a*sign-b)>0.00005 for a,b in zip(sample,rest)):
                return False
        return True
    for scene in doc["scenes"]:
        for root in list(scene["nodes"]):
            node = doc["nodes"][root]
            for child in list(node.get("children", [])):
                skinned = doc["nodes"][child]
                if "skin" in skinned:
                    assert not any(prop in node for prop in (*REST,"matrix"))
                    node["children"].remove(child)
                    scene["nodes"].append(child)
    access_links = []
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            access_links.append((primitive,"indices"))
            material = doc["materials"][primitive["material"]]
            if "baseColorTexture" not in material.get("pbrMetallicRoughness", {}):
                primitive["attributes"].pop("TEXCOORD_0", None)
            access_links.extend((primitive["attributes"], key) for key in primitive["attributes"])
    for skin in doc.get("skins",[]):
        access_links.append((skin,"inverseBindMatrices"))
    for animation in doc.get("animations",[]):
        samplers, channels = [], []
        for channel in animation["channels"]:
            sampler = animation["samplers"][channel["sampler"]]
            if not rest_track(channel,sampler):
                channel["sampler"] = len(samplers)
                channels.append(channel)
                samplers.append(sampler)
                access_links.extend([(sampler,"input"),(sampler,"output")])
        if not channels:
            raise RuntimeError(f"{path.name} has an empty animation: {animation['name']}")
        animation["samplers"], animation["channels"] = samplers, channels
    indices = sorted({owner[key] for owner,key in access_links})
    index_map = {old:new for new,old in enumerate(indices)}
    for owner,key in access_links:
        owner[key] = index_map[owner[key]]
    doc["accessors"] = [accessors[i] for i in indices]
    for tex in doc["images"]:
        uri = ATLAS_NAMES[tex["name"]]
        output = path.with_name(uri)
        view = views[tex.pop("bufferView")]
        start = view.get("byteOffset",0)
        png = data[start:start+view["byteLength"]]
        if output.exists():
            if output.read_bytes() != png:
                raise ValueError(f"Atlas differs across exports: {uri}")
        else:
            output.write_bytes(png)
        tex["uri"] = uri
    view_indices = sorted({a["bufferView"] for a in doc["accessors"]})
    view_map = {old:new for new,old in enumerate(view_indices)}
    for acc in doc["accessors"]:
        acc["bufferView"] = view_map[acc["bufferView"]]
    compact = bytearray()
    new_views = []
    for index in view_indices:
        view = views[index]
        compact.extend(b"\0" * (-len(compact)%4))
        start = view.get("byteOffset",0)
        view["byteOffset"] = len(compact)
        compact.extend(data[start:start+view["byteLength"]])
        new_views.append(view)
    compact.extend(b"\0" * (-len(compact)%4))
    doc["bufferViews"] = new_views
    doc["buffers"][0]["byteLength"] = len(compact)
    meta = json.dumps(doc, separators=(",",":")).encode()
    meta += b" " * (-len(meta)%4)
    output = struct.pack("<4sIIII",b"glTF",2,28+len(meta)+len(compact),len(meta),JSON)
    output += meta + struct.pack("<II", len(compact), BIN) + compact
    path.write_bytes(output)

def validate(directory):
    stats = json.loads((directory/"manifest.json").read_text())
    for name, expected in stats.items():
        path = directory/f"{name}.glb"
        doc,data = read(path)
        count = 0
        for mesh in doc["meshes"]:
            for primitive in mesh["primitives"]:
                count += doc["accessors"][primitive["indices"]]["count"] // 3
                attrs = primitive["attributes"]
                assert {"POSITION","NORMAL"} <= attrs.keys(), name
                material = doc["materials"][primitive["material"]]
                if "baseColorTexture" in material.get("pbrMetallicRoughness", {}):
                    assert "TEXCOORD_0" in attrs, name
                if expected["category"]=="character":
                    assert {"JOINTS_0","WEIGHTS_0"} <= primitive["attributes"].keys(),name
        assert count==expected["triangles"] and path.stat().st_size==expected["bytes"],name
        for animation in doc.get("animations",[]):
            assert animation["channels"],(name,animation["name"])
            for sampler in animation["samplers"]:
                timeline = doc["accessors"][sampler["input"]]
                assert timeline["max"][0]>timeline["min"][0],(name,animation["name"])
        for img in doc["images"]:
            assert (directory/img["uri"]).read_bytes().startswith(b"\x89PNG"),name
        if expected["category"]=="character":
            assert len(doc["skins"][0]["joints"])==16,name
            required={"Idle","Walk","Run","Attack","Anticipate","Hit","Stagger","Death"}
            if name=="operator":
                required.update(("Aim","Recoil","Slash"))
            assert {a["name"] for a in doc["animations"]}==required,name
        if expected["category"]=="weapon" and name!="sword":
            assert any(n["name"].startswith("Muzzle") for n in doc["nodes"]),name
    print(f"Validated {len(stats)} GLBs, {sum(s['triangles'] for s in stats.values()):,} triangles and {sum(s['bytes'] for s in stats.values()):,} model bytes")

if __name__=="__main__":
    import sys
    validate(Path(sys.argv[1]))
