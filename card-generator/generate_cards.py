"""
Turnabout Auction card generator.

Draws one PNG per artefact, in the "5a" style (era cap, set band with emblem,
value coin, keyword ribbons, card text), in English and French.

Usage (from this folder):
    python generate_cards.py --input artefacts.json
    python generate_cards.py --input "C:/path/to/vault/Cards"

The input is either a JSON file (a list of artefacts, see artefacts.json) or a
folder of Obsidian card notes (every .md file under it, read from its
properties). Only Pillow is needed:  pip install pillow
"""
import argparse
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent

# ---------------------------------------------------------------------------
# Layout, in design units. One unit = one pixel of a 260 x 320 card
# (twice the 130 x 160 playingcards.io size). --scale multiplies everything.
# ---------------------------------------------------------------------------
CARD_W, CARD_H, RADIUS = 260, 320, 14
PAD = 14                     # left/right padding of the text area
CAP_H = 22                   # era cap
BAND_H = 66                  # set band
COIN_D, COIN_RING = 52, 4    # value coin
COIN_RIGHT, COIN_TOP = 12, 64
NAME_TOP_GAP, NAME_RIGHT_PAD, NAME_SIZE, NAME_LH = 12, 72, 16.5, 1.15
BODY_GAP = 10                # between name and ribbons/text
RIBBON_SIZE, RIBBON_PAD_L, RIBBON_PAD_R, RIBBON_PAD_V, RIBBON_NOTCH, RIBBON_GAP = 10.5, 9, 16, 2, 7, 4
TEXT_SIZE, TEXT_LH, TEXT_MIN = 12.5, 1.35, 9.5
PRIORITY_TINT, PRIORITY_INK_DARKEN, PRIORITY_ICON_W = 0.80, 0.25, 13   # priority ribbon: pale set colour, dark text
LABEL_SIZE = 9                # era name in the cap, set name under the emblem
BOTTOM_PAD = 12
INK, TEXT_INK, WHITE = "#1B1B1B", "#2A2A2A", "#FFFFFF"
SUPERSAMPLE = 3              # draw bigger, then shrink: smooth edges

FONT_FILES = {"regular": "Inter-Regular.otf", "italic": "Inter-Italic.otf", "semibold": "Inter-SemiBold.otf",
              "bold": "Inter-Bold.otf", "extrabold": "Inter-ExtraBold.otf"}
_font_cache = {}


def font(weight, size_px):
    key = (weight, round(size_px * 4))
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(str(HERE / "fonts" / FONT_FILES[weight]), max(1, round(size_px)))
    return _font_cache[key]


def rgba(hex_color, alpha=1.0):
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), round(255 * alpha))


# ---------------------------------------------------------------------------
# Minimal SVG path support (M L H V C S Q T A Z, absolute and relative),
# flattened to polylines. Used for emblems and era patterns.
# ---------------------------------------------------------------------------
_TOKEN = re.compile(r"[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?")


def _arc_points(x1, y1, rx, ry, phi, fa, fs, x2, y2, steps=24):
    if rx == 0 or ry == 0:
        return [(x2, y2)]
    phi = math.radians(phi)
    cp, sp = math.cos(phi), math.sin(phi)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    x1p, y1p = cp * dx + sp * dy, -sp * dx + cp * dy
    rx, ry = abs(rx), abs(ry)
    lam = (x1p ** 2) / (rx ** 2) + (y1p ** 2) / (ry ** 2)
    if lam > 1:
        rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx ** 2 * ry ** 2 - rx ** 2 * y1p ** 2 - ry ** 2 * x1p ** 2
    den = rx ** 2 * y1p ** 2 + ry ** 2 * x1p ** 2
    coef = math.sqrt(max(0, num / den)) if den else 0
    if fa == fs:
        coef = -coef
    cxp, cyp = coef * rx * y1p / ry, -coef * ry * x1p / rx
    cx = cp * cxp - sp * cyp + (x1 + x2) / 2
    cy = sp * cxp + cp * cyp + (y1 + y2) / 2

    def ang(ux, uy, vx, vy):
        a = math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
        return a

    t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
    if not fs and dt > 0:
        dt -= 2 * math.pi
    elif fs and dt < 0:
        dt += 2 * math.pi
    n = max(steps, int(abs(dt) / (math.pi / 32)))
    pts = []
    for i in range(1, n + 1):
        t = t1 + dt * i / n
        x, y = rx * math.cos(t), ry * math.sin(t)
        pts.append((cp * x - sp * y + cx, sp * x + cp * y + cy))
    return pts


def path_to_polylines(d):
    """Return a list of (points, closed) in path units."""
    toks = _TOKEN.findall(d)
    i, cmd = 0, None
    x = y = sx = sy = 0.0
    last_ctrl = None
    polys, cur = [], []

    def num():
        nonlocal i
        v = float(toks[i]); i += 1
        return v

    while i < len(toks):
        if re.match(r"[A-Za-z]", toks[i]):
            cmd = toks[i]; i += 1
            if cmd in "Zz":
                if cur:
                    polys.append((cur, True)); cur = []
                x, y = sx, sy
                last_ctrl = None
                continue
        rel = cmd.islower()
        c = cmd.upper()
        ox, oy = (x, y) if rel else (0, 0)
        if c == "M":
            if cur:
                polys.append((cur, False))
            x, y = ox + num(), oy + num()
            sx, sy = x, y
            cur = [(x, y)]
            cmd = "l" if rel else "L"
            last_ctrl = None
        elif c == "L":
            x, y = ox + num(), oy + num(); cur.append((x, y)); last_ctrl = None
        elif c == "H":
            x = (x if rel else 0) + num(); cur.append((x, y)); last_ctrl = None
        elif c == "V":
            y = (y if rel else 0) + num(); cur.append((x, y)); last_ctrl = None
        elif c in "CS":
            if c == "C":
                x1, y1 = ox + num(), oy + num()
            else:
                x1, y1 = (2 * x - last_ctrl[0], 2 * y - last_ctrl[1]) if last_ctrl else (x, y)
            x2, y2 = ox + num(), oy + num()
            x3, y3 = ox + num(), oy + num()
            for k in range(1, 17):
                t = k / 16
                mt = 1 - t
                cur.append((mt ** 3 * x + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t ** 3 * x3,
                            mt ** 3 * y + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y3))
            last_ctrl = (x2, y2)
            x, y = x3, y3
        elif c in "QT":
            if c == "Q":
                x1, y1 = ox + num(), oy + num()
            else:
                x1, y1 = (2 * x - last_ctrl[0], 2 * y - last_ctrl[1]) if last_ctrl else (x, y)
            x2, y2 = ox + num(), oy + num()
            for k in range(1, 13):
                t = k / 12
                mt = 1 - t
                cur.append((mt * mt * x + 2 * mt * t * x1 + t * t * x2, mt * mt * y + 2 * mt * t * y1 + t * t * y2))
            last_ctrl = (x1, y1)
            x, y = x2, y2
        elif c == "A":
            rx, ry, phi, fa, fs = num(), num(), num(), num(), num()
            x2, y2 = ox + num(), oy + num()
            cur.extend(_arc_points(x, y, rx, ry, phi, int(fa), int(fs), x2, y2))
            x, y = x2, y2
            last_ctrl = None
        else:
            raise ValueError(f"Unsupported path command {cmd!r} in {d!r}")
    if cur:
        polys.append((cur, False))
    return polys


def draw_path(draw, d, ox, oy, scale, color, width=None, fill=False):
    for pts, closed in path_to_polylines(d):
        p = [(ox + px * scale, oy + py * scale) for px, py in pts]
        if fill:
            if len(p) >= 3:
                draw.polygon(p, fill=color)
            continue
        if closed and p:
            p = p + [p[0]]
        w = max(1, round(width * scale))
        if len(p) >= 2:
            draw.line(p, fill=color, width=w, joint="curve")
        r = w / 2
        for q in (p[0], p[-1]):  # round caps
            draw.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=color)


def draw_icon(img, path, cx, cy, size, color, stroke, s):
    """Emblem on a 24 x 24 grid, centred on (cx, cy), all in design units * s."""
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    k = size / 24 * s
    draw_path(ImageDraw.Draw(layer), path, cx * s - size * s / 2, cy * s - size * s / 2, k, color, width=stroke)
    img.alpha_composite(layer)


def fill_pattern(img, pattern, box, alpha, s):
    """Tile an era pattern (white strokes) over box = (x, y, w, h) in design units."""
    x, y, w, h = box
    tw, th = pattern["tile"]
    tile = Image.new("RGBA", (max(1, round(tw * s)), max(1, round(th * s))), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    for p in pattern["paths"]:
        draw_path(td, p["d"], 0, 0, s, (255, 255, 255, 255), width=p.get("width", 1), fill=p.get("fill", False))
    region = Image.new("RGBA", (round(w * s), round(h * s)), (0, 0, 0, 0))
    for ty in range(0, region.height, tile.height):
        for tx in range(0, region.width, tile.width):
            region.alpha_composite(tile, (tx, ty))
    a = region.getchannel("A").point(lambda v: round(v * alpha))
    region.putalpha(a)
    img.alpha_composite(region, (round(x * s), round(y * s)))


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------
def text_width(txt, f, spacing=0.0):
    if not spacing:
        return f.getlength(txt)
    return sum(f.getlength(ch) for ch in txt) + spacing * max(0, len(txt) - 1)


def draw_spaced(draw, xy, txt, f, fill, spacing=0.0):
    x, y = xy
    if not spacing:
        draw.text((x, y), txt, font=f, fill=fill)
        return
    for ch in txt:
        draw.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + spacing


# Timing labels that open a sentence ("On unveiling:", "Next turn, at the end of the draw phase:"...).
# Everything from the label up to its colon is drawn in bold.
TIMING_LABELS = ["Next turn", "Au prochain tour"]   # bolded at the start of a sentence ("After the sale" cards show a priority ribbon instead)
TIMING_RE = re.compile(r"(^|(?<=[.!?] ))((?:" + "|".join(map(re.escape, TIMING_LABELS)) + r")[^.:]*:)")
BOLD = "\x01"  # marks the start and end of a bold part


PRIORITY_RE = re.compile(r"^Priorit(?:y|é) [+\-−]\d+$")   # a "Priority +2" keyword gets its own ribbon style


def mix(hex_color, other, t):
    """Blend two #RRGGBB colours: t=0 gives hex_color, t=1 gives other."""
    a = [int(hex_color[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(other[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02X}" for x, y in zip(a, b))


def draw_chevrons(d, x, y, h, s, color, down=False):
    """Two stacked chevrons: the priority icon. Up for positive priorities (during the sale),
    down for negative ones (after the sale)."""
    w = h * 0.8
    for k in (0, 0.42):
        yy = y + k * h
        tip, ends = (yy + h * 0.45, yy) if down else (yy, yy + h * 0.45)
        d.line([(x * s, ends * s), ((x + w / 2) * s, tip * s), ((x + w) * s, ends * s)],
               fill=color, width=max(1, round(1.8 * s)), joint="curve")


def mark_timing(txt):
    """Wrap the timing labels of a card text in BOLD markers."""
    return TIMING_RE.sub(lambda m: m.group(1) + BOLD + m.group(2) + BOLD, txt)


def styled_words(txt):
    """Split card text into words; each word is a list of (piece, style) pieces, style being
    "r" (regular), "i" (italic) or "b" (bold).
    Text between *asterisks* is italic, for small precisions like "(*even if it's you!*)".
    Text between BOLD markers is bold (timing labels, see mark_timing)."""
    words, word, piece, italic, bold = [], [], "", False, False
    style = lambda: "b" if bold else ("i" if italic else "r")
    for ch in txt + " ":
        if ch in ("*", BOLD):
            if piece:
                word.append((piece, style()))
            piece = ""
            if ch == "*":
                italic = not italic
            else:
                bold = not bold
        elif ch == " ":
            if piece:
                word.append((piece, style()))
            if word:
                words.append(word)
            word, piece = [], ""
        else:
            piece += ch
    return words


def wrap(txt, f, max_w, fi=None, fb=None):
    """Wrap text into lines of words; each word is a list of (piece, style) pieces."""
    fonts = {"r": f, "i": fi or f, "b": fb or f}
    space = f.getlength(" ")
    def wlen(word):
        return sum(fonts[st].getlength(t) for t, st in word)
    lines = []
    for para in txt.split("\n"):
        line, width = [], 0.0
        for word in styled_words(para):
            w = wlen(word)
            if not line or width + space + w <= max_w:
                width += (space if line else 0) + w
                line.append(word)
            else:
                lines.append(line)
                line, width = [word], w
        lines.append(line)
    return lines


def text_box(draw, txt, x, y, max_w, f, size, lh, fill, fi=None, fb=None):
    """Draw wrapped text (with *italic* and bold parts); returns the height used."""
    fonts = {"r": f, "i": fi or f, "b": fb or f}
    step = size * lh
    lines = wrap(txt, f, max_w, fonts["i"], fonts["b"])
    asc, desc = f.getmetrics()
    off = (step - (asc + desc)) / 2
    space = f.getlength(" ")
    for i, line in enumerate(lines):
        cx = x
        for k, word in enumerate(line):
            if k:
                cx += space
            for t, st in word:
                ff = fonts[st]
                draw.text((cx, y + off + i * step), t, font=ff, fill=fill)
                cx += ff.getlength(t)
    return len(lines) * step


# ---------------------------------------------------------------------------
# One card
# ---------------------------------------------------------------------------
SET_STYLE = "plaque-side"          # look of the set band, see draw_set_band (settings.json "set_style" or --set-style)
SET_STYLES = ["classic", "bold", "lockup", "plaque", "strip", "plaque-xl", "plaque-side", "medallion", "plaque-tall"]
BAND_H_FOR_STYLE = {"plaque-tall": 84}   # styles that need a taller band


def fit_size(txt, weight, size, min_size, max_w, spacing_em, s):
    """Largest font size (down to min_size) at which txt fits in max_w design units."""
    while True:
        f = font(weight, size * s)
        w = text_width(txt, f, spacing_em * size * s) / s
        if w <= max_w or size <= min_size:
            return f, size, w
        size -= 0.5


def draw_plaque(img, set_label, col, cx, y, max_w, s, size=11.5, min_size=8.5):
    """White pill with the set name in the set colour, centred on cx, top at y. Returns its height."""
    f, size, lw = fit_size(set_label, "extrabold", size, min_size, max_w - 16, 0.08, s)
    asc, desc = f.getmetrics()
    th = (asc + desc) / s
    ph, pw = th + 7, lw + 16
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([(cx - pw / 2) * s, y * s, (cx + pw / 2) * s, (y + ph) * s], radius=ph / 2 * s, fill=rgba(WHITE))
    draw_spaced(d, ((cx - lw / 2) * s, (y + 3.5) * s), set_label, f, rgba(col), 0.08 * size * s)
    return ph, pw


def plaque_size(set_label, max_w, s, size=11.5, min_size=8.5):
    f, size, lw = fit_size(set_label, "extrabold", size, min_size, max_w - 16, 0.08, s)
    asc, desc = f.getmetrics()
    return (asc + desc) / s + 7, lw + 16


def draw_set_band(img, st, era, set_label, styles, s):
    col = st["color"]
    d = ImageDraw.Draw(img)
    d.rectangle([0, CAP_H * s, round(CARD_W * s), (CAP_H + BAND_H) * s], fill=rgba(col))
    coin_left = CARD_W - COIN_RIGHT - COIN_D - 10          # keep text clear of the value coin
    style = SET_STYLE

    if style == "classic":
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.16, s)
        f = font("bold", LABEL_SIZE * s)
        asc, desc = f.getmetrics()
        group_h = 26 + 3 + (asc + desc) / s
        top = CAP_H + (BAND_H - group_h) / 2
        sp = 0.14 * LABEL_SIZE * s
        lw = text_width(set_label, f, sp)
        gx = min(CARD_W / 2, coin_left - lw / s / 2)
        gx = max(gx, PAD + lw / s / 2)
        draw_icon(img, st["icon"], gx, top + 13, 26, rgba(WHITE), 1.7, s)
        draw_spaced(ImageDraw.Draw(img), (gx * s - lw / 2, (top + 29) * s), set_label, f, rgba(WHITE), sp)

    elif style == "bold":
        # same layout, bigger emblem and name, calmer pattern behind
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.09, s)
        f, size, lw = fit_size(set_label, "extrabold", 12.5, 9, coin_left - PAD, 0.08, s)
        asc, desc = f.getmetrics()
        ic = 34
        group_h = ic + 2 + (asc + desc) / s
        top = CAP_H + (BAND_H - group_h) / 2
        gx = min(CARD_W / 2, coin_left - lw / 2)
        gx = max(gx, PAD + lw / 2)
        draw_icon(img, st["icon"], gx, top + ic / 2, ic, rgba(WHITE), 2.1, s)
        draw_spaced(ImageDraw.Draw(img), ((gx - lw / 2) * s, (top + ic + 2) * s), set_label, f, rgba(WHITE), 0.08 * size * s)

    elif style == "lockup":
        # emblem on the left, big set name beside it, like a header
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.10, s)
        ic = 38
        x_txt = PAD + ic + 8
        f, size, lw = fit_size(set_label, "extrabold", 15, 9.5, CARD_W - PAD - x_txt, 0.04, s)
        cy = CAP_H + BAND_H / 2 - 4                          # a little high, above the coin
        draw_icon(img, st["icon"], PAD + ic / 2, cy, ic, rgba(WHITE), 2.2, s)
        asc, desc = f.getmetrics()
        draw_spaced(ImageDraw.Draw(img), (x_txt * s, cy * s - (asc + desc) / 2), set_label, f, rgba(WHITE), 0.04 * size * s)

    elif style == "plaque":
        # set name on a white plaque in the set colour: maximum contrast
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.14, s)
        f, size, lw = fit_size(set_label, "extrabold", 11.5, 8.5, coin_left - PAD - 16, 0.08, s)
        asc, desc = f.getmetrics()
        th = (asc + desc) / s
        ph, pw = th + 7, lw + 16
        ic = 30
        group_h = ic + 4 + ph
        top = CAP_H + (BAND_H - group_h) / 2
        gx = min(CARD_W / 2, coin_left - pw / 2)
        gx = max(gx, PAD + pw / 2)
        draw_icon(img, st["icon"], gx, top + ic / 2, ic, rgba(WHITE), 2.0, s)
        d = ImageDraw.Draw(img)
        py = top + ic + 4
        d.rounded_rectangle([(gx - pw / 2) * s, py * s, (gx + pw / 2) * s, (py + ph) * s], radius=ph / 2 * s, fill=rgba(WHITE))
        draw_spaced(d, ((gx - lw / 2) * s, (py + 3.5) * s), set_label, f, rgba(col), 0.08 * size * s)

    elif style == "plaque-xl":
        # plaque, with the emblem as big as the band allows
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.12, s)
        ph, pw = plaque_size(set_label, coin_left - PAD, s)
        ic = BAND_H - ph - 8
        top = CAP_H + 3
        gx = max(min(CARD_W / 2, coin_left - pw / 2), PAD + pw / 2)
        draw_icon(img, st["icon"], gx, top + ic / 2, ic, rgba(WHITE), 2.6, s)
        draw_plaque(img, set_label, col, gx, top + ic + 1, coin_left - PAD, s)

    elif style == "plaque-side":
        # huge emblem on the left, plaque beside it
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.12, s)
        ic = BAND_H - 10
        draw_icon(img, st["icon"], PAD + ic / 2, CAP_H + BAND_H / 2, ic, rgba(WHITE), 2.8, s)
        x0 = PAD + ic + 8
        ph, pw = plaque_size(set_label, CARD_W - PAD - x0, s, 12.5)
        cy = CAP_H + BAND_H / 2 - 9                        # above the value coin
        draw_plaque(img, set_label, col, x0 + pw / 2, cy - ph / 2, CARD_W - PAD - x0, s, 12.5)

    elif style == "medallion":
        # emblem in a white medallion (like the value coin), plaque beside it
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.12, s)
        md = BAND_H - 10
        mcx, mcy = PAD + md / 2, CAP_H + BAND_H / 2
        d = ImageDraw.Draw(img)
        r = md / 2 * s
        sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).ellipse([mcx * s - r, mcy * s - r + s, mcx * s + r, mcy * s + r + s], fill=(0, 0, 0, 60))
        img.alpha_composite(sh)
        ImageDraw.Draw(img).ellipse([mcx * s - r, mcy * s - r, mcx * s + r, mcy * s + r], fill=rgba(WHITE))
        draw_icon(img, st["icon"], mcx, mcy, md * 0.66, rgba(col), 2.6, s)
        x0 = PAD + md + 8
        ph, pw = plaque_size(set_label, CARD_W - PAD - x0, s, 12.5)
        cy = CAP_H + BAND_H / 2 - 9
        draw_plaque(img, set_label, col, x0 + pw / 2, cy - ph / 2, CARD_W - PAD - x0, s, 12.5)

    elif style == "plaque-tall":
        # taller band: big centred emblem, plaque below
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.12, s)
        ph, pw = plaque_size(set_label, coin_left - PAD, s, 12)
        ic = BAND_H - ph - 12
        top = CAP_H + 5
        gx = max(min(CARD_W / 2, coin_left - pw / 2), PAD + pw / 2)
        draw_icon(img, st["icon"], gx, top + ic / 2, ic, rgba(WHITE), 2.8, s)
        draw_plaque(img, set_label, col, gx, top + ic + 2, coin_left - PAD, s, 12)

    elif style == "strip":
        # big emblem, set name on a darker strip along the bottom of the band
        fill_pattern(img, styles["patterns"][era["pattern"]], (0, CAP_H, CARD_W, BAND_H), 0.12, s)
        sh = 20
        strip = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(strip).rectangle([0, (CAP_H + BAND_H - sh) * s, round(CARD_W * s), (CAP_H + BAND_H) * s], fill=(0, 0, 0, 70))
        img.alpha_composite(strip)
        f, size, lw = fit_size(set_label, "extrabold", 12, 8.5, coin_left - PAD, 0.10, s)
        asc, desc = f.getmetrics()
        ic = 32
        ic_cy = CAP_H + (BAND_H - sh) / 2
        draw_icon(img, st["icon"], CARD_W / 2 if (CARD_W / 2 + ic / 2) < coin_left + 10 else PAD + ic / 2, ic_cy, ic, rgba(WHITE), 2.1, s)
        ty = CAP_H + BAND_H - sh / 2
        draw_spaced(ImageDraw.Draw(img), (PAD * s, ty * s - (asc + desc) / 2), set_label, f, rgba(WHITE), 0.10 * size * s)


def render_card(card, lang, styles, scale):
    s = scale / 2 * SUPERSAMPLE           # design unit -> pixels while drawing
    W, H = round(CARD_W * s), round(CARD_H * s)
    era = styles["eras"][card["era"]]
    st = styles["sets"][card["set"]]
    col = st["color"]
    fr = lang == "fr"
    name = card["name_fr"] if fr else card["name"]
    text = card["text_fr"] if fr else card["text"]
    kw = (card.get("keyword_fr") if fr else card.get("keyword")) or ""
    era_label = era["label_fr" if fr else "label"].upper()
    set_label = st["label_fr" if fr else "label"].upper()
    value = "?" if card.get("base_value") in (None, "") else str(card["base_value"])

    img = Image.new("RGBA", (W, H), rgba(WHITE))
    d = ImageDraw.Draw(img)

    # era cap
    d.rectangle([0, 0, W, CAP_H * s], fill=rgba(era["color"]))
    fill_pattern(img, styles["patterns"][era["pattern"]], (0, 0, CARD_W, CAP_H), 0.30, s)
    f = font("bold", LABEL_SIZE * s)
    asc, desc = f.getmetrics()
    draw_spaced(d, (12 * s, (CAP_H * s - (asc + desc)) / 2), era_label, f, rgba(WHITE), 0.16 * LABEL_SIZE * s)

    # set band: emblem + set name
    draw_set_band(img, st, era, set_label, styles, s)
    d = ImageDraw.Draw(img)

    # value coin (soft shadow, white ring, set colour)
    cx = (CARD_W - COIN_RIGHT - COIN_D / 2) * s
    cy = (COIN_TOP + COIN_D / 2) * s
    r = COIN_D / 2 * s
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([cx - r, cy - r + 1 * s, cx + r, cy + r + 1 * s], fill=(0, 0, 0, 60))
    img.alpha_composite(shadow)
    d = ImageDraw.Draw(img)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=rgba(WHITE))
    ri = r - COIN_RING * s
    d.ellipse([cx - ri, cy - ri, cx + ri, cy + ri], fill=rgba(col))
    f = font("extrabold", 17 * s)
    bb = d.textbbox((0, 0), value, font=f)
    d.text((cx - (bb[0] + bb[2]) / 2, cy - (bb[1] + bb[3]) / 2), value, font=f, fill=rgba(WHITE))

    # name
    y = CAP_H + BAND_H + NAME_TOP_GAP
    f = font("bold", NAME_SIZE * s)
    y += text_box(d, name, PAD * s, y * s, (CARD_W - PAD - NAME_RIGHT_PAD) * s, f, NAME_SIZE * s, NAME_LH, rgba(INK)) / s
    y = max(y, COIN_TOP + COIN_D - 6) + BODY_GAP

    # keyword ribbons: the priority first (light tint of the set colour, chevron icon), then the others
    kws = [k.strip() for k in kw.split(",") if k.strip()]
    ribbons = [("priority", k) for k in kws if PRIORITY_RE.match(k)] + [("keyword", k) for k in kws if not PRIORITY_RE.match(k)]
    if ribbons:
        f = font("semibold", RIBBON_SIZE * s)
        asc, desc = f.getmetrics()
        rh = (asc + desc) / s + 2 * RIBBON_PAD_V
        for kind, k in ribbons:
            is_prio = kind == "priority"
            fk = font("bold", RIBBON_SIZE * s) if is_prio else f
            icon_w = PRIORITY_ICON_W if is_prio else 0
            rw = fk.getlength(k) / s + RIBBON_PAD_L + RIBBON_PAD_R + icon_w
            x0, y0 = PAD, y
            poly = [(x0, y0), (x0 + rw, y0), (x0 + rw - RIBBON_NOTCH, y0 + rh / 2), (x0 + rw, y0 + rh), (x0, y0 + rh)]
            fill, ink = (mix(col, WHITE, PRIORITY_TINT), mix(col, "#000000", PRIORITY_INK_DARKEN)) if is_prio else (col, WHITE)
            d.polygon([(px * s, py * s) for px, py in poly], fill=rgba(fill))
            if is_prio:
                draw_chevrons(d, x0 + 7, y0 + 3.6, rh - 7, s, rgba(ink), down=bool(re.search(r"[\-−]\d", k)))
            d.text(((x0 + RIBBON_PAD_L + icon_w) * s, (y0 + RIBBON_PAD_V) * s), k, font=fk, fill=rgba(ink))
            y += rh + RIBBON_GAP

    # card text, shrunk if it would not fit
    text = mark_timing(text)
    avail = CARD_H - BOTTOM_PAD - y
    size = TEXT_SIZE
    while True:
        f, fi, fb = font("regular", size * s), font("italic", size * s), font("bold", size * s)
        lines = wrap(text, f, (CARD_W - 2 * PAD) * s, fi, fb)
        if len(lines) * size * TEXT_LH <= avail or size <= TEXT_MIN:
            break
        size -= 0.5
    if len(lines) * size * TEXT_LH > avail:
        print(f"  ! text too long on '{name}' ({lang}): it overflows the card", file=sys.stderr)
    elif size < TEXT_SIZE:
        print(f"  - '{name}' ({lang}): text shrunk to {size}px to fit")
    text_box(d, text, PAD * s, y * s, (CARD_W - 2 * PAD) * s, f, size * s, TEXT_LH, rgba(TEXT_INK), fi, fb)

    # rounded corners, then shrink to the final size
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, H - 1], radius=RADIUS * s, fill=255)
    img.putalpha(mask)
    final = (round(CARD_W * scale / 2), round(CARD_H * scale / 2))
    return img.resize(final, Image.LANCZOS)


# ---------------------------------------------------------------------------
# Input
# ---------------------------------------------------------------------------
FIELDS = ["era", "set", "base_value", "copies", "keyword", "text", "name_fr", "keyword_fr", "text_fr", "order"]


def _parse_value(v):
    v = v.strip()
    if v == "":
        return None
    if v.startswith('"'):
        return json.loads(v)
    if v.startswith("'") and v.endswith("'"):
        return v[1:-1].replace("''", "'")
    if re.fullmatch(r"-?\d+", v):
        return int(v)
    return v


def read_note(path):
    txt = path.read_text(encoding="utf-8")
    m = re.match(r"^---\s*\n(.*?)\n---", txt, re.S)
    if not m:
        return None
    props = {}
    for line in m.group(1).splitlines():
        mm = re.match(r"^([A-Za-z_]+):(.*)$", line)
        if mm:
            props[mm.group(1)] = _parse_value(mm.group(2))
    props["name"] = path.stem
    return props


def load_cards(src):
    src = Path(src)
    if src.is_dir():
        cards = [c for c in (read_note(p) for p in sorted(src.rglob("*.md"))) if c]
    else:
        cards = json.loads(src.read_text(encoding="utf-8"))
    for c in cards:
        for k in ("keyword", "keyword_fr"):
            c[k] = c.get(k) or ""
    cards.sort(key=lambda c: (c.get("order") is None, c.get("order") or 0, c["name"]))
    return cards


def slug(name):
    n = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    n = n.replace("'", "").lower()
    return re.sub(r"[^a-z0-9]+", "_", n).strip("_")


def check(cards, styles, langs):
    problems = []
    for c in cards:
        if c.get("era") not in styles["eras"]:
            problems.append(f"{c['name']}: era {c.get('era')!r} has no style in styles.json")
        if c.get("set") not in styles["sets"]:
            problems.append(f"{c['name']}: set {c.get('set')!r} has no style in styles.json")
        if not c.get("text"):
            problems.append(f"{c['name']}: no English text")
        if "fr" in langs and (not c.get("name_fr") or not c.get("text_fr")):
            problems.append(f"{c['name']}: missing French name or text")
        if "fr" in langs and bool(c.get("keyword")) != bool(c.get("keyword_fr")):
            problems.append(f"{c['name']}: keyword in one language only")
        cp = c.get("copies")
        if not isinstance(cp, int) or isinstance(cp, bool) or cp < 1:
            problems.append(f"{c['name']}: copies must be a whole number of 1 or more (got {cp!r})")
    seen = {}
    for c in cards:
        s = slug(c["name"])
        if s in seen:
            problems.append(f"{c['name']} and {seen[s]} would get the same image name ({s}.png)")
        seen[s] = c["name"]
    return problems


def contact_sheet(paths, out, cols=8):
    ims = [Image.open(p) for p in paths]
    if not ims:
        return
    w, h = ims[0].size
    gap = max(8, w // 20)
    rows = math.ceil(len(ims) / cols)
    sheet = Image.new("RGBA", (cols * w + (cols + 1) * gap, rows * h + (rows + 1) * gap), (233, 230, 223, 255))
    for i, im in enumerate(ims):
        sheet.alpha_composite(im, (gap + (i % cols) * (w + gap), gap + (i // cols) * (h + gap)))
    sheet.convert("RGB").save(out)


CSV_NAMES = {"en": "TurnaboutAuctionArtefactsList_EN.csv", "fr": "TurnaboutAuctionArtefactsList_FR.csv"}


def write_csv(cards, lang, url_folder, out_file):
    """One row per physical copy, a single `image` column with the card's URL."""
    rows = ["image"]
    for c in cards:
        rows += [f"{url_folder}/{slug(c['name'])}.png"] * c["copies"]
    out_file.write_text("\r\n".join(rows) + "\r\n", encoding="utf-8-sig", newline="")
    return len(rows) - 1


def _fold(t):
    return unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()


def pick_eras(spec, cards, styles):
    """Turn "egypt, aztec, japan" into the eras' exact English names. Stops on a typo or an ambiguous word."""
    known = sorted({c["era"] for c in cards if c.get("era") not in (None, "N/A")})
    picked, problems = [], []
    for word in [w.strip() for w in spec.split(",") if w.strip()]:
        hits = [e for e in known if _fold(word) in _fold(e) or _fold(word) in _fold(styles["eras"].get(e, {}).get("label_fr", ""))]
        if len(hits) == 1:
            picked.append(hits[0])
        elif not hits:
            problems.append(f"{word!r} matches no era (eras: {', '.join(known)})")
        else:
            problems.append(f"{word!r} matches several eras: {', '.join(hits)}")
    if problems:
        sys.exit("Can't make the CSV, fix --eras:\n  " + "\n  ".join(problems))
    return list(dict.fromkeys(picked))


def main():
    settings = json.loads((HERE / "settings.json").read_text(encoding="utf-8"))
    ap = argparse.ArgumentParser(description="Generate Turnabout Auction card images.")
    ap.add_argument("--wip", action="store_true",
                    help="draw the sandbox (WIP) vault into cards-wip/ instead of the live vault into cards/")
    ap.add_argument("--input", help="override: a JSON file, or a folder of card notes")
    ap.add_argument("--styles", default=str(HERE / "styles.json"))
    ap.add_argument("--out", help="override: output folder (en/ and fr/ go inside)")
    ap.add_argument("--lang", choices=["en", "fr", "both"], default="both")
    ap.add_argument("--scale", type=float, default=4, help="1 = 130 x 160, 4 = 520 x 640 (default)")
    ap.add_argument("--only", help="only cards whose name contains this text")
    ap.add_argument("--no-sheet", action="store_true", help="skip the overview image")
    ap.add_argument("--set-style", choices=SET_STYLES, help="look of the set band (default: settings.json, else plaque-side)")
    ap.add_argument("--eras", help='CSV with only these eras, e.g. "egypt, aztec, japan" (images are still all drawn)')
    a = ap.parse_args()

    global SET_STYLE, BAND_H, COIN_TOP
    SET_STYLE = a.set_style or settings.get("set_style", "plaque-side")
    BAND_H = BAND_H_FOR_STYLE.get(SET_STYLE, BAND_H)
    COIN_TOP = CAP_H + BAND_H - 24
    build = settings["wip" if a.wip else "live"]
    if not a.input:
        a.input = build["cards"]
        if not Path(a.input).is_dir():
            sys.exit(f"Can't find the {'WIP' if a.wip else 'live'} vault's Cards folder:\n  {a.input}\n"
                     "Fix the path in settings.json, or pass --input.")
    if not a.out:
        a.out = str((HERE / build["out"]).resolve())
    print(f"Reading {a.input}")

    # The CSV links to the images on GitHub, so it only makes sense for a full run
    # into a folder of the repo that gets pushed (the live cards/ folder).
    csv_base, csv_skip = None, None
    repo = HERE.parent.resolve()
    out_dir = Path(a.out).resolve()
    if a.only:
        csv_skip = "--only draws some cards, the CSV needs all of them"
    elif a.wip:
        csv_skip = "WIP images aren't pushed to GitHub, so their links wouldn't work"
    elif not out_dir.is_relative_to(repo):
        csv_skip = "the output folder is outside the repo, so the images won't be on GitHub"
    else:
        csv_base = settings["image_base_url"].rstrip("/") + "/" + out_dir.relative_to(repo).as_posix()


    styles = json.loads(Path(a.styles).read_text(encoding="utf-8"))
    cards = load_cards(a.input)
    if a.only:
        cards = [c for c in cards if a.only.lower() in c["name"].lower()]
    langs = ["en", "fr"] if a.lang == "both" else [a.lang]
    problems = check(cards, styles, langs)
    if problems:
        print("Can't generate, fix these first:", *problems, sep="\n  ")
        sys.exit(1)

    # --eras: the CSV keeps only those eras (cards with no era are always kept)
    csv_cards, csv_suffix = cards, ""
    if a.eras and csv_base:
        eras = pick_eras(a.eras, cards, styles)
        csv_cards = [c for c in cards if c.get("era") in eras or c.get("era") in (None, "N/A")]
        csv_suffix = "_" + "_".join(slug(e) for e in eras)
        print(f"CSV eras: {', '.join(eras)} (+ cards with no era)")

    for lang in langs:
        out = Path(a.out) / lang
        out.mkdir(parents=True, exist_ok=True)
        made = []
        for c in cards:
            p = out / f"{slug(c['name'])}.png"
            render_card(c, lang, styles, a.scale).save(p)
            made.append(p)
        print(f"{lang}: {len(made)} cards -> {out}")
        if not a.no_sheet:
            contact_sheet(made, Path(a.out) / f"overview_{lang}.jpg")
        if csv_base:
            name = CSV_NAMES[lang].replace(".csv", f"{csv_suffix}.csv")
            n = write_csv(csv_cards, lang, f"{csv_base}/{lang}", Path(a.out) / name)
            print(f"{lang}: {name} ({n} rows, one per copy)")
    if not csv_base:
        print(f"No CSV: {csv_skip}")


if __name__ == "__main__":
    main()
