# 将整页截图切分为独立图标，并对绿幕做透明化（单色图标精确还原 alpha）
import os
from PIL import Image

BASE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(BASE, 'raw', 'full.png')
OUT = os.path.abspath(os.path.join(BASE, '..', 'miniprogram', 'images'))
os.makedirs(OUT, exist_ok=True)

img = Image.open(RAW).convert('RGB')
W, H = img.size
print('full size', W, H)

icons = ['tab-home', 'tab-home-on', 'tab-ops', 'tab-ops-on', 'tab-dev', 'tab-dev-on',
         'tab-svc', 'tab-svc-on', 'tab-me', 'tab-me-on', 'ic-search']
houses = ['house-0', 'house-1', 'house-2', 'house-3', 'house-4']

FG = {}
for name in icons:
    if name == 'ic-search':
        FG[name] = (108, 108, 112)
    elif name.endswith('-on'):
        FG[name] = (58, 122, 254)
    else:
        FG[name] = (142, 142, 147)

def ungreen(tile, fg):
    tile = tile.convert('RGB')
    out = Image.new('RGBA', tile.size)
    px, opx = tile.load(), out.load()
    for y in range(tile.size[1]):
        for x in range(tile.size[0]):
            r, g, b = px[x, y]
            alphas = []
            if fg[0] > 0: alphas.append(r / fg[0])
            if fg[2] > 0: alphas.append(b / fg[2])
            if fg[1] < 255: alphas.append((255 - g) / (255 - fg[1]))
            a = sum(alphas) / len(alphas) if alphas else 0
            a = max(0.0, min(1.0, a))
            opx[x, y] = (fg[0], fg[1], fg[2], int(round(a * 255)))
    return out

y = 0
for name in icons:
    tile = img.crop((0, y, 64, y + 64))
    ungreen(tile, FG[name]).save(os.path.join(OUT, name + '.png'))
    y += 64

img2 = Image.open(os.path.join(BASE, 'raw', 'houses.png')).convert('RGB')
y = 0
for name in houses:
    tile = img2.crop((0, y, 96, y + 96))
    tile.save(os.path.join(OUT, name + '.png'))
    y += 96
print('icons written to', OUT)
