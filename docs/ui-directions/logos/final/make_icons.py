"""Makes the jobbird icons from one generated fairy-wren image: python make_icons.py SRC REPO"""
import sys
from PIL import Image, ImageDraw, ImageFilter
src_path, repo = sys.argv[1], sys.argv[2]
src = Image.open(src_path).convert("RGBA")
key = (255, 0, 255, 255)
work = src.copy()
for c in [(0, 0), (src.width - 1, 0), (0, src.height - 1), (src.width - 1, src.height - 1)]:
    ImageDraw.floodfill(work, c, key, thresh=40)
px = work.load(); out = src.copy(); po = out.load()
for y in range(src.height):
    for x in range(src.width):
        if px[x, y] == key:
            po[x, y] = (0, 0, 0, 0)
bird = out.crop(out.getbbox())
def fit(size, pad, bg=None):
    canvas = Image.new("RGBA", (size, size), bg or (0, 0, 0, 0))
    inner = int(size * (1 - 2 * pad)); b = bird.copy(); b.thumbnail((inner, inner), Image.LANCZOS)
    canvas.alpha_composite(b, ((size - b.width) // 2, (size - b.height) // 2))
    return canvas
F = f"{repo}/docs/ui-directions/logos/final/"
fit(1024, .02).save(F + "fairywren-mark.png")
app = fit(1024, .12, (247, 245, 232, 255)); app.save(F + "app-icon-1024.png")
for s in (512, 256, 128, 64, 32, 16):
    app.resize((s, s), Image.LANCZOS).save(F + f"app-icon-{s}.png")
def outlined(size, pad):
    """Bird with a cream outline, so the black body and dark tail show on dark tab bars too."""
    big = fit(size * 8, pad + .03)
    ring = big.getchannel("A").filter(ImageFilter.MaxFilter(2 * (size // 16) * 4 + 1))
    base = Image.new("RGBA", big.size, (247, 245, 232, 0)); base.putalpha(ring)
    base.alpha_composite(big)
    return base.resize((size, size), Image.LANCZOS)
outlined(64, .0).save(f"{repo}/web/public/favicon.png")
outlined(32, .0).save(F + "favicon-32.png"); outlined(16, .0).save(F + "favicon-16.png")
fit(180, .1, (247, 245, 232, 255)).save(f"{repo}/web/public/apple-touch-icon.png")
print("bird", bird.size)
