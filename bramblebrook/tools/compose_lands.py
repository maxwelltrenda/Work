#!/usr/bin/env python3
"""Builds assets/lands.png: one piece of land per army region, each with its ten building plots cleared at fixed places,
from the region's ground tiles, scenery and landmarks (assets/landkit/, drawn with PixelLab in the game's own colours).

Laid out like a map with a frame (Max, after Kingdoms at War: "the edges are the art that adds but does not pull away"):
  - a calm open middle: the region's ground, a dirt road along it, and two rows of five plots, each a 3x3-tile square
    whose middle is cleared to bare earth (corner-matched Wang tiles, so every edge blends), lit a little;
  - a two-tile frame all round, thick with the region's own trees and rocks, at full colour;
  - a big landmark in three of the corners (a barrow hill, a volcanic crag, a sunken church, snowy peaks, a dragon skull).
The land is 23x12 tiles of 32px, 736x384. The plots sit at x = 64 + 128c, y = 64 or 224, 96px square: src/style.css
places the tap squares there (8.696% + 17.391% per column across, 16.667% + 41.667% per row down, 13.043% x 25%).
Usage: python3 tools/compose_lands.py   (reads assets/landkit/, writes assets/lands.png)"""
import json, random, os
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..')
KIT = os.path.join(ROOT, 'assets', 'landkit')
REGIONS = ['marches', 'fells', 'weald', 'heights', 'reach']
T, COLS, ROWS = 32, 23, 12
PLOT_COLS = [2 + 4 * c for c in range(5)]
PLOT_ROWS = [2, 7]
ROAD_V = 6          # the road runs along this vertex row (between tile rows 5 and 6)
BORDER = 2         # tiles of frame all round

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
    # the frame: the region's trees and rocks packed thick round the edge, a landmark in three corners
    fill = [props[i] for i in FRAME[region]]
    spots = []
    # its inner edge wanders, thinning out toward the middle, so it reads as woods and rocks rather than a picture frame
    wob = lambda: [rng.randint(-14, 10) for _ in range(64)]
    wl, wr, wt, wb = wob(), wob(), wob(), wob()
    for y in range(-8, ROWS * T, 15):
        for x in range(-8, COLS * T, 15):
            l, r = BORDER * T - 10 + wl[y // 15 % 64], (COLS - BORDER) * T - 22 - wr[y // 15 % 64]
            t, b = BORDER * T - 14 + wt[x // 15 % 64], (ROWS - BORDER) * T - 26 - wb[x // 15 % 64]
            depth = min(x - l, r - x, y - t, b - y)          # how far inside the edge: below 0 is in the frame
            if depth < 0 and rng.random() < 0.85 or 0 <= depth < 14 and rng.random() < 0.25:
                spots.append((y + rng.randint(-5, 5), x + rng.randint(-5, 5), rng.choice(fill)))
    marks = MARKS[region]
    # each landmark leans in over its corner plot: plain to see while the land is empty, tucked behind a building once built
    corners = [(6, 2), (COLS * T - 85 - 6, 2), (6, ROWS * T - 85 - 2), (COLS * T - 85 - 6, ROWS * T - 85 - 2)]
    skip = rng.randrange(4)
    big = [(cy, cx, landmark(marks[k])) for k, (cx, cy) in enumerate([c for n, c in enumerate(corners) if n != skip])]
    for py, px, p in sorted(spots, key=lambda t: t[0] + t[2].height) + big:   # the frame back to front, the landmarks on top
        im.alpha_composite(p, (px, py)) if px >= 0 and py >= 0 else paste_clipped(im, p, px, py)
    return grade(im)

def paste_clipped(im, p, x, y):
    cx, cy = max(0, -x), max(0, -y)
    im.alpha_composite(p.crop((cx, cy, p.width, p.height)), (max(0, x), max(0, y)))

# The buildings are the heroes and the frame is the art: the frame keeps its full colour, the open middle is a step
# calmer, and each plot sits in a little light.
def grade(im):
    calm = ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(0.78)).enhance(0.8)
    mask = Image.new('L', im.size, 255)
    d = ImageDraw.Draw(mask)
    d.rectangle([BORDER * T + 10, BORDER * T + 6, (COLS - BORDER) * T - 10, (ROWS - BORDER) * T - 6], fill=0)
    for c in PLOT_COLS:
        for r in PLOT_ROWS:
            cx, cy = (c + 1.5) * T, (r + 1.5) * T
            d.ellipse([cx - 1.3 * T, cy - 1.25 * T, cx + 1.3 * T, cy + 1.25 * T], fill=235)
    mask = mask.filter(ImageFilter.GaussianBlur(10))
    return Image.composite(im, calm, mask)

# which of each region's props make its frame (trees, rocks, hedges), and its three landmarks (cells of marks.png)
FRAME = {'marches': [8, 8, 6, 1, 0], 'fells': [12, 12, 16, 19, 21], 'weald': [30, 24, 24, 25, 28], 'heights': [37, 37, 38, 36, 46], 'reach': [48, 48, 54, 55, 49]}
MARKS = {'marches': [0, 1, 2], 'fells': [3, 4, 5], 'weald': [6, 7, 8], 'heights': [9, 10, 11], 'reach': [12, 13, 14]}
_marks = None
def landmark(i):
    global _marks
    if _marks is None: _marks = Image.open(os.path.join(KIT, 'marks.png')).convert('RGBA')
    return _marks.crop((i * 85, 0, i * 85 + 85, 85))

def main():
    sheet = Image.open(os.path.join(KIT, 'props.png')).convert('RGBA')
    props = [sheet.crop((i * 32, 0, i * 32 + 32, 32)) for i in range(sheet.width // 32)]
    out = None
    for n, region in enumerate(REGIONS):
        img = land(region, props, random.Random(1000 + n))
        if out is None: out = Image.new('RGBA', (img.width, img.height * len(REGIONS)))
        out.alpha_composite(img, (0, n * img.height))
    out.convert('RGB').save(os.path.join(ROOT, 'assets', 'lands.png'), optimize=True)
    print('lands.png', out.size)

if __name__ == '__main__':
    main()
