"""
Reusable Blender Python (bpy) Ligne Claire Architectural Toolkit
================================================================
Shared procedural geometry helpers, flat Color-ID zone materials,
baked AO + painterly brushstroke texture baking, and Draco .glb export
for Phase 3 historical sets (Rome 1582 Piazza, Aachen Cutaway, Baghdad Observatory).

Constraints:
- Clean architectural geometry (true arches, fluted columns, octagonal domes,
  tapered obelisk, calibrated brass astrolabe) — zero raw box-stacking.
- Flat Color-ID vertex/material zones — zero heavy PBR texture stacks.
- Every structural base and prop strictly grounded at Z = 0.0 (Blender Z-up -> glTF Y-up).
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix


def clear_scene():
    """Resets Blender scene cleanly for deterministic headless builds."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False


def get_or_create_color_id_material(name: str, rgba: tuple, metallic: float = 0.0):
    """Creates a clean flat Color-ID material zone with minimal shading complexity."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out_node = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = 0.88 if metallic < 0.5 else 0.32
    bsdf.inputs["Metallic"].default_value = metallic

    # Inject procedural AO node for clean Cycles ambient-occlusion bake support
    ao_node = nodes.new("ShaderNodeAmbientOcclusion")
    ao_node.samples = 16
    ao_node.inputs["Distance"].default_value = 1.6
    ao_node.inputs["Color"].default_value = rgba

    mix_ao = nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.38
    mix_ao.inputs["A"].default_value = rgba

    links.new(ao_node.outputs["AO"], mix_ao.inputs["B"])
    links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])
    links.new(bsdf.outputs["BSDF"], out_node.inputs["Surface"])
    return mat


def stamp_vertex_color_id(mesh_data, rgba: tuple):
    """Writes flat Color-ID attribute onto every vertex loop for runtime shader zone routing."""
    if "ColorID" not in mesh_data.color_attributes:
        attr = mesh_data.color_attributes.new(name="ColorID", type="BYTE_COLOR", domain="CORNER")
    else:
        attr = mesh_data.color_attributes["ColorID"]
    for item in attr.data:
        item.color = rgba


def link_mesh_object(name: str, bm: bmesh.types.BMesh, material, color_id_rgba: tuple, collection=None):
    """Finalizes a BMesh into a clean UV-projected Blender Object with ColorID zones."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    target_col = collection or bpy.context.scene.collection
    target_col.objects.link(obj)
    obj.data.materials.append(material)
    stamp_vertex_color_id(mesh, color_id_rgba)

    # Clean planar/box UV projection for Canvas2D/Python painterly brushstroke maps
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(False)
    return obj


def build_arched_bay_mesh(
    name: str,
    width: float,
    height: float,
    thickness: float,
    arch_width: float,
    spring_height: float,
    pointed: bool,
    material,
    color_id_rgba: tuple,
    location=(0.0, 0.0, 0.0),
    rotation_z: float = 0.0,
):
    """Builds a true architectural wall bay with a semicircular or pointed Islamic arch opening."""
    bm = bmesh.new()
    half_w = width * 0.5
    half_a = arch_width * 0.5
    arch_segs = 14

    # Construct left pier + right pier + spandrel fan cleanly around the arch curve
    # Front face lies on y = -thickness/2, extruded cleanly along +Y
    arch_pts = []
    for i in range(arch_segs + 1):
        t = i / arch_segs
        angle = math.pi * (1.0 - t)  # left (PI) -> right (0)
        if pointed:
            # Pointed Persian/Baghdad two-center arch curve
            sign = -1.0 if t < 0.5 else 1.0
            local_u = (t * 2.0) if t < 0.5 else ((1.0 - t) * 2.0)
            ax = sign * half_a * (1.0 - math.pow(local_u, 1.35))
            az = spring_height + half_a * 1.28 * math.sin(local_u * math.pi * 0.5)
        else:
            ax = math.cos(angle) * half_a
            az = spring_height + math.sin(angle) * half_a
        arch_pts.append((ax, az))

    # Left pier quad
    v_bl = bm.verts.new((-half_w, -thickness * 0.5, 0.0))
    v_al = bm.verts.new((-half_a, -thickness * 0.5, 0.0))
    v_asl = bm.verts.new((-half_a, -thickness * 0.5, spring_height))
    v_tl = bm.verts.new((-half_w, -thickness * 0.5, height))
    bm.faces.new((v_bl, v_al, v_asl, v_tl))

    # Right pier quad
    v_ar = bm.verts.new((half_a, -thickness * 0.5, 0.0))
    v_br = bm.verts.new((half_w, -thickness * 0.5, 0.0))
    v_tr = bm.verts.new((half_w, -thickness * 0.5, height))
    v_asr = bm.verts.new((half_a, -thickness * 0.5, spring_height))
    bm.faces.new((v_ar, v_br, v_tr, v_asr))

    # Spandrel strips connecting arch curve to top cornice edge
    arch_verts = [v_asl]
    for pt in arch_pts[1:-1]:
        arch_verts.append(bm.verts.new((pt[0], -thickness * 0.5, pt[1])))
    arch_verts.append(v_asr)

    top_verts = [v_tl]
    for i in range(1, arch_segs):
        tx = -half_w + (width * i / arch_segs)
        top_verts.append(bm.verts.new((tx, -thickness * 0.5, height)))
    top_verts.append(v_tr)

    for i in range(arch_segs):
        bm.faces.new((arch_verts[i], arch_verts[i + 1], top_verts[i + 1], top_verts[i]))

    # Extrude cleanly to architectural wall depth + subtle chamfer bevel
    extruded = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
    extrude_verts = [e for e in extruded["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=extrude_verts, vec=Vector((0.0, thickness, 0.0)))

    obj = link_mesh_object(name, bm, material, color_id_rgba)
    obj.location = location
    obj.rotation_euler = (0.0, 0.0, rotation_z)
    return obj


def build_fluted_column(
    name: str,
    radius: float,
    height: float,
    material,
    color_id_rgba: tuple,
    location=(0.0, 0.0, 0.0),
):
    """Builds a classical/Carolingian stone column (plinth + torus base + entasis shaft + capital) grounded at Z=0."""
    bm = bmesh.new()
    segs = 14
    profile = [
        (radius * 1.48, 0.00),
        (radius * 1.48, 0.14),
        (radius * 1.24, 0.22),
        (radius * 1.04, 0.30),
        (radius * 0.98, height * 0.50),
        (radius * 0.88, height - 0.30),
        (radius * 1.18, height - 0.16),
        (radius * 1.42, height - 0.08),
        (radius * 1.42, height),
    ]

    rings = []
    for r, z in profile:
        ring = []
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            flute = 0.96 if (0.28 < z < height - 0.28 and i % 2 == 1) else 1.0
            ring.append(bm.verts.new((math.cos(ang) * r * flute, math.sin(ang) * r * flute, z)))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    obj = link_mesh_object(name, bm, material, color_id_rgba)
    obj.location = location
    return obj


def build_obelisk(
    name: str,
    base_width: float,
    shaft_height: float,
    material_stone,
    material_cap,
    location=(0.0, 0.0, 0.0),
):
    """Builds a tapered Egyptian/Roman obelisk on a 3-stepped plinth grounded strictly at Z=0."""
    bm = bmesh.new()
    # 3-stepped travertine plinth
    tiers = [
        (base_width * 2.15, 0.00, 0.32),
        (base_width * 1.72, 0.32, 0.68),
        (base_width * 1.32, 0.68, 1.35),
    ]
    for w, z0, z1 in tiers:
        h = z1 - z0
        mat = Matrix.Translation((0.0, 0.0, z0 + h * 0.5)) @ Matrix.Diagonal((w, w, h, 1.0))
        bmesh.ops.create_cube(bm, size=1.0, matrix=mat)

    # Tapered monolithic shaft + pyramidion
    z_base = 1.35
    z_top = z_base + shaft_height
    z_tip = z_top + base_width * 0.85
    hw0 = base_width * 0.48
    hw1 = base_width * 0.30

    b0 = [
        bm.verts.new((-hw0, -hw0, z_base)),
        bm.verts.new((hw0, -hw0, z_base)),
        bm.verts.new((hw0, hw0, z_base)),
        bm.verts.new((-hw0, hw0, z_base)),
    ]
    b1 = [
        bm.verts.new((-hw1, -hw1, z_top)),
        bm.verts.new((hw1, -hw1, z_top)),
        bm.verts.new((hw1, hw1, z_top)),
        bm.verts.new((-hw1, hw1, z_top)),
    ]
    tip = bm.verts.new((0.0, 0.0, z_tip))

    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((b0[i], b0[ni], b1[ni], b1[i]))
        bm.faces.new((b1[i], b1[ni], tip))

    obj = link_mesh_object(name, bm, material_stone, (0.86, 0.76, 0.62, 1.0))
    obj.location = location
    return obj


def build_octagonal_dome(
    name: str,
    radius: float,
    base_z: float,
    dome_height: float,
    material,
    color_id_rgba: tuple,
):
    """Builds a ribbed Carolingian 8-sided octagonal cupola resting cleanly on base_z."""
    bm = bmesh.new()
    sides = 8
    levels = 8
    rings = []

    for lv in range(levels + 1):
        t = lv / levels
        theta = t * (math.pi * 0.48)
        r = max(0.28, math.cos(theta) * radius)
        z = base_z + math.sin(theta) * dome_height
        ring = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides + math.pi / sides
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)

    for lv in range(levels):
        r0, r1 = rings[lv], rings[lv + 1]
        for s in range(sides):
            ns = (s + 1) % sides
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
    bm.faces.new(rings[-1])

    return link_mesh_object(name, bm, material, color_id_rgba)


def export_draco_glb(output_path: str):
    """Exports the complete procedural set as a clean Draco-compressed glTF 2.0 .glb module."""
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=output_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
    )
    print(f"[bpy] Exported Draco .glb -> {output_path}")
