"""Create the store-upload ZIP containing only the extension payload.

Usage:
    python tools/package_extension.py

Output:
    dist/huaci-quick-translate-<version>.zip
    dist/SHA256SUMS.txt
"""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXTENSION = ROOT / "extension"
DIST = ROOT / "dist"
PREFIX = "huaci-quick-translate"


def collect_files() -> list[Path]:
    return sorted(
        p
        for p in EXTENSION.rglob("*")
        if p.is_file()
        and "__pycache__" not in p.parts
        and not p.name.startswith("._")
        and p.name not in {".DS_Store", "Thumbs.db"}
    )


def main() -> None:
    manifest = json.loads((EXTENSION / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    name = manifest["name"]
    target = DIST / f"{PREFIX}-{version}.zip"
    DIST.mkdir(parents=True, exist_ok=True)

    files = collect_files()
    if not files:
        raise RuntimeError("extension folder is empty")
    if "manifest.json" not in {p.relative_to(EXTENSION).as_posix() for p in files}:
        raise RuntimeError("manifest.json must be at the ZIP root")

    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file in files:
            zf.write(file, file.relative_to(EXTENSION).as_posix())

    with zipfile.ZipFile(target) as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"zip integrity check failed at {bad}")
        names = zf.namelist()
        packaged_manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if packaged_manifest["name"] != name or packaged_manifest["version"] != version:
            raise RuntimeError("packaged manifest mismatch")
        if any(n.startswith("extension/") for n in names):
            raise RuntimeError("zip has an unexpected top-level wrapper folder")
        for required in ("background.js", "content.js", "popup.html", "options.html",
                         "data/ecdict-basic.json", "data/ECDICT-LICENSE.txt"):
            if required not in names:
                raise RuntimeError(f"missing required packaged file: {required}")

    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    (DIST / "SHA256SUMS.txt").write_text(f"{digest}  {target.name}\n", encoding="utf-8")

    print(f"Packaged: {target}")
    print(f"Files:    {len(names)}")
    print(f"Size:     {target.stat().st_size:,} bytes")
    print(f"SHA-256:  {digest}")
    for n in names:
        print(f"  {n}")


if __name__ == "__main__":
    main()
