#!/usr/bin/env python3
"""Builds assets/critters.png: the valley's farm animals, pets and gentle creatures as pictures, one 64px cell each.
The pictures are assets/critterkit/<kind>-<id>.png (kind: animal, pet or beast), drawn with PixelLab in the game's
Blood Moon colours. Each stands bottom-centre in its cell. It also writes the "art" line at the top of
src/content/bestiary.json ({n, map}, keyed "animal:chicken", "pet:dog", "beast:moss_sprite") so critter() finds each
cell; anything without a picture keeps its emoji. To change one, replace its png and rerun.
Usage: python3 tools/compose_critters.py"""
import json, os, re
from PIL import Image
ROOT = os.path.join(os.path.dirname(__file__), '..')
KIT = os.path.join(ROOT, 'assets', 'critterkit')
CELL = 64
files = sorted(f for f in os.listdir(KIT) if f.endswith('.png'))
keys = [f[:-4].replace('-', ':', 1) for f in files]
out = Image.new('RGBA', (CELL * len(files), CELL))
for n, f in enumerate(files):
    im = Image.open(os.path.join(KIT, f)).convert('RGBA')
    im = im.crop(im.getbbox() or (0, 0, im.width, im.height))
    if im.width > CELL or im.height > CELL:
        k = min(CELL / im.width, CELL / im.height); im = im.resize((max(1, int(im.width * k)), max(1, int(im.height * k))), Image.NEAREST)
    out.alpha_composite(im, (n * CELL + (CELL - im.width) // 2, CELL - im.height))
out.save(os.path.join(ROOT, 'assets', 'critters.png'), optimize=True)
src = os.path.join(ROOT, 'src', 'content', 'bestiary.json')
text = open(src).read()
line = '  "art": ' + json.dumps({'note': 'Cells in critters.png, 64px each, built by tools/compose_critters.py from assets/critterkit/.', 'n': len(keys), 'map': {k: i for i, k in enumerate(keys)}}, ensure_ascii=False) + ',\n'
text = re.sub(r'^  "art": .*,\n', '', text, flags=re.M)
text = text.replace('{\n', '{\n' + line, 1)
json.loads(text)
open(src, 'w').write(text)
print('critters.png', out.size, len(keys), 'pictures')
