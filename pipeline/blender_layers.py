"""A Blender scene of one square of Tashkent pulled apart into layers: 3D city, tree canopy and water, minutes on foot
to a school, census residents, streets and rail, buildings. The same six plates as "3D-слои" in the app.

Run with Blender (5.x), not with the system Python:
  blender -b --factory-startup --python pipeline/blender_layers.py -- [--size 1600] [--lat .. --lon ..] [--samples 40] [--no-render]

Reads the OpenStreetMap extracts in raw/osm_yangihayot (ODbL, © OpenStreetMap contributors) and the 90 m cells of the
app (app/data/tk/cells.json: residents, metres on foot to the nearest school, tree canopy) and writes
blender/tashkent_layers.blend (open it in Blender to turn the model) and blender/tashkent_layers.png.
Heights: the `height` tag, else `building:levels` x 3.1 m, else 4.5 m (16 m for apartment blocks without a tag).
"""
import json, math, os, sys
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'osm_yangihayot')
OUT = os.path.join(ROOT, 'blender')


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    o = {'size': 1600.0, 'lat': None, 'lon': None, 'samples': 40, 'render': True, 'w': 1500, 'h': 1900}
    i = 0
    while i < len(a):
        k = a[i]
        if k == '--no-render': o['render'] = False; i += 1; continue
        o[k[2:]] = float(a[i + 1]) if k in ('--size', '--lat', '--lon') else int(a[i + 1]); i += 2
    return o


O = args()
R = O['size'] / 2

# ---------- data ----------
def load(name):
    with open(os.path.join(RAW, name), encoding='utf-8') as f:
        return json.load(f)['elements']

def rings(e):
    """Outer rings of a way or a multipolygon relation, as lists of (lon, lat)."""
    if e['type'] == 'way':
        return [[(p['lon'], p['lat']) for p in e.get('geometry', [])]]
    return [[(p['lon'], p['lat']) for p in m.get('geometry', [])] for m in e.get('members', []) if m.get('role') != 'inner' and m.get('type') == 'way']

def height(t):
    for k in ('height', 'building:height'):
        try: return max(2.5, float(str(t[k]).replace('m', '').replace(',', '.').strip()))
        except Exception: pass
    try: return max(3.0, float(str(t['building:levels']).replace(',', '.')) * 3.1)
    except Exception: pass
    return 16.0 if t.get('building') in ('apartments', 'dormitory', 'residential') and t.get('building') != 'residential' else 4.5

bld_raw = load('buildings_bbox.json')
lay_raw = load('yangihayot_layers.json') + load('sergeli_layers.json')

# the square: unless given, the place with the most multi-storey buildings among well built-up squares
if O['lat'] is None:
    pts = []
    for e in bld_raw:
        b = e.get('bounds');
        if not b: continue
        pts.append(((b['minlon'] + b['maxlon']) / 2, (b['minlat'] + b['maxlat']) / 2, height(e.get('tags', {})) >= 15))
    lat0 = sum(p[1] for p in pts) / len(pts); kx = 111320 * math.cos(math.radians(lat0)); ky = 111320
    cell = 200.0; grid = {}
    for lon, lat, tall in pts:
        k = (int(lon * kx // cell), int(lat * ky // cell)); g = grid.setdefault(k, [0, 0]); g[0] += 1; g[1] += tall
    n = int(R // cell) + 1; best = None
    for (i, j) in list(grid):
        tot = tl = 0
        for di in range(-n, n + 1):
            for dj in range(-n, n + 1):
                g = grid.get((i + di, j + dj));
                if g: tot += g[0]; tl += g[1]
        score = tl * 6 + tot
        if tot >= 500 and (best is None or score > best[0]): best = (score, i, j, tot, tl)
    O['lon'] = (best[1] + 0.5) * cell / kx; O['lat'] = (best[2] + 0.5) * cell / ky
    print(f'square chosen: {O["lat"]:.5f}, {O["lon"]:.5f}  buildings {best[3]}, of them 15 m and taller {best[4]}')

LAT0, LON0 = O['lat'], O['lon']
KX, KY = 111320 * math.cos(math.radians(LAT0)), 111320
def xy(p): return ((p[0] - LON0) * KX, (p[1] - LAT0) * KY)

def clip_poly(poly):
    """Sutherland-Hodgman against the square."""
    def cut(pts, inside, cross):
        out = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]; ia, ib = inside(a), inside(b)
            if ia and ib: out.append(b)
            elif ia and not ib: out.append(cross(a, b))
            elif not ia and ib: out.append(cross(a, b)); out.append(b)
        return out
    def xcross(v):
        return lambda a, b: (v, a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]))
    def ycross(v):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]), v)
    for inside, cross in ((lambda p: p[0] >= -R, xcross(-R)), (lambda p: p[0] <= R, xcross(R)), (lambda p: p[1] >= -R, ycross(-R)), (lambda p: p[1] <= R, ycross(R))):
        if len(poly) < 3: return []
        poly = cut(poly, inside, cross)
    return poly

def clip_seg(a, b):
    """Liang-Barsky against the square."""
    t0, t1 = 0.0, 1.0; dx, dy = b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] + R), (dx, R - a[0]), (-dy, a[1] + R), (dy, R - a[1])):
        if p == 0:
            if q < 0: return None
            continue
        t = q / p
        if p < 0: t0 = max(t0, t)
        else: t1 = min(t1, t)
        if t0 > t1: return None
    return (a[0] + dx * t0, a[1] + dy * t0), (a[0] + dx * t1, a[1] + dy * t1)

def area2(p): return sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))
def tidy(ring):
    pts = [xy(p) for p in ring]
    if len(pts) > 1 and pts[0] == pts[-1]: pts.pop()
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) + abs(p[1] - out[-1][1]) > 0.05: out.append(p)
    return out

class Soup:
    """Vertices and faces of one mesh."""
    def __init__(self): self.v = []; self.f = []
    def prism(self, ring, h, z=0.0):
        if area2(ring) < 0: ring = ring[::-1]
        n = len(ring); b = len(self.v)
        self.v += [(x, y, z) for x, y in ring] + [(x, y, z + h) for x, y in ring]
        self.f.append(tuple(range(b + n, b + 2 * n)))
        self.f += [(b + i, b + (i + 1) % n, b + n + (i + 1) % n, b + n + i) for i in range(n)]
    def flat(self, ring, z):
        if area2(ring) < 0: ring = ring[::-1]
        b = len(self.v); self.v += [(x, y, z) for x, y in ring]; self.f.append(tuple(range(b, b + len(ring))))
    def ribbon(self, a, b, half, z):
        dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy)
        if L < 0.05: return 0.0
        ox, oy = -dy / L * half, dx / L * half
        self.flat([(a[0] - ox, a[1] - oy), (b[0] - ox, b[1] - oy), (b[0] + ox, b[1] + oy), (a[0] + ox, a[1] + oy)], z)
        return L
    def joint(self, p, half, z, k=10):
        self.flat([(p[0] + half * math.cos(2 * math.pi * i / k), p[1] + half * math.sin(2 * math.pi * i / k)) for i in range(k)], z)

bld, roads, rail, water, green = Soup(), Soup(), Soup(), Soup(), Soup()
n_bld = 0; tallest = 0.0
for e in bld_raw:
    b = e.get('bounds')
    if not b or xy((b['maxlon'], b['maxlat']))[0] < -R or xy((b['minlon'], b['minlat']))[0] > R or xy((b['maxlon'], b['maxlat']))[1] < -R or xy((b['minlon'], b['minlat']))[1] > R: continue
    h = height(e.get('tags', {})); hit = False
    for r in rings(e):
        p = clip_poly(tidy(r))
        if len(p) >= 3 and abs(area2(p)) > 8: bld.prism(p, h); hit = True
    if hit: n_bld += 1; tallest = max(tallest, h)

WIDE = {'motorway': 11, 'trunk': 11, 'primary': 10, 'secondary': 8, 'tertiary': 6.5, 'residential': 4, 'unclassified': 4, 'living_street': 3.5, 'service': 2.6}
GREEN = {'park', 'garden', 'grass', 'forest', 'meadow', 'recreation_ground', 'village_green', 'orchard', 'wood', 'scrub', 'cemetery', 'pitch', 'playground', 'allotments', 'farmland', 'vineyard'}
road_m = 0.0; seen = set()
for e in lay_raw:
    if e['id'] in seen: continue
    seen.add(e['id']); t = e.get('tags', {})
    for r in rings(e):
        pts = [xy(p) for p in r]
        if len(pts) < 2: continue
        hw = t.get('highway'); line = None
        if hw:
            if hw.endswith('_link'): hw = hw[:-5]
            half = WIDE.get(hw, 1.6); line = (roads, half, 0.5 + min(half, 11) * 0.03)
        elif t.get('railway') in ('rail', 'light_rail', 'subway', 'tram', 'narrow_gauge'): line = (rail, 2.2, 1.0)
        elif t.get('waterway') in ('river', 'canal', 'stream', 'drain', 'ditch'): line = (water, 7 if t['waterway'] in ('river', 'canal') else 2.6, 0.5)
        if line:
            soup, half, z = line
            for i in range(1, len(pts)):
                s = clip_seg(pts[i - 1], pts[i])
                if not s: continue
                L = soup.ribbon(s[0], s[1], half, z)
                if soup is roads: road_m += L
                if half >= 3.5 and abs(pts[i][0]) <= R and abs(pts[i][1]) <= R: soup.joint(pts[i], half, z)
            continue
        kind = t.get('natural') or t.get('leisure') or t.get('landuse')
        soup = water if t.get('natural') == 'water' or t.get('landuse') in ('reservoir', 'basin') else green if kind in GREEN else None
        if soup:
            p = clip_poly(tidy(r))
            if len(p) >= 3 and abs(area2(p)) > 20: soup.flat(p, 0.4 if soup is green else 0.6)

# the 90 m cells of the app: tree canopy, metres on foot to the nearest school, residents
CANOPY = ['#eef0e2', '#d3e0b8', '#a9c686', '#79a455', '#4a7a33']      # to 5, 12, 20, 30 per cent under crowns and above
ACCESS = ['#f6efe1', '#f0c9b3', '#e59a7b', '#c24b2c', '#8f2f17']      # to 5, 10, 15, 20 minutes on foot and above
POP = ['#e8edf1', '#c2d0dd', '#8ea7c0', '#56779e', '#2a4a73']         # to 50, 100, 200, 400 residents per hectare and above
NO_DATA = '#d5d0c4'
canopy = [Soup() for _ in CANOPY]; walk = [Soup() for _ in ACCESS] + [Soup()]; pop = [Soup() for _ in POP]
residents = 0; cells_path = os.path.join(ROOT, 'app', 'data', 'tk', 'cells.json')
if os.path.exists(cells_path):
    with open(cells_path, encoding='utf-8') as f: C = json.load(f)
    half = C.get('cell_m', 90) / 2
    for lon, lat, p, d, ca in zip(C['lon'], C['lat'], C['pop'], C['ds'], C['ca']):
        x, y = xy((lon, lat))
        if abs(x) > R + half or abs(y) > R + half: continue
        if abs(x) <= R and abs(y) <= R: residents += p
        cell = lambda g: clip_poly([(x - half + g, y - half + g), (x + half - g, y - half + g), (x + half - g, y + half - g), (x - half + g, y + half - g)])
        q = cell(0)
        if len(q) >= 3:
            canopy[0 if ca < 5 else 1 if ca < 12 else 2 if ca < 20 else 3 if ca < 30 else 4].flat(q, 0.2)
            walk[5 if d < 0 else 0 if d < 410 else 1 if d < 810 else 2 if d < 1210 else 3 if d < 1610 else 4].flat(q, 0.3)
        q = cell(6)
        if p >= 1 and len(q) >= 3: pop[0 if p < 41 else 1 if p < 81 else 2 if p < 162 else 3 if p < 324 else 4].prism(q, 5 + min(p, 420) * 0.5)
    print(f'cells: residents in the square {residents}')
print(f'buildings {n_bld} (tallest {tallest:.0f} m), streets {road_m / 1000:.1f} km, faces: roads {len(roads.f)}, rail {len(rail.f)}, water {len(water.f)}, green {len(green.f)}')

# ---------- scene ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def rgb(hx): return tuple(((int(hx[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)) + (1.0,)
def material(name, hx, rough=0.9):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    m.diffuse_color = rgb(hx)
    nt = m.node_tree; bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs['Base Color'].default_value = rgb(hx); bsdf.inputs['Roughness'].default_value = rough
    return m

M = {'card': material('Card', '#e4dfd3'), 'bld': material('Buildings', '#ffffff', 0.85), 'road': material('Streets', '#7d8792'), 'rail': material('Rail', '#2f3034'),
     'water': material('Water', '#6f9fd0', 0.35), 'green': material('Green', '#8fb46a'), 'ink': material('Ink', '#1d1d1b'), 'ink2': material('Ink grey', '#6b6a64')}

def mesh(name, soup, mat):
    me = bpy.data.meshes.new(name); me.from_pydata(soup.v, [], soup.f); me.update(); me.materials.append(mat); return me
MESH = {'bld': mesh('buildings', bld, M['bld']), 'road': mesh('streets', roads, M['road']), 'rail': mesh('rail', rail, M['rail']),
        'water': mesh('water', water, M['water']), 'green': mesh('green', green, M['green'])}
def classes(name, soups, colours):
    """One mesh for a set of classes, a material per class."""
    v, f, mi = [], [], []
    me = bpy.data.meshes.new(name)
    for k, (sp, hx) in enumerate(zip(soups, colours)):
        b = len(v); v += sp.v; f += [tuple(i + b for i in face) for face in sp.f]; mi += [k] * len(sp.f)
        me.materials.append(material(f'{name} {k + 1}', hx))
    me.from_pydata(v, [], f); me.update(); me.polygons.foreach_set('material_index', mi); return me
MESH['canopy'] = classes('tree canopy', canopy, CANOPY); MESH['walk'] = classes('minutes on foot', walk, ACCESS + [NO_DATA]); MESH['pop'] = classes('residents', pop, POP)
FLAT = {'road', 'rail', 'water', 'green', 'canopy', 'walk'}      # layers that lie on the card: they cast no shadow, so overlapping strips do not darken each other
card = Soup(); card.prism([(-R, -R), (R, -R), (R, R), (-R, R)], 14, -14)
MESH['card'] = mesh('card', card, M['card'])
MESH['card'].polygons.foreach_set('use_smooth', [False] * len(MESH['card'].polygons))

GAP = O['size'] * 0.34
num = lambda n: f'{n:,}'.replace(',', ' ')
PLATES = [   # from the bottom up, as on the diagram in the app
    ('3D city', f'{O["size"] / 1000:.1f} km square, all layers', ['green', 'water', 'road', 'rail', 'bld']),
    ('Tree canopy · water', 'share under crowns, parks, canals', ['canopy', 'green', 'water']),
    ('On foot to a school', 'light: under 5 min · dark: over 20 min', ['walk']),
    ('Residents', f'about {num(round(residents, -2))} people · census 2026', ['pop']),
    ('Streets · rail', f'{road_m / 1000:.0f} km of streets and paths', ['road', 'rail']),
    ('Buildings', f'{num(n_bld)} footprints with heights', ['bld']),
]
if not residents: PLATES = [pl for pl in PLATES if pl[2][0] not in ('canopy', 'walk', 'pop')]
col = bpy.data.collections.new('Tashkent layers'); scene.collection.children.link(col)
def put(name, me, z, parent=None):
    ob = bpy.data.objects.new(name, me); ob.location = (0, 0, z); col.objects.link(ob)
    if parent: ob.parent = parent; ob.location = (0, 0, 0)
    return ob
tops = []
for i, (title, sub, keys) in enumerate(PLATES):
    z = i * GAP; root = put(f'{i} {title}', MESH['card'], z); tops.append(z)
    for k in keys:
        if not len(MESH[k].polygons): continue
        ob = put(f'{i} {title} / {k}', MESH[k], z, root)
        if k in FLAT:
            try: ob.visible_shadow = False
            except Exception: pass

# camera: orthographic, from the south-east, 30 degrees above the horizon
H = (len(PLATES) - 1) * GAP
az, el = math.radians(-52), math.radians(30)
back = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))      # from the target towards the camera
cam_d = bpy.data.cameras.new('Camera'); cam_d.type = 'ORTHO'; cam_d.clip_end = 60000
cam = bpy.data.objects.new('Camera', cam_d); scene.collection.objects.link(cam); scene.camera = cam
cam.rotation_euler = (-back).to_track_quat('-Z', 'Y').to_euler()
bpy.context.view_layer.update()
right = cam.matrix_world.to_3x3() @ Vector((1, 0, 0)); up = cam.matrix_world.to_3x3() @ Vector((0, 1, 0))
corners = [Vector((sx * R, sy * R, 0)) for sx in (-1, 1) for sy in (-1, 1)]
ext_r = max(c.dot(right) for c in corners); ext_u = max(c.dot(up) for c in corners)
label_w = O['size'] * 0.62
view_w = 2 * ext_r + label_w; view_h = 2 * ext_u + H * up.z + tallest * up.z + O['size'] * 0.10
aspect = O['w'] / O['h']
cam_d.ortho_scale = max(view_w, view_h * aspect) * 1.08 if aspect >= 1 else max(view_h, view_w / aspect) * 1.08
target = Vector((0, 0, H / 2)) + right * (label_w / 2) + up * (tallest * up.z / 2)
cam.location = target + back * 20000

# names beside the plates, facing the camera
corner = max(corners, key=lambda c: c.dot(right))
def text(body, size, mat, at):
    cu = bpy.data.curves.new(body, 'FONT'); cu.body = body; cu.size = size; cu.align_x = 'LEFT'; cu.align_y = 'CENTER'; cu.materials.append(mat)
    ob = bpy.data.objects.new('label ' + body, cu); ob.rotation_euler = cam.rotation_euler; ob.location = at; col.objects.link(ob); return ob
for (title, sub, keys), z in zip(PLATES, tops):
    p = corner + Vector((0, 0, z)); s = O['size']
    dot = Soup(); dot.joint((0, 0), s * 0.007, 0, 16); dot.flat([(0, -s * 0.0012), (s * 0.05, -s * 0.0012), (s * 0.05, s * 0.0012), (0, s * 0.0012)], 0)
    lead = bpy.data.objects.new('leader ' + title, mesh('leader', dot, M['ink'])); lead.rotation_euler = cam.rotation_euler; lead.location = p + right * s * 0.03 + back * 30; col.objects.link(lead)
    text(title, s * 0.045, M['ink'], p + right * s * 0.10 + up * s * 0.012 + back * 30)
    text(sub, s * 0.026, M['ink2'], p + right * s * 0.10 - up * s * 0.030 + back * 30)

# the source line, bottom left of the picture
vw = cam_d.ortho_scale * (aspect if aspect < 1 else 1); vh = cam_d.ortho_scale * (1 if aspect < 1 else 1 / aspect)
cap = text('Tashkent, %.3f N %.3f E  ·  buildings, streets, water: © OpenStreetMap contributors  ·  cells: ShaharPulse' % (LAT0, LON0), O['size'] * 0.019, M['ink2'],
           target - right * (vw / 2 - O['size'] * 0.05) - up * (vh / 2 - O['size'] * 0.05) + back * 30)

# light: a low sun for long soft shadows and an even sky; the picture's background is the paper of the app
sun_d = bpy.data.lights.new('Sun', 'SUN'); sun_d.energy = 2.6; sun_d.angle = math.radians(5)
sun = bpy.data.objects.new('Sun', sun_d); scene.collection.objects.link(sun)
sun.rotation_euler = (Vector((0.55, 0.62, -0.56))).to_track_quat('-Z', 'Y').to_euler()
world = bpy.data.worlds.new('Paper'); scene.world = world
try: world.use_nodes = True
except Exception: pass
nt = world.node_tree; nt.nodes.clear()
outn = nt.nodes.new('ShaderNodeOutputWorld'); mix = nt.nodes.new('ShaderNodeMixShader'); lp = nt.nodes.new('ShaderNodeLightPath')
sky = nt.nodes.new('ShaderNodeBackground'); sky.inputs[0].default_value = (1, 1, 1, 1); sky.inputs[1].default_value = 0.42
paper = nt.nodes.new('ShaderNodeBackground'); paper.inputs[0].default_value = rgb('#ebe7de'); paper.inputs[1].default_value = 1.0
nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0]); nt.links.new(sky.outputs[0], mix.inputs[1]); nt.links.new(paper.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], outn.inputs[0])

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'; scene.cycles.samples = O['samples']; scene.cycles.max_bounces = 4; scene.cycles.use_denoising = True
try: scene.cycles.use_adaptive_sampling = True; scene.cycles.adaptive_threshold = 0.03
except Exception: pass
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = O['w'], O['h'], 100
scene.render.image_settings.file_format = 'PNG'
try: scene.view_settings.view_transform = 'Standard'
except Exception as e: print('view transform kept:', e)
scene['source'] = '© OpenStreetMap contributors (ODbL). Square centred at %.5f, %.5f' % (LAT0, LON0)

os.makedirs(OUT, exist_ok=True)
blend = os.path.join(OUT, 'tashkent_layers.blend'); png = os.path.join(OUT, 'tashkent_layers.png')
bpy.ops.wm.save_as_mainfile(filepath=blend)
print('saved', blend)
if O['render']:
    scene.render.filepath = png
    bpy.ops.render.render(write_still=True)
    print('rendered', png)
