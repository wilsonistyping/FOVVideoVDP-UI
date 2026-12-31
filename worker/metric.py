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
from pyfvvdp.interp import get_interpolants_v1, interp1
from pyfvvdp.video_source import fvvdp_video_source_array

# Larger images return a smaller map. No screen area in the app shows more pixels.
MAX_MAP_SIDE = 1600
# Strips this size stay in the CPU cache and keep temporary memory flat.
STRIP_PIXELS = 1 << 17

# One gaze pass scores the image at these many fixed angles from the gaze. Blending
# them per pixel gives the map and score for any gaze point without another run.
GAZE_LEVELS = 6
GAZE_TILES = 24
# Blending value ** 0.35 follows the real falloff. Blending the values themselves
# scores too low, and blending their logs scores too high.
GAZE_BLEND_EXPONENT = 0.35


@dataclass(frozen=True)
class Setup:
    """How the image is shown. `distance_m` of None keeps the preset's distance."""

    display_name: str
    distance_m: float | None = None
    fit_screen: bool = False


@dataclass(frozen=True)
class GazePass:
    """Everything needed to score any gaze point.

    Level k is the image seen `max_angle * (k / (GAZE_LEVELS - 1)) ** 2` degrees from
    the gaze. The table holds each tile's share of the band's pooled difference.
    """

    max_angle: float
    # Image width and height divided by the viewing distance.
    extent: tuple[float, float]
    maps: np.ndarray  # [level, y, x], JOD
    table: np.ndarray  # [band, level, tile y, tile x]
    # JOD = 10 - scale * sum over bands of (sum over tiles) ** (1 / beta), ** exponent
    beta: float
    scale: float
    exponent: float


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


def _angles(size: int, extent: float, device) -> torch.Tensor:
    """Degrees from the image center for each pixel along one side."""
    centers = (torch.arange(size, device=device) + 0.5) / size - 0.5
    return torch.rad2deg(torch.atan(centers * extent))


class _GazeAccumulator:
    def __init__(self, geometry, width, height, lut, gain, coarsest, device):
        self.geometry = geometry
        self.extent = tuple(side / geometry.distance_m for side in geometry.display_size_m)
        self.lut, self.gain, self.device = lut, gain, device
        longest = max(width, height)
        self.columns = max(1, round(GAZE_TILES * width / longest))
        self.rows = max(1, round(GAZE_TILES * height / longest))
        # Corner to corner, the farthest anything can be from the gaze.
        self.max_angle = 2 * math.hypot(
            *(math.degrees(math.atan(side / 2)) for side in self.extent)
        )
        self.totals = [torch.zeros_like(coarsest) for _ in range(GAZE_LEVELS)]
        self.table = []

        roots = torch.linspace(0, math.sqrt(self.max_angle), GAZE_LEVELS, device=device)
        low, high, mix = get_interpolants_v1(roots, lut["ecc_sqrt"])
        # [level, brightness * frequency]
        tables = lut["S_log"][:, :, low] * (1 - mix) + lut["S_log"][:, :, high] * mix
        self.log_sensitivity = tables.permute(2, 0, 1).reshape(GAZE_LEVELS, -1)

    def _tile(self, size: int, tiles: int) -> torch.Tensor:
        return ((torch.arange(size, device=self.device) + 0.5) * tiles / size).long()

    def add_band(self, model, pyramid, frequency, contrast, background, scale):
        height, width = background.shape
        across = _angles(width, self.extent[0], self.device)
        down = _angles(height, self.extent[1], self.device)
        tile_x, tile_y = self._tile(width, self.columns), self._tile(height, self.rows)
        frequencies = len(self.lut["rho_log"])

        difference = background.new_empty(GAZE_LEVELS, height, width)
        table = torch.zeros(GAZE_LEVELS, self.rows, self.columns, device=self.device)
        for rows in _strips(height, width):
            directions = torch.stack(
                torch.meshgrid(across, down[rows], indexing="xy")
            )
            local = frequency * self.geometry.get_resolution_magnification(directions)
            local = torch.log2(local.clamp(self.lut["rho"][0], self.lut["rho"][-1]))
            brightness = torch.log2(
                background[rows].clamp(self.lut["Y"][0], self.lut["Y"][-1])
            )
            x0, x1, fx = get_interpolants_v1(local, self.lut["rho_log"])
            y0, y1, fy = get_interpolants_v1(brightness, self.lut["Y_log"])
            corners = [
                (y0 * frequencies + x0, (1 - fy) * (1 - fx)),
                (y0 * frequencies + x1, (1 - fy) * fx),
                (y1 * frequencies + x0, fy * (1 - fx)),
                (y1 * frequencies + x1, fy * fx),
            ]
            for level, values in enumerate(self.log_sensitivity):
                sensitivity = self.gain * torch.exp2(
                    sum(values[index] * weight for index, weight in corners)
                )
                strip = _difference(model, contrast[0, rows], contrast[1, rows], sensitivity)
                difference[level, rows] = strip
                by_column = strip.new_zeros(strip.shape[0], self.columns)
                by_column.index_add_(1, tile_x, strip**model.beta)
                table[level].index_add_(0, tile_y[rows], by_column)
        self.table.append(table / background.numel())
        for level, total in enumerate(self.totals):
            self.totals[level] = _add_band(
                pyramid, total, difference[level][None, None] * scale
            )

    def finish(self, model) -> GazePass:
        return GazePass(
            max_angle=self.max_angle,
            extent=self.extent,
            maps=np.stack([_to_jod_map(model, total) for total in self.totals]),
            table=torch.stack(self.table).cpu().numpy(),
            beta=model.beta,
            scale=abs(model.jod_a),
            exponent=10.0**model.log_jod_exp,
        )


def _to_jod_map(model, total) -> np.ndarray:
    exponent = 10.0**model.log_jod_exp
    return (total[0, 0].clamp(min=0) ** exponent * abs(model.jod_a)).cpu().numpy()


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
    test: np.ndarray,
    reference: np.ndarray,
    setup: Setup,
    device_name: str,
    with_gaze: bool = False,
) -> tuple[float, np.ndarray, GazePass | None]:
    """Returns the JOD score, the difference map in JOD, and the gaze pass if asked."""
    model = _model(device_name)
    device = model.device
    height, width = reference.shape[:2]
    geometry = image_geometry(setup, width, height)

    source = fvvdp_video_source_array(
        test,
        reference,
        0,
        dim_order="HWC",
        display_photometry=fvvdp_display_photometry.load(setup.display_name),
        color_space_name=model.color_space,
    )
    pyramid = fvvdp_contrast_pyr(width, height, geometry.get_ppd(), device)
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
    gaze = (
        _GazeAccumulator(geometry, width, height, lut, gain, total, device)
        if with_gaze
        else None
    )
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
        if gaze:
            gaze.add_band(
                model, pyramid, float(frequencies[index]), contrast, background, scale
            )

    jod = float(model.do_pooling_and_jods(quality, frequencies[:-1]))
    return jod, _to_jod_map(model, total), gaze.finish(model) if gaze else None
