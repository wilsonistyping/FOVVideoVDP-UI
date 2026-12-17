# FOVVideoVDP UI

Web interface for comparing visual differences between images and videos using [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`).

## Structure

- `web/` — Next.js App Router frontend and API proxy route handlers
- `worker/` — Python compute service wrapping `pyfvvdp` (FastAPI server + optional Modal GPU entry point)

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

## Deployment

Both halves run as services in one Railway project, built from this repo.

| Setting | `web` | `worker` |
|---|---|---|
| Root directory | `/web` | `/worker` |
| Builder | Railpack | `worker/Dockerfile` (CPU PyTorch) |
| Public domain | Yes | No, private network only |
| Sleeps when idle | No | Yes |
| Healthcheck path | `/` | None, Railway's probes would keep it awake |
| Limits per replica | Plan default | 2 vCPU, 6 GB |
| Variables | `WORKER_URL=http://worker.railway.internal:8000` | `PORT=8000`, `OMP_NUM_THREADS=2` |

A 4096×4096 comparison peaks near 4.7 GB of memory, and the worker runs one comparison at a time. The web app allows 30 comparisons per hour per visitor and 300 per day in total. Counts are in memory, so run one `web` replica.

## Sample images

`web/public/samples/reference.png` is derived from [*General Rafael Urdaneta Bridge view from the lake to Cabimas side*](https://commons.wikimedia.org/wiki/File:General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg) by Wilfredo Rodríguez (CC0 1.0 Public Domain), downscaled to 1280×850; `test.png` is a JPEG-compressed (`quality=25`, 4:2:0) variant. Regenerate both with `python worker/scripts/generate_samples.py`.

## Attribution & License

The UI and wrapper code in this repository are licensed under the MIT License (see [LICENSE](./LICENSE)).

Perceptual quality scoring uses [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`), licensed under **CC BY-NC 4.0** (non-commercial use only):

> Rafał K. Mantiuk, Gyorgy Denes, Alexandre Chapiro, Anton Kaplanyan, Gizem Rufo, Romain Bachy, Trisha Lian, and Anjul Patney. *FovVideoVDP: A visible difference predictor for wide field-of-view video.* ACM Transactions on Graphics (Proc. SIGGRAPH), 40(4), 2021.
