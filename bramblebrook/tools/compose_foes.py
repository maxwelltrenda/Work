#!/usr/bin/env python3
"""Builds assets/foes.png: every monster in foes.json as one cell, 85px square, in foes.json order.
The pictures are assets/foekit/<foe id>.png, drawn with PixelLab in the game's Blood Moon colours: ordinary foes at 64px,
bosses at 85px. A 64px foe stands bottom-centre in its cell, so a boss reads bigger than the wolves beside it.
Every monster stands on the right of a fight and faces the party on the left, so a picture drawn facing right is
mirrored here (FACES_RIGHT). It also writes foes.json "art" ({n, map}) so the game finds each cell. To change a monster,
replace its png (and say here if it faces right) and rerun.
Usage: python3 tools/compose_foes.py"""
import json, os
from PIL import Image
ROOT = os.path.join(os.path.dirname(__file__), '..')
CELL = 85
FACES_RIGHT = {'bramble_wolf', 'moss_toad', 'goblin_hexer', 'barrow_wight', 'grave_crows', 'red_stag', 'pale_rider', 'red_moon_herald', 'mire_ogre'}
src = os.path.join(ROOT, 'src', 'content', 'foes.json')
data = json.load(open(src))
ids = [f for f in data['foes'] if os.path.exists(os.path.join(ROOT, 'assets', 'foekit', f + '.png'))]
out = Image.new('RGBA', (CELL * len(ids), CELL))
for n, f in enumerate(ids):
    im = Image.open(os.path.join(ROOT, 'assets', 'foekit', f + '.png')).convert('RGBA')
    box = im.getbbox() or (0, 0, im.width, im.height)
    im = im.crop(box)
    if f in FACES_RIGHT: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    out.alpha_composite(im, (n * CELL + (CELL - im.width) // 2, CELL - im.height - 1))
out.save(os.path.join(ROOT, 'assets', 'foes.png'), optimize=True)
data['art'] = {'note': 'Cells in foes.png, 85px each, built by tools/compose_foes.py from assets/foekit/.', 'n': len(ids), 'map': {f: n for n, f in enumerate(ids)}}
json.dump(data, open(src, 'w'), indent=1, ensure_ascii=False)
open(src, 'a').write('\n')
print('foes.png', out.size, len(ids), 'monsters')
