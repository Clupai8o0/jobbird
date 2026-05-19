"""Remove the white background from nanobanana-generated clay illustrations,
compress, and emit transparent PNG + WebP for the landing page.

Usage:
    python scripts/process_clay_images.py [--raw DIR] [--out DIR]

The logo (filename starts with `logo`) gets an extra-aggressive shrink so it
ships tiny — favicon-friendly. Illustrations stay at a larger working size.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageFilter

WHITE_THRESHOLD = 240          # pixels brighter than this become candidates for transparency
EDGE_SOFTEN_THRESHOLD = 250    # pixels brighter than this get partial alpha (anti-aliasing)
ILLUSTRATION_MAX_PX = 800      # max side for full illustrations
LOGO_MAX_PX = 256              # max side for the logo PNG
LOGO_FAVICON_PX = 64           # tiny logo variant


def remove_white_bg(img: Image.Image) -> Image.Image:
    """Make near-white pixels transparent with a soft anti-aliased edge.

    A flood-fill from the four corners catches the actual background while
    leaving white *inside* the subject (teeth, highlights, paper) opaque.
    """
    img = img.convert("RGBA")
    w, h = img.size
    pixels = img.load()

    # Seed flood-fill from each corner; bucket of "background" coords grows
    # outward through near-white connected pixels only.
    background: set[tuple[int, int]] = set()
    stack: list[tuple[int, int]] = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]

    while stack:
        x, y = stack.pop()
        if (x, y) in background or not (0 <= x < w and 0 <= y < h):
            continue
        r, g, b, _ = pixels[x, y]
        if min(r, g, b) < WHITE_THRESHOLD:
            continue
        background.add((x, y))
        stack.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    # Hard-clear all flooded background pixels.
    for x, y in background:
        pixels[x, y] = (255, 255, 255, 0)

    # Soft edge: for pixels NOT in the background but very close to white,
    # taper alpha so edges don't get a hard halo.
    for y in range(h):
        for x in range(w):
            if (x, y) in background:
                continue
            r, g, b, a = pixels[x, y]
            brightness = min(r, g, b)
            if brightness >= EDGE_SOFTEN_THRESHOLD:
                # 250..255 → alpha 200..0 (mostly transparent halo)
                alpha = int((255 - brightness) * 40)
                pixels[x, y] = (r, g, b, min(a, alpha))

    return img


def trim_transparent(img: Image.Image, pad: int = 16) -> Image.Image:
    """Crop transparent borders, then add a small padding ring."""
    bbox = img.getbbox()
    if not bbox:
        return img
    cropped = img.crop(bbox)
    cw, ch = cropped.size
    padded = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
    padded.paste(cropped, (pad, pad), cropped)
    return padded


def resize_max(img: Image.Image, max_side: int) -> Image.Image:
    w, h = img.size
    if max(w, h) <= max_side:
        return img
    scale = max_side / max(w, h)
    return img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)


def save_compressed(img: Image.Image, out_path: Path) -> tuple[int, int]:
    """Save PNG (optimized) + WebP. Return (png_bytes, webp_bytes)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG", optimize=True, compress_level=9)
    webp_path = out_path.with_suffix(".webp")
    img.save(webp_path, format="WebP", quality=82, method=6)
    return out_path.stat().st_size, webp_path.stat().st_size


def process_one(src: Path, dst_dir: Path) -> None:
    name = src.stem
    is_logo = name.startswith("logo")

    img = Image.open(src)
    img = remove_white_bg(img)
    img = trim_transparent(img)

    if is_logo:
        # Main logo
        logo = resize_max(img, LOGO_MAX_PX)
        png_b, webp_b = save_compressed(logo, dst_dir / f"{name}.png")
        # Tiny favicon-style variant
        tiny = resize_max(img, LOGO_FAVICON_PX)
        tiny_path = dst_dir / f"{name}-tiny.png"
        tiny.save(tiny_path, format="PNG", optimize=True, compress_level=9)
        tiny_b = tiny_path.stat().st_size
        print(f"  {name:24s} png {png_b/1024:6.1f} KB  webp {webp_b/1024:6.1f} KB  tiny {tiny_b/1024:6.1f} KB")
    else:
        out = resize_max(img, ILLUSTRATION_MAX_PX)
        png_b, webp_b = save_compressed(out, dst_dir / f"{name}.png")
        print(f"  {name:24s} png {png_b/1024:6.1f} KB  webp {webp_b/1024:6.1f} KB")


def main() -> int:
    here = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", default=str(here / "landing/assets/raw"))
    parser.add_argument("--out", default=str(here / "landing/assets"))
    args = parser.parse_args()

    raw_dir = Path(args.raw)
    out_dir = Path(args.out)

    sources = sorted(raw_dir.glob("*.png"))
    if not sources:
        print(f"No PNGs found in {raw_dir}", file=sys.stderr)
        return 1

    print(f"Processing {len(sources)} images → {out_dir}")
    for src in sources:
        process_one(src, out_dir)
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
