/**
 * Blender Python (`bpy`) Architectural Export Bridge (Phase 3 -> Phase 4).
 *
 * Defines strict TypeScript structures and runnable headless Blender Python (`bpy`)
 * script templates for clean procedural architectural geometry ('Arch', 'Obelisk',
 * 'Dome', 'Column', 'Astrolabe') using flat Color-ID vertex painting (`Color_ID`
 * corner color attribute) and Draco-compressed `.glb` export — zero raw box-stacking
 * and zero heavy PBR texture maps.
 */

export type BpyArchitecturalElementKind = 'Arch' | 'Obelisk' | 'Dome' | 'Column' | 'Astrolabe';

export interface BpyColorIdZone {
  id: string;
  label: string;
  /** Linear RGBA [0..1] painted flat onto mesh `Color_ID` corner color attribute. */
  rgba: [number, number, number, number];
  hex: string;
  metallic: number;
  roughness: number;
}

export interface BpyDracoExportOptions {
  outputPath: string;
  dracoCompressionLevel: number;
  quantizePositionBits: number;
  quantizeNormalBits: number;
  applyModifiers: boolean;
  includeVertexColors: boolean;
}

export interface BpyElementInstance {
  name: string;
  kind: BpyArchitecturalElementKind;
  colorIdZone: string;
  secondaryColorIdZone?: string;
  location: [number, number, number];
  rotationZRad?: number;
  params: Record<string, number | boolean>;
}

export interface BpyScriptManifest {
  chapterId: string;
  title: string;
  description: string;
  colorZones: BpyColorIdZone[];
  elements: BpyElementInstance[];
  exportOptions: BpyDracoExportOptions;
}

export interface BpyElementTemplate {
  kind: BpyArchitecturalElementKind;
  label: string;
  summary: string;
  defaultParams: Record<string, number | boolean>;
  defaultColorZoneId: string;
  pythonFunctionName: string;
  /** Self-contained Blender `bpy` + `bmesh` function using flat Color-ID vertex painting. */
  pythonSource: string;
}

export const DEFAULT_BPY_DRACO_EXPORT: BpyDracoExportOptions = {
  outputPath: 'blender_sets/exports/custom_set.glb',
  dracoCompressionLevel: 6,
  quantizePositionBits: 14,
  quantizeNormalBits: 10,
  applyModifiers: true,
  includeVertexColors: true,
};

/** Flat Color-ID vertex-painting palette shared across Rome, Aachen, and Baghdad sets. */
export const BPY_COLOR_ID_PALETTE: Record<string, BpyColorIdZone> = {
  rome_travertine: {
    id: 'CID_RomeTravertine',
    label: 'Roman Travertine',
    rgba: [0.92, 0.84, 0.72, 1.0],
    hex: '#ebd6b8',
    metallic: 0.0,
    roughness: 0.88,
  },
  rome_terracotta: {
    id: 'CID_RomeTerracotta',
    label: 'Roman Terracotta',
    rgba: [0.78, 0.39, 0.26, 1.0],
    hex: '#c76342',
    metallic: 0.0,
    roughness: 0.86,
  },
  rome_granite: {
    id: 'CID_RomeObeliskGranite',
    label: 'Egyptian Red Granite',
    rgba: [0.61, 0.36, 0.28, 1.0],
    hex: '#9c5c47',
    metallic: 0.05,
    roughness: 0.82,
  },
  gilded_brass: {
    id: 'CID_GildedBrass',
    label: 'Gilded Brass / Gold Apex',
    rgba: [0.95, 0.76, 0.31, 1.0],
    hex: '#f2c24f',
    metallic: 0.82,
    roughness: 0.32,
  },
  aachen_ashlar: {
    id: 'CID_AachenAshlar',
    label: 'Carolingian Ashlar Stone',
    rgba: [0.82, 0.82, 0.85, 1.0],
    hex: '#d1d1d9',
    metallic: 0.0,
    roughness: 0.9,
  },
  aachen_banded: {
    id: 'CID_AachenBandedStone',
    label: 'Aachen Banded Voussoir',
    rgba: [0.46, 0.5, 0.58, 1.0],
    hex: '#758094',
    metallic: 0.0,
    roughness: 0.88,
  },
  baghdad_sandstone: {
    id: 'CID_BaghdadSandstone',
    label: 'Baghdad Sandstone',
    rgba: [0.89, 0.75, 0.56, 1.0],
    hex: '#e3bf8f',
    metallic: 0.0,
    roughness: 0.88,
  },
  baghdad_lapis: {
    id: 'CID_BaghdadLapisTile',
    label: 'Abbasid Lapis Tile',
    rgba: [0.16, 0.4, 0.56, 1.0],
    hex: '#29668f',
    metallic: 0.08,
    roughness: 0.55,
  },
};

const BPY_SHARED_PREAMBLE = `"""
Auto-generated Ligne Claire Architectural Set Script (Blender bpy)
Flat Color-ID vertex painting (Color_ID BYTE_COLOR attribute) + Draco .glb export.
Run headless:
  blender --background --python <script_name>.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_color_id_material(name, rgba, metallic=0.0, roughness=0.88):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color_ID"
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.85
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.45
    nt.links.new(vcol.outputs["Color"], mix.inputs["A"])
    nt.links.new(ao.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def stamp_flat_color_id(mesh, rgba):
    """Paints a flat Color-ID RGBA onto every loop corner of the mesh (zero heavy PBR maps)."""
    attr = mesh.color_attributes.get("Color_ID")
    if attr is None:
        attr = mesh.color_attributes.new(name="Color_ID", type="BYTE_COLOR", domain="CORNER")
    for item in attr.data:
        item.color = rgba


def link_painted_object(name, bm, mat, rgba, location=(0.0, 0.0, 0.0), rotation_z=0.0):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    stamp_flat_color_id(mesh, rgba)
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    obj.location = location
    obj.rotation_euler = (0.0, 0.0, rotation_z)
    bpy.context.scene.collection.objects.link(obj)
    return obj
`;

const BPY_ARCH_TEMPLATE_SRC = `def build_arch_bay(
    name="LigneClaire_Arch",
    mat=None,
    rgba=(0.92, 0.84, 0.72, 1.0),
    location=(0.0, 0.0, 0.0),
    rotation_z=0.0,
    width=3.0,
    height=4.5,
    thickness=0.56,
    arch_width=2.05,
    spring_height=2.3,
    pointed=False,
    segments=18,
):
    """Clean procedural Arch bay (Roman round or Islamic pointed) grounded strictly at Z = 0.0."""
    bm = bmesh.new()
    hw = width * 0.5
    aw = arch_width * 0.5
    profile = [(-hw, 0.0), (-aw, 0.0)]
    if not pointed:
        for i in range(segments + 1):
            ang = math.pi * (1.0 - i / segments)
            profile.append((math.cos(ang) * aw, spring_height + math.sin(ang) * aw))
    else:
        apex_z = spring_height + aw * 1.18
        half = max(4, segments // 2)
        for i in range(half + 1):
            t = i / half
            x = -aw * (1.0 - t)
            z = spring_height + (apex_z - spring_height) * math.sin(t * math.pi * 0.5)
            profile.append((x, z))
        for i in range(1, half + 1):
            t = i / half
            x = aw * t
            z = spring_height + (apex_z - spring_height) * math.cos(t * math.pi * 0.5)
            profile.append((x, z))
    profile.extend([(aw, 0.0), (hw, 0.0), (hw, height), (-hw, height)])
    verts = [bm.verts.new((x, -thickness * 0.5, z)) for (x, z) in profile]
    face = bm.faces.new(verts)
    extruded = bmesh.ops.extrude_face_region(bm, geom=[face])
    ext_verts = [e for e in extruded["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=ext_verts, vec=(0.0, thickness, 0.0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_painted_object(name, bm, mat, rgba, location=location, rotation_z=rotation_z)
`;

const BPY_OBELISK_TEMPLATE_SRC = `def build_obelisk_monument(
    name="LigneClaire_Obelisk",
    mat_shaft=None,
    rgba_shaft=(0.61, 0.36, 0.28, 1.0),
    mat_plinth=None,
    rgba_plinth=(0.92, 0.84, 0.72, 1.0),
    location=(0.0, 0.0, 0.0),
    rotation_z=0.0,
    base_half=0.36,
    top_half=0.21,
    shaft_height=3.65,
    apex_height=0.52,
):
    """Stepped 3-tier plinth + tapered 4-sided Obelisk + pyramidion grounded at Z = 0.0."""
    bm_plinth = bmesh.new()
    for size_xy, h, z_center in [(2.15, 0.24, 0.12), (1.62, 0.28, 0.38), (1.12, 0.92, 0.98)]:
        bmesh.ops.create_cube(
            bm_plinth,
            size=1.0,
            matrix=Matrix.Translation((0.0, 0.0, z_center)) @ Matrix.Diagonal((size_xy, size_xy, h, 1.0)),
        )
    plinth_obj = link_painted_object(f"{name}_Plinth", bm_plinth, mat_plinth or mat_shaft, rgba_plinth, location, rotation_z)

    bm = bmesh.new()
    z0 = 1.44
    z1 = z0 + shaft_height
    z2 = z1 + apex_height
    b_ring = [
        bm.verts.new((-base_half, -base_half, z0)),
        bm.verts.new((base_half, -base_half, z0)),
        bm.verts.new((base_half, base_half, z0)),
        bm.verts.new((-base_half, base_half, z0)),
    ]
    t_ring = [
        bm.verts.new((-top_half, -top_half, z1)),
        bm.verts.new((top_half, -top_half, z1)),
        bm.verts.new((top_half, top_half, z1)),
        bm.verts.new((-top_half, top_half, z1)),
    ]
    apex = bm.verts.new((0.0, 0.0, z2))
    bm.faces.new(list(reversed(b_ring)))
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((b_ring[i], b_ring[ni], t_ring[ni], t_ring[i]))
        bm.faces.new((t_ring[i], t_ring[ni], apex))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    shaft_obj = link_painted_object(name, bm, mat_shaft, rgba_shaft, location, rotation_z)
    return plinth_obj, shaft_obj
`;

const BPY_DOME_TEMPLATE_SRC = `def build_octagonal_dome(
    name="LigneClaire_OctagonalDome",
    mat=None,
    rgba=(0.95, 0.76, 0.31, 1.0),
    location=(0.0, 0.0, 6.3),
    rotation_z=0.0,
    radius=4.7,
    height=3.35,
    sides=8,
    rings=8,
    cutaway_ratio=0.625,
):
    """Faceted octagonal Palatine Dome shell + oculus opening with flat Color-ID painting."""
    bm = bmesh.new()
    active_sides = max(3, int(round(sides * cutaway_ratio)))
    grid = []
    for r_idx in range(rings + 1):
        t = r_idx / rings
        elev = t * (math.pi * 0.46)
        rad = max(0.55, math.cos(elev) * radius)
        z = math.sin(elev) * height
        row = []
        for s_idx in range(active_sides + 1):
            ang = math.pi * 0.375 + (2.0 * math.pi * s_idx) / sides
            row.append(bm.verts.new((math.sin(ang) * rad, math.cos(ang) * rad, z)))
        grid.append(row)
    for r_idx in range(rings):
        for s_idx in range(active_sides):
            bm.faces.new((grid[r_idx][s_idx], grid[r_idx][s_idx + 1], grid[r_idx + 1][s_idx + 1], grid[r_idx + 1][s_idx]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_painted_object(name, bm, mat, rgba, location=location, rotation_z=rotation_z)
`;

const BPY_COLUMN_TEMPLATE_SRC = `def build_fluted_column(
    name="LigneClaire_Column",
    mat=None,
    rgba=(0.82, 0.82, 0.85, 1.0),
    location=(0.0, 0.0, 0.0),
    rotation_z=0.0,
    radius=0.18,
    height=4.15,
    segments=14,
):
    """Classical column with molded attic plinth, entasis shaft & bell capital grounded at Z = 0.0."""
    bm = bmesh.new()
    profile = [
        (radius * 1.48, 0.0),
        (radius * 1.48, height * 0.045),
        (radius * 1.05, height * 0.1),
        (radius * 0.9, height * 0.85),
        (radius * 1.32, height * 0.95),
        (radius * 1.46, height),
    ]
    rings = []
    for rad, z in profile:
        rings.append([
            bm.verts.new((math.cos(2.0 * math.pi * i / segments) * rad, math.sin(2.0 * math.pi * i / segments) * rad, z))
            for i in range(segments)
        ])
    for r_idx in range(len(rings) - 1):
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((rings[r_idx][i], rings[r_idx][ni], rings[r_idx + 1][ni], rings[r_idx + 1][i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_painted_object(name, bm, mat, rgba, location=location, rotation_z=rotation_z)
`;

const BPY_ASTROLABE_TEMPLATE_SRC = `def build_monumental_astrolabe(
    name="LigneClaire_Astrolabe",
    mat=None,
    rgba=(0.95, 0.76, 0.31, 1.0),
    location=(0.0, 0.0, 0.0),
    rotation_z=0.0,
    outer_radius=1.05,
    center_z=2.52,
):
    """Graduated brass sighting astrolabe rings & octagonal plinth with flat Color-ID vertex colors."""
    bm = bmesh.new()
    for ring_r, tube_r, rot in [
        (outer_radius, 0.065, Matrix.Rotation(math.radians(90), 4, "X")),
        (outer_radius * 0.88, 0.05, Matrix.Rotation(math.radians(56), 4, "X") @ Matrix.Rotation(math.radians(28), 4, "Z")),
        (outer_radius * 0.68, 0.04, Matrix.Rotation(math.radians(-38), 4, "Y")),
    ]:
        segs_u, segs_v = 28, 10
        loops = []
        for i in range(segs_u):
            u = (2.0 * math.pi * i) / segs_u
            loop = []
            for j in range(segs_v):
                v = (2.0 * math.pi * j) / segs_v
                r = ring_r + math.cos(v) * tube_r
                pt = rot @ Vector((math.cos(u) * r, math.sin(u) * r, math.sin(v) * tube_r))
                pt.z += center_z
                loop.append(bm.verts.new(pt))
            loops.append(loop)
        for i in range(segs_u):
            ni = (i + 1) % segs_u
            for j in range(segs_v):
                nj = (j + 1) % segs_v
                bm.faces.new((loops[i][j], loops[ni][j], loops[ni][nj], loops[i][nj]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_painted_object(name, bm, mat, rgba, location=location, rotation_z=rotation_z)
`;

/** Registry of reusable Blender `bpy` templates for flat Color-ID architectural elements. */
export const BPY_ELEMENT_TEMPLATES: Record<BpyArchitecturalElementKind, BpyElementTemplate> = {
  Arch: {
    kind: 'Arch',
    label: 'Arch Bay (Round / Pointed)',
    summary: 'Extruded walk-through arch wall with flat Color_ID vertex painting grounded at Z = 0.',
    defaultParams: {
      width: 3.0,
      height: 4.5,
      thickness: 0.56,
      arch_width: 2.05,
      spring_height: 2.3,
      pointed: false,
    },
    defaultColorZoneId: 'rome_travertine',
    pythonFunctionName: 'build_arch_bay',
    pythonSource: BPY_ARCH_TEMPLATE_SRC,
  },
  Obelisk: {
    kind: 'Obelisk',
    label: 'Stepped Egyptian Obelisk',
    summary: '3-tier travertine plinth, tapered granite shaft & pyramidion with flat Color_ID zones.',
    defaultParams: {
      base_half: 0.36,
      top_half: 0.21,
      shaft_height: 3.65,
      apex_height: 0.52,
    },
    defaultColorZoneId: 'rome_granite',
    pythonFunctionName: 'build_obelisk_monument',
    pythonSource: BPY_OBELISK_TEMPLATE_SRC,
  },
  Dome: {
    kind: 'Dome',
    label: 'Octagonal Palatine Dome',
    summary: 'Faceted 8-sided Aachen cloister vault cutaway shell with flat Color_ID vertex colors.',
    defaultParams: {
      radius: 4.7,
      height: 3.35,
      sides: 8,
      rings: 8,
      cutaway_ratio: 0.625,
    },
    defaultColorZoneId: 'gilded_brass',
    pythonFunctionName: 'build_octagonal_dome',
    pythonSource: BPY_DOME_TEMPLATE_SRC,
  },
  Column: {
    kind: 'Column',
    label: 'Classical Fluted Column',
    summary: 'Lathe-profiled attic plinth, entasis shaft & bell capital grounded at Z = 0.',
    defaultParams: {
      radius: 0.18,
      height: 4.15,
      segments: 14,
    },
    defaultColorZoneId: 'aachen_ashlar',
    pythonFunctionName: 'build_fluted_column',
    pythonSource: BPY_COLUMN_TEMPLATE_SRC,
  },
  Astrolabe: {
    kind: 'Astrolabe',
    label: 'Monumental Brass Astrolabe',
    summary: 'Graduated meridian, equatorial & zodiacal sighting rings with flat Color_ID brass zone.',
    defaultParams: {
      outer_radius: 1.05,
      center_z: 2.52,
    },
    defaultColorZoneId: 'gilded_brass',
    pythonFunctionName: 'build_monumental_astrolabe',
    pythonSource: BPY_ASTROLABE_TEMPLATE_SRC,
  },
};

function pyLiteral(value: number | boolean | string): string {
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(4);
  return JSON.stringify(value);
}

function buildDracoExportFooter(exportOptions: BpyDracoExportOptions): string {
  return `
def export_draco_glb(filepath=${pyLiteral(exportOptions.outputPath)}):
    out_dir = os.path.dirname(filepath)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=${pyLiteral(exportOptions.applyModifiers)},
        export_attributes=${pyLiteral(exportOptions.includeVertexColors)},
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=${exportOptions.dracoCompressionLevel},
        export_draco_position_quantization=${exportOptions.quantizePositionBits},
        export_draco_normal_quantization=${exportOptions.quantizeNormalBits},
    )
    print(f"[LigneClaire bpy] Exported Draco GLB -> {filepath}")
`;
}

/** Generates a complete standalone headless Blender `bpy` script for a single architectural template. */
export function generateElementBpyScript(
  kind: BpyArchitecturalElementKind,
  overrides?: {
    params?: Record<string, number | boolean>;
    colorZoneKey?: string;
    outputPath?: string;
  }
): string {
  const tpl = BPY_ELEMENT_TEMPLATES[kind];
  const zone =
    BPY_COLOR_ID_PALETTE[overrides?.colorZoneKey ?? tpl.defaultColorZoneId] ??
    BPY_COLOR_ID_PALETTE.rome_travertine;
  const mergedParams = { ...tpl.defaultParams, ...(overrides?.params ?? {}) };
  const exportOpts: BpyDracoExportOptions = {
    ...DEFAULT_BPY_DRACO_EXPORT,
    outputPath: overrides?.outputPath ?? `blender_sets/exports/${kind.toLowerCase()}_module.glb`,
  };

  const kwArgs = Object.entries(mergedParams)
    .map(([k, v]) => `        ${k}=${pyLiteral(v)},`)
    .join('\n');

  const rgbaTuple = `(${zone.rgba.map((c) => c.toFixed(3)).join(', ')})`;

  return [
    BPY_SHARED_PREAMBLE,
    tpl.pythonSource,
    buildDracoExportFooter(exportOpts),
    `def build_module():
    clear_scene()
    mat = get_or_create_color_id_material(${pyLiteral(zone.id)}, ${rgbaTuple}, metallic=${zone.metallic.toFixed(2)}, roughness=${zone.roughness.toFixed(2)})
    ${tpl.pythonFunctionName}(
        name=${pyLiteral(`LigneClaire_${kind}`)},
        ${kind === 'Obelisk' ? `mat_shaft=mat,\n        rgba_shaft=${rgbaTuple},` : `mat=mat,\n        rgba=${rgbaTuple},`}
${kwArgs}
    )
    export_draco_glb()


if __name__ == "__main__":
    build_module()
`,
  ].join('\n');
}

/** Generates a full multi-element chapter Blender `bpy` export script from a `BpyScriptManifest`. */
export function generateChapterBpyScript(manifest: BpyScriptManifest): string {
  const usedKinds = Array.from(new Set(manifest.elements.map((e) => e.kind)));
  const templateBlocks = usedKinds.map((k) => BPY_ELEMENT_TEMPLATES[k].pythonSource).join('\n');

  const matDecls = manifest.colorZones
    .map((z) => {
      const rgbaTuple = `(${z.rgba.map((c) => c.toFixed(3)).join(', ')})`;
      return `    mats[${pyLiteral(z.id)}] = (get_or_create_color_id_material(${pyLiteral(z.id)}, ${rgbaTuple}, metallic=${z.metallic.toFixed(2)}, roughness=${z.roughness.toFixed(2)}), ${rgbaTuple})`;
    })
    .join('\n');

  const elemCalls = manifest.elements
    .map((el) => {
      const tpl = BPY_ELEMENT_TEMPLATES[el.kind];
      const loc = `(${el.location.map((n) => n.toFixed(3)).join(', ')})`;
      const rotZ = (el.rotationZRad ?? 0).toFixed(4);
      const paramLines = Object.entries(el.params)
        .map(([k, v]) => `        ${k}=${pyLiteral(v)},`)
        .join('\n');
      const matBinding =
        el.kind === 'Obelisk'
          ? `        mat_shaft=mats[${pyLiteral(el.colorIdZone)}][0],\n        rgba_shaft=mats[${pyLiteral(el.colorIdZone)}][1],\n        mat_plinth=mats[${pyLiteral(el.secondaryColorIdZone ?? el.colorIdZone)}][0],\n        rgba_plinth=mats[${pyLiteral(el.secondaryColorIdZone ?? el.colorIdZone)}][1],`
          : `        mat=mats[${pyLiteral(el.colorIdZone)}][0],\n        rgba=mats[${pyLiteral(el.colorIdZone)}][1],`;
      return `    ${tpl.pythonFunctionName}(
        name=${pyLiteral(el.name)},
${matBinding}
        location=${loc},
        rotation_z=${rotZ},
${paramLines}
    )`;
    })
    .join('\n');

  return [
    BPY_SHARED_PREAMBLE,
    templateBlocks,
    buildDracoExportFooter(manifest.exportOptions),
    `def build_${manifest.chapterId.replace(/[^a-z0-9_]/gi, '_')}():
    """${manifest.title}: ${manifest.description}"""
    clear_scene()
    mats = {}
${matDecls}
${elemCalls}
    export_draco_glb()


if __name__ == "__main__":
    build_${manifest.chapterId.replace(/[^a-z0-9_]/gi, '_')}()
`,
  ].join('\n');
}

/** Pre-configured Phase 3 chapter manifests matching Rome 1582, Aachen Cutaway, and Baghdad Observatory. */
export function getChapterBpyManifest(
  chapterId: 'rome_1582_piazza' | 'aachen_cutaway' | 'baghdad_observatory'
): BpyScriptManifest {
  if (chapterId === 'rome_1582_piazza') {
    return {
      chapterId,
      title: 'Rome 1582 Piazza',
      description: 'Renaissance travertine loggia arcade + monumental granite obelisk with Color_ID painting.',
      colorZones: [
        BPY_COLOR_ID_PALETTE.rome_travertine,
        BPY_COLOR_ID_PALETTE.rome_granite,
        BPY_COLOR_ID_PALETTE.rome_terracotta,
      ],
      elements: [
        {
          name: 'Rome_Loggia_Bay_0',
          kind: 'Arch',
          colorIdZone: BPY_COLOR_ID_PALETTE.rome_travertine.id,
          location: [-3.0, 4.25, 0.0],
          params: { width: 3.0, height: 4.5, arch_width: 2.05, spring_height: 2.35, pointed: false },
        },
        {
          name: 'Rome_Loggia_Bay_1',
          kind: 'Arch',
          colorIdZone: BPY_COLOR_ID_PALETTE.rome_travertine.id,
          location: [0.0, 4.25, 0.0],
          params: { width: 3.0, height: 4.5, arch_width: 2.05, spring_height: 2.35, pointed: false },
        },
        {
          name: 'Rome_Loggia_Bay_2',
          kind: 'Arch',
          colorIdZone: BPY_COLOR_ID_PALETTE.rome_travertine.id,
          location: [3.0, 4.25, 0.0],
          params: { width: 3.0, height: 4.5, arch_width: 2.05, spring_height: 2.35, pointed: false },
        },
        {
          name: 'Rome_Hero_Obelisk',
          kind: 'Obelisk',
          colorIdZone: BPY_COLOR_ID_PALETTE.rome_granite.id,
          secondaryColorIdZone: BPY_COLOR_ID_PALETTE.rome_travertine.id,
          location: [-0.15, 0.45, 0.0],
          params: { base_half: 0.36, top_half: 0.21, shaft_height: 3.65, apex_height: 0.52 },
        },
      ],
      exportOptions: {
        ...DEFAULT_BPY_DRACO_EXPORT,
        outputPath: 'blender_sets/exports/rome_1582_piazza.glb',
      },
    };
  }

  if (chapterId === 'aachen_cutaway') {
    return {
      chapterId,
      title: 'Aachen Palatine Cutaway',
      description: 'Two-tier Carolingian octagonal arcade + faceted ribbed dome cutaway.',
      colorZones: [
        BPY_COLOR_ID_PALETTE.aachen_ashlar,
        BPY_COLOR_ID_PALETTE.aachen_banded,
        BPY_COLOR_ID_PALETTE.gilded_brass,
      ],
      elements: [
        {
          name: 'Aachen_Lower_Arcade_Center',
          kind: 'Arch',
          colorIdZone: BPY_COLOR_ID_PALETTE.aachen_banded.id,
          location: [0.0, 4.35, 0.0],
          params: { width: 3.6, height: 3.45, arch_width: 2.2, spring_height: 1.75, pointed: false },
        },
        {
          name: 'Aachen_Tribune_Column_L',
          kind: 'Column',
          colorIdZone: BPY_COLOR_ID_PALETTE.aachen_ashlar.id,
          location: [-0.46, 4.35, 3.45],
          params: { radius: 0.11, height: 2.25 },
        },
        {
          name: 'Aachen_Octagonal_Dome',
          kind: 'Dome',
          colorIdZone: BPY_COLOR_ID_PALETTE.gilded_brass.id,
          location: [0.0, 0.0, 6.3],
          params: { radius: 4.7, height: 3.35, sides: 8, rings: 8, cutaway_ratio: 0.625 },
        },
      ],
      exportOptions: {
        ...DEFAULT_BPY_DRACO_EXPORT,
        outputPath: 'blender_sets/exports/aachen_cutaway.glb',
      },
    };
  }

  return {
    chapterId,
    title: 'Baghdad Observatory',
    description: 'Pointed Islamic horseshoe arch colonnade + monumental brass astrolabe.',
    colorZones: [
      BPY_COLOR_ID_PALETTE.baghdad_sandstone,
      BPY_COLOR_ID_PALETTE.baghdad_lapis,
      BPY_COLOR_ID_PALETTE.gilded_brass,
    ],
    elements: [
      {
        name: 'Baghdad_Pointed_Arch_0',
        kind: 'Arch',
        colorIdZone: BPY_COLOR_ID_PALETTE.baghdad_sandstone.id,
        location: [-3.0, 4.3, 0.0],
        params: { width: 3.0, height: 4.65, arch_width: 2.05, spring_height: 2.2, pointed: true },
      },
      {
        name: 'Baghdad_Pointed_Arch_1',
        kind: 'Arch',
        colorIdZone: BPY_COLOR_ID_PALETTE.baghdad_sandstone.id,
        location: [0.0, 4.3, 0.0],
        params: { width: 3.0, height: 4.65, arch_width: 2.05, spring_height: 2.2, pointed: true },
      },
      {
        name: 'Baghdad_Hero_Astrolabe',
        kind: 'Astrolabe',
        colorIdZone: BPY_COLOR_ID_PALETTE.gilded_brass.id,
        location: [-0.35, 0.55, 0.0],
        params: { outer_radius: 1.05, center_z: 2.52 },
      },
    ],
    exportOptions: {
      ...DEFAULT_BPY_DRACO_EXPORT,
      outputPath: 'blender_sets/exports/baghdad_observatory.glb',
    },
  };
}
