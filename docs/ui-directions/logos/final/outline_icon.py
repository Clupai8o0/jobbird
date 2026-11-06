"""Makes the outlined tab icon from fairywren.svg: a cream halo with round joins under the bird. python outline_icon.py REPO"""
import re
import sys
from pathlib import Path

repo = Path(sys.argv[1])
here = repo / "docs/ui-directions/logos/final"
svg = (here / "fairywren.svg").read_text()
inner = svg[svg.index(">") + 1:svg.rindex("</svg>")]
paths = re.findall(r'<path class="p-[^"]+" fill="[^"]+" (transform="[^"]+") d="([^"]+)"/>', svg)
CREAM, HALO = "#f7f5e8", 28  # halo width in view units (the path units are 1/20 of these)
halo = "".join(f'<path {t} d="{d}"/>' for t, d in paths)
out = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="64 114 384 384">'
       f'<g fill="{CREAM}" stroke="{CREAM}" stroke-width="{HALO * 20}" stroke-linejoin="round" stroke-linecap="round">{halo}</g>'
       f'{inner}</svg>\n')
(here / "fairywren-outlined.svg").write_text(out)
(repo / "web/public/favicon.svg").write_text(out)
print("wrote", len(out), "bytes")
