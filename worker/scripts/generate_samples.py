"""Fetch and prepare the CC0 sample photograph pair in web/public/samples/.

Source photo:
- Title: General Rafael Urdaneta Bridge view from the lake to Cabimas side
- Author: Wilfredo Rodríguez (Wilfredor)
- License: CC0 1.0 Universal (Public Domain Dedication)
  https://creativecommons.org/publicdomain/zero/1.0/
- Source:
  https://commons.wikimedia.org/wiki/File:General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg

Produces:
- reference.png: 1280x850 lossless PNG downscaled (Lanczos) from the original.
- test.png: JPEG-compressed (quality=25, 4:2:0 chroma subsampling) copy saved
  as PNG so browsers and pyfvvdp compare the exact decoded lossy output.

Run from the repository root:
    worker/.venv/Scripts/python.exe worker/scripts/generate_samples.py
"""

from __future__ import annotations

import io
import urllib.request
from pathlib import Path

from PIL import Image, ImageOps

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLES_DIR = REPO_ROOT / "web" / "public" / "samples"

SOURCE_URL = (
    "https://upload.wikimedia.org/wikipedia/commons/c/ce/"
    "General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg"
)
TARGET_WIDTH = 1280
JPEG_QUALITY = 25


def fetch_source_image() -> Image.Image:
    req = urllib.request.Request(
        SOURCE_URL,
        headers={
            "User-Agent": (
                "FOVVideoVDP-UI-SampleFetcher/1.0 "
                "(https://github.com/wilsonistyping/FOVVideoVDP-UI)"
            )
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()

    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img).convert("RGB")
    target_height = round(img.height * (TARGET_WIDTH / img.width))
    return img.resize((TARGET_WIDTH, target_height), Image.Resampling.LANCZOS)


def make_compressed_variant(reference: Image.Image) -> Image.Image:
    buf = io.BytesIO()
    reference.save(buf, format="JPEG", quality=JPEG_QUALITY, subsampling=2)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def main() -> None:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    ref = fetch_source_image()
    test = make_compressed_variant(ref)

    ref_path = SAMPLES_DIR / "reference.png"
    test_path = SAMPLES_DIR / "test.png"
    ref.save(ref_path, format="PNG", optimize=True)
    test.save(test_path, format="PNG", optimize=True)
    print(f"Wrote {ref_path} ({ref.size}) and {test_path} ({test.size})")


if __name__ == "__main__":
    main()
