#!/usr/bin/env python3
"""Builds assets/lands.png: one painted piece of land per army region, each with its ten building plots cleared at fixed
places, from the region's ground tiles and scenery (assets/landkit/, drawn with PixelLab in the game's own colours).

Each land is laid on a 21x10 grid of 32px tiles and cropped by half a tile all round to 640x288:
  - the region's ground everywhere (the tileset's 'upper' terrain), a dirt road along the middle (its 'lower' one);
  - two rows of five plots, each a 3x3-tile square whose middle is cleared to bare earth (corner-matched Wang tiles,
    so every edge blends), at x = 16 + 128c, y = 16 or 176, 96px square. src/style.css places the tap squares there;
  - scenery from the region's own set scattered on the grass, never on a plot or the road.
Usage: python3 tools/compose_lands.py   (reads assets/landkit/, writes assets/lands.png)"""
import json, random, os
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..')
KIT = os.path.join(ROOT, 'assets', 'landkit')
REGIONS = ['marches', 'fells', 'weald', 'heights', 'reach']
T, COLS, ROWS = 32, 21, 10
PLOT_COLS = [1 + 4 * c for c in range(5)]
PLOT_ROWS = [1, 6]
ROAD_V = 5          # the road runs along this vertex row (between tile rows 4 and 5)

# Two regions reuse another's tiles, recoloured (their own drawn sets didn't separate plot from field): the Ashen Fells are
# the Weald burnt (moss to grey ash, roots to ember cracks, mud to scorched black) and the Red Moon Reach is the Marches
# under the red moon (grass to blood red, earth to bone dust, berries to embers)
import colorsys
def _hsv(p):
    r, g, b, a = p
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    return h * 360, s, v, a
def _rgb(h, s, v, a):
    r, g, b = colorsys.hsv_to_rgb((h % 360) / 360, max(0, min(1, s)), max(0, min(1, v)))
    return (round(r * 255), round(g * 255), round(b * 255), a)
def burn(p):
    h, s, v, a = _hsv(p)
    if a == 0: return p
    if 70 <= h <= 170 and s > .15: return _rgb(30, .06, .20 + v * .75, a)             # moss: grey ash
    if (h < 40 or h > 330) and s > .35 and v > .25: return _rgb(22, .9, min(1, v * 1.8), a)   # roots: ember cracks
    return _rgb(15, .25, v * .45, a)                                                    # mud: scorched black
def redmoon(p):
    h, s, v, a = _hsv(p)
    if a == 0: return p
    if 70 <= h <= 190 and s > .12: return _rgb(352, .7, .18 + v * 1.1, a)              # grass: blood red
    if (h < 15 or h > 340) and s > .5: return _rgb(40, .8, min(1, v * 1.3), a)          # berries: embers
    return _rgb(35, .14, .30 + v * .65, a)                                             # earth: bone dust
DERIVED = {'fells': ('weald', burn), 'reach': ('marches', redmoon)}

def tiles(region):
    src, fx = DERIVED.get(region, (region, None))
    sheet = Image.open(os.path.join(KIT, f'ts-{src}.png')).convert('RGBA')
    if fx: sheet.putdata([fx(sheet.getpixel((x, y))) for y in range(sheet.height) for x in range(sheet.width)])
    meta = json.load(open(os.path.join(KIT, f'ts-{src}.json')))
    by = {}
    for t in meta['tiles']:
        c = t['corners']; b = t['bounding_box']
        key = tuple(c[k] == 'lower' for k in ('NW', 'NE', 'SW', 'SE'))
        by.setdefault(key, []).append(sheet.crop((b['x'], b['y'], b['x'] + b['width'], b['y'] + b['height'])))
    return by

def plot_cells():
    cells = set()
    for c in PLOT_COLS:
        for r in PLOT_ROWS:
            for dx in range(3):
                for dy in range(3): cells.add((c + dx, r + dy))
    return cells

def land(region, props, rng):
    by = tiles(region)
    V = [[False] * (ROWS + 1) for _ in range(COLS + 1)]      # True = bare earth at this tile corner
    for c in PLOT_COLS:
        for r in PLOT_ROWS:
            for vx in (c + 1, c + 2):
                for vy in (r + 1, r + 2): V[vx][vy] = True
    for vx in range(COLS + 1): V[vx][ROAD_V] = True
    # a few worn patches in the margins, so the ground isn't a perfect pattern
    for _ in range(4):
        vx, vy = rng.choice([(rng.randrange(COLS + 1), rng.choice([0, ROWS])), (rng.choice([0, COLS]), rng.randrange(ROWS + 1))])
        V[vx][vy] = True
    im = Image.new('RGBA', (COLS * T, ROWS * T))
    for tx in range(COLS):
        for ty in range(ROWS):
            key = (V[tx][ty], V[tx + 1][ty], V[tx][ty + 1], V[tx + 1][ty + 1])
            im.alpha_composite(rng.choice(by[key]), (tx * T, ty * T))
    # scenery on the grass: never on a plot, never on the road
    # scenery only round the edge, so the plots and the road stay clear and easy to read
    busy = plot_cells() | {(x, y) for x in range(COLS) for y in (ROAD_V - 1, ROAD_V)}
    edge = lambda x, y: y in (0, ROWS - 1) or x in (0, COLS - 1)
    free = [(x, y) for x in range(COLS) for y in range(ROWS) if (x, y) not in busy and edge(x, y)]
    rng.shuffle(free)
    placed = []
    for (x, y) in free[:12]:
        p = rng.choice(props)
        ox, oy = rng.randint(-6, 6), rng.randint(-6, 4)
        if y == 0: oy = rng.randint(8, 12)            # the top row is half cropped: sit low in it
        if y == ROWS - 1: oy = rng.randint(-12, -8)   # the bottom row too: sit high
        if x == 0: ox = rng.randint(8, 12)
        if x == COLS - 1: ox = rng.randint(-12, -8)
        placed.append((y * T + oy, x * T + ox, p))
    for py, px, p in sorted(placed, key=lambda t: t[0]):       # back to front
        im.alpha_composite(p, (max(0, px), max(0, py)))
    return grade(im).crop((T // 2, T // 2, COLS * T - T // 2, ROWS * T - T // 2))

# The buildings are the heroes; the land carries them. Each land keeps its own colour and scenery, a step quieter than the
# plots: the ground is a little darker and softer, and each plot sits in a pool of light so what stands on it leads.
def grade(im):
    back = ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(0.85)).enhance(0.78)
    lit = ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(1.0)).enhance(1.0)
    mask = Image.new('L', im.size, 0)
    d = ImageDraw.Draw(mask)
    for c in PLOT_COLS:
        for r in PLOT_ROWS:
            cx, cy = (c + 1.5) * T, (r + 1.5) * T
            d.ellipse([cx - 1.45 * T, cy - 1.35 * T, cx + 1.45 * T, cy + 1.35 * T], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(12))
    return Image.composite(lit, back, mask)

def main():
    idx = json.load(open(os.path.join(KIT, 'props.json')))
    sheet = Image.open(os.path.join(KIT, 'props.png')).convert('RGBA')
    cell = lambda i: sheet.crop((i * 32, 0, i * 32 + 32, 32))
    out = None
    for n, region in enumerate(REGIONS):
        props = [cell(i) for i in idx[region] + idx['any']]
        img = land(region, props, random.Random(1000 + n))
        if out is None: out = Image.new('RGBA', (img.width, img.height * len(REGIONS)))
        out.alpha_composite(img, (0, n * img.height))
    out.convert('RGB').save(os.path.join(ROOT, 'assets', 'lands.png'), optimize=True)
    print('lands.png', out.size)

if __name__ == '__main__':
    main()
