"""Generate the original icon for 划词快捷翻译.

Design: a rounded square with a blue-to-teal gradient and a white "A 文"
mark.  Everything is generated locally with Pillow; no external assets.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICON_DIR = ROOT / "extension" / "icons"
STORE_DIR = ROOT / "store-assets"
S = 1024


def gradient_square() -> Image.Image:
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    t = np.clip((xx + yy) / (2 * (S - 1)), 0, 1)[..., None]
    start = np.array([42, 86, 226], dtype=np.float32)  # #2A56E2
    end = np.array([9, 171, 164], dtype=np.float32)  # #09ABA4
    rgb = (start * (1 - t) + end * t).astype(np.uint8)
    image = Image.fromarray(rgb, "RGB").convert("RGBA")

    # Soft highlight in the top-left: keeps the gradient from looking flat.
    glow = Image.new("RGBA", (S, S), (255, 255, 255, 0))
    gd = ImageDraw.Draw(glow)
    for radius, alpha in ((430, 8), (300, 10), (180, 12)):
        gd.ellipse((150 - radius, 130 - radius, 150 + radius, 130 + radius), fill=(255, 255, 255, alpha))
    image = Image.alpha_composite(image, glow)

    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=232, fill=255)
    image.putalpha(mask)
    return image


def draw_centered(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, cx: int, cy: int, fill):
    bbox = font.getbbox(text)
    w = bbox[2] - bbox[0]
    h = bbox[3] - bbox[1]
    draw.text((cx - w / 2 - bbox[0], cy - h / 2 - bbox[1]), text, font=font, fill=fill)


def build_master() -> Image.Image:
    icon = gradient_square()
    overlay = Image.new("RGBA", (S, S), (240, 250, 255, 0))
    draw = ImageDraw.Draw(overlay)

    latin = ImageFont.truetype(r"C:\Windows\Fonts\seguisb.ttf", 430)
    chinese = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 372)

    # Two glyphs, side by side, like a compact translation card.
    draw_centered(draw, "A", latin, 323, 493, (255, 255, 255, 250))
    draw_centered(draw, "文", chinese, 699, 515, (255, 255, 255, 250))

    # Small underline accent: makes the two glyphs read as one mark at 48px+.
    draw.rounded_rectangle((322, 746, 702, 782), radius=18, fill=(255, 255, 255, 130))

    return Image.alpha_composite(icon, overlay)


def save_at(master: Image.Image, size: int, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    image = master.resize((size, size), Image.Resampling.LANCZOS)
    image.save(target, format="PNG", optimize=True)
    print(f"{size:>4}px -> {target}")


def main() -> None:
    master = build_master()
    for size in (16, 32, 48, 128):
        save_at(master, size, ICON_DIR / f"icon{size}.png")
    save_at(master, 300, STORE_DIR / "icon-300.png")
    save_at(master, 512, STORE_DIR / "icon-512.png")


if __name__ == "__main__":
    main()
