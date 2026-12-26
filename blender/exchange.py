# SPDX-License-Identifier: GPL-3.0-or-later - Copyright 2026 Digital Landscapes
"""Turns a scene from DL Sun Analysis into a .blend, or a .blend back into a scene. Run by web/serve.py, in background Blender, only
when a button in the tool is pressed:   ... -P exchange.py -- save in.glb out.blend   |   ... in.blend -P exchange.py -- read out.glb"""
import json, math, sys
import bpy, mathutils

what, *paths = sys.argv[sys.argv.index("--") + 1:]
if what == "save":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name, scene.unit_settings.system = "DL Sun Analysis", "METRIC"
    bpy.ops.import_scene.gltf(filepath=paths[0])
    homes = {}
    for o in [o for o in bpy.data.objects if o.type == "MESH"]:
        first = o.name.split("_")[0].split(" ")[0].lower()
        kind = {"terrain": "Terrain", "house": "Houses", "building": "Houses", "tree": "Trees"}.get(first, "Other things")
        if kind not in homes:
            homes[kind] = bpy.data.collections.new(kind)
            scene.collection.children.link(homes[kind])
        for c in list(o.users_collection):
            c.objects.unlink(o)
        homes[kind].objects.link(o)
    for m in bpy.data.materials:                             # the same colours in the plain view
        if m.node_tree and "Principled BSDF" in m.node_tree.nodes:
            m.diffuse_color = m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.clip_start, space.clip_end, space.shading.color_type = 0.5, 20000, "MATERIAL"
                    r = space.region_3d
                    t = bpy.data.objects.get("terrain")
                    if t:
                        size = max(t.dimensions)
                        r.view_location, r.view_distance = t.matrix_world @ (sum((__import__("mathutils").Vector(c) for c in t.bound_box), __import__("mathutils").Vector()) / 8), size * 1.3
    day = json.loads(bpy.data.objects["terrain"].get("sun", "null")) if "terrain" in bpy.data.objects else None
    if day and day["steps"]:                                 # the chosen day's sun, 4 frames for 10 minutes: an hour a second at 24 frames a second
        lamp = bpy.data.lights.new("Sun", "SUN")
        lamp.energy, lamp.angle = 4.0, math.radians(0.53)
        sun = bpy.data.objects.new("Sun", lamp)
        scene.collection.objects.link(sun)
        sun.rotation_mode = "QUATERNION"
        for k, (minute, el, az) in enumerate(day["steps"]):
            e, a = math.radians(el), math.radians(az)
            sun.rotation_quaternion = mathutils.Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))).to_track_quat("Z", "Y")
            sun.keyframe_insert("rotation_quaternion", frame=1 + 4 * k)
            if minute % 60 == 0:
                scene.timeline_markers.new(f"{minute // 60:02d}:00", frame=1 + 4 * k)
        scene.frame_start, scene.frame_end, scene.frame_current, scene.render.fps = 1, 1 + 4 * (len(day["steps"]) - 1), 1, 24
        scene.world = bpy.data.worlds.new("Sky")
        scene.world.color = (0.55, 0.65, 0.8)
        engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
        scene.render.engine = next(e for e in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES") if e in engines)
        for screen in bpy.data.screens:
            for area in screen.areas:
                for space in area.spaces:
                    if space.type == "VIEW_3D":
                        space.shading.type = "RENDERED"
    when = f"The sun of {day['day']} moves through the timeline (space bar), an hour a second; markers at the full hours (clock {day['clock']:+g} h, without summer time)." if day and day["steps"] else "The chosen day has no sun above the horizon here, so there is no sun to play."
    bpy.data.texts.new("READ ME").write("""From DL Sun Analysis (Digital Landscapes).

Change what you like: move, turn, scale, copy or delete houses and trees, add new things, sculpt the terrain. Then save this file and open it in
the tool with "Open from Blender".

- Metres. x = east, y = north, z = height above sea. The origin is the south-west corner of the terrain; its map coordinates are
  kept as custom properties of the scene and of the terrain. Leave "terrain" its name, its place and its scale.
- What a thing is made of is read from the names: "... crown" and "... trunk" of a tree, "ground grass" for a flat piece of ground.
  A new object counts as solid until you choose something else in the tool.
- What is hidden in Blender is left out. Modifiers are applied on the way. Colours and textures do not matter for the sun.
- """ + when + """
""")
    bpy.ops.wm.save_as_mainfile(filepath=paths[1], compress=True, copy=True)
else:
    bpy.ops.export_scene.gltf(filepath=paths[0], export_format="GLB", use_visible=True, export_apply=True, export_yup=True, export_extras=True, export_texcoords=False,
                              export_normals=False, export_cameras=False, export_lights=False, export_animations=False, export_skins=False, export_morph=False)
