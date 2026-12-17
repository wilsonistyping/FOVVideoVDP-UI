"""Generate the synthetic optical sample pair in web/public/samples/.

Produces:
- reference.png: 960x540 procedural optical chart (gradient, spatial frequency
  bars, concentric rings, color patches, diagonal hatching) with zero external
  or third-party imagery.
- test.png: JPEG-compressed (quality=38, 4:2:0) copy with localized Gaussian
  softness (radius=1.4) over the concentric-ring region.

Run from the repository root:
    worker/.venv/Scripts/python.exe worker/scripts/generate_samples.py
"""

from __future__ import annotations

import io
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLES_DIR = REPO_ROOT / "web" / "public" / "samples"
WIDTH, HEIGHT = 960, 540


def build_reference() -> Image.Image:
    img = Image.new("RGB", (WIDTH, HEIGHT), (28, 30, 34))
    draw = ImageDraw.Draw(img)

    # Vertical gradient backdrop
    for y in range(HEIGHT):
        t = y / (HEIGHT - 1)
        r = int(26 + 30 * (1 - t) + 18 * math.sin(t * math.pi))
        g = int(30 + 36 * (1 - t) + 12 * math.sin(t * math.pi))
        b = int(38 + 52 * (1 - t))
        draw.line([(0, y), (WIDTH, y)], fill=(r, g, b))

    # High-frequency vertical bars
    for i in range(0, 260, 4):
        val = 235 if (i // 4) % 2 == 0 else 36
        draw.line([(48 + i, 56), (48 + i, 240)], fill=(val, val, val), width=2)

    # Concentric optical rings
    cx, cy = 660, 240
    for radius in range(180, 12, -12):
        color = (232, 234, 238) if (radius // 12) % 2 == 0 else (32, 36, 42)
        draw.ellipse(
            [cx - radius, cy - radius, cx + radius, cy + radius],
            outline=color,
            width=3,
        )

    # Color checker patches
    patches = [
        (194, 82, 74),
        (218, 146, 68),
        (216, 194, 72),
        (96, 168, 108),
        (74, 148, 186),
        (112, 104, 178),
        (228, 228, 228),
        (140, 142, 148),
        (44, 46, 52),
    ]
    px, py, pw, ph, gap = 48, 308, 86, 86, 12
    for idx, color in enumerate(patches):
        x0 = px + idx * (pw + gap)
        draw.rectangle([x0, py, x0 + pw, py + ph], fill=color)

    # Diagonal hatching strip
    for i in range(-100, 420, 6):
        draw.line([(48 + i, 426), (48 + i + 64, 490)], fill=(210, 214, 222), width=1)
    draw.rectangle([48, 426, 440, 490], outline=(160, 165, 175), width=2)

    return img


def build_test(reference: Image.Image) -> Image.Image:
    jpeg_buf = io.BytesIO()
    reference.save(jpeg_buf, format="JPEG", quality=38, subsampling=2)
    jpeg_buf.seek(0)
    degraded = Image.open(jpeg_buf).convert("RGB")
    soft_region = degraded.crop((460, 40, 880, 420)).filter(
        ImageFilter.GaussianBlur(radius=1.4)
    )
    degraded.paste(soft_region, (460, 40))
    return degraded


def main() -> None:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    ref = build_reference()
    test = build_test(ref)

    ref_path = SAMPLES_DIR / "reference.png"
    test_path = SAMPLES_DIR / "test.png"
    ref.save(ref_path, format="PNG", optimize=True)
    test.save(test_path, format="PNG", optimize=True)
    print(f"Wrote {ref_path} and {test_path}")


if __name__ == "__main__":
    main()
