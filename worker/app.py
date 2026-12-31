"""FastAPI HTTP server for FOVVideoVDP image comparison.

Runs locally with `uvicorn app:app --reload --port 8000` and is also mounted
directly inside Modal (`modal_app.py`) for serverless GPU execution.
"""

from __future__ import annotations

import asyncio
import os
from dataclasses import asdict
from typing import Annotated

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from engine import DISPLAY_PRESETS, active_device, compare_images
from metric import Setup

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB per image
ALLOWED_CONTENT_TYPES = {
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/bmp",
    "image/tiff",
}

# Scoring blocks the event loop, so hang-ups only register between runs.
HANGUP_CHECK_S = 0.02

_turn = asyncio.Lock()

app = FastAPI(title="FOVVideoVDP Worker", version="0.1.0")

# Allow local Next.js dev server; production traffic goes through Next.js API route.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ.get("WEB_ORIGIN", "http://localhost:3000")],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def _check_shared_secret(x_worker_token: str | None) -> None:
    expected = os.environ.get("WORKER_AUTH_TOKEN")
    if expected and x_worker_token != expected:
        raise HTTPException(status_code=401, detail="Unauthorized worker request.")


async def _read_bounded_image(upload: UploadFile, label: str) -> bytes:
    if upload.content_type and upload.content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail=f"{label} must be PNG, JPEG, WebP, BMP, or TIFF.",
        )

    data = await upload.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail=f"{label} image is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"{label} exceeds the 20 MB upload limit.",
        )
    return data


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "device": active_device()}


@app.get("/displays")
def list_displays() -> dict:
    return {"displays": [asdict(preset) for preset in DISPLAY_PRESETS]}


@app.post("/compare")
async def compare_endpoint(
    request: Request,
    reference: Annotated[UploadFile, File(...)],
    test: Annotated[UploadFile, File(...)],
    display_name: Annotated[str, Form()] = "standard_4k",
    distance_m: Annotated[float | None, Form()] = None,
    fit_screen: Annotated[bool, Form()] = False,
    gaze: Annotated[bool, Form()] = False,
    x_worker_token: Annotated[str | None, Header()] = None,
) -> dict:
    _check_shared_secret(x_worker_token)

    async with _turn:
        await asyncio.sleep(HANGUP_CHECK_S)
        if await request.is_disconnected():
            raise HTTPException(status_code=499, detail="Comparison canceled.")

        ref_bytes = await _read_bounded_image(reference, "Reference")
        test_bytes = await _read_bounded_image(test, "Test")

        try:
            return compare_images(
                reference_bytes=ref_bytes,
                test_bytes=test_bytes,
                setup=Setup(display_name, distance_m, fit_screen),
                with_gaze=gaze,
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
