"""
Phase 3 — Chapter 3 Blender bpy Generator: Baghdad House of Wisdom Observatory
==============================================================================
Generates pointed Islamic horseshoe arches, star-tiled sandstone observatory
terrace, monumental sighting brass astrolabe & equatorial armillary on a stepped
plinth, and grounded manuscript lectern with flat Color-ID zones.

Run headless:
  blender --background --python blender_sets/build_baghdad_observatory.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_ligne_claire import (
    build_arched_bay_mesh,
    build_fluted_column,
    clear_scene,
    export_draco_glb,
    get_or_create_color_id_material,
    link_mesh_object,
)


def build_monumental_baghdad_astrolabe(mat_sandstone, mat_brass, location=(0.0, 0.0, 0.0)):
    """Builds the monumental Baghdad brass sighting astrolabe on a stepped stone plinth."""
    # Stepped sandstone observatory plinth grounded at Z = 0.0
    bm_plinth = bmesh.new()
    for idx, (r, h, zc) in enumerate([(1.15, 0.24, 0.12), (0.86, 0.34, 0.41), (0.58, 0.56, 0.86)]):
        bmesh.ops.create_cone(
            bm_plinth,
            cap_ends=True,
            cap_tris=False,
            segments=8,
            radius1=r,
            radius2=r * 0.94,
            depth=h,
            matrix=Matrix.Translation((0.0, 0.0, zc)),
        )
    plinth = link_mesh_object("Baghdad_Astrolabe_Plinth", bm_plinth, mat_sandstone, (0.88, 0.74, 0.54, 1.0))
    plinth.location = location

    # Monumental graduated brass meridian + equatorial rings
    bm_rings = bmesh.new()
    center_z = 2.15
    for ring_r, tube_r, rot in [
        (1.05, 0.06, Matrix.Rotation(math.radians(90), 4, "X")),
        (0.92, 0.05, Matrix.Rotation(math.radians(56), 4, "X") @ Matrix.Rotation(math.radians(28), 4, "Z")),
        (0.76, 0.04, Matrix.Rotation(math.radians(-38), 4, "Y")),
    ]:
        segs_major = 32
        segs_minor = 10
        ring_verts = []
        for i in range(segs_major):
            u = (2.0 * math.pi * i) / segs_major
            cu, su = math.cos(u), math.sin(u)
            loop = []
            for j in range(segs_minor):
                v = (2.0 * math.pi * j) / segs_minor
                r = ring_r + math.cos(v) * tube_r
                pt = rot @ Vector((cu * r, su * r, math.sin(v) * tube_r))
                pt.z += center_z
                loop.append(bm_rings.verts.new(pt))
            ring_verts.append(loop)
        for i in range(segs_major):
            ni = (i + 1) % segs_major
            for j in range(segs_minor):
                nj = (j + 1) % segs_minor
                bm_rings.faces.new((ring_verts[i][j], ring_verts[ni][j], ring_verts[ni][nj], ring_verts[i][nj]))

    rings_obj = link_mesh_object("Baghdad_Monumental_Astrolabe", bm_rings, mat_brass, (0.94, 0.74, 0.30, 1.0))
    rings_obj.location = location
    return plinth, rings_obj


def build_baghdad_observatory():
    clear_scene()

    mat_sandstone = get_or_create_color_id_material("CID_BaghdadSandstone", (0.88, 0.74, 0.54, 1.0))
    mat_lapis = get_or_create_color_id_material("CID_BaghdadLapisTile", (0.16, 0.38, 0.58, 1.0))
    mat_terracotta = get_or_create_color_id_material("CID_BaghdadTerracotta", (0.76, 0.42, 0.25, 1.0))
    mat_brass = get_or_create_color_id_material("CID_BaghdadBrass", (0.94, 0.74, 0.30, 1.0), metallic=0.82)

    # 1) Octagonal Star-Tiled Observatory Floor Terrace (top strictly at Z = 0.0)
    bm_floor = bmesh.new()
    bmesh.ops.create_cone(
        bm_floor,
        cap_ends=True,
        cap_tris=False,
        segments=8,
        radius1=7.6,
        radius2=7.6,
        depth=0.28,
        matrix=Matrix.Translation((0.0, 0.0, -0.14)),
    )
    link_mesh_object("Baghdad_Terrace_Floor", bm_floor, mat_lapis, (0.16, 0.38, 0.58, 1.0))

    # 2) Pointed Islamic Horseshoe Arch Arcade wrapping Back & Left Sides
    for i in range(3):
        bx = -3.0 + i * 3.0
        build_arched_bay_mesh(
            name=f"Baghdad_Pointed_Arch_North_{i}",
            width=3.0,
            height=4.7,
            thickness=0.58,
            arch_width=2.0,
            spring_height=2.3,
            pointed=True,
            material=mat_sandstone,
            color_id_rgba=(0.88, 0.74, 0.54, 1.0),
            location=(bx, 4.4, 0.0),
        )
        build_fluted_column(
            name=f"Baghdad_Arcade_Column_{i}",
            radius=0.18,
            height=4.4,
            material=mat_terracotta,
            color_id_rgba=(0.76, 0.42, 0.25, 1.0),
            location=(bx - 1.5, 4.08, 0.0),
        )

    for i in range(2):
        by = -0.6 + i * 3.0
        build_arched_bay_mesh(
            name=f"Baghdad_Pointed_Arch_West_{i}",
            width=3.0,
            height=4.7,
            thickness=0.58,
            arch_width=2.0,
            spring_height=2.3,
            pointed=True,
            material=mat_sandstone,
            color_id_rgba=(0.88, 0.74, 0.54, 1.0),
            location=(-4.6, by, 0.0),
            rotation_z=math.pi * 0.5,
        )

    # 3) Hero Centerpiece: Monumental Baghdad Sighting Astrolabe (grounded at Z = 0.0)
    build_monumental_baghdad_astrolabe(mat_sandstone, mat_brass, location=(-0.3, 0.6, 0.0))

    out_glb = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports", "baghdad_observatory.glb")
    export_draco_glb(out_glb)


if __name__ == "__main__":
    build_baghdad_observatory()
