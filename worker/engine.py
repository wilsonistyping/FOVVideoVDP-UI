"""Core FovVideoVDP comparison engine shared by local FastAPI and Modal GPU."""

from __future__ import annotations

import base64
import io
import math
import time
from dataclasses import dataclass
from typing import Literal

import numpy as np
import torch
from PIL import Image, ImageOps

from metric import Setup, score_pair

MAX_IMAGE_SIDE = 4096
MIN_DISTANCE_M = 0.1
MAX_DISTANCE_M = 10.0
# Map pixels are stored as round(255 * (value / peak) ** MAP_EXPONENT), which keeps
# fine steps where differences are faint.
MAP_EXPONENT = 0.35
# Standard normal quantile Phi^-1(0.75) used by the Thurstonian JOD scale
# so that a 1.0 JOD difference corresponds to 75% pairwise preference.
_JOD_Z_75 = 0.6744897501960817


@dataclass(frozen=True)
class DisplayPreset:
    id: str
    label: str
    category: Literal["Desktop", "Mobile", "VR"]
    spec: str


DISPLAY_PRESETS: tuple[DisplayPreset, ...] = (
    DisplayPreset("standard_4k", "4K Monitor", "Desktop", "30 in, 3840x2160, 200 cd/m²"),
    DisplayPreset("standard_fhd", "Full HD Monitor", "Desktop", "24 in, 1920x1080, 200 cd/m²"),
    DisplayPreset("macbook_pro_16", "MacBook Pro 16", "Desktop", "16 in Retina, SDR"),
    DisplayPreset("lg_oled_2017_sdr", "LG OLED TV", "Desktop", "4K OLED, SDR"),
    DisplayPreset("standard_phone", "Smartphone", "Mobile", "Mobile display, close viewing"),
    DisplayPreset("iphone_12_pro", "iPhone 12 Pro", "Mobile", "6.1 in OLED"),
    DisplayPreset("ipad_pro_12_9", "iPad Pro 12.9", "Mobile", "12.9 in tablet"),
    DisplayPreset("standard_hmd", "VR Headset", "VR", "110° FOV, 1440x1600 per eye"),
    DisplayPreset("htc_vive_pro", "HTC Vive Pro", "VR", "Wide-FOV HMD"),
)

DISPLAY_CATEGORIES = {preset.id: preset.category for preset in DISPLAY_PRESETS}


def active_device() -> str:
    return "cuda" if torch.cuda.is_available() else "cpu"


def jod_to_preference_pct(jod: float) -> float:
    """Probability (%) that a viewer prefers the reference over the test image."""
    jod_drop = max(0.0, 10.0 - jod)
    z = _JOD_Z_75 * jod_drop
    prob = 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))
    return round(prob * 100.0, 1)


def _decode_rgb_image(raw_bytes: bytes, label: str) -> np.ndarray:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            width, height = img.size
            if width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE:
                raise ValueError(
                    f"{label} image is {width}x{height}. Maximum supported size is {MAX_IMAGE_SIDE}px per side."
                )
            return np.asarray(img, dtype=np.uint8)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Could not decode {label} image: {exc}") from exc


def _encode_map(jod_map: np.ndarray) -> dict:
    peak = max(float(jod_map.max()), 1e-6)
    pixels = np.round(255.0 * (jod_map / peak) ** MAP_EXPONENT).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(pixels).save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "dataUrl": f"data:image/png;base64,{b64}",
        "width": pixels.shape[1],
        "height": pixels.shape[0],
        "peak": peak,
        "exponent": MAP_EXPONENT,
    }


def _check_setup(setup: Setup) -> None:
    if setup.display_name not in DISPLAY_CATEGORIES:
        raise ValueError(f"Unsupported display preset '{setup.display_name}'.")
    if setup.distance_m is None:
        return
    if DISPLAY_CATEGORIES[setup.display_name] == "VR":
        raise ValueError("Viewing distance can't be changed on a headset.")
    if not MIN_DISTANCE_M <= setup.distance_m <= MAX_DISTANCE_M:
        raise ValueError(
            f"Viewing distance must be {MIN_DISTANCE_M:g} to {MAX_DISTANCE_M:g} m."
        )


def compare_images(reference_bytes: bytes, test_bytes: bytes, setup: Setup) -> dict:
    _check_setup(setup)

    ref_rgb = _decode_rgb_image(reference_bytes, "Reference")
    test_rgb = _decode_rgb_image(test_bytes, "Test")

    if ref_rgb.shape != test_rgb.shape:
        ref_h, ref_w = ref_rgb.shape[:2]
        test_h, test_w = test_rgb.shape[:2]
        raise ValueError(
            f"Image dimensions must match. Reference is {ref_w}x{ref_h}, test is {test_w}x{test_h}."
        )

    device_name = active_device()
    started = time.perf_counter()

    jod, jod_map = score_pair(test_rgb, ref_rgb, setup, device_name)
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    jod_value = round(jod, 3)

    height, width = ref_rgb.shape[:2]
    return {
        "jod": jod_value,
        "jodDrop": round(max(0.0, 10.0 - jod_value), 3),
        "refPreferencePct": jod_to_preference_pct(jod_value),
        "width": width,
        "height": height,
        "map": _encode_map(jod_map),
        "device": device_name,
        "elapsedMs": elapsed_ms,
    }
