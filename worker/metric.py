"""FovVideoVDP scoring for one still image pair, built from pyfvvdp's own parts.

`fvvdp.predict` works on whole bands and renders a finished heatmap. This does the
same math in small strips and returns the plain difference map, so the browser can
color it. `scripts/check_metric.py` compares both.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
import pyfvvdp
import torch
from pyfvvdp.fvvdp_display_model import fvvdp_display_geometry, fvvdp_display_photometry
from pyfvvdp.fvvdp_lpyr_dec import fvvdp_contrast_pyr
from pyfvvdp.interp import interp1
from pyfvvdp.video_source import fvvdp_video_source_array

# Larger images return a smaller map. No screen area in the app shows more pixels.
MAX_MAP_SIDE = 1600
# Strips this size stay in the CPU cache and keep temporary memory flat.
STRIP_PIXELS = 1 << 17


@dataclass(frozen=True)
class Setup:
    """How the image is shown. `distance_m` of None keeps the preset's distance."""

    display_name: str
    distance_m: float | None = None
    fit_screen: bool = False


@lru_cache(maxsize=1)
def _model(device_name: str) -> pyfvvdp.fvvdp:
    # One instance holds the calibration and sensitivity tables, which don't depend on
    # the display. Loading them takes about as long as scoring.
    return pyfvvdp.fvvdp(quiet=True, device=torch.device(device_name))


def image_geometry(setup: Setup, width: int, height: int) -> fvvdp_display_geometry:
    """The rectangle the image covers on the display, as a display of its own.

    pyfvvdp assumes the image fills the display. Handing it only the covered part
    keeps every angle right.
    """
    display = fvvdp_display_geometry.load(setup.display_name)
    pixel_m = display.display_size_m[0] / display.resolution[0]
    if setup.fit_screen:
        pixel_m *= min(display.resolution[0] / width, display.resolution[1] / height)
    return fvvdp_display_geometry(
        (width, height),
        distance_m=setup.distance_m or display.distance_m,
        diagonal_size_inches=math.hypot(width, height) * pixel_m / 0.0254,
    )


def _strips(height: int, width: int):
    rows = max(1, STRIP_PIXELS // width)
    return [slice(top, min(top + rows, height)) for top in range(0, height, rows)]


def _difference(model, test, reference, sensitivity):
    test, reference = test * sensitivity, reference * sensitivity
    masker = torch.minimum(test.abs(), reference.abs()) * 10.0**model.mask_c
    difference = (test - reference).abs() ** model.mask_p / (
        1.0 + masker**model.mask_q_sust
    )
    return difference.clamp(max=1e4)


def _add_band(pyramid, total, band):
    """Adds one band to the map being rebuilt from coarse to fine."""
    if total.shape[-1] < band.shape[-1]:
        if max(band.shape) <= MAX_MAP_SIDE:
            total = pyramid.gausspyr_expand(total, list(band.shape[-2:]))
        else:
            band = torch.nn.functional.adaptive_avg_pool2d(band, total.shape[-2:])
    return total + band


@torch.no_grad()
def score_pair(
    test: np.ndarray, reference: np.ndarray, setup: Setup, device_name: str
) -> tuple[float, np.ndarray]:
    """Returns the JOD score and the difference map, in JOD, for two RGB images."""
    model = _model(device_name)
    device = model.device
    height, width = reference.shape[:2]
    pixels_per_degree = image_geometry(setup, width, height).get_ppd()

    source = fvvdp_video_source_array(
        test,
        reference,
        0,
        dim_order="HWC",
        display_photometry=fvvdp_display_photometry.load(setup.display_name),
        color_space_name=model.color_space,
    )
    pyramid = fvvdp_contrast_pyr(width, height, pixels_per_degree, device)
    bands, backgrounds = pyramid.decompose(
        torch.cat(
            [source.get_test_frame(0, device), source.get_reference_frame(0, device)], 1
        )[0]
    )

    frequencies = pyramid.get_freqs()
    lut = model.csf_cache[model.get_cache_key(0, model.csf_sigma, model.k_cm)]["lut"]
    gain = 10.0 ** (model.sensitivity_correction / 20.0)
    band_count = pyramid.get_band_count() - 1

    quality = torch.zeros(band_count, 1, 1, device=device)
    total = torch.zeros_like(bands[-1][:1])
    for index in reversed(range(band_count)):
        contrast = pyramid.get_band(bands, index)[:, 0]
        background = backgrounds[index].reshape(contrast.shape[1:])

        # Every pixel is seen at the center of vision, so within a band sensitivity
        # depends only on the background brightness.
        frequency = torch.log2(
            torch.as_tensor(frequencies[index], dtype=torch.float32, device=device).clamp(
                lut["rho"][0], lut["rho"][-1]
            )
        )
        log_sensitivity = torch.stack(
            [interp1(lut["rho_log"], row, frequency.view(1))[0] for row in lut["S_log"][:, :, 0]]
        )

        difference = torch.empty_like(background)
        power_sum = torch.zeros((), dtype=torch.float64, device=device)
        for rows in _strips(*background.shape):
            brightness = torch.log2(background[rows].clamp(lut["Y"][0], lut["Y"][-1]))
            sensitivity = gain * torch.exp2(interp1(lut["Y_log"], log_sensitivity, brightness))
            strip = _difference(model, contrast[0, rows], contrast[1, rows], sensitivity)
            difference[rows] = strip
            power_sum += (strip**model.beta).sum()
        quality[index] = (power_sum / background.numel()) ** (1.0 / model.beta)

        # The library doubles every band but the finest when it reads them.
        scale = 1.0 if index == 0 else 0.5
        total = _add_band(pyramid, total, difference[None, None] * scale)

    jod = float(model.do_pooling_and_jods(quality, frequencies[:-1]))
    exponent = 10.0**model.log_jod_exp
    jod_map = total[0, 0].clamp(min=0) ** exponent * abs(model.jod_a)
    return jod, jod_map.cpu().numpy()
