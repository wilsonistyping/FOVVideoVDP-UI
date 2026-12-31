"""Compares metric.py with pyfvvdp's own predict() on the sample pair.

Run from the repository root:
    worker/.venv/Scripts/python.exe worker/scripts/check_metric.py
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pyfvvdp
import torch
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "worker"))

from metric import (  # noqa: E402
    GAZE_BLEND_EXPONENT,
    GAZE_LEVELS,
    GazePass,
    Setup,
    image_geometry,
    score_pair,
)

SAMPLES = ROOT / "web" / "public" / "samples"
SETUPS = (
    Setup("standard_4k"),
    Setup("standard_hmd"),
    Setup("iphone_12_pro"),
    Setup("standard_4k", distance_m=0.35),
    Setup("standard_4k", distance_m=2.0),
    Setup("standard_4k", fit_screen=True),
)


def load(name: str) -> np.ndarray:
    return np.asarray(Image.open(SAMPLES / name).convert("RGB"))


def stock(setup: Setup, reference: np.ndarray, **options) -> pyfvvdp.fvvdp:
    height, width = reference.shape[:2]
    return pyfvvdp.fvvdp(
        display_name=setup.display_name,
        display_geometry=image_geometry(setup, width, height),
        heatmap="raw",
        quiet=True,
        device=torch.device("cpu"),
        **options,
    )


def timed(run):
    run()
    started = time.perf_counter()
    result = run()
    return result, time.perf_counter() - started


def check_everywhere(reference: np.ndarray, test: np.ndarray) -> bool:
    passed = True
    for setup in SETUPS:
        metric = stock(setup, reference)
        (jod, stats), stock_s = timed(lambda: metric.predict(test, reference, dim_order="HWC"))
        (ours, jod_map, _), ours_s = timed(lambda: score_pair(test, reference, setup, "cpu"))
        map_error = np.abs(jod_map - stats["heatmap"][0, 0, 0].float().numpy()).max()
        ok = abs(ours - float(jod)) < 0.001 and map_error < 0.01
        passed &= ok
        print(
            f"{'ok  ' if ok else 'FAIL'} {setup}: {float(jod):.4f} vs {ours:.4f}, "
            f"map error {map_error:.4f}, {stock_s:.2f} s vs {ours_s:.2f} s"
        )
    return passed


def patchy_blur(reference: np.ndarray) -> np.ndarray:
    """Sharp around one point and blurrier farther out, so the gaze point matters."""
    height, width = reference.shape[:2]
    y, x = np.mgrid[:height, :width]
    amount = np.clip(np.hypot(x - width * 0.23, y - height * 0.61) / 170 - 1, 0, 4)
    image = Image.fromarray(reference)
    steps = [np.asarray(image.filter(ImageFilter.GaussianBlur(r)), float) for r in (0, 1, 2, 4, 6)]
    blended = sum(
        step * np.clip(1 - np.abs(amount - i), 0, 1)[..., None] for i, step in enumerate(steps)
    )
    return blended.round().astype(np.uint8)


def score_at(gaze: GazePass, x: float, y: float) -> float:
    """What the browser does with the gaze table."""
    bands, _, rows, columns = gaze.table.shape
    angle = lambda at, extent: np.degrees(np.arctan((at - 0.5) * extent))  # noqa: E731
    across = angle((np.arange(columns) + 0.5) / columns, gaze.extent[0]) - angle(x, gaze.extent[0])
    down = angle((np.arange(rows) + 0.5) / rows, gaze.extent[1]) - angle(y, gaze.extent[1])
    at = np.sqrt(np.hypot(across, down[:, None]) / gaze.max_angle) * (GAZE_LEVELS - 1)
    low = np.minimum(at.astype(int), GAZE_LEVELS - 2)
    row, column = np.indices(at.shape)
    packed = gaze.table**GAZE_BLEND_EXPONENT
    mixed = packed[:, low, row, column] * (1 - at + low) + packed[:, low + 1, row, column] * (at - low)
    pooled = (mixed ** (1 / GAZE_BLEND_EXPONENT)).sum(axis=(1, 2)) ** (1 / gaze.beta)
    return float(10 - gaze.scale * pooled.sum() ** gaze.exponent)


def check_gaze(reference: np.ndarray, test: np.ndarray) -> bool:
    passed = True
    height, width = reference.shape[:2]
    for setup in (SETUPS[0], SETUPS[1], SETUPS[5]):
        for name, copy in (("jpeg", test), ("patchy blur", patchy_blur(reference))):
            metric = stock(setup, reference, foveated=True)
            (_, _, gaze), seconds = timed(lambda: score_pair(copy, reference, setup, "cpu", True))
            errors = []
            for x, y in ((0.5, 0.5), (0.23, 0.61), (0.05, 0.07), (0.94, 0.82), (0.7, 0.24)):
                point = torch.tensor([x * width, y * height])
                expected, _ = metric.predict(copy, reference, dim_order="HWC", fixation_point=point)
                errors.append(score_at(gaze, x, y) - float(expected))
            worst = max(map(abs, errors))
            passed &= worst < 0.03
            print(
                f"{'ok  ' if worst < 0.03 else 'FAIL'} gaze, {name}, {setup}: "
                f"worst error {worst:.4f} over {len(errors)} points, one pass {seconds:.2f} s"
            )
    return passed


if __name__ == "__main__":
    torch.set_num_threads(2)
    pair = load("reference.png"), load("test.png")
    results = check_everywhere(*pair), check_gaze(*pair)
    sys.exit(0 if all(results) else 1)
