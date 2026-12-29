"""Character silhouettes, wearable plates, bone weights and authored takes."""
import math

import bpy

from meshcraft import Build, chamfer, xyz

# Each type keeps the collision scale already used by game.js.
TYPES = {
    "operator": (1, 1, 1, 0, "armor", "fabric", "visor"),
    "shambler": (1, .91, 1.03, .15, "ashen", "strap", "scar"),
    "runner": (.86, .79, 1.04, .24, "bruise", "black", "hazard"),
    "brute": (1.35, 1.31, 1, .13, "pale", "fabric", "warning"),
    "spitter": (.93, .93, .84, .30, "disease", "strap", "toxin"),
    "exploder": (.92, 1.12, .96, .14, "bruise", "fabric", "unstable"),
    "phantom": (.95, .80, 1.11, .09, "hood", "hood", "phantom"),
    "boss": (2.15, 1.18, 1.05, .08, "armor", "black", "hazard"),
}

def armature(collection, name, joints):
    data = bpy.data.armatures.new(name + " skeleton")
    rig = bpy.data.objects.new(name + "_Rig", data)
    collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for joint, (parent, head, tail) in joints.items():
        bone = data.edit_bones.new(joint)
        bone.head, bone.tail = xyz(head), xyz(tail)
        if parent:
            bone.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.select_set(False)
    rig.show_in_front = True
    return rig

def animate(rig, name):
    character = name == "operator"
    stride = {"runner": .86, "brute": .50, "spitter": .48, "boss": .45}.get(name,.67)
    attack = 1.15 if name not in ("spitter","brute","boss") else .72
    clips = [
        ("Idle", 60, [(1,0,0),(31,.5,0),(61,1,0)]),
        ("Walk", 25, [(1,0,0),(7,.25,1),(13,.5,0),(19,.75,-1),(26,1,0)]),
        ("Run", 17, [(1,0,0),(5,.25,1),(9,.5,0),(13,.75,-1),(18,1,0)]),
        ("Attack", 12, [(1,0,0),(3,.16,-.42),(6,.42,1),(13,1,0)]),
        ("Anticipate", 10, [(1,0,0),(11,1,-.68)]),
        ("Hit", 6, [(1,0,0),(3,.3,.70),(7,1,0)]),
        ("Stagger", 12, [(1,0,0),(5,.33,-.62),(9,.66,.15),(13,1,0)]),
        ("Death", 20, [(1,0,0),(7,.3,.70),(15,.7,1.0),(21,1,1.15)])
    ]
    if character:
        clips.extend([
            ("Aim",12,[(1,0,0),(13,1,0)]),
            ("Recoil",6,[(1,0,0),(2,.17,1),(7,1,0)]),
            ("Slash",8,[(1,0,0),(3,.25,-.88),(5,.5,1.0),(9,1,0)]),
        ])
    bpy.context.scene.render.fps = 30
    rig.animation_data_create()
    for label, length, frames in clips:
        action = bpy.data.actions.new(label)
        rig.animation_data.action = action
        for frame, phase, swing in frames:
            pose = rig.pose.bones
            for bone in pose:
                bone.rotation_mode = "XYZ"
                bone.rotation_euler = (0,0,0)
            if label == "Idle":
                pose["Chest"].rotation_euler.x = .026 * math.sin(math.tau * phase + math.pi/2) - .026
                pose["Head"].rotation_euler.z = .025 * math.sin(math.tau * phase)
            elif label in ("Walk","Run"):
                run = 1.19 if label == "Run" else .84
                for ind, side in enumerate(("L","R")):
                    sign = 1 if ind == 0 else -1
                    pose["Thigh_"+side].rotation_euler.x = sign * swing * stride * run
                    pose["Shin_"+side].rotation_euler.x = max(0, sign*swing) * stride * .78 * run
                    pose["Foot_"+side].rotation_euler.x = -.22 * sign*swing
                    if not character:
                        pose["Arm_"+side].rotation_euler.x = -swing * sign * .32
                pose["Chest"].rotation_euler.y = swing * (.025 if character else .09)
            elif label in ("Attack", "Anticipate","Slash"):
                pose["Arm_R"].rotation_euler.x = -attack * swing
                pose["Arm_R"].rotation_euler.y = -.57*swing
                pose["Forearm_R"].rotation_euler.x = -.23*swing
                pose["Chest"].rotation_euler.y = .24*swing
                if label == "Attack" and name in {"boss","brute","spitter"}:
                    pose["Arm_L"].rotation_euler.x = -attack * swing
            elif label in ("Hit","Stagger","Death"):
                pose["Chest"].rotation_euler.x = .28*swing
                pose["Chest"].rotation_euler.z = (.29 if name == "runner" else -.21) * swing
                pose["Head"].rotation_euler.x = -.30*swing
                pose["Shin_R"].rotation_euler.x = .47*swing
                if label == "Death":
                    pose["Arm_R"].rotation_euler.z = .48*swing
                    pose["Arm_L"].rotation_euler.z = -.39*swing
            elif label == "Aim":
                pose["Chest"].rotation_euler.x = -.035 * phase
            elif label == "Recoil":
                pose["Chest"].rotation_euler.x = .075*swing
                pose["Arm_R"].rotation_euler.x = .11*swing
                pose["Arm_L"].rotation_euler.x = .09*swing
            keyed = {
                "Idle": ("Chest","Head"), "Aim": ("Chest",),
                "Walk": ("Thigh_L","Thigh_R","Shin_L","Shin_R","Foot_L","Foot_R","Chest","Arm_L","Arm_R"),
                "Run": ("Thigh_L","Thigh_R","Shin_L","Shin_R","Foot_L","Foot_R","Chest","Arm_L","Arm_R"),
                "Attack": ("Arm_R","Forearm_R","Chest","Arm_L"), "Anticipate": ("Arm_R","Forearm_R","Chest"),
                "Slash": ("Arm_R","Forearm_R","Chest"), "Recoil": ("Arm_R","Arm_L","Chest"),
                "Hit": ("Chest","Head","Shin_R"), "Stagger": ("Chest","Head","Shin_R"),
                "Death": ("Chest","Head","Shin_R","Arm_R","Arm_L"),
            }[label]
            for bone in keyed:
                pose[bone].keyframe_insert("rotation_euler",frame=frame,group=bone)
        # NLA tracks give every authored take an independent glTF animation.
        rig.animation_data.action = None
        track = rig.animation_data.nla_tracks.new()
        track.name = label
        track.strips.new(label, 1, action)
        track.mute = True
    for bone in rig.pose.bones:
        bone.rotation_euler = (0,0,0)

def character(name, collection, mats):
    scale, wide, tall, hunch, skin, fabric, glow = TYPES[name]
    player = name == "operator"
    armor = player or name in {"brute","boss"}
    helmet = player or name == "boss"
    xmul, ymul = scale*wide, scale*tall
    def p(x,y,z=0):
        return (x*xmul,y*ymul,z*scale)
    joints = {
        "Root": (None,p(0,0),p(0,.16)),
        "Pelvis": ("Root",p(0,.77),p(0,.96)),
        "Chest": ("Pelvis",p(0,.97),p(0,1.44,hunch*.75)),
        "Head": ("Chest",p(0,1.46,hunch),p(0,1.72,hunch+.03)),
    }
    for sign, side in ((-1,"L"),(1,"R")):
        joints["Thigh_"+side] = ("Pelvis",p(sign*.16,.78),p(sign*.19,.44,.035))
        joints["Shin_"+side] = ("Thigh_"+side,p(sign*.19,.44,.035),p(sign*.20,.115,-.03))
        joints["Foot_"+side] = ("Shin_"+side,p(sign*.20,.115,-.03),p(sign*.20,.06,.16))
        shoulder = p(sign*.31,1.36+(sign*.035 if name=="shambler" else 0),hunch*.78)
        elbow_height = 1.08 + (sign*.10 if name == "shambler" else 0)
        elbow = p(sign*.38,elbow_height,hunch+.13 if not player else .22)
        hand = p(sign*(.36 if not player else .27),.93+hunch*.12 if not player else 1.12,hunch+.30 if not player else .48)
        if player and side == "L":
            elbow = p(-.27,1.07,.35)
            hand = p(.14,1.10,.73)
        joints["Arm_"+side] = ("Chest",shoulder,elbow)
        joints["Forearm_"+side] = ("Arm_"+side,elbow,hand)
        joints["Hand_"+side] = ("Forearm_"+side,hand,(hand[0],hand[1],hand[2]+.10*scale))
    rig = armature(collection, name, joints)
    g = Build(mats)
    def limb(start,end,widths,depths,material,bone,sides=7):
        g.limb(start,end,[w*xmul for w in widths],[w*scale for w in depths],material,bone,sides)
    def panel(x,y,z,w,h,d,mat,bone):
        g.panel(p(x,y,z),(w*xmul,h*ymul,d*scale),mat,bone,bevel=.026*scale)
    for sign, side in ((-1,"L"),(1,"R")):
        thigh, shin, foot = "Thigh_"+side, "Shin_"+side, "Foot_"+side
        limb(joints[thigh][1],joints[thigh][2],(.10,.145,.117,.082),(.093,.135,.105,.078),fabric,thigh)
        limb(joints[shin][1],joints[shin][2],(.081,.11,.091,.062),(.081,.108,.082,.064),fabric,shin)
        panel(sign*.20,.080,.048,.174,.15,.31,"rubber" if armor else "bronze",foot)
        if armor:
            g.prism([(x*xmul,y*ymul) for x,y in [(-.084,.039),(-.053,.089),(.051,.089),(.083,.038),(.062,-.062),(-.055,-.079)]],
                    p(sign*.20,.436,.144),.071*scale,"plate",shin)
            panel(sign*.20,.245,.072,.132,.21,.095,"armor",shin)
            panel(sign*.21,.085,.141,.15,.1,.13,"plate",foot)
            for y in (.272,.354):
                panel(sign*.20,y,.122,.115,.031,.029,"edge",shin)
            for y in (.56,.64):
                panel(sign*.175,y,.105,.184,.053,.031,"strap",thigh)
            panel(sign*.224,.65,.154,.11,.113,.073,"black",thigh)
        elif name != "phantom":
            panel(sign*.19,.415,.108,.12,.045,.031,"scar",shin)
        arm, forearm, hand = "Arm_"+side,"Forearm_"+side,"Hand_"+side
        limb(joints[arm][1],joints[arm][2],(.073,.12,.098,.064),(.08,.109,.095,.064),fabric if player else skin,arm)
        limb(joints[forearm][1],joints[forearm][2],(.066,.090,.077,.042),(.068,.086,.073,.041),fabric if player else skin,forearm)
        limb(joints[hand][1],joints[hand][2],(.047,.060,.061,.037),(.043,.045,.046,.032),"rubber" if armor else skin,hand,6)
        if armor:
            shoulder_profile = [(-.12,-.061),(-.093,.089),(-.053,.129),(.064,.103),(.134,.03),(.124,-.067),(.025,-.088)]
            g.prism([(x*xmul*sign,y*ymul) for x,y in shoulder_profile],
                    p(sign*.353,1.367,hunch*.8+.038),.241*scale,"plate",arm)
            panel(sign*.358,1.352,hunch*.8+.168,.095,.054,.025,"orange" if player else glow,arm)
            panel(sign*.361,1.108,hunch*.6+.237,.146,.115,.23,"armor",forearm)
            panel(sign*.361,1.118,hunch*.6+.358,.074,.064,.026,"edge",forearm)
        else:
            for i in range(3):
                x = joints[hand][1][0] + (i-1)*.032*xmul
                y = joints[hand][1][1]
                z = joints[hand][1][2]
                g.rod((x,y-.012,z+.053*scale),(x,y-.088*scale,z+.115*scale),.019*scale,skin,hand,sides=5)
    torso_width = 1.15 if name == "exploder" else 1
    start,end = p(0,.79,0),p(0,1.46,hunch)
    g.loft(start,end,[(t,chamfer(w*xmul*torso_width,d*scale,.07*scale))
                      for t,w,d in [(0,.36,.27),(.18,.43,.30),(.53,.55,.36),(.82,.62,.32),(1,.30,.23)]],
           skin if not armor else fabric,"Chest",True)
    panel(0,.775,0,.40,.125,.29,"strap","Pelvis")
    if armor:
        chest_profile = [(-.226,-.117),(-.282,.074),(-.215,.172),(-.132,.181),(-.091,.143),
                         (.091,.143),(.132,.181),(.215,.172),(.282,.074),(.226,-.117),
                         (.13,-.184),(-.13,-.184)]
        g.prism([(x*xmul,y*ymul) for x,y in chest_profile],p(0,1.229,.195+hunch*.75),.15*scale,"armor","Chest")
        for sign in (-1,1):
            g.prism([(x*sign*xmul,y*ymul) for x,y in [(.018,-.034),(.217,-.018),(.239,.038),(.185,.075),(.08,.075),(.044,.039)]],
                    p(0,1.296,.281+hunch*.75),.041*scale,"plate","Chest")
            for i in range(3):
                panel(sign*.12,1.139-i*.053,.248+hunch*.65,.199,.029,.035,"black","Chest")
        for sign in (-1,1):
            panel(sign*.15,1.07,.174+hunch*.55,.14,.19,.065,"plate","Chest")
            panel(sign*.16,.82,.149,.116,.131,.086,"strap","Pelvis")
        panel(0,1.23,-.189+hunch*.30,.37,.395,.202,"armor","Chest")
        for sign in (-1,1):
            panel(sign*.115,1.27,-.295+hunch*.3,.054,.212,.023,"edge","Chest")
    head = (p(0,1.45,hunch+.03),p(0,1.90,hunch+.035))
    g.loft(*head,[(t,chamfer(w*xmul,d*scale,.07*scale)) for t,w,d in [(0,.18,.15),(.25,.32,.29),(.65,.397,.37),(1,.212,.232)]],
           "armor" if helmet else skin,"Head",True)
    if helmet:
        g.prism([(x*xmul,y*ymul) for x,y in [(-.18,.052),(-.138,.084),(.139,.084),(.178,.047),(.155,-.043),(.052,-.066),(-.061,-.066),(-.16,-.044)]],
                p(0,1.665,hunch+.21),.072*scale,"black","Head")
        g.prism([(x*xmul,y*ymul) for x,y in [(-.15,.025),(.15,.025),(.125,-.022),(.032,-.039),(-.075,-.038),(-.128,-.02)]],
                p(0,1.674,hunch+.251),.020*scale,glow,"Head")
        panel(0,1.526,hunch+.174,.209,.085,.118,"plate","Head")
        for sign in (-1,1):
            panel(sign*.181,1.698,hunch+.055,.044,.137,.179,"plate","Head")
            panel(sign*.178,1.767,hunch+.164,.049,.035,.058,"edge","Head")
            panel(sign*.082,1.54,hunch+.243,.034,.033,.009,"black","Head")
        if player:
            panel(0,1.24,-.304,.060,.157,.022,"visor","Chest")
            panel(.012,.799,.182,.10,.054,.031,"edge","Pelvis")
        else:
            panel(0,1.23,.295,.218,.213,.068,"hazard","Chest")
            panel(0,1.24,.337,.090,.111,.035,"whitecore","Chest")
    else:
        if name == "phantom":
            g.loft(p(0,1.45,hunch),p(0,2.0,hunch-.075),
                   [(0,chamfer(.38*xmul,.39*scale,.07)),(.56,chamfer(.49*xmul,.46*scale,.08)),(1,chamfer(.13*xmul,.12*scale,.04))],"hood","Head")
            panel(0,1.655,hunch+.233,.214,.115,.027,"rubber","Head")
        else:
            g.prism([(x*xmul,y*ymul) for x,y in [(-.112,.044),(.112,.044),(.085,-.035),(.034,-.068),(-.046,-.065),(-.083,-.023)]],
                    p(0,1.532,hunch+.158),.11*scale,skin,"Head")
            panel(0,1.537,hunch+.217,.114,.028,.025,"bruise","Head")
            panel(0,1.602,hunch+.212,.043,.072,.052,skin,"Head")
            for sign in (-1,1):
                panel(sign*.084,1.642,hunch+.20,.086,.05,.036,"bruise","Head")
                panel(sign*.103,1.59,hunch+.187,.061,.049,.071,skin,"Head")
                panel(sign*.049,1.542,hunch+.232,.029,.011,.012,"pale","Head")
        for sign in (-1,1):
            panel(sign*.071,1.64,hunch+(.251 if name=="phantom" else .221),.039,.026,.017,glow,"Head")
        if name == "runner":
            for sign in (-1,1):
                g.prism([(-.011,-.14),(.016,-.14),(.039,.125),(.014,.13)],p(sign*.154,1.22,.18+hunch*.5),.018,"hazard","Chest")
    if name == "brute":
        panel(0,1.21,hunch+.27,.168,.115,.028,"warning","Chest")
    if name in {"spitter","exploder"}:
        nodules = [(-.19,1.40,-.14,.18),(.17,1.37,-.14,.22),(.01,1.28,-.27,.18),(-.28,1.22,-.13,.12),(.25,1.23,-.06,.12)] if name=="spitter" else [(0,1.02,.27,.23),(-.18,1.21,.24,.12),(.17,1.19,.24,.14)]
        for x,y,z,r in nodules:
            shell = "mutant" if name=="spitter" else "orange"
            g.limb(p(x,y-r*.75,z),p(x,y+r*.75,z),[r*xmul*k for k in (.42,1,.94,.46)],
                   [r*scale*k for k in (.38,.86,.90,.35)],shell,"Chest",8)
            offset = -.52*r if name=="spitter" else .52*r
            g.limb(p(x,y-r*.48,z+offset),p(x,y+r*.55,z+offset),
                   [r*xmul*k for k in (.27,.69,.64,.32)],[r*scale*k for k in (.28,.44,.51,.29)],
                   glow,"Chest",8)
    if name == "phantom":
        g.prism([(x*xmul,y*ymul) for x,y in [(-.21,.37),(.21,.37),(.34,-.09),(.23,-.46),
                (.11,-.30),(-.05,-.41),(-.16,-.30),(-.27,-.44),(-.30,-.06)]],
                p(0,1.06,hunch-.156),.053*scale,"hood","Chest")
    if name in {"shambler","runner","spitter","exploder"}:
        for i,x in enumerate((-.15,.146,-.112,.08)):
            panel(x,1.295-i*.066,.182+hunch*.54,.091,.033,.016,"scar","Chest")
    mesh, triangles = g.object(name + "_Skin",collection,rig)
    animate(rig,name)
    return triangles
