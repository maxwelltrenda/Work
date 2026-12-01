#!/usr/bin/env python3
"""Builds the village as a place (Max: "an actual village with actual buildings you click to upgrade"):
  assets/village.png   the ground: a clearing in the Marches with a plaza, lanes to every building and a lane south to
                       your farm, its pads cleared to earth, trees round the edge and a few village props about
  assets/vilbld.png    the eight village buildings, each drawn three times (humble, grown, grand) plus an empty plot,
                       64px cells, from assets/villagekit/ (drawn with PixelLab in the army buildings' style)
and writes core.json "villageArt": the grid, where each building stands, and which cell it shows at which stage.

The ground is COLS x ROWS tiles of 32px. Each building stands on its slot (left tile, top tile, width, height); the page
draws the building's cell for its level over that slot, so the layout lives in one place, here.
Usage: python3 tools/compose_village.py   (reads assets/landkit/ and assets/villagekit/, writes the two pictures)"""
import json, os, random, re
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
import compose_lands as L

ROOT = os.path.join(os.path.dirname(__file__), '..')
VK = os.path.join(ROOT, 'assets', 'villagekit')
T, COLS, ROWS = 32, 16, 13
CELL = 64
# where each building stands: (left tile, top tile, width, height). The Town Hall heads the plaza; the well is its middle.
SLOTS = {
    'hall': (6, 1, 4, 4), 'granary': (1, 1, 3, 3), 'market': (12, 1, 3, 3),
    'smithy': (1, 5, 3, 3), 'well': (7, 6, 2, 2), 'commons': (12, 5, 3, 3),
    'dock': (2, 9, 3, 3), 'shrine': (11, 9, 3, 3),
}
ORDER = ['hall', 'granary', 'well', 'market', 'smithy', 'dock', 'commons', 'shrine']   # the order they were drawn in
# villagekit files: A0-7 humble, A8-15 grown, B0-7 grand, B8 an empty plot, B9-15 props for the ground
PROPS = {'lamp': 9, 'board': 10, 'cart': 11, 'barrels': 12, 'banner': 13, 'flowers': 14, 'bench': 15}
# where the props stand (pixel centre-bottom on the ground)
PROP_AT = [('lamp', 6.2, 5.6), ('lamp', 10.0, 5.6), ('lamp', 6.2, 9.4), ('lamp', 10.0, 9.4), ('board', 5.2, 9.2), ('cart', 11.4, 4.6),
           ('barrels', 4.6, 7.9), ('banner', 5.3, 3.9), ('banner', 10.7, 3.9), ('flowers', 11.5, 8.2), ('bench', 9.4, 10.9), ('flowers', 4.4, 4.7)]

def kit(name):
    p = os.path.join(VK, name + '.png')
    if not os.path.exists(p): return None
    im = Image.open(p).convert('RGBA')
    if name == 'B9':   # the lamp post came with a pale halo round its lantern: keep the lantern's glow, drop the white
        im.putdata([(0, 0, 0, 0) if a and r > 170 and g > 170 and b > 170 and max(r, g, b) - min(r, g, b) < 40 else (r, g, b, a) for r, g, b, a in im.get_flattened_data()])
    return im

def ground(rng):
    by = L.tiles('marches')
    V = [[False] * (ROWS + 1) for _ in range(COLS + 1)]   # True = bare earth at this tile corner
    def dirt(xs, ys):
        for x in xs:
            for y in ys:
                if 0 <= x <= COLS and 0 <= y <= ROWS: V[x][y] = True
    for c, r, w, h in SLOTS.values(): dirt(range(c + 1, c + w), range(r + 1, r + h))   # each building's pad
    dirt(range(6, 11), range(5, 10))                       # the plaza round the well
    dirt([8], range(4, 6))                                 # hall to plaza
    dirt([3], range(3, 6)); dirt(range(3, 7), [5])         # granary
    dirt([13], range(3, 6)); dirt(range(10, 14), [5])      # seed exchange
    dirt(range(3, 7), [7]); dirt(range(10, 14), [7])       # smithy, commons
    dirt([8], range(9, ROWS + 1))                          # the lane south, home to your farm
    dirt(range(4, 13), [11])                               # dock and shrine
    im = Image.new('RGBA', (COLS * T, ROWS * T))
    for tx in range(COLS):
        for ty in range(ROWS):
            key = (V[tx][ty], V[tx + 1][ty], V[tx][ty + 1], V[tx + 1][ty + 1])
            im.alpha_composite(rng.choice(by[key]), (tx * T, ty * T))
    return im

POND = [(1.9, 11.6, 2.5, 1.7), (0.4, 10.6, 1.4, 1.6), (3.8, 12.4, 1.6, 1.0), (0.6, 12.3, 1.6, 1.2)]   # ellipses (cx, cy, rx, ry), tiles
def in_pond(x, y, pad=0.0):
    return any(((x - cx) / (rx + pad)) ** 2 + ((y - cy) / (ry + pad)) ** 2 <= 1 for cx, cy, rx, ry in POND)

def pond(im, rng):
    """A dark pond in the south-west corner for the fishing dock to stand in: a muddy shore, black-blue water, a few
    ripples catching the moon. Drawn at half size and doubled, so it has the same chunky pixels as the tiles."""
    W, H = COLS * T // 2, ROWS * T // 2
    lay = Image.new('RGBA', (W, H))
    px = lay.load()
    for y in range(H):
        for x in range(W):
            tx, ty = x * 2 / T, y * 2 / T
            if in_pond(tx, ty): px[x, y] = (18, 30, 40, 255) if (x + y) % 7 else (22, 36, 48, 255)
            elif in_pond(tx, ty, 0.16): px[x, y] = (46, 34, 24, 255)
    for _ in range(40):   # ripples
        x, y = rng.randrange(W), rng.randrange(H)
        if in_pond(x * 2 / T, y * 2 / T, -0.25) and in_pond((x + 3) * 2 / T, y * 2 / T, -0.25):
            for k in range(rng.choice((2, 3, 4))): px[x + k, y] = (70, 96, 112, 255)
    im.alpha_composite(lay.resize((W * 2, H * 2), Image.NEAREST))

def frame(im, props, rng):
    """Trees and hedges round the clearing, thick at the edge and thinning in; never over a building's slot or the lanes."""
    fill = [props[i] for i in L.FRAME['marches']]
    keep = set()
    for c, r, w, h in SLOTS.values():
        for x in range(c, c + w):
            for y in range(r - 1, r + h): keep.add((x, y))
    for y in range(9, ROWS): keep.add((7, y)); keep.add((8, y))
    spots = []
    for y in range(-10, ROWS * T, 14):
        for x in range(-10, COLS * T, 14):
            depth = min(x, COLS * T - 32 - x, y + 6, ROWS * T - 34 - y)
            tile = ((x + 16) // T, (y + 24) // T)
            if tile in keep or in_pond((x + 16) / T, (y + 28) / T, 0.3): continue
            if depth < 20 and rng.random() < 0.8 or depth < 44 and rng.random() < 0.18:
                spots.append((y + rng.randint(-4, 4), x + rng.randint(-4, 4), rng.choice(fill)))
    for py, px, p in sorted(spots, key=lambda t: t[0]):
        L.paste_clipped(im, p, px, py)

def place_props(im):
    for name, tx, ty in PROP_AT:
        p = kit(f'B{PROPS[name]}')
        if p is None: continue
        p = p.crop(p.getbbox() or (0, 0, p.width, p.height))
        s = 34 / max(p.width, p.height)
        p = p.resize((max(1, round(p.width * s)), max(1, round(p.height * s))), Image.NEAREST)
        L.paste_clipped(im, p, round(tx * T - p.width / 2), round(ty * T - p.height))

def grade(im):
    """The frame keeps its colour; the clearing is a step calmer and each building's pad sits in a little light."""
    calm = ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(0.8)).enhance(0.82)
    mask = Image.new('L', im.size, 255)
    d = ImageDraw.Draw(mask)
    d.rectangle([T, T // 2, (COLS - 1) * T, (ROWS - 1) * T + T // 2], fill=0)
    for c, r, w, h in SLOTS.values():
        cx, cy = (c + w / 2) * T, (r + h / 2) * T
        d.ellipse([cx - w * 0.55 * T, cy - h * 0.5 * T, cx + w * 0.55 * T, cy + h * 0.55 * T], fill=230)
    return Image.composite(im, calm, mask.filter(ImageFilter.GaussianBlur(9)))

def canopy(props, rng):
    """The foreground: dark tree tops crowding in round the edges, drawn big and near, clear in the middle. The page sets
    it a little larger than the scene and moves it a little differently as you scroll, so the village sits back in depth."""
    W, H = COLS * T, ROWS * T
    fg = Image.new('RGBA', (W, H))
    trees = [props[i] for i in (8, 6, 1, 0)]
    spots = []
    for k in range(56):
        side = rng.random()
        if side < 0.3: x, y = rng.uniform(-40, W), rng.uniform(-60, -10)          # top
        elif side < 0.55: x, y = rng.uniform(-40, W), rng.uniform(H - 46, H + 6)   # bottom (fewer: the lane runs out that way)
        elif side < 0.78: x, y = rng.uniform(-60, -10), rng.uniform(-40, H)        # left
        else: x, y = rng.uniform(W - 50, W + 10), rng.uniform(-40, H)              # right
        spots.append((y, x, rng.choice(trees), rng.choice((3, 3, 4))))
    for y, x, t, k in sorted(spots):
        big = t.resize((t.width * k, t.height * k), Image.NEAREST)
        dark = ImageEnhance.Brightness(ImageEnhance.Color(big).enhance(0.7)).enhance(0.55)
        L.paste_clipped(fg, dark, round(x), round(y))
    return fg

def sheet():
    """The buildings: three stages each, then the empty plot. A cell is the drawing trimmed and set on its bottom edge."""
    cells, out = {}, []
    for k, b in enumerate(ORDER):
        cells[b] = [len(out), len(out) + 1, len(out) + 2]
        out += [kit(f'A{k}'), kit(f'A{k + 8}'), kit(f'B{k}')]
    plot = len(out); out.append(kit('B8'))
    im = Image.new('RGBA', (CELL * len(out), CELL))
    for i, p in enumerate(out):
        if p is None: continue
        p = p.crop(p.getbbox() or (0, 0, p.width, p.height))
        s = min(CELL / p.width, CELL / p.height, 1)
        if s < 1: p = p.resize((max(1, round(p.width * s)), max(1, round(p.height * s))), Image.NEAREST)
        im.alpha_composite(p, (i * CELL + (CELL - p.width) // 2, CELL - p.height))
    return im, cells, plot, len(out)

def main():
    rng = random.Random(77)
    sh = Image.open(os.path.join(L.KIT, 'props.png')).convert('RGBA')
    props = [sh.crop((i * 32, 0, i * 32 + 32, 32)) for i in range(sh.width // 32)]
    im = ground(rng)
    pond(im, rng)
    frame(im, props, rng)
    place_props(im)
    im = grade(im)
    im.convert('RGB').save(os.path.join(ROOT, 'assets', 'village.png'), optimize=True)
    canopy(props, random.Random(5)).save(os.path.join(ROOT, 'assets', 'village-fg.png'), optimize=True)
    bl, cells, plot, n = sheet()
    bl.save(os.path.join(ROOT, 'assets', 'vilbld.png'), optimize=True)
    lights = [[round(x, 2), round(y - 0.9, 2)] for name, x, y in PROP_AT if name == 'lamp']   # where the lanterns hang, for their glow
    art = {'cols': COLS, 'rows': ROWS, 'n': n, 'plot': plot, 'slots': {k: list(v) for k, v in SLOTS.items()}, 'cells': cells, 'lights': lights}
    p = os.path.join(ROOT, 'src', 'content', 'core.json')
    s = open(p).read()
    line = '  "villageArt": ' + json.dumps(art) + ',\n'
    s = re.sub(r'  "villageArt": .*,\n', lambda m: line, s) if '"villageArt"' in s else s.replace('{\n', '{\n' + line, 1)
    json.loads(s)
    open(p, 'w').write(s)
    print('village.png', im.size, 'vilbld.png', bl.size)

if __name__ == '__main__':
    main()
