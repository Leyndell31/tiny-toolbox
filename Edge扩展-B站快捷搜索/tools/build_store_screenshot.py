"""Compose a 1280x800 store listing screenshot from the real popup capture.

Input : tests/artifacts/popup-typed.png  (actual Edge headless popup, 2x DPR)
Output: store-assets/screenshot-1-1280x800.png
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent.parent
POPUP_SHOT = ROOT / "tests" / "artifacts" / "popup-typed.png"
APP_ICON = ROOT / "store-assets" / "icon-512.png"
TARGET = ROOT / "store-assets" / "screenshot-1-1280x800.png"

W, H = 1280, 800
INK = (28, 31, 47)
MUTED = (92, 98, 119)
SOFT_MUTED = (112, 118, 138)
PINK = (251, 114, 153)
VIOLET = (173, 121, 234)
BLUE = (0, 174, 236)


def make_background() -> Image.Image:
    # Soft pastel gradient from warm pink-white to cool blue-white.
    corners = np.array(
        [[255, 247, 250], [249, 247, 255], [240, 248, 255]], dtype=np.float32
    )
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    t = xs / (W - 1) * 0.58 + ys / (H - 1) * 0.42
    rgb = np.zeros((H, W, 3), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = np.interp(t, [0.0, 0.52, 1.0], corners[:, c])
    base = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

    # Very soft color glows to add depth without distracting from content.
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(glow)
    d.ellipse((1010, -190, 1460, 270), fill=PINK + (58,))
    d.ellipse((1010, 545, 1450, 980), fill=BLUE + (52,))
    d.ellipse((-220, 560, 230, 1010), fill=VIOLET + (30,))
    glow = glow.filter(ImageFilter.GaussianBlur(105))
    return Image.alpha_composite(base, glow)


def rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255
    )
    return mask


def main() -> None:
    if not POPUP_SHOT.exists():
        raise SystemExit(f"missing popup screenshot: {POPUP_SHOT}; run tests/edge-e2e.mjs first")
    if not APP_ICON.exists():
        raise SystemExit(f"missing app icon: {APP_ICON}; run tools/build_icons.py first")

    canvas = make_background().convert("RGBA")
    draw = ImageDraw.Draw(canvas)

    font_title = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 64)
    font_sub = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 30)
    font_feature = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 26)
    font_small = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 19)
    font_caption = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 20)

    # Brand mark, 112px.
    icon = Image.open(APP_ICON).convert("RGBA").resize((112, 112), Image.Resampling.LANCZOS)
    canvas.alpha_composite(icon, (78, 90))

    # Headline + subtitle.
    draw = ImageDraw.Draw(canvas)
    draw.text((78, 228), "B站快捷搜索", font=font_title, fill=INK)
    draw.text((82, 334), "划词右键，或点图标直接搜", font=font_sub, fill=MUTED)

    # Small gradient dot helper for the feature rows.
    def gradient_dot(cx: int, cy: int, radius: int) -> None:
        d = 2 * radius + 2
        grad = Image.new("RGBA", (d, d), (0, 0, 0, 0))
        arr = np.zeros((d, d, 4), dtype=np.uint8)
        ys, xs = np.mgrid[0:d, 0:d].astype(np.float32)
        t = (xs + ys) / max(2 * (d - 1), 1)
        cols = np.array([PINK, VIOLET, BLUE], dtype=np.float32)
        for c in range(3):
            arr[:, :, c] = np.interp(t, [0, 0.52, 1], cols[:, c]).astype(np.uint8)
        arr[:, :, 3] = (np.array(rounded_mask((d, d), radius)) > 0) * 255
        grad = Image.fromarray(arr, "RGBA")
        canvas.alpha_composite(grad, (cx - radius, cy - radius))

    # Two feature lines.
    gradient_dot(92, 443, 9)
    draw = ImageDraw.Draw(canvas)
    draw.text((116, 425), "划词右键：选中文字即可搜", font=font_feature, fill=INK)

    gradient_dot(92, 508, 9)
    draw = ImageDraw.Draw(canvas)
    draw.text((116, 490), "图标弹窗：输入后回车即搜", font=font_feature, fill=INK)

    # Small trust strip.
    strip_text = "不保存输入 · 无账号 · 无统计"
    bbox = draw.textbbox((0, 0), strip_text, font=font_small)
    tw = bbox[2] - bbox[0]
    strip = (80, 607, 80 + tw + 42, 652)
    draw.rounded_rectangle(strip, radius=22, fill=(255, 255, 255, 196), outline=(255, 216, 232, 255), width=2)
    draw.text((80 + 21, 617), strip_text, font=font_small, fill=SOFT_MUTED)

    # Actual popup capture, rounded + soft shadow.
    popup = Image.open(POPUP_SHOT).convert("RGBA")
    if popup.size != (752, 326):
        popup = popup.resize((752, 326), Image.Resampling.LANCZOS)
    px, py = 456, 231
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (px - 6, py + 2, px + 752 + 6, py + 326 + 20), radius=30, fill=(77, 60, 119, 66)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(28))
    canvas = Image.alpha_composite(canvas, shadow)

    popup_canvas = Image.new("RGBA", (752, 326), (0, 0, 0, 0))
    popup_canvas.paste(popup, (0, 0), rounded_mask(popup.size, 28))
    canvas.alpha_composite(popup_canvas, (px, py))

    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((px, py, px + 752 - 1, py + 326 - 1), radius=28, outline=(255, 222, 235, 210), width=2)

    caption = "真实弹窗界面 · 输入后按回车或点放大镜搜索"
    cb = draw.textbbox((0, 0), caption, font=font_caption)
    cw = cb[2] - cb[0]
    draw.text((px + (752 - cw) // 2, 592), caption, font=font_caption, fill=SOFT_MUTED)

    # A small floating badge on the popup card to reinforce the two entry points.
    # (Kept outside the actual popup capture, part of the listing artwork.)
    badge_text = "两种入口，一个搜索框"
    bb = draw.textbbox((0, 0), badge_text, font=font_caption)
    bw = bb[2] - bb[0] + 40
    bx, by = px + 752 - bw - 18, py - 18
    draw.rounded_rectangle((bx, by, bx + bw, by + 42), radius=21, fill=(255, 255, 255, 245), outline=(255, 214, 231, 255), width=2)
    draw.text((bx + 20, by + 8), badge_text, font=font_caption, fill=MUTED)

    final = canvas.convert("RGB")
    final.save(TARGET, format="PNG", optimize=True)
    print(f"Saved store screenshot: {TARGET} ({final.width}x{final.height})")


if __name__ == "__main__":
    main()
