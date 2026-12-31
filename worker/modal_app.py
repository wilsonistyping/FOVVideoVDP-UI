"""Modal serverless GPU deployment wrapper for FOVVideoVDP Worker.

Deploy with:
    modal deploy modal_app.py

Modal exposes the exact same FastAPI routes as local development (`app.py`),
scaling down to zero when idle so you only pay per second of GPU usage.
"""

from __future__ import annotations

import modal

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install(
        "fastapi>=0.115.0",
        "python-multipart>=0.0.12",
        "pillow>=10.4.0",
        "numpy>=1.26.0,<2.0",
        "pyfvvdp>=1.2.0",
        "matplotlib>=3.9.0",
    )
    .add_local_file("engine.py", remote_path="/root/engine.py")
    .add_local_file("metric.py", remote_path="/root/metric.py")
    .add_local_file("app.py", remote_path="/root/app.py")
)

modal_app = modal.App("fovvideovdp-worker", image=image)


@modal_app.function(
    gpu="T4",
    scaledown_window=60,
    timeout=300,
)
@modal.asgi_app()
def fastapi_app():
    from app import app

    return app
