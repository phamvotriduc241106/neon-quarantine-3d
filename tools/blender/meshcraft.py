"""Low-poly hard surface and organic mesh construction in game coordinates."""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Vector

PALETTE = {
    "armor": ("202B35", .48, .35), "plate": ("526475", .44, .53),
    "edge": ("82919C", .39, .60), "fabric": ("29313A", .90, .00),
    "rubber": ("161C23", .90, .00), "strap": ("51534C", .82, .02),
    "steel": ("344B5B", .48, .62), "black": ("171F29", .38, .65),
    "concrete": ("48545B", .89, .03), "amber": ("A46825", .68, .16),
    "white": ("A5B2B8", .68, .16), "red": ("753439", .66, .21),
    "skin": ("85766E", .74, .00), "ashen": ("716F67", .79, .00),
    "disease": ("5F6244", .63, .00), "bruise": ("69483F", .68, .00),
    "hood": ("544566", .82, .01), "scar": ("814C48", .70, .00),
    "bronze": ("69574A", .58, .44), "orange": ("A55228", .55, .28),
    "mutant": ("698044", .58, .00), "pale": ("9C877B", .62, .00),
    "mesh": ("586771", .68, .39), "asphalt": ("202A33", .85, .05),
}

EMISSIVES = {
    "visor": ("00DFFF", 3.2), "sword": ("00DFFF", 4.0),
    "whitecore": ("E8FFFF", 2.6), "rail": ("00DFFF", 3.5),
    "cyan": ("00DFFF", 2.3), "hazard": ("FF3953", 2.6),
    "warning": ("FFB52E", 2.2), "toxin": ("8CFF00", 1.7),
    "unstable": ("FF7200", 2.3), "phantom": ("9966FF", 1.8),
}

def xyz(value):
    x, y, z = value
    return (x, -z, y)

def rgb(code):
    return np.array([int(code[i:i+2], 16) / 255 for i in (0, 2, 4)])

def linear(code):
    c = rgb(code)
    return tuple(np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4))

def image(name, pixels, colorspace):
    dimension = len(pixels)
    tex = bpy.data.images.new(name, dimension, dimension, alpha=False)
    tex.colorspace_settings.name = colorspace
    tex.pixels.foreach_set(pixels.astype(np.float32).ravel())
    tex.pack()
    return tex

def create_materials():
    # Power-of-two atlas with six by six 42-pixel tiles and four-pixel gutters.
    dimension, tile = 256, 42
    base = np.ones((dimension, dimension, 4))
    orm = np.ones_like(base)
    rng = np.random.default_rng(241106)
    yy, xx = np.indices((tile, tile))
    for index, (name, (code, roughness, metalness)) in enumerate(PALETTE.items()):
        row, col = divmod(index, 6)
        slot = (slice(row*tile, (row+1)*tile), slice(col*tile, (col+1)*tile))
        grain = rng.normal(0, .046, (tile, tile))
        grain += .057 * np.sin(xx * .37 + np.cos(yy * .21)) * np.cos(yy * .29)
        chips = rng.random((tile, tile)) < (.075 if name in {"amber", "white", "orange"} else .023)
        grain -= chips * .14
        if name in {"fabric", "strap", "hood"}:
            grain += ((xx + yy) % 3 == 0) * .045
        if name in {"edge", "steel", "plate", "black"}:
            grain += rng.normal(0, .033, (tile, 1))
        base[slot][:, :, :3] = np.clip(rgb(code) * (1 + grain[:, :, None] * 2.1), 0, 1)
        orm[slot][:, :, 1] = np.clip(roughness + grain*.37, 0, 1)
        orm[slot][:, :, 2] = metalness
    shared = bpy.data.materials.new("Noir weathered PBR")
    shared.use_nodes = True
    nodes, links = shared.node_tree.nodes, shared.node_tree.links
    shader = nodes.get("Principled BSDF")
    base_node = nodes.new("ShaderNodeTexImage")
    base_node.image = image("Noir Color Atlas", base, "sRGB")
    links.new(base_node.outputs["Color"], shader.inputs["Base Color"])
    orm_node = nodes.new("ShaderNodeTexImage")
    orm_node.image = image("Noir Surface Atlas", orm, "Non-Color")
    split = nodes.new("ShaderNodeSeparateColor")
    links.new(orm_node.outputs["Color"], split.inputs["Color"])
    links.new(split.outputs["Green"], shader.inputs["Roughness"])
    links.new(split.outputs["Blue"], shader.inputs["Metallic"])
    result = {"atlas": shared}
    for name, (code, intensity) in EMISSIVES.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get("Principled BSDF")
        color = (*linear(code), 1)
        shader.inputs["Base Color"].default_value = color
        shader.inputs["Emission Color"].default_value = color
        shader.inputs["Emission Strength"].default_value = intensity
        shader.inputs["Roughness"].default_value = .27
        mat.diffuse_color = color
        result[name] = mat
    return result

def chamfer(width, height, cut):
    x, y = width / 2, height / 2
    c = min(cut, x*.9, y*.9)
    return [(-x+c,-y),(x-c,-y),(x,-y+c),(x,y-c),(x-c,y),(-x+c,y),(-x,y-c),(-x,-y+c)]

class Build:
    def __init__(self, materials):
        self.materials = materials
        self.vertices = []
        self.faces = []
        self.styles = []
        self.bones = {}
        self.random = random.Random(373)

    def add(self, vertices, faces, style, bone=None, smooth=False):
        start = len(self.vertices)
        self.vertices.extend(vertices)
        self.faces.extend(tuple(i+start for i in face) for face in faces)
        self.styles.extend((style, smooth) for _ in faces)
        if bone:
            self.bones.setdefault(bone, []).extend(range(start, len(self.vertices)))

    def loft(self, start, end, rings, style, bone=None, smooth=False):
        start, direction = Vector(start), Vector(end) - Vector(start)
        axis = direction.normalized()
        guide = Vector((1,0,0)) if abs(axis.x) < .89 else Vector((0,0,1))
        u = (guide - axis * guide.dot(axis)).normalized()
        v = u.cross(axis).normalized()
        vertices = [tuple(start + direction*t + u*a + v*b) for t, profile in rings for a, b in profile]
        sides = len(rings[0][1])
        faces = [tuple(range(sides-1,-1,-1))]
        for row in range(len(rings)-1):
            for i in range(sides):
                a, b = row*sides+i, row*sides+(i+1)%sides
                faces.append((a,b,b+sides,a+sides))
        faces.append(tuple(range(len(vertices)-sides,len(vertices))))
        self.add(vertices, faces, style, bone, smooth)

    def panel(self, pos, size, style, bone=None, bevel=.04):
        x,y,z = pos
        w,h,d = size
        edge = min(bevel,w*.2,h*.2,d*.37)
        inner = chamfer(w-2*edge,h-2*edge,edge*.65)
        outer = chamfer(w,h,edge)
        rings = [(0,outer),(1,outer)] if min(w,h,d) < .20 else [
            (0,inner),(edge/d,outer),(1-edge/d,outer),(1,inner)]
        self.loft((x,y,z-d/2),(x,y,z+d/2),rings,style,bone)

    def plate(self, x, y, z, width, height, depth, style, bone=None):
        self.panel((x,y,z),(width,height,depth),style,bone)

    def prism(self, profile, center, depth, style, bone=None, yz=False):
        x,y,z = center
        if yz:
            vertices = [(x+side*depth/2,y+b,z+a) for side in (-1,1) for a,b in profile]
        else:
            vertices = [(x+a,y+b,z+side*depth/2) for side in (-1,1) for a,b in profile]
        n = len(profile)
        faces = [tuple(range(n-1,-1,-1)), tuple(range(n,n*2))]
        faces.extend((i, (i+1)%n,(i+1)%n+n,i+n) for i in range(n))
        self.add(vertices, faces, style, bone)

    def limb(self, start, end, widths, depths, style, bone, sides=7, smooth=True):
        rings = []
        for factor, w, d in zip((0,.24,.66,1), widths, depths):
            profile = [(w*math.cos(i*math.tau/sides),d*math.sin(i*math.tau/sides)) for i in range(sides)]
            rings.append((factor,profile))
        self.loft(start,end,rings,style,bone,smooth)

    def collar(self, start, end, widths, depths, style, bone=None, sides=8):
        self.limb(start,end,widths,depths,style,bone,sides,False)

    def rod(self, start, end, radius, style, bone=None, sides=8):
        profile = [(radius*math.cos(i*math.tau/sides),radius*math.sin(i*math.tau/sides)) for i in range(sides)]
        self.loft(start,end,[(0,profile),(1,profile)],style,bone,True)

    def stripe(self, x, y, z, width, height, style="amber"):
        points = [(-width/2,-height/2),(width*.15,-height/2),(width/2,height/2),(-width*.15,height/2)]
        self.prism(points,(x,y,z),.006,style)

    def object(self, name, collection, armature=None):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([xyz(v) for v in self.vertices], [], self.faces)
        keys = list(dict.fromkeys("atlas" if style in PALETTE else style for style, _ in self.styles))
        for key in keys:
            mesh.materials.append(self.materials[key])
        uv = mesh.uv_layers.new(name="Noir Atlas")
        pal = list(PALETTE)
        for poly, (style, smooth) in zip(mesh.polygons, self.styles):
            key = "atlas" if style in PALETTE else style
            poly.material_index = keys.index(key)
            poly.use_smooth = smooth
            normal_axis = max(range(3), key=lambda axis: abs(poly.normal[axis]))
            a,b = (axis for axis in range(3) if axis != normal_axis)
            coords = [mesh.vertices[mesh.loops[i].vertex_index].co for i in poly.loop_indices]
            offset_a = min(v[a] for v in coords)
            offset_b = min(v[b] for v in coords)
            size = max(max(v[a] for v in coords)-offset_a,max(v[b] for v in coords)-offset_b,.02)
            row,col = divmod(pal.index(style),6) if key == "atlas" else (0,0)
            radius = min(32, max(12, size*31))
            u0 = col*42 + self.random.uniform(4, 38-radius)
            v0 = row*42 + self.random.uniform(4, 38-radius)
            for i,v in zip(poly.loop_indices,coords):
                uv.data[i].uv = ((u0 + radius*(v[a]-offset_a)/size)/256,(v0 + radius*(v[b]-offset_b)/size)/256)
        obj = bpy.data.objects.new(name,mesh)
        collection.objects.link(obj)
        for bone, vertices in self.bones.items():
            obj.vertex_groups.new(name=bone).add(vertices,1,"REPLACE")
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        if mesh.validate():
            raise ValueError(f"Invalid generated mesh: {name}")
        mesh.update()
        if armature:
            obj.parent = armature
            mod = obj.modifiers.new("Containment articulated deformation", "ARMATURE")
            mod.object = armature
        mesh.calc_loop_triangles()
        return obj, len(mesh.loop_triangles)

def marker(collection, name, position):
    obj = bpy.data.objects.new(name, None)
    collection.objects.link(obj)
    obj.location = xyz(position)
    obj.empty_display_size = .08
    return obj
