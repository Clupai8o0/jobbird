"""Renders an SVG to transparent PNGs with headless Chromium: python render_png.py SVG OUT.png:SIZE ..."""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

svg = Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    b = p.chromium.launch()
    for spec in sys.argv[2:]:
        out, size = spec.rsplit(":", 1)
        size = int(size)
        page = b.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
        page.set_content(f'<style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}')
        page.screenshot(path=out, omit_background=True)
        page.close()
    b.close()
