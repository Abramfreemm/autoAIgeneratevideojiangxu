"""Static blocking plate. Run only via Blender's --background --python ... -- input.json result.png."""

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector


# Joint coordinates in metres, as (forward, height) pairs. The origin is the
# actor's floor mark, not a seat, a camera-relative offset, or a screen pixel.
#       pelvis        knee          ankle         shoulders     elbow         wrist
POSES = {
    '站': ((0, .90),    (.02, .49),   (0, .10),     (0, 1.39),    (.01, 1.08),  (.10, .82)),
    '坐': ((0, .53),    (.42, .51),   (.44, .10),   (.02, 1.02),  (.06, .72),   (.32, .63)),
    '跪': ((0, .48),    (.10, .09),   (-.30, .08),  (.02, .97),   (.06, .67),   (.18, .43)),
    '蹲': ((-.14, .35), (.25, .42),   (.01, .10),   (.05, .81),   (.23, .56),   (.46, .48)),
}


def material(name, hex_color, flat=False):
    # Blender stores shader inputs in linear space. Unlit marks keep the exact
    # project swatch under the Standard view transform, independent of the key.
    def linear(channel):
        v = channel / 255
        return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4

    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:  # Blender 5.x enables nodes by default.
        mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    shader = tree.nodes.new('ShaderNodeEmission' if flat else 'ShaderNodeBsdfDiffuse')
    shader.inputs['Color'].default_value = (*map(linear, bytes.fromhex(hex_color[1:])), 1)
    tree.links.new(shader.outputs[0], tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    if flat:
        mat.cycles.emission_sampling = 'NONE'
    return mat


def object_in_scene(data, matrix):
    obj = bpy.data.objects.new(data.name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = matrix
    return obj


def unit_sphere(white):
    mesh = bpy.data.meshes.new('Mannequin')
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0)
    bm.to_mesh(mesh)
    bm.free()
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.materials.append(white)
    return mesh


def floor_mark(base, accent, reach):
    # A fine ring locates the actor even in a seated pose; the wedge points +Y.
    verts, faces = [], []
    for i in range(64):
        angle = math.tau * i / 64
        for r in (.30, .34):
            verts.append((r * math.cos(angle), r * math.sin(angle), .007))
        j, k = 2 * i, 2 * ((i + 1) % 64)
        faces.append((j, j + 1, k + 1, k))
    n = len(verts)
    verts.extend([(-.12, reach, .008), (.12, reach, .008), (0, reach + .17, .008)])
    faces.append((n, n + 1, n + 2))
    mark = bpy.data.meshes.new('Facing')
    mark.from_pydata(verts, [], faces)
    mark.materials.append(accent)
    object_in_scene(mark, base)


def actor(row, sphere):
    # Layout measures clockwise from +Y: 0 = upstage, 90 = screen right.
    base = Matrix.Translation((row['x'], row['y'], row['z'])) @ Matrix.Rotation(-math.radians(row['angle']), 4, 'Z')
    pose = row['pose']
    accent = material('Swatch', row['color'], flat=True)
    floor_mark(base, accent, {'坐': .67, '躺': .94, '趴': .94, '蹲': .46}.get(pose, .37))
    if pose in ('躺', '趴'):
        # Centre the horizontal silhouette over the mark, head toward +Y.
        base = base @ Matrix.Translation((0, -.88, .19)) @ Matrix.Rotation(-math.pi / 2, 4, 'X')
        if pose == '躺':
            base = base @ Matrix.Rotation(math.pi, 4, 'Z')
        pose = '站'

    def part(center, radii, rotation=Matrix.Identity(4), colored=False):
        transform = base @ Matrix.Translation(center) @ rotation @ Matrix.Diagonal((*radii, 1))
        obj = object_in_scene(sphere, transform)
        if colored:
            obj.material_slots[0].link = 'OBJECT'
            obj.active_material = accent

    def segment(start, end, radius, depth=None):
        a, b = Vector(start), Vector(end)
        rotate = (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        part((a + b) / 2, (radius, depth or radius, (b - a).length / 2 + .045), rotate)

    hip, knee, ankle, shoulder, elbow, hand = POSES[pose]
    f, h = shoulder
    part((0, *hip), (.17, .12, .13))
    segment((0, *hip), (0, *shoulder), .19, .124)
    part((0, f, h - .015), (.235, .108, .094), colored=True)
    part((0, f, h + .08), (.071, .07, .11))
    part((0, f + .012, h + .225), (.121, .127, .151))
    part((0, f + .135, h + .216), (.036, .046, .039))  # nose
    for side in (-1, 1):
        leg, arm = .095 * side, .215 * side
        segment((leg, *hip), (leg, *knee), .089)
        part((leg, *knee), (.076, .076, .076))
        segment((leg, *knee), (leg, *ankle), .068)
        part((leg, ankle[0] + (-.06 if pose == '跪' else .054), .059), (.072, .126, .058))
        segment((arm, *shoulder), (arm, *elbow), .062)
        part((arm, *elbow), (.052, .052, .052))
        segment((arm, *elbow), (arm, *hand), .05)
        part((arm, *hand), (.05, .054, .07))


def frame(scene):
    # Fit all actual mesh bounds in camera space, including lying figures,
    # facing marks and elevated actors. X right, Y into the scene, no roll.
    bpy.context.view_layer.update()
    back = Vector((0, -.64, .77)).normalized()
    rotation = (-back).to_track_quat('-Z', 'Y').to_matrix()
    view = rotation.transposed()
    bounds = [view @ (obj.matrix_world @ Vector(corner))
              for obj in scene.objects if obj.type == 'MESH' for corner in obj.bound_box]
    lo = Vector(tuple(map(min, zip(*bounds))))
    hi = Vector(tuple(map(max, zip(*bounds))))
    span = hi - lo
    center = rotation @ ((lo + hi) / 2)
    aspect = scene.render.resolution_x / scene.render.resolution_y
    scale = max(span.x, span.y * aspect, 1.8) * 1.18
    camera = bpy.data.cameras.new('Orthographic')
    camera.type = 'ORTHO'
    camera.ortho_scale = scale
    camera.clip_end = 100 + 4 * (scale + span.z)
    position = center + back * (10 + scale + span.z)
    scene.camera = object_in_scene(camera, Matrix.Translation(position) @ rotation.to_4x4())
    return center, scale + span.z


def main():
    source, output = sys.argv[sys.argv.index('--') + 1:]
    with Path(source).open(encoding='utf-8') as stream:
        spec = json.load(stream)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 12
    scene.cycles.max_bounces = 1
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = spec['width'], spec['height']
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.dither_intensity = 0
    scene.render.use_stamp = False
    scene.view_settings.view_transform = 'Standard'
    background = next(node for node in scene.world.node_tree.nodes if node.type == 'BACKGROUND')
    background.inputs['Color'].default_value = (.57, .57, .57, 1)
    sphere = unit_sphere(material('Porcelain', '#F4F5F6'))
    for row in spec['actors']:
        actor(row, sphere)
    center, extent = frame(scene)
    ground = min(row['z'] for row in spec['actors'])
    bpy.ops.mesh.primitive_plane_add(size=6 * extent, location=(center.x, center.y, ground))
    bpy.context.object.data.materials.append(material('Studio', '#CAD0D6'))
    sun = bpy.data.lights.new('Soft key', 'SUN')
    sun.energy = 1.65
    sun.angle = .28
    direction = Vector((.46, .40, -1)).to_track_quat('-Z', 'Y')
    object_in_scene(sun, direction.to_matrix().to_4x4())
    scene.render.filepath = str(Path(output).absolute())
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()
