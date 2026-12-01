#!/usr/bin/env python3
"""Builds the game's people from the PixelLab character sheets in assets/peoplekit/:
  assets/people.png  every look and villager standing (front and side) and each look in its three gear outfits, 64px cells
  assets/walks.png   their six-frame side walk, for the story scenes (a separate sheet, so it loads only when a scene plays)
and writes the "art" line at the top of src/content/people.json, which the game reads.

The kit holds one sheet per character as PixelLab exports it (<key>.png + <key>.json: row 0 the eight rotations, the
next row the east walk):
  look-<look id>     each look a player can pick (the races and their looks are in classes.json "races")
  base-<race>        the race's own body, the one every look of that race and every outfit was drawn from
  outfit-<race>-<n>  that body in gear outfit n (1 leather, 2 mail, 3 plate)
  outfit-<look>-<n>  optional: a look drawn in its own outfit, used instead of the composite below
  folk-<villager>    the villagers

A look in an outfit is put together rather than drawn: the outfit's body below the neck, the look's own head above it,
and below the neck the base's colours swapped for the look's (skin, hair, beard), learned from where the look and the
base differ. That keeps one set of outfits per race instead of one per look.
Usage: python3 tools/compose_people.py"""
import json, os, re
from collections import Counter, defaultdict
from PIL import Image
ROOT = os.path.join(os.path.dirname(__file__), '..')
KIT = os.path.join(ROOT, 'assets', 'peoplekit')
CELL, COLS = 64, 16
NECK = {'human': 24, 'elf': 24, 'dwarf': 22, 'halfling': 26, 'orc': 24, 'tiefling': 24}   # rows above this come from the look
LEVELS = (1, 2, 3)

def sheet(key):
    p = os.path.join(KIT, key + '.png')
    if not os.path.exists(p): return None
    im = Image.open(p).convert('RGBA')
    lay = json.load(open(os.path.join(KIT, key + '.json')))['spritesheet']
    out = {'walk': []}
    for row in lay['rows']:
        r = row['row']
        if row['type'] == 'rotations':
            for i, d in enumerate(row['directions']): out[d] = im.crop((i * CELL, r * CELL, i * CELL + CELL, r * CELL + CELL))
        elif row.get('animation') == 'walking' and row.get('direction') == 'east' and not out['walk']:
            out['walk'] = [im.crop((i * CELL, r * CELL, i * CELL + CELL, r * CELL + CELL)) for i in range(row['frame_count'])]
    return out

def colour_map(base, look, neck):
    """base colour -> the look's colour, learned wherever the two are drawn at the same place: the face and head as well
    as the body, since that's where a tiefling's skin or a dwarf's beard mostly is (below the neck they often differ in
    shape, and learned only there, a purple tiefling kept the base's red hands and tail and every dwarf its red beard).
    A colour the outfit uses that wasn't learned but sits close to one that was follows it by the same shift."""
    pairs = defaultdict(Counter)
    bp, lp = base.load(), look.load()
    for y in range(CELL):
        for x in range(CELL):
            b, l = bp[x, y], lp[x, y]
            if b[3] > 200 and l[3] > 200: pairs[b[:3]][l[:3]] += 1
    out = {}
    for b, c in pairs.items():
        top, n = c.most_common(1)[0]
        if top != b and n >= 2 and n / sum(c.values()) >= 0.5: out[b] = top
    return out

def near(cmap, col, reach=22):
    """the mapping for a colour close to one that was learned: the same shift, kept in range"""
    best, d = None, reach * reach * 3
    for b in cmap:
        dd = sum((u - v) ** 2 for u, v in zip(b, col))
        if dd < d: best, d = b, dd
    if best is None: return None
    t = cmap[best]
    return tuple(max(0, min(255, c + (tt - bb))) for c, tt, bb in zip(col, t, best))

def compose(outfit, look, base, neck):
    im = outfit.copy()
    cmap = colour_map(base, look, neck)
    # only colours the base body is drawn in are recoloured (skin, hair, beard, tail): the armour keeps its own
    base_cols = {px[:3] for px in base.getdata() if px[3] > 200}
    p, lp = im.load(), look.load()
    for y in range(CELL):
        for x in range(CELL):
            if y < neck: p[x, y] = lp[x, y]
            elif p[x, y][3]:
                c = p[x, y][:3]
                m = cmap.get(c) or (near(cmap, c) if c in base_cols else None)
                if m: p[x, y] = m + (p[x, y][3],)
    return im

def main():
    classes = json.load(open(os.path.join(ROOT, 'src', 'content', 'classes.json')))
    people_src = os.path.join(ROOT, 'src', 'content', 'people.json')
    people = json.load(open(people_src))
    folk_ids = [v['id'] for v in people['villagers']] + ['saffi', 'tess']
    cells, walks, amap = [], [], {}
    def put(key, im): amap[key] = [0, len(cells) % COLS, len(cells) // COLS]; cells.append(im)
    def put_walk(key, frames):
        for f, im in enumerate(frames): amap[f'walk:{key}:{f}'] = [1, len(walks) % COLS, len(walks) // COLS]; walks.append(im)
    looks_done = []
    for race in classes.get('races', []):
        base = sheet('base-' + race['id'])
        for look in race.get('looks', []):
            L = sheet('look-' + look)
            if not L or 'south' not in L: continue
            put(f'face:{look}', L['south']); put(f'side:{look}', L['east'])
            if L['walk']: put_walk(f'face:{look}', L['walk']); amap[f'walkn:face:{look}'] = len(L['walk'])
            for n in LEVELS:
                own, O = sheet(f'outfit-{look}-{n}'), sheet(f'outfit-{race["id"]}-{n}')
                for d, tag in (('south', 's'), ('east', 'e')):
                    if own: im = own[d]
                    elif O and base: im = compose(O[d], L[d], base[d], NECK.get(race['id'], 24))
                    else: continue
                    put(f'fit:{look}:{n}:{tag}', im)
            looks_done.append(look)
    for vid in folk_ids:
        F = sheet('folk-' + vid)
        if not F or 'south' not in F: continue
        put(f'folk:{vid}', F['south']); put(f'side:folk:{vid}', F['east'])
        if F['walk']: put_walk(vid, F['walk']); amap[f'walkn:{vid}'] = len(F['walk'])
    for name, ims in (('people.png', cells), ('walks.png', walks)):
        out = Image.new('RGBA', (COLS * CELL, max(1, (len(ims) + COLS - 1) // COLS) * CELL))
        for i, im in enumerate(ims): out.alpha_composite(im, ((i % COLS) * CELL, (i // COLS) * CELL))
        out.save(os.path.join(ROOT, 'assets', name), optimize=True)
        print(name, out.size, len(ims), 'cells')
    text = open(people_src).read()
    line = '  "art": ' + json.dumps({'note': 'Cells in people.png (sheet 0) and walks.png (sheet 1), 64px, 16 a row: built by tools/compose_people.py from assets/peoplekit/.', 'cols': COLS, 'map': amap}, separators=(',', ':')) + ',\n'
    text = re.sub(r'^  "art": .*,\n', '', text, flags=re.M)
    text = text.replace('{\n', '{\n' + line, 1)
    json.loads(text)
    open(people_src, 'w').write(text)
    print(len(looks_done), 'looks,', sum(1 for k in amap if k.startswith('folk:')), 'villagers')

if __name__ == '__main__':
    main()
