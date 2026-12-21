"""Build the compact offline Chinese-English dictionary shipped with the extension.

Source: CC-CEDICT (https://cc-cedict.org/), CC BY-SA 4.0.
This project uses the official CC-CEDICT Editor GZip export:
https://cc-cedict.org/editor/editor_export_cedict.php?c=gz

The export is a live "latest" file, so this script pins the SHA-256 of the
snapshot used for the release. If the upstream export has moved on, download a
new snapshot explicitly and update SOURCE_SHA256 + SOURCE_DATE together.

Modifications made by this script (all data remains CC BY-SA 4.0):
  * parse the CEDICT text lines into compact JSON arrays
    [traditional, simplified-or-null, accented pinyin, english definitions[]]
  * convert numeric pinyin (sou1 suo3) to tone marks (sōu suǒ)
  * do not drop definitions
The runtime builds the simplified/traditional lookup index lazily.

Usage:
    python tools/build_cedict.py
    python tools/build_cedict.py --source C:\\path\\to\\cedict.txt.gz
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "extension" / "data"
OUTPUT = DATA_DIR / "cc-cedict.json"
LICENSE_OUTPUT = DATA_DIR / "CC-BY-SA-4.0.txt"

SOURCE_URL = "https://cc-cedict.org/editor/editor_export_cedict.php?c=gz"
SOURCE_SHA256 = "dca71996915c1167f14d2dad553a5fb31d5a074aebd78a403169e2e688cd18e6"
SOURCE_DATE = "2026-12-21T10:02:36Z"
SOURCE_ENTRIES = 125611
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt"

LINE_RE = re.compile(r"^(\S+) (\S+) \[([^\]]+)\] /(.*)/$")

# Tone marks indexed by tone number - 1. Tone 5 is neutral.
MARKS = {
    "a": ["ā", "á", "ǎ", "à", "a"],
    "e": ["ē", "é", "ě", "è", "e"],
    "i": ["ī", "í", "ǐ", "ì", "i"],
    "o": ["ō", "ó", "ǒ", "ò", "o"],
    "u": ["ū", "ú", "ǔ", "ù", "u"],
    "ü": ["ǖ", "ǘ", "ǚ", "ǜ", "ü"],
}


def mark_syllable(token: str) -> str:
    """Convert one numeric-tone pinyin token (sou1, lu:4, r5) to tone marks."""
    if not token or token[-1] not in "012345":
        return token.replace("u:", "ü").replace("U:", "Ü")
    tone = int(token[-1])
    body = token[:-1].replace("u:", "ü").replace("U:", "Ü")
    lower = body.lower()
    if tone == 0 or tone == 5:
        return body

    # Standard pinyin tone placement: a/e win; in "ou" the o takes the mark;
    # otherwise the last vowel gets it.
    if "a" in lower:
        index = lower.index("a")
    elif "e" in lower:
        index = lower.index("e")
    elif "ou" in lower:
        index = lower.index("o")
    else:
        index = -1
        for i in range(len(lower) - 1, -1, -1):
            if lower[i] in "aeiouü":
                index = i
                break
    if index < 0:
        return body
    original = body[index]
    marked = MARKS[original.lower()][tone - 1]
    if original.isupper():
        marked = marked[0].upper() + marked[1:]
    return body[:index] + marked + body[index + 1 :]


def tone_marks(pinyin: str) -> str:
    return " ".join(mark_syllable(token) for token in pinyin.split())


def read_source(path: Path) -> str:
    if path.suffix.lower() == ".gz":
        with gzip.open(path, "rt", encoding="utf-8", newline="") as handle:
            return handle.read()
    return path.read_text(encoding="utf-8")


def parse_source(text: str) -> tuple[dict, list[list]]:
    metadata: dict[str, str] = {}
    entries: list[list] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#!"):
            body = line[2:].strip()
            if "=" in body:
                key, value = body.split("=", 1)
                metadata[key.strip()] = value.strip()
            continue
        if line.startswith("#"):
            continue
        match = LINE_RE.match(line)
        if not match:
            raise ValueError(f"Line {lineno} is not a CEDICT entry: {line[:160]}")
        traditional, simplified, pinyin, raw_defs = match.groups()
        definitions = raw_defs.split("/")
        if any(not item.strip() for item in definitions):
            raise ValueError(f"Line {lineno} has an empty definition: {line[:160]}")
        entries.append(
            [
                traditional,
                None if simplified == traditional else simplified,
                tone_marks(pinyin),
                definitions,
            ]
        )
    return metadata, entries


def download_source() -> Path:
    target = Path(tempfile.gettempdir()) / f"cc-cedict-{SOURCE_SHA256[:12]}.txt.gz"
    if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == SOURCE_SHA256:
        return target
    print(f"Downloading CC-CEDICT snapshot -> {target}")
    request = urllib.request.Request(SOURCE_URL, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SOURCE_SHA256:
        raise SystemExit(
            "Downloaded CC-CEDICT export does not match the pinned snapshot.\n"
            f"  expected: {SOURCE_SHA256}\n  actual:   {digest}\n"
            "Review the new upstream export, then update SOURCE_SHA256/SOURCE_DATE "
            "and the license notice before building."
        )
    target.write_bytes(data)
    return target


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, help="path to a downloaded CC-CEDICT .txt or .txt.gz")
    args = parser.parse_args()

    source = args.source if args.source is not None else download_source()
    source_bytes = source.read_bytes()
    if source.suffix.lower() == ".gz":
        source_digest = hashlib.sha256(source_bytes).hexdigest()
        if source_digest != SOURCE_SHA256 and args.source is not None:
            print(f"Note: custom source SHA-256 is {source_digest} (expected snapshot {SOURCE_SHA256})")

    metadata, entries = parse_source(read_source(source))
    if not entries:
        raise SystemExit("No CEDICT entries parsed")
    if len(entries) != SOURCE_ENTRIES:
        print(f"Note: parsed {len(entries):,} entries (pinned snapshot note says {SOURCE_ENTRIES:,})")

    payload = {
        "version": 1,
        "source": {
            "name": "CC-CEDICT",
            "publisher": "MDBG",
            "url": "https://cc-cedict.org/",
            "download": SOURCE_URL,
            "date": metadata.get("date", SOURCE_DATE),
            "license": "CC BY-SA 4.0",
            "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
            "attribution": "CC-CEDICT contributors and MDBG; original CEDICT Copyright (C) 1997, 1998 Paul Andrew Denisowski",
            "sourceSha256": SOURCE_SHA256,
            "modifications": "Parsed CEDICT text into compact arrays [traditional, simplified or null, tone-marked pinyin, English definitions]; no definitions removed.",
        },
        "entries": entries,
    }
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_bytes(serialized.encode("utf-8"))
    print(f"Wrote {OUTPUT} ({OUTPUT.stat().st_size:,} bytes, sha256 {hashlib.sha256(OUTPUT.read_bytes()).hexdigest()})")
    print(f"Entries: {len(entries):,}; source date: {payload['source']['date']}")

    if not LICENSE_OUTPUT.exists():
        print(f"Downloading CC BY-SA 4.0 legal text -> {LICENSE_OUTPUT}")
        request = urllib.request.Request(LICENSE_URL, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=60) as response:
            LICENSE_OUTPUT.write_bytes(response.read())
    print(f"License text present: {LICENSE_OUTPUT} ({LICENSE_OUTPUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    main()
