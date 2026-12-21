"""Build the compact offline English-Chinese dictionary shipped with the extension.

Source: ECDICT (https://github.com/skywind3000/ECDICT), MIT licensed.
Pinned revision: 39cfb9672c0906b63569e0453c2e6abfb9ab182a (2026-11-02).

The full CSV has ~770k rows.  Shipping it as-is would make the extension
unnecessarily large, so this script keeps:
  * common single English words (frequency, exam tag, Collins, Oxford), and
  * an alias table for their inflected forms (went -> go, running -> run, ...).

Unknown / rare words simply fall through to the configured online translator.
The generated JSON is deterministic for a given source CSV.

Usage:
    python tools/build_dictionary.py
    python tools/build_dictionary.py --source C:\\path\\to\\ecdict.csv
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
import tempfile
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "extension" / "data"
OUTPUT = DATA_DIR / "ecdict-basic.json"
LICENSE = DATA_DIR / "ECDICT-LICENSE.txt"

SOURCE_REVISION = "39cfb9672c0906b63569e0453c2e6abfb9ab182a"
SOURCE_URL = (
    "https://raw.githubusercontent.com/skywind3000/ECDICT/"
    f"{SOURCE_REVISION}/ecdict.csv"
)
LICENSE_URL = (
    "https://raw.githubusercontent.com/skywind3000/ECDICT/"
    f"{SOURCE_REVISION}/LICENSE"
)

# A single word made of Latin letters, with optional internal apostrophes/hyphens.
SINGLE_WORD_RE = re.compile(r"^[A-Za-z][A-Za-z'’.-]*$")
# Only keep forms made of ordinary letters/apostrophes/hyphens.
FORM_RE = re.compile(r"^[a-z][a-z'’-]*$")

MAX_SENSES = 12
MAX_SENSE_LENGTH = 360


def is_common(row: dict[str, str]) -> bool:
    """Whether a word belongs to a common-word list in ECDICT."""
    return bool(
        row["tag"].strip()
        or int(row["collins"] or 0) > 0
        or row["oxford"] == "1"
        or int(row["bnc"] or 0) > 0
        or int(row["frq"] or 0) > 0
    )


def split_translation(raw: str) -> list[str]:
    """ECDICT stores literal backslash-n separators in its CSV translation column."""
    text = raw.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\r\n", "\n").replace("\r", "\n")
    lines: list[str] = []
    for line in text.split("\n"):
        line = re.sub(r"\s+", " ", line).strip()
        if not line:
            continue
        if len(line) > MAX_SENSE_LENGTH:
            line = line[: MAX_SENSE_LENGTH - 1].rstrip() + "…"
        lines.append(line)
    return lines[:MAX_SENSES]


def parse_exchange(raw: str) -> list[tuple[str, str]]:
    """Parse 'p:ran/i:running/0:run' into (type, value) pairs."""
    pairs: list[tuple[str, str]] = []
    for part in raw.split("/"):
        if ":" not in part:
            continue
        kind, value = part.split(":", 1)
        value = value.strip()
        if value:
            pairs.append((kind.strip(), value))
    return pairs


def load_rows(source: Path) -> list[dict[str, str]]:
    csv.field_size_limit(10_000_000)
    with source.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def build(rows: list[dict[str, str]]) -> dict:
    # Case-insensitive lookup key -> the (unique) ECDICT row.
    base: dict[str, dict[str, str]] = {}
    for row in rows:
        word = row["word"].strip()
        if not word or not row["translation"].strip():
            continue
        if " " in word or not SINGLE_WORD_RE.fullmatch(word):
            continue
        if not is_common(row):
            continue
        base.setdefault(word.lower(), row)

    # Inflected form -> lemma.  Only common lemmas contribute forms.
    form_candidates: defaultdict[str, set[str]] = defaultdict(set)
    for key, row in base.items():
        for kind, value in parse_exchange(row["exchange"]):
            if kind not in {"0", "p", "d", "i", "3", "s", "r", "t"}:
                continue
            form = value.lower().replace("’", "'")
            if form == key or " " in form or not FORM_RE.fullmatch(form):
                continue
            # "0" usually points at the lemma itself; the others are generated forms.
            if len(form) <= 48:
                form_candidates[form].add(key)

    entries: dict[str, list] = {}
    for key in sorted(base):
        row = base[key]
        senses = split_translation(row["translation"])
        if not senses:
            continue
        phonetic = re.sub(r"\s+", " ", row["phonetic"]).strip()
        entries[key] = [phonetic, senses]

    # Deterministic choice when a form can point at several lemmas (saw -> see, saw...).
    forms = {
        form: sorted(lemmas)[0]
        for form, lemmas in sorted(form_candidates.items())
        if sorted(lemmas)[0] in entries
    }

    return {
        "version": 1,
        "source": {
            "name": "ECDICT",
            "url": "https://github.com/skywind3000/ECDICT",
            "revision": SOURCE_REVISION,
            "license": "MIT",
        },
        "entries": entries,
        "forms": forms,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, help="path to an existing ecdict.csv")
    args = parser.parse_args()

    source = args.source
    if source is None:
        source = Path(tempfile.gettempdir()) / f"ecdict-{SOURCE_REVISION[:12]}.csv"
        if not source.exists():
            print(f"Downloading ECDICT -> {source}")
            urllib.request.urlretrieve(SOURCE_URL, source)

    rows = load_rows(source)
    print(f"Source rows: {len(rows):,}")
    payload = build(rows)
    print(f"Common headwords: {len(payload['entries']):,}")
    print(f"Inflection aliases: {len(payload['forms']):,}")

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_bytes(serialized.encode("utf-8"))
    sha = hashlib.sha256(OUTPUT.read_bytes()).hexdigest()
    print(f"Wrote {OUTPUT} ({OUTPUT.stat().st_size:,} bytes, sha256 {sha})")

    if not LICENSE.exists():
        print(f"Downloading ECDICT license -> {LICENSE}")
        urllib.request.urlretrieve(LICENSE_URL, LICENSE)
    print(f"License present: {LICENSE} ({LICENSE.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
