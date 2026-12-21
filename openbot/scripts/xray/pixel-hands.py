"""Draws OpenBot's two robot hands in X-RAY's pixels. Run it once on the original pictures:
python scripts/xray/pixel-hands.py <folder with the originals> <folder for the results>"""
import colorsys, sys
from pathlib import Path
from PIL import Image

CELL = 12
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
TONES = [(5, 5, 5), (74, 74, 72), (156, 156, 152), (242, 242, 238)]
# the little screen on the hand: too small to sample, so its face is set by hand
SCREEN = {"free": (146, 17), "more": (145, 14)}
FACE = ["............", "............", "...##..##...", "...##..##...", "...##..##...", "............",
        "...#....#...", "....####....", "............", "............"]
ACCENT = {"free": (155, 123, 255), "more": (245, 128, 62)}

for name, accent in ACCENT.items():
    picture = Image.open(Path(sys.argv[1]) / f"robot-hand-{name}.webp").convert("RGBA")
    width, height = picture.width // CELL, picture.height // CELL
    small = picture.convert("RGBa").resize((width, height), Image.BOX).convert("RGBA")
    there = [[small.getpixel((x, y))[3] > 127 for x in range(width)] for y in range(height)]
    out = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    for y in range(height):
        for x in range(width):
            if not there[y][x]:
                near = [(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))]
                if any(0 <= i < width and 0 <= j < height and there[j][i] for i, j in near):
                    out.putpixel((x, y), (*accent, 255))
                continue
            r, g, b, _ = small.getpixel((x, y))
            _, saturation, value = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if saturation > 0.16 and value > 0.45:
                shade = 1 if value > 0.72 else 0.72
                out.putpixel((x, y), (*(round(c * shade) for c in accent), 255))
                continue
            light = min(1, (0.3 * r + 0.59 * g + 0.11 * b) / 235) ** 0.72
            level = light * 3 + ((BAYER[y % 4][x % 4] + 0.5) / 16 - 0.5) * 0.8
            out.putpixel((x, y), (*TONES[max(0, min(3, round(level)))], 255))
    for y, row in enumerate(FACE):
        for x, dot in enumerate(row):
            out.putpixel((SCREEN[name][0] + x, SCREEN[name][1] + y), (*(accent if dot == "#" else TONES[0]), 255))
    canvas = Image.new("RGBA", picture.size, (0, 0, 0, 0))
    canvas.paste(out.resize((width * CELL, height * CELL), Image.NEAREST), (picture.width - width * CELL, 0))
    canvas.save(Path(sys.argv[2]) / f"robot-hand-{name}.webp", lossless=True)
