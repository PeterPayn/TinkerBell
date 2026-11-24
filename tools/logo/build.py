"""Build every TinkerBell logo file from one picture (recipe: docs/recipes/logo-update.md).

The source is a badge picture (usually made with ChatGPT): a gold ring, a cream disc and the black
fairy inside. The ring in such a picture is rarely a true, centered circle. This script keeps only the
fairy from it and redraws disc and ring as an exact circle, then writes all icon files in the repo.

Usage: python3 -I tools/logo/build.py [SOURCE.png]   (default: tools/logo/source.png)
Writes a check sheet to /tmp/tb-logo-sheet.png. Needs Pillow.
"""
import base64
import glob
import io
import math
import os
import sys

from PIL import Image, ImageDraw

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SOURCE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, "tools", "logo", "source.png")
DARK_BG = (23, 24, 26, 255)  # #17181A, the dark app background (phone icons, Android, splash)
SS = 4  # supersampling for smooth edges


def is_gold(p):
    return p[3] > 128 and p[0] > 200 and 140 < p[1] < 215 and p[2] < 130


def analyse(src):
    """Fit the ring as a circle; read its colours, thickness and the fairy layer (alpha from darkness)."""
    px = src.load()
    w, h = src.size
    pts = [(x, y) for y in range(0, h, 2) for x in range(0, w, 2) if is_gold(px[x, y])]
    if len(pts) < 200:
        sys.exit("No gold ring found: the source needs a gold ring around a cream disc.")
    # Least-squares circle fit (Kasa): x^2 + y^2 + Dx + Ey + F = 0.
    sxx = sum(x * x for x, _ in pts); syy = sum(y * y for _, y in pts); sxy = sum(x * y for x, y in pts)
    sx = sum(x for x, _ in pts); sy = sum(y for _, y in pts); n = len(pts)
    sz = [x * x + y * y for x, y in pts]
    a = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]
    b = [-sum(z * x for z, (x, _) in zip(sz, pts)), -sum(z * y for z, (_, y) in zip(sz, pts)), -sum(sz)]
    D, E, F = solve3(a, b)
    cx, cy = -D / 2, -E / 2
    r_mid = math.sqrt(cx * cx + cy * cy - F)
    dists = sorted(math.hypot(x - cx, y - cy) for x, y in pts)
    r_in, r_out = dists[len(dists) // 50], dists[-len(dists) // 50]
    gold = median_colour([px[x, y] for x, y in pts])
    cream = median_colour([px[int(cx + r_in * 0.8 * math.cos(t)), int(cy + r_in * 0.8 * math.sin(t))]
                           for t in [i * math.pi / 36 for i in range(72)]
                           if sum(px[int(cx + r_in * 0.8 * math.cos(t)), int(cy + r_in * 0.8 * math.sin(t))][:3]) > 600])
    # The fairy: darkness inside the disc becomes alpha on black.
    lc = lum(cream)
    fairy = Image.new("L", src.size, 0)
    fp = fairy.load()
    limit = (r_in - 2) ** 2
    for y in range(h):
        for x in range(w):
            if (x - cx) ** 2 + (y - cy) ** 2 < limit:
                p = px[x, y]
                a = int(255 * (lc - lum(p)) / max(1, lc - 12))
                fp[x, y] = 0 if a < 24 else min(255, a)  # paper grain stays cream
    return {"cx": cx, "cy": cy, "r_mid": r_mid, "r_in": r_in, "r_out": r_out, "gold": gold, "cream": cream, "fairy": fairy}


def solve3(a, b):
    m = [row[:] + [v] for row, v in zip(a, b)]
    for i in range(3):
        p = max(range(i, 3), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        for r in range(3):
            if r != i:
                f = m[r][i] / m[i][i]
                m[r] = [u - f * v for u, v in zip(m[r], m[i])]
    return [m[i][3] / m[i][i] for i in range(3)]


def lum(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def median_colour(ps):
    ps = list(ps)
    return tuple(sorted(c[i] for c in ps)[len(ps) // 2] for i in range(3)) + (255,)


def badge(info, diameter):
    """The badge alone, `diameter` px across (outer edge of the ring), transparent outside."""
    big = diameter * SS
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    ratio = (info["r_out"] - info["r_in"]) / info["r_out"]
    ring = max(ratio * big / 2, 1.4 * SS)  # small icons get a ring of at least 1.4 px
    d.ellipse([0, 0, big - 1, big - 1], fill=info["gold"])
    d.ellipse([ring, ring, big - 1 - ring, big - 1 - ring], fill=info["cream"])
    # Fairy: same place and size relative to the ring as in the source.
    scale = big / (2 * info["r_out"])
    fw, fh = info["fairy"].size
    layer = info["fairy"].resize((max(1, round(fw * scale)), max(1, round(fh * scale))), Image.LANCZOS)
    ox = round(big / 2 - info["cx"] * scale)
    oy = round(big / 2 - info["cy"] * scale)
    black = Image.new("RGBA", layer.size, (8, 8, 10, 255))
    black.putalpha(layer)
    out.alpha_composite(black, (max(0, ox), max(0, oy)), (max(0, -ox), max(0, -oy)))
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, big - 1, big - 1], fill=255)
    out.putalpha(Image.composite(out.getchannel("A"), Image.new("L", (big, big), 0), mask))
    return out.resize((diameter, diameter), Image.LANCZOS)


def canvas(info, size, frac, bg=None, round_bg=False):
    """A `size` image (w, h) with the badge centered, its diameter `frac` of the shorter side."""
    w, h = size if isinstance(size, tuple) else (size, size)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    if bg and round_bg:
        m = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
        ImageDraw.Draw(m).ellipse([0, 0, w * SS - 1, h * SS - 1], fill=bg)
        img = m.resize((w, h), Image.LANCZOS)
    elif bg:
        img = Image.new("RGBA", (w, h), bg)
    dia = max(4, round(min(w, h) * frac))
    img.alpha_composite(badge(info, dia), ((w - dia) // 2, (h - dia) // 2))
    return img


def save(img, path, rgb=False):
    full = os.path.join(REPO, path)
    (img.convert("RGB") if rgb else img).save(full)
    return full


def main():
    info = analyse(Image.open(SOURCE).convert("RGBA"))
    print(f"ring centre {info['cx']:.0f},{info['cy']:.0f}  radius {info['r_out']:.0f}  gold {info['gold'][:3]}  cream {info['cream'][:3]}")
    written = []
    # Laptop UI and exe: badge nearly full size (2 % margin), transparent.
    written.append(save(canvas(info, 512, 0.96), "ui/src/assets/tinkerbell-large.png"))
    written.append(save(canvas(info, 96, 0.96), "ui/src/assets/tinkerbell.png"))  # shown at 24-38 px; 96 for sharp HiDPI
    written.append(save(canvas(info, 512, 0.96), "crates/tinkerbell-app/icons/icon.png"))
    ico = [canvas(info, s, 0.96) for s in (16, 24, 32, 48, 64, 128, 256)]
    ico_path = os.path.join(REPO, "crates/tinkerbell-app/icons/icon.ico")
    ico[-1].save(ico_path, sizes=[(i.width, i.height) for i in ico], append_images=ico[:-1])
    written.append(ico_path)
    # Phone page: dark square with the badge at 77 %.
    written.append(save(canvas(info, 512, 0.77, DARK_BG), "phone/icon-512.png", rgb=True))
    written.append(save(canvas(info, 192, 0.77, DARK_BG), "phone/icon-192.png", rgb=True))
    # Phone page badge (header, menu, tour, About): see-through, like the PC's.
    written.append(save(canvas(info, 256, 0.96), "phone/logo.png"))
    buf = io.BytesIO()
    canvas(info, 256, 0.77, DARK_BG).convert("RGB").save(buf, "PNG")
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" '
           f'href="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}"/></svg>\n')
    with open(os.path.join(REPO, "phone/icon.svg"), "w") as f:
        f.write(svg)
    written.append(os.path.join(REPO, "phone/icon.svg"))
    # Android launcher: legacy square and round icons (badge 77 % on dark), adaptive foreground
    # (transparent, badge 58 %: inside the 66 % safe zone; the dark background is a colour resource).
    res = os.path.join(REPO, "android-app/android/app/src/main/res")
    for f in sorted(glob.glob(os.path.join(res, "mipmap-*/ic_launcher*.png"))):
        size = Image.open(f).size
        if f.endswith("_foreground.png"):
            img = canvas(info, size, 0.58)
        elif f.endswith("_round.png"):
            img = canvas(info, size, 0.77, DARK_BG, round_bg=True)
        else:
            img = canvas(info, size, 0.77, DARK_BG)
        img.save(f)
        written.append(f)
    # Android splash screens: dark, small badge in the middle (23 % of the shorter side).
    for f in sorted(glob.glob(os.path.join(res, "drawable*/splash.png"))):
        canvas(info, Image.open(f).size, 0.23, DARK_BG).convert("RGB").save(f)
        written.append(f)
    # iOS (sideload build): one 1024 icon, no alpha (iOS rounds the corners itself); splash as on Android.
    ios = os.path.join(REPO, "android-app/ios/App/App/Assets.xcassets")
    written.append(save(canvas(info, 1024, 0.77, DARK_BG), os.path.join(ios, "AppIcon.appiconset/AppIcon-512@2x.png"), rgb=True))
    for f in sorted(glob.glob(os.path.join(ios, "Splash.imageset/*.png"))):
        canvas(info, Image.open(f).size, 0.23, DARK_BG).convert("RGB").save(f)
        written.append(f)
    sheet(info)
    print(f"{len(written)} files written")


def sheet(info):
    """Check sheet: the badge at the sizes the app shows, on dark and light."""
    sizes = [24, 38, 64, 84, 192]
    out = Image.new("RGBA", (sum(sizes) + 20 * (len(sizes) + 1), 2 * (192 + 40)), (0, 0, 0, 255))
    for row, bg in enumerate([(23, 24, 26, 255), (250, 248, 243, 255)]):
        band = Image.new("RGBA", (out.width, 232), bg)
        x = 20
        for s in sizes:
            band.alpha_composite(badge(info, s), (x, (232 - s) // 2))
            x += s + 20
        out.alpha_composite(band, (0, row * 232))
    out.convert("RGB").save("/tmp/tb-logo-sheet.png")


if __name__ == "__main__":
    main()
