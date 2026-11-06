"""Traces the chosen fairy-wren image into a layered SVG with movable parts: python trace_bird.py SRC OUT.svg"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageFilter

COLOURS = {  # flat colours of the generated bird, found by clustering
    "black": (20, 21, 25), "cream": (237, 217, 192), "blue": (47, 165, 253), "wing": (164, 143, 119),
    "tail": (3, 66, 132), "wingdark": (115, 99, 82), "legs": (64, 64, 64), "bg": (249, 242, 234),
    "eye": (184, 214, 234),
}
SCALE = 2  # trace at twice the size for smoother curves


def nearest(p):
    return min(COLOURS, key=lambda k: sum((a - b) ** 2 for a, b in zip(p, COLOURS[k])))


def trace(mask: Image.Image, tmp: Path, name: str) -> str:
    """potrace a 1-bit mask (white = shape) and return SVG path data in source pixel units."""
    big = mask.resize((mask.width * SCALE, mask.height * SCALE), Image.BICUBIC).filter(ImageFilter.GaussianBlur(SCALE))
    bw = big.point(lambda v: 0 if v > 127 else 255).convert("1")  # potrace traces black
    pbm = tmp / f"{name}.pbm"; bw.save(pbm)
    svg = subprocess.run(["potrace", str(pbm), "-s", "-o", "-", "--turdsize", "40", "--alphamax", "1.1",
                          "--opttolerance", "0.3", "-r", "72"], capture_output=True, text=True, check=True).stdout
    paths = " ".join(re.findall(r'<path d="([^"]+)"', svg))
    return paths


def main():
    src, out = sys.argv[1], Path(sys.argv[2])
    im = Image.open(src).convert("RGB")
    small = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)  # classify at 512 for speed
    labels = [nearest(p) for p in small.get_flattened_data()]
    W, H = small.size

    def mask(*names, grow=0):
        m = Image.new("L", (W, H)); m.putdata([255 if l in names else 0 for l in labels])
        m = m.filter(ImageFilter.MedianFilter(3))
        if grow:
            m = m.filter(ImageFilter.MaxFilter(2 * grow + 1))
        return m

    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        bird = [n for n in COLOURS if n != "bg"]
        parts = {
            "silhouette": mask(*[n for n in bird if n not in ("legs", "tail")]),
            "tail": mask("tail", grow=1),
            "legs": mask("legs", grow=1),
            "cream": mask("cream", grow=1),
            "wing": mask("wing", "wingdark", grow=1),
            "wingdark": mask("wingdark", grow=1),
            "blue": mask("blue", grow=1),
                    }
        # The grey is the beak, the eye ring and the legs: legs are the grey below the body's middle.
        grey = parts.pop("legs")
        sil = parts["silhouette"].getbbox()
        cut = sil[1] + (sil[3] - sil[1]) * 2 // 3
        legs = grey.copy(); legs.paste(0, (0, 0, W, cut))
        head = grey.copy(); head.paste(0, (0, cut, W, H))
        hb = head.getbbox()
        beak = head.copy(); beak.paste(0, (hb[0] + (hb[2] - hb[0]) // 3, 0, W, H))  # the beak is the left third
        ring = head.copy(); ring.paste(0, (0, 0, hb[0] + (hb[2] - hb[0]) // 3, H))
        parts["beak"], parts["ring"] = beak, ring
        # Split the legs into the two legs at the empty column nearest their middle.
        box = legs.getbbox()
        cols = [sum(legs.crop((x, box[1], x + 1, box[3])).get_flattened_data()) for x in range(box[0], box[2])]
        mid = box[0] + len(cols) // 2
        gaps = [x for x in range(box[0] + len(cols) // 4, box[2] - len(cols) // 4) if cols[x - box[0]] == 0]
        split = min(gaps, key=lambda x: abs(x - mid)) if gaps else mid
        left = legs.copy(); left.paste(0, (split, 0, W, H))
        right = legs.copy(); right.paste(0, (0, 0, split, H))
        d = {k: trace(v, tmp, k) for k, v in parts.items() if v.getbbox()}
        d["legL"], d["legR"] = trace(left, tmp, "legL"), trace(right, tmp, "legR")
        boxes = {k: v.getbbox() for k, v in {**parts, "legL": left, "legR": right}.items()}
        print("beak", boxes["beak"], "ring", boxes["ring"], "legs", legs.getbbox())

    # potrace output uses (x*10, y*-10) units under translate(0,H*SCALE) scale(.1,-.1); convert to source px.
    tf = f'transform="translate(0 {H}) scale({0.1 / SCALE} {-0.1 / SCALE})"'
    fill = {"silhouette": "#141519", "tail": "#034284", "cream": "#edd9c0", "wing": "#a48f77",
            "wingdark": "#736352", "blue": "#2fa5fd", "eye": "#eef6fb", "beak": "#404040", "ring": "#404040", "legL": "#404040", "legR": "#404040"}
    def g(k):
        return f'<path class="p-{k}" fill="{fill[k]}" {tf} d="{d[k]}"/>'
    wb, lb, rb, tb = boxes["wing"], boxes["legL"], boxes["legR"], boxes["tail"]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" data-hips="{lb[0]+(lb[2]-lb[0])//2},{lb[1]} {rb[0]+(rb[2]-rb[0])//2},{rb[1]}" data-shoulder="{wb[0]+(wb[2]-wb[0])*0.3:.0f},{wb[1]+(wb[3]-wb[1])*0.2:.0f}" data-tailbase="{tb[0]:.0f},{tb[3]:.0f}" data-beak="{boxes["beak"][2]},{(boxes["beak"][1]+boxes["beak"][3])//2}">
  <g class="tail">{g("tail")}</g>
  <g class="leg leg-l">{g("legL")}</g>
  <g class="leg leg-r">{g("legR")}</g>
  <g class="body">{g("silhouette")}{g("cream")}{g("blue")}{g("ring")}<g class="beak">{g("beak")}</g></g>
  <g class="wing">{g("wing")}{g("wingdark")}</g>
</svg>
'''
    out.write_text(svg)
    print("parts", {k: boxes[k] for k in boxes}, "split", split)


main()
