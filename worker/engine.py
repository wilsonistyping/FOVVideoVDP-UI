"""Core FovVideoVDP comparison engine shared by local FastAPI and Modal GPU."""

from __future__ import annotations

import base64
import io
import time
from dataclasses import dataclass
from typing import Literal

import numpy as np
import torch
from PIL import Image, ImageCms, ImageOps

from metric import GAZE_BLEND_EXPONENT, GazePass, Setup, score_pair

MAX_IMAGE_SIDE = 4096
# Pillow otherwise detects the format itself and opens far more than the app accepts.
IMAGE_FORMATS = ("PNG", "JPEG", "WEBP", "BMP", "TIFF")
MIN_DISTANCE_M = 0.1
MAX_DISTANCE_M = 10.0
# Map pixels are stored as round(255 * (value / peak) ** MAP_EXPONENT), which keeps
# fine steps where differences are faint and lets the browser blend gaze maps directly.
MAP_EXPONENT = GAZE_BLEND_EXPONENT

_SRGB = ImageCms.createProfile("sRGB")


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


def _to_srgb(img: Image.Image, profile: bytes) -> Image.Image:
    try:
        return ImageCms.profileToProfile(
            img, ImageCms.ImageCmsProfile(io.BytesIO(profile)), _SRGB, outputMode="RGB"
        )
    except (ImageCms.PyCMSError, OSError):
        # Browsers also ignore a profile that is broken or made for another color mode.
        return img


def _as_shown(img: Image.Image) -> Image.Image:
    """The image as a browser canvas draws it: 8-bit sRGB, with clear areas on black."""
    profile = img.info.get("icc_profile")
    if img.mode.startswith("I;16"):
        # Pillow's own conversion clips nearly every 16-bit gray to white.
        img = Image.fromarray(np.round(np.asarray(img) / 257).astype(np.uint8))

    alpha = None
    if img.has_transparency_data:
        img = img.convert("RGBA")
        alpha = img.getchannel("A")
    if img.mode not in ("RGB", "L", "CMYK"):
        img = img.convert("RGB")
    if profile:
        img = _to_srgb(img, profile)
    img = img.convert("RGB")
    if alpha is None:
        return img
    return Image.composite(img, Image.new("RGB", img.size), alpha)


def _decode_rgb_image(raw_bytes: bytes, label: str) -> np.ndarray:
    try:
        with Image.open(io.BytesIO(raw_bytes), formats=IMAGE_FORMATS) as img:
            # Opening reads only the header. Check the size before decoding, because a
            # file of a few KB can hold gigabytes of pixels.
            width, height = img.size
            if width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE:
                raise ValueError(
                    f"{label} image is {width}x{height}. Maximum supported size is {MAX_IMAGE_SIDE}px per side."
                )
            return np.asarray(_as_shown(ImageOps.exif_transpose(img)), dtype=np.uint8)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Could not decode {label} image: {exc}") from exc


def _map_data_url(jod_map: np.ndarray, peak: float, quality: int) -> str:
    # JPEG is under half the size of PNG and ten times quicker to write. Scores
    # never come from these pixels.
    pixels = np.round(255.0 * (jod_map / peak) ** MAP_EXPONENT).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(pixels).save(buf, format="JPEG", quality=quality)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _peak(jod_map: np.ndarray) -> float:
    return max(float(jod_map.max()), 1e-6)


def _encode_map(jod_map: np.ndarray) -> dict:
    peak = _peak(jod_map)
    return {
        "dataUrl": _map_data_url(jod_map, peak, quality=95),
        "width": jod_map.shape[1],
        "height": jod_map.shape[0],
        "peak": peak,
        "exponent": MAP_EXPONENT,
    }


def _encode_gaze(gaze: GazePass) -> dict:
    peak = _peak(gaze.maps)
    bands, _, rows, columns = gaze.table.shape
    table = (gaze.table**GAZE_BLEND_EXPONENT).astype("<f4")
    return {
        "mapUrls": [_map_data_url(level, peak, quality=90) for level in gaze.maps],
        "peak": peak,
        "exponent": GAZE_BLEND_EXPONENT,
        "maxAngle": gaze.max_angle,
        "extent": gaze.extent,
        "table": base64.b64encode(table.tobytes()).decode("ascii"),
        "bands": bands,
        "rows": rows,
        "columns": columns,
        "beta": gaze.beta,
        "jodScale": gaze.scale,
        "jodExponent": gaze.exponent,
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


def compare_images(
    reference_bytes: bytes, test_bytes: bytes, setup: Setup, with_gaze: bool = False
) -> dict:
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

    jod, jod_map, gaze = score_pair(
        test_rgb, ref_rgb, setup, device_name, with_gaze
    )
    elapsed_ms = round((time.perf_counter() - started) * 1000)

    height, width = ref_rgb.shape[:2]
    return {
        "jod": round(jod, 3),
        "width": width,
        "height": height,
        "map": _encode_map(jod_map),
        "gaze": _encode_gaze(gaze) if gaze else None,
        "device": device_name,
        "elapsedMs": elapsed_ms,
    }
