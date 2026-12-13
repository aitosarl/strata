"""
Phase 3 — Chapter 2 Blender bpy Generator: Aachen Palatine Cutaway
==================================================================
Generates Carolingian octagonal arcade piers, two-tier rounded arches,
ribbed octagonal cupola dome, and stepped imperial marble throne dais
with flat Color-ID zones.

Run headless:
  blender --background --python blender_sets/build_aachen_cutaway.py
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
    build_octagonal_dome,
    clear_scene,
    export_draco_glb,
    get_or_create_color_id_material,
    link_mesh_object,
)


def build_aachen_cutaway():
    clear_scene()

    mat_ashlar = get_or_create_color_id_material("CID_AachenAshlar", (0.76, 0.79, 0.84, 1.0))
    mat_dark_stone = get_or_create_color_id_material("CID_AachenDarkBand", (0.34, 0.40, 0.50, 1.0))
    mat_slate_floor = get_or_create_color_id_material("CID_AachenSlate", (0.44, 0.48, 0.56, 1.0))
    mat_gold_dome = get_or_create_color_id_material("CID_AachenGoldMosaic", (0.85, 0.67, 0.34, 1.0), metallic=0.45)

    # 1) Octagonal Slate Sanctuary Floor (top strictly at Z = 0.0)
    bm_floor = bmesh.new()
    bmesh.ops.create_cone(
        bm_floor,
        cap_ends=True,
        cap_tris=False,
        segments=8,
        radius1=7.2,
        radius2=7.2,
        depth=0.28,
        matrix=Matrix.Translation((0.0, 0.0, -0.14)),
    )
    link_mesh_object("Aachen_Octagon_Floor", bm_floor, mat_slate_floor, (0.44, 0.48, 0.56, 1.0))

    # 2) 5-Bay Cutaway Octagonal Arcade (leaving front 3 sides open for clean camera sightlines)
    oct_radius = 4.6
    bay_width = 2.0 * oct_radius * math.tan(math.pi / 8.0)

    for idx in range(5):
        ang = math.radians(157.5 - idx * 45.0)
        bx = math.cos(ang) * oct_radius
        by = math.sin(ang) * oct_radius
        rot_z = ang - math.pi * 0.5

        # Lower Ground Arcade Bay
        build_arched_bay_mesh(
            name=f"Aachen_Lower_Bay_{idx}",
            width=bay_width,
            height=3.6,
            thickness=0.58,
            arch_width=bay_width * 0.64,
            spring_height=2.1,
            pointed=False,
            material=mat_ashlar if idx % 2 == 0 else mat_dark_stone,
            color_id_rgba=(0.76, 0.79, 0.84, 1.0),
            location=(bx, by, 0.0),
            rotation_z=rot_z,
        )

        # Upper Gallery Bay with slender antique columns
        build_arched_bay_mesh(
            name=f"Aachen_Upper_Bay_{idx}",
            width=bay_width,
            height=3.0,
            thickness=0.48,
            arch_width=bay_width * 0.60,
            spring_height=1.65,
            pointed=False,
            material=mat_ashlar,
            color_id_rgba=(0.78, 0.81, 0.86, 1.0),
            location=(bx, by, 3.6),
            rotation_z=rot_z,
        )

        build_fluted_column(
            name=f"Aachen_Gallery_Column_{idx}",
            radius=0.14,
            height=2.55,
            material=mat_dark_stone,
            color_id_rgba=(0.34, 0.40, 0.50, 1.0),
            location=(bx * 0.96, by * 0.96, 3.6),
        )

    # 3) Ribbed Octagonal Cupola Dome crowning Z = 6.6
    build_octagonal_dome(
        name="Aachen_Octagonal_Dome",
        radius=oct_radius + 0.15,
        base_z=6.6,
        dome_height=3.2,
        material=mat_gold_dome,
        color_id_rgba=(0.85, 0.67, 0.34, 1.0),
    )

    # 4) Stepped Imperial Marble Throne Dais grounded at Z = 0.0
    bm_dais = bmesh.new()
    for step in range(3):
        w = 2.6 - step * 0.42
        z0 = step * 0.16
        bmesh.ops.create_cube(
            bm_dais,
            size=1.0,
            matrix=Matrix.Translation((0.0, 1.8, z0 + 0.08)) @ Matrix.Diagonal((w, w * 0.85, 0.16, 1.0)),
        )
    link_mesh_object("Aachen_Imperial_Dais", bm_dais, mat_ashlar, (0.86, 0.88, 0.90, 1.0))

    out_glb = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports", "aachen_cutaway.glb")
    export_draco_glb(out_glb)


if __name__ == "__main__":
    build_aachen_cutaway()
