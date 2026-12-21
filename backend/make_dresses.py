"""Demo dresses (transparent PNG) generate karta hai. Apni real dress images
static/dresses/ me daal do (PNG, transparent background) aur main.py ka CATALOG update kar do."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).parent / "static" / "dresses"
OUT.mkdir(parents=True, exist_ok=True)

COLORS = {
    "lilac-blazer": (198, 170, 214),
    "butter-trousers": (244, 229, 160),
    "sage-top": (170, 196, 176),
    "rose-dress": (222, 140, 150),
    "midnight-dress": (34, 40, 74),
    "coral-dress": (240, 150, 120),
}

def draw_dress(color, path):
    W, H = 600, 900
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    dark = tuple(int(c * 0.82) for c in color)
    d.polygon([(215, 40), (255, 40), (300, 120), (345, 40), (385, 40), (410, 200), (190, 200)], fill=color)
    d.polygon([(190, 200), (410, 200), (440, 330), (560, 860), (40, 860), (160, 330)], fill=color)
    d.polygon([(160, 330), (440, 330), (445, 350), (155, 350)], fill=dark)
    d.polygon([(300, 350), (330, 860), (270, 860)], fill=dark)
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    im.save(path)

for name, col in COLORS.items():
    draw_dress(col, OUT / f"{name}.png")
print("Done:", OUT)
