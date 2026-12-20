"""Build final extension and store icons from the selected B icon draft.

Run from anywhere:
    python tools/build_icons.py
Requires Pillow and numpy (both available in the bundled workspace Python).
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
DRAFT_GENERATOR = ROOT / "设计稿" / "图标草案" / "generate_icons.py"
EXTENSION_ICONS = ROOT / "extension" / "icons"
STORE_ASSETS = ROOT / "store-assets"


def load_selected_icon():
    spec = importlib.util.spec_from_file_location("bili_icon_draft", DRAFT_GENERATOR)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"无法加载图标草案脚本：{DRAFT_GENERATOR}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.option_b()


def save_png(master: Image.Image, size: int, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    # Resize straight from the 1024px master with high-quality resampling.
    icon = master.resize((size, size), Image.Resampling.LANCZOS)
    icon.save(target, format="PNG", optimize=True)
    print(f"{size:>4}px -> {target}")


def main() -> None:
    master = load_selected_icon().convert("RGBA")
    for size in (16, 32, 48, 128):
        save_png(master, size, EXTENSION_ICONS / f"icon{size}.png")

    # Store listing logo: Edge recommends 300x300 (minimum 128x128).
    save_png(master, 300, STORE_ASSETS / "icon-300.png")
    # Larger transparent master for the public repo / future assets.
    save_png(master, 512, STORE_ASSETS / "icon-512.png")


if __name__ == "__main__":
    main()
