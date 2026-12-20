"""Generate original icon drafts for the B站快捷搜索 browser extension.

The drafts are design mock-ups only. They combine an original magnifier with a
play triangle and intentionally do not reuse Bilibili's TV mascot or logo.
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


HERE = Path(__file__).resolve().parent
W = 1024
PAD = 58
RADIUS = 228

PINK = (251, 114, 153)
PINK_LIGHT = (255, 135, 171)
PINK_DARK = (232, 77, 128)
BLUE = (0, 174, 236)
BLUE_DEEP = (10, 137, 213)
NAVY = (31, 40, 64)
WHITE = (255, 255, 255)


def gradient(stops, width=W, height=W):
    """Vertical-diagonal gradient; stops is [(position, (r, g, b)), ...]."""
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    t = (xs / max(width - 1, 1) * 0.62 + ys / max(height - 1, 1) * 0.38)
    t = np.clip(t, 0.0, 1.0)
    out = np.zeros((height, width, 3), dtype=np.float32)
    positions = [s[0] for s in stops]
    for c in range(3):
        values = [s[1][c] for s in stops]
        out[:, :, c] = np.interp(t, positions, values)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def rounded_mask(pad=PAD, radius=RADIUS):
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (pad, pad, W - pad - 1, W - pad - 1), radius=radius, fill=255
    )
    return mask


def glyph_masks():
    """Return (white glyph mask, play cutout mask)."""
    glyph = Image.new("L", (W, W), 0)
    d = ImageDraw.Draw(glyph)

    cx, cy, r = 426, 418, 228
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)

    # Handle runs diagonally down-right from beneath the lens.
    handle_start = (548, 548)
    handle_end = (778, 778)
    handle_width = 88
    d.line((handle_start, handle_end), fill=255, width=handle_width)
    for px, py in (handle_start, handle_end):
        d.ellipse(
            (px - handle_width // 2, py - handle_width // 2,
             px + handle_width // 2, py + handle_width // 2),
            fill=255,
        )

    cutout = Image.new("L", (W, W), 0)
    tri = [(378, 339), (378, 497), (520, 418)]
    ImageDraw.Draw(cutout).polygon(tri, fill=255)
    return glyph, cutout


def combine_glyph(tile, glyph, cutout, glyph_color=WHITE, cutout_color=None):
    out = tile.copy()
    inner = Image.new("RGBA", (W, W), glyph_color + (0,))
    inner.putalpha(glyph)
    out = Image.alpha_composite(out, inner)
    if cutout is not None and cutout_color is None:
        # Punch the play triangle out of the white lens so the tile gradient
        # underneath is visible.
        alpha = out.getchannel("A")
        alpha = Image.fromarray(
            np.where(np.array(cutout) > 0, 0, np.array(alpha)).astype(np.uint8), "L"
        )
        out.putalpha(alpha)
    elif cutout is not None:
        # Draw an explicit colored or gradient-filled play triangle in the
        # center of the lens.
        if isinstance(cutout_color, Image.Image):
            colored_triangle = cutout_color.convert("RGBA").copy()
        else:
            colored_triangle = Image.new("RGBA", (W, W), cutout_color + (0,))
        colored_triangle.putalpha(cutout)
        out = Image.alpha_composite(out, colored_triangle)
    return out


def make_tile(pad, radius, mask_color=None):
    mask = rounded_mask(pad=pad, radius=radius)
    tile = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    if mask_color is not None:
        solid = Image.new("RGBA", (W, W), mask_color + (255,))
        tile.paste(solid, (0, 0), mask)
    return tile, mask


def option_a():
    grad = gradient([(0.0, PINK_LIGHT), (0.48, PINK), (1.0, PINK_DARK)]).convert("RGBA")
    tile, mask = make_tile(PAD, RADIUS)
    tile.paste(grad, (0, 0), mask)
    glyph, cutout = glyph_masks()
    return combine_glyph(tile, glyph, cutout)


def option_b():
    grad = gradient(
        [(0.0, PINK_LIGHT), (0.32, PINK), (0.68, (190, 105, 210)), (1.0, BLUE)]
    ).convert("RGBA")
    tile, mask = make_tile(PAD, RADIUS)
    tile.paste(grad, (0, 0), mask)
    glyph, cutout = glyph_masks()
    # Selected direction: the play triangle uses the same pink -> blue palette
    # as the surrounding tile so it feels integrated instead of a hot pink spot.
    # Give the small triangle its own full-range gradient; using the tile's
    # gradient at this central position would only reveal its purple midpoint.
    tri_box = cutout.getbbox()
    tri_w = tri_box[2] - tri_box[0]
    tri_h = tri_box[3] - tri_box[1]
    local = gradient(
        [(0.0, (255, 126, 168)), (0.34, PINK), (0.64, (169, 119, 235)), (1.0, BLUE)],
        width=tri_w,
        height=tri_h,
    )
    g = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    g.paste(local.convert("RGBA"), (tri_box[0], tri_box[1]))
    return combine_glyph(tile, glyph, cutout, cutout_color=g)


def option_c():
    # Light tile, gradient glyph: quieter and more native-looking on a toolbar.
    tile, mask = make_tile(PAD, RADIUS)
    tile.paste(Image.new("RGBA", (W, W), (255, 251, 253, 255)), (0, 0), mask)

    # Thin soft pink outline for definition on light toolbars.
    outline = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(outline).rounded_rectangle(
        (PAD, PAD, W - PAD - 1, W - PAD - 1),
        radius=RADIUS,
        outline=(251, 114, 153, 255),
        width=14,
    )
    tile = Image.alpha_composite(tile, outline)

    glyph, cutout = glyph_masks()
    glyph_color = gradient([(0.0, PINK), (0.55, (212, 93, 191)), (1.0, BLUE)]).convert("RGBA")
    glyph_color.putalpha(glyph)
    # Remove the play triangle from the gradient glyph and fill with white tile.
    a = np.array(glyph_color.getchannel("A"))
    a[np.array(cutout) > 0] = 0
    glyph_color.putalpha(Image.fromarray(a, "L"))
    return Image.alpha_composite(tile, glyph_color)


def save_option(name, img):
    img.resize((512, 512), Image.Resampling.LANCZOS).save(HERE / f"{name}.png")
    img.resize((256, 256), Image.Resampling.LANCZOS).save(HERE / f"{name}-256.png")


def make_preview():
    entries = [
        ("A", "玫粉渐变", option_a()),
        ("B", "粉蓝渐变 + 渐变播放三角", option_b()),
        ("C", "白底渐变线条", option_c()),
    ]
    sheet_w, sheet_h = 1320, 690
    sheet = Image.new("RGB", (sheet_w, sheet_h), (246, 247, 251))
    draw = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 34)
    label_font = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", 27)
    sub_font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 19)
    draw.text((40, 28), "B站快捷搜索 · 图标草案", font=title_font, fill=(29, 33, 45))

    card_w, card_h = 400, 520
    start_x, start_y, gap = 40, 100, 20
    for idx, (letter, label, img) in enumerate(entries):
        x = start_x + idx * (card_w + gap)
        y = start_y
        draw.rounded_rectangle(
            (x, y, x + card_w, y + card_h), radius=26, fill=(255, 255, 255),
            outline=(227, 230, 238), width=2,
        )
        big = img.resize((232, 232), Image.Resampling.LANCZOS)
        sheet.paste(big, (x + (card_w - 232) // 2, y + 26), big)
        draw.text((x + 30, y + 282), f"{letter} · {label}", font=label_font, fill=(29, 33, 45))

        # Show how the mark reads at toolbar sizes, on light and dark strips.
        small_top = y + 350
        strip_w = card_w - 58
        draw.rounded_rectangle((x + 29, small_top, x + 29 + strip_w, small_top + 126), radius=16,
                               fill=(242, 243, 247), outline=(228, 230, 237), width=1)
        for i, size in enumerate((48, 32, 16)):
            icon = img.resize((size, size), Image.Resampling.LANCZOS)
            px = x + 55 + i * 80
            py = small_top + (126 - size) // 2
            sheet.paste(icon, (px, py), icon)
        draw.text((x + 295, small_top + 49), "浅色背景", font=sub_font, fill=(110, 116, 130))

        dark_top = small_top + 140
        draw.rounded_rectangle((x + 29, dark_top, x + 29 + strip_w, dark_top + 46), radius=12,
                               fill=(40, 44, 56))
        # Tiny dark-theme icons are shown separately so the translucent edges blend.
        dx = x + 30
        for size in (24, 20, 16):
            icon = img.resize((size, size), Image.Resampling.LANCZOS)
            sheet.paste(icon, (dx, dark_top + (46 - size) // 2), icon)
            dx += size + 14
        draw.text((x + 152, dark_top + 10), "深色工具栏", font=sub_font, fill=(81, 87, 104))

    sheet.save(HERE / "图标草案总览.png")


if __name__ == "__main__":
    HERE.mkdir(parents=True, exist_ok=True)
    save_option("A-玫粉渐变", option_a())
    save_option("B-粉蓝渐变", option_b())
    save_option("C-白底渐变", option_c())
    make_preview()
    print("generated:", HERE)
