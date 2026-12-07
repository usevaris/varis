"""Generates README art in the editorial-website style: a banner and a section
rule, light and dark, with all text outlined so GitHub renders the brand fonts.

python3 readme_art.py <out-dir> "<title>" "<line 1>" ["<line 2>"] --source "a" --source "b" --number 01

Writes banner-light.svg, banner-dark.svg, rule-light.svg, and rule-dark.svg.
Needs fontTools (pip install fonttools). See README.md in this folder.
"""
import argparse, math, os, random
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

BRAND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = {
    "display": f"{BRAND}/04-fonts/GeologicaDisplay-Medium.ttf",
    "text": f"{BRAND}/04-fonts/GeologicaText-Regular.ttf",
    "mono": f"{BRAND}/04-fonts/JetBrainsMono-Regular.ttf",
}
MARK = "M24.781 40.065L0.000 64.846L15.284 80.130L55.350 40.065L15.284 0.000L0.000 15.284ZM75.219 59.935L100.000 35.154L84.716 19.870L44.650 59.935L84.716 100.000L100.000 84.716Z"

THEMES = {
    "light": dict(page="#f2f2f0", ink="#15140f", body="#15140f", body_opacity=0.82, muted="#6a6862",
                  line="#e4e3df", tick="#a8a59e", tick_strong="#86837c", accent="#ff5b14"),
    "dark": dict(page="#0d0c09", ink="#f2f2f0", body="#f2f2f0", body_opacity=0.82, muted="#a8a59e",
                 line="#2a2924", tick="#4f4d48", tick_strong="#6a6862", accent="#ff5b14"),
}

# Geometry, in banner units (1600 wide), from the layout's reference inputs at 16 units per rem.
W, H = 1600, 520
FRAME_L, FRAME_R = 40, 1560
SIDEBAR = FRAME_L + 208            # 13rem
NUMBERS = SIDEBAR + 56             # 3.5rem
SOURCES = FRAME_R - 264            # 16.5rem
PAD = 48                           # 3rem
TEXT_L = NUMBERS + PAD
TICK = 10                          # short tick, 0.625rem
TICK_LONG = 20                     # long tick, 1.25rem
SPACE_TOP = 112

_fonts = {}

def text_path(kind, text, x, baseline, size, tracking=0.0):
    font = _fonts.setdefault(kind, TTFont(FONTS[kind]))
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = size / font["head"].unitsPerEm
    pen = SVGPathPen(glyphs)
    cursor = x
    for ch in text:
        name = cmap.get(ord(ch))
        if name is None:
            continue
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, baseline)))
        cursor += glyphs[name].width * scale + tracking * size
    return pen.getCommands(), cursor - x

def vline(x, y1, y2, t, ticks=True):
    out = [f'<path d="M{x} {y1}V{y2}" stroke="{t["line"]}"/>']
    if ticks:
        for y in (y1, y2):
            out.append(f'<path d="M{x - TICK / 2} {y}H{x + TICK / 2}" stroke="{t["tick"]}"/>')
    return out

def glyph_field(x0, y0, x1, y1, t, seed=7):
    """A still frame of the glyph field: faint accent dashes on a grid, pulled
    into a gravity well, brighter and stretched near its centre."""
    rnd = random.Random(seed)
    cx, cy = x0 + (x1 - x0) * 0.62, y0 + (y1 - y0) * 0.55
    core, pull = 120.0, 20.0
    by_opacity = {}
    cell_x, cell_y = 9.0, 13.0
    y = y0 - 20
    row = 0
    while y < y1 + 20:
        x = x0 - 20 + (cell_x / 2 if row % 2 else 0)
        while x < x1 + 20:
            dx, dy = cx - x, cy - y
            d = math.hypot(dx, dy) or 1
            g = math.exp(-(d * d) / (2 * core * core))
            sway = math.sin(x * 0.013 + y * 0.021) * 1.6
            px = x + dx / d * pull * g * min(1, d / core) + sway
            py = y + dy / d * pull * g * min(1, d / core)
            if x0 <= px <= x1 and y0 <= py <= y1:
                toward = math.atan2(dy, dx)
                if toward > math.pi / 2: toward -= math.pi
                if toward < -math.pi / 2: toward += math.pi
                angle = toward * g * 0.7 + math.sin(y * 0.05 + x * 0.004) * 0.12
                length = 4.2 * (1 + 0.6 * g)
                op = round(min(0.95, 0.16 + 0.07 * rnd.random() + 0.6 * g) * 10) / 10
                ex, ey = math.cos(angle) * length / 2, math.sin(angle) * length / 2
                by_opacity.setdefault(op, []).append(f"M{px - ex:.1f} {py - ey:.1f}L{px + ex:.1f} {py + ey:.1f}")
            x += cell_x
        y += cell_y
        row += 1
    return [f'<path d="{"".join(segs)}" stroke="{t["accent"]}" stroke-opacity="{op}" stroke-linecap="square" stroke-width="1.6"/>'
            for op, segs in sorted(by_opacity.items())]

def banner(theme, title, lines, sources, number):
    t = THEMES[theme]
    heading_size, heading_lead = 64, 1.12
    body_size, body_lead = 25, 1.62
    small = 17
    top = SPACE_TOP
    heading_base = top + heading_size * 0.9
    out = [f'<rect width="{W}" height="{H}" fill="{t["page"]}"/>', '<g stroke-width="1" fill="none">']
    for x in (FRAME_L, SIDEBAR, NUMBERS, SOURCES, FRAME_R):
        out += vline(x, 0, H, t, ticks=False)
    # Long content-start ticks, on the number line and (the section has sources) the sources line.
    for x in (NUMBERS, SOURCES):
        tick_bottom = top - 4
        out.append(f'<path d="M{x - TICK_LONG / 2} {tick_bottom}H{x + TICK_LONG / 2}" stroke="{t["tick_strong"]}"/>')
    out.append("</g>")

    out.append(f'<path transform="translate({FRAME_L + 32} {top}) scale(0.4)" d="{MARK}" fill="{t["ink"]}"/>')

    # The number and first source centre on the heading's first line.
    centre = heading_base - heading_size * 0.36
    d, _ = text_path("text", number, SIDEBAR + 16, centre + small * 0.36, small)
    out.append(f'<path d="{d}" fill="{t["muted"]}"/>')
    d, _ = text_path("display", title, TEXT_L, heading_base, heading_size, -0.02)
    out.append(f'<path d="{d}" fill="{t["ink"]}"/>')
    y = heading_base + heading_size * (heading_lead - 0.9) + 36 + body_size
    for line in lines:
        d, _ = text_path("text", line, TEXT_L, y, body_size)
        out.append(f'<path d="{d}" fill="{t["body"]}" fill-opacity="{t["body_opacity"]}"/>')
        y += body_size * body_lead
    sy = centre + small * 0.36
    for i, source in enumerate(sources, 1):
        d, _ = text_path("text", str(i), SOURCES + 16, sy, small)
        out.append(f'<path d="{d}" fill="{t["muted"]}"/>')
        d, _ = text_path("text", source, SOURCES + 34, sy, small)
        out.append(f'<path d="{d}" fill="{t["muted"]}"/>')
        sy += small * 1.5 * 1.6

    # A bleed card: halfway into the number margin, 15% into the sources margin.
    card_top, card_bottom = y + 10, H - 56
    left = TEXT_L - (PAD + 28)
    right = SOURCES - PAD + (PAD + 0.15 * 264)
    out.append(f'<rect x="{left}" y="{card_top}" width="{right - left}" height="{card_bottom - card_top}" fill="{t["page"]}" stroke="{t["line"]}"/>')
    out.append(f'<svg x="{left + 1}" y="{card_top + 1}" width="{right - left - 2}" height="{card_bottom - card_top - 2}" overflow="hidden">')
    out += [s.replace('M', 'M', 1) for s in glyph_field(0, 0, right - left - 2, card_bottom - card_top - 2, t)]
    out.append("</svg>")
    # Section foot.
    out.append(f'<path d="M{SIDEBAR} {H - 0.5}H{FRAME_R}" stroke="{t["line"]}"/>')
    return wrap(W, H, out, title)

def rule(theme):
    t = THEMES[theme]
    h = 24
    out = ['<g stroke-width="1" fill="none">', f'<path d="M{FRAME_L} {h / 2}H{FRAME_R}" stroke="{t["line"]}"/>']
    for x in (FRAME_L, SIDEBAR, NUMBERS, SOURCES, FRAME_R):
        out.append(f'<path d="M{x} {h / 2 - TICK / 2}V{h / 2 + TICK / 2}" stroke="{t["tick"]}"/>')
    out.append("</g>")
    return wrap(W, h, out, "")

def wrap(w, h, body, label):
    aria = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" {aria}>' + "".join(body) + "</svg>\n"

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("out")
    p.add_argument("title")
    p.add_argument("lines", nargs="+")
    p.add_argument("--source", action="append", default=[])
    p.add_argument("--number", default="01")
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for theme in THEMES:
        with open(f"{a.out}/banner-{theme}.svg", "w") as f:
            f.write(banner(theme, a.title, a.lines, a.source, a.number))
        with open(f"{a.out}/rule-{theme}.svg", "w") as f:
            f.write(rule(theme))
