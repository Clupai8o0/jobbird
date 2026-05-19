# jobbird — landing page

Static HTML/CSS/JS landing site for the open-source jobbird project. Designed
with the [`getdesign clay`](../landing/CLAY-DESIGN.md) creative-agency aesthetic
and 3D claymorphism illustrations generated locally with nanobanana, then
made transparent + compressed by `scripts/process_clay_images.py`.

## Local preview

```bash
cd landing
python3 -m http.server 4000
# open http://localhost:4000
```

## Deploy to Vercel

```bash
# from the repo root, deploy just this folder
cd landing
npx vercel deploy --prod
```

Vercel detects this as a static site automatically (no framework). The
`vercel.json` adds aggressive cache headers for `/assets/*` and standard
security headers everywhere else.

## Structure

```
landing/
  index.html            # Single page, semantic HTML
  styles.css            # Clay design tokens — light-mode only
  vercel.json           # Static deploy config + cache headers
  CLAY-DESIGN.md        # Design spec the page is built against
  assets/
    logo-bird.png/.webp       # Main logo (256px max side)
    logo-bird-tiny.png        # Favicon-sized
    illus-*.png/.webp         # 5 feature illustrations (transparent, 800px max)
    raw/                      # Original nanobanana outputs (white bg, ~1024×1024)
```

## Regenerating images

```bash
# 1. Generate via nanobanana MCP (or use already-saved raw/*.png)
# 2. Process: strips white background → transparent + compresses → png + webp
.venv/bin/python ../scripts/process_clay_images.py
```

The processor uses a corner-seeded flood-fill so white *inside* the subject
(teeth, paper, highlights) stays opaque while the surrounding canvas becomes
transparent with a softened edge.

## Theme

Light mode only. The landing page is the marketing surface and stays on the
cream-tinted clay canvas regardless of system preference. The dashboard inside
`/ui` has full light/dark theming.
