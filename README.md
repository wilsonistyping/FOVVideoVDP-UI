# FOVVideoVDP UI

Web interface for comparing visual differences between images and videos using [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`).

## Structure

- `web/` — Next.js App Router frontend and API proxy route handlers
- `worker/` — Python compute service wrapping `pyfvvdp` (local FastAPI server + Modal GPU entry point)

## Local development

### 1. Python worker

```bash
cd worker
uv venv --python 3.12
uv pip install -e .
uv run uvicorn app:app --reload --port 8000
```

### 2. Next.js web app

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:3000`. The Next.js API route forwards comparison requests to `WORKER_URL` (defaults to `http://127.0.0.1:8000`).

### Sample images

`web/public/samples/reference.png` and `test.png` are synthetically generated optical test patterns (no third-party media). Regenerate them with `python worker/scripts/generate_samples.py`.

## Attribution & License

The UI and wrapper code in this repository are licensed under the MIT License (see [LICENSE](./LICENSE)).

Perceptual quality scoring uses [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`), licensed under **CC BY-NC 4.0** (non-commercial use only):

> Rafał K. Mantiuk, Gyorgy Denes, Alexandre Chapiro, Anton Kaplanyan, Gizem Rufo, Romain Bachy, Trisha Lian, and Anjul Patney. *FovVideoVDP: A visible difference predictor for wide field-of-view video.* ACM Transactions on Graphics (Proc. SIGGRAPH), 40(4), 2021.
