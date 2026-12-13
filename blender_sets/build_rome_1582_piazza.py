"""
Phase 3 — Chapter 1 Blender bpy Generator: Rome 1582 Piazza
===========================================================
Generates clean Renaissance travertine arched loggia, monumental tapered obelisk
on stepped plinth, cobble courtyard, and grounded market bookstall with flat Color-ID zones.

Run headless:
  blender --background --python blender_sets/build_rome_1582_piazza.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_ligne_claire import (
    build_arched_bay_mesh,
    build_fluted_column,
    build_obelisk,
    clear_scene,
    export_draco_glb,
    get_or_create_color_id_material,
    link_mesh_object,
)


def build_rome_1582_piazza():
    clear_scene()

    mat_travertine = get_or_create_color_id_material("CID_Travertine", (0.90, 0.80, 0.65, 1.0))
    mat_terracotta = get_or_create_color_id_material("CID_Terracotta", (0.78, 0.42, 0.28, 1.0))
    mat_cobble = get_or_create_color_id_material("CID_PiazzaCobble", (0.68, 0.60, 0.52, 1.0))
    mat_bronze = get_or_create_color_id_material("CID_Bronze", (0.85, 0.65, 0.30, 1.0), metallic=0.75)

    # 1) Grounded cobbled piazza terrace (top strictly at Z = 0.0)
    bm_ground = bmesh.new()
    bmesh.ops.create_cube(
        bm_ground,
        size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, -0.15)) @ Matrix.Diagonal((16.0, 16.0, 0.30, 1.0)),
    )
    link_mesh_object("Rome_Piazza_Ground", bm_ground, mat_cobble, (0.68, 0.60, 0.52, 1.0))

    # 2) North Renaissance Arched Loggia Colonnade (4 true arched bays + fluted piers)
    for i in range(4):
        bx = -4.2 + i * 2.8
        build_arched_bay_mesh(
            name=f"Rome_Loggia_Arch_{i}",
            width=2.8,
            height=4.8,
            thickness=0.62,
            arch_width=1.85,
            spring_height=2.65,
            pointed=False,
            material=mat_travertine,
            color_id_rgba=(0.90, 0.80, 0.65, 1.0),
            location=(bx, 4.6, 0.0),
        )
        build_fluted_column(
            name=f"Rome_Loggia_Column_{i}",
            radius=0.22,
            height=4.55,
            material=mat_travertine,
            color_id_rgba=(0.86, 0.76, 0.61, 1.0),
            location=(bx - 1.4, 4.2, 0.0),
        )

    # 3) West Arched Wing returning along X = -5.6
    for i in range(3):
        by = -2.2 + i * 2.8
        build_arched_bay_mesh(
            name=f"Rome_West_Arch_{i}",
            width=2.8,
            height=4.8,
            thickness=0.62,
            arch_width=1.85,
            spring_height=2.65,
            pointed=False,
            material=mat_travertine,
            color_id_rgba=(0.88, 0.77, 0.62, 1.0),
            location=(-5.6, by, 0.0),
            rotation_z=math.pi * 0.5,
        )

    # 4) Hero Centerpiece: Monumental Tapered Roman Obelisk on Stepped Plinth (grounded at Z = 0)
    build_obelisk(
        name="Rome_Central_Obelisk",
        base_width=1.08,
        shaft_height=5.2,
        material_stone=mat_travertine,
        material_cap=mat_bronze,
        location=(-0.6, 0.8, 0.0),
    )

    # 5) Terracotta Roof Cornice Trim atop Loggia
    bm_roof = bmesh.new()
    bmesh.ops.create_cube(
        bm_roof,
        size=1.0,
        matrix=Matrix.Translation((0.0, 4.6, 4.98)) @ Matrix.Diagonal((11.6, 1.05, 0.36, 1.0)),
    )
    link_mesh_object("Rome_Loggia_Terracotta_Cornice", bm_roof, mat_terracotta, (0.78, 0.42, 0.28, 1.0))

    out_glb = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports", "rome_1582_piazza.glb")
    export_draco_glb(out_glb)


if __name__ == "__main__":
    build_rome_1582_piazza()
