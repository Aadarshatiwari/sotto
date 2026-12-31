# Builds Sotto's emoji font: Microsoft's Fluent 3D pictures (MIT) in the bitmap font of Noto Color Emoji (OFL 1.1), which works on every Android version.
# What Fluent doesn't have, such as country flags, keeps Noto's picture. Needs fonttools, uharfbuzz, pillow and pngquant.
# Usage: python emoji.py <NotoColorEmoji.ttf, v2.051 or older> <clone of microsoft/fluentui-emoji> <out.ttf>
import glob, io, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from PIL import Image
base, fluent, out = sys.argv[1:4]; W, H, PIC = 136, 128, 122
TONES = {'1f3fb': 'Light', '1f3fc': 'Medium-Light', '1f3fd': 'Medium', '1f3fe': 'Medium-Dark', '1f3ff': 'Dark'}
font = TTFont(base); order = font.getGlyphOrder(); face = hb.Face(hb.Blob.from_file_path(base)); hf = hb.Font(face)
def glyph(seq):
    for s in (seq, [c for c in seq if c != 'fe0f']):
        b = hb.Buffer(); b.add_str(''.join(chr(int(c, 16)) for c in s)); b.guess_segment_properties(); hb.shape(hf, b)
        g = [order[i.codepoint] for i in b.glyph_infos if hf.get_glyph_h_advance(i.codepoint)]
        if len(g) == 1 and g[0] != '.notdef': return g[0]
todo, missing = {}, []
for d in sorted(glob.glob(fluent + '/assets/*/')):
    m = json.load(open(d + 'metadata.json'))
    for u in m.get('unicodeSkintones') or [m['unicode']]:
        seq = u.lower().split(); tones = {TONES[c] for c in seq if c in TONES}
        where = [d + '3D/*.png', d + 'Default/3D/*.png'] if not tones else [d + t + '/3D/*.png' for t in tones] if len(tones) == 1 else []
        pic = next((p for w in where for p in glob.glob(glob.escape(os.path.dirname(w)) + '/*.png')), None); g = glyph(seq)
        if pic and g: todo.setdefault(g, pic)
        else: missing.append(u)
def draw(pic):
    im = Image.open(pic).convert('RGBA').resize((PIC, PIC), Image.LANCZOS); c = Image.new('RGBA', (W, H)); c.paste(im, ((W - PIC) // 2, (H - PIC) // 2)); f = io.BytesIO(); c.save(f, 'PNG')
    return subprocess.run(['pngquant', '--strip', '--speed', '1', '--quality', '55-88', '-'], input=f.getvalue(), stdout=subprocess.PIPE, check=True).stdout
with ThreadPoolExecutor(6) as ex: pics = dict(zip(todo, ex.map(draw, todo.values())))
strike = font['CBDT'].strikeData[0]; n = 0
for g, png in pics.items():
    if g in strike:
        # The metrics come first: reading them loads the old glyph, which would put back the old picture.
        x = strike[g]; x.metrics.height, x.metrics.width, x.metrics.BearingX, x.metrics.BearingY, x.metrics.Advance = H, W, 0, 101, W; x.imageData = png; n += 1
# Digits, # and * are in the text font too, and Android would split a keycap such as 1\ufe0f\u20e3 between the two. Without them here the phone's own font draws keycaps whole.
KEYS = {0x23, 0x2A, 0x20E3, *range(0x30, 0x3A)}
for t in font['cmap'].tables:
    if t.format == 14: t.uvsDict = {v: [x for x in l if x[0] not in KEYS] for v, l in t.uvsDict.items()}
    else: t.cmap = {c: g for c, g in t.cmap.items() if c not in KEYS}
names = {1: 'Sotto Emoji', 3: 'Sotto Emoji 1', 4: 'Sotto Emoji', 6: 'SottoEmoji', 0: 'Font and flags: Copyright Google (OFL 1.1). Other pictures: Copyright Microsoft Corporation (MIT).'}
for r in font['name'].names:
    if r.nameID in names: r.string = names[r.nameID]
font.save(out)
saved = TTFont(out)['CBDT'].strikeData[0]; wrong = [g for g, png in pics.items() if g in saved and (saved[g].metrics.height, saved[g].imageData)[1] != png]
if wrong: sys.exit(f'{len(wrong)} pictures were not saved')
print(f'{n} pictures replaced, {len(strike) - n} kept, {len(missing)} not matched, {os.path.getsize(out) / 1e6:.1f} MB', missing[:6])
