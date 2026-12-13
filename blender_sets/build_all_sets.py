"""
Batch Runner for all Phase 3 Procedural 3D Architectural Sets (bpy -> Draco .glb).

Usage:
  blender --background --python blender_sets/build_all_sets.py
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rome_1582_piazza import build_rome_1582_piazza
from build_aachen_cutaway import build_aachen_cutaway
from build_baghdad_observatory import build_baghdad_observatory


def main():
    build_rome_1582_piazza()
    build_aachen_cutaway()
    build_baghdad_observatory()
    print("[bpy] All 3 Phase 3 historical architectural sets exported cleanly.")


if __name__ == "__main__":
    main()
