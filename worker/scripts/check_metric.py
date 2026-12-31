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
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "worker"))

from metric import Setup, image_geometry, score_pair  # noqa: E402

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
        (ours, jod_map), ours_s = timed(lambda: score_pair(test, reference, setup, "cpu"))
        map_error = np.abs(jod_map - stats["heatmap"][0, 0, 0].float().numpy()).max()
        ok = abs(ours - float(jod)) < 0.001 and map_error < 0.01
        passed &= ok
        print(
            f"{'ok  ' if ok else 'FAIL'} {setup}: {float(jod):.4f} vs {ours:.4f}, "
            f"map error {map_error:.4f}, {stock_s:.2f} s vs {ours_s:.2f} s"
        )
    return passed


if __name__ == "__main__":
    torch.set_num_threads(2)
    pair = load("reference.png"), load("test.png")
    sys.exit(0 if check_everywhere(*pair) else 1)
