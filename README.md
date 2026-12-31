# FOVVideoVDP UI

Compare a reference image against a compressed or edited copy to map which differences viewers will notice on a specific display.

[Try the live demo](https://fovvideovdp.up.railway.app/)

![Wipe view of a bridge photo on the left and its JPEG quality 15 copy under a threshold heatmap on the right, on a 4K monitor preset, with red compression bands in the sky and an 8.73/10 score.](docs/screenshots/comparison.webp)

## Stack

- **Web**: Next.js 16 App Router, React 19, TypeScript and Tailwind CSS 4. Generates JPEG/WebP, grain, blur and scale variants on Canvas, caching the decoded reference and dropping stale previews during fast drags. Opens on a 5%-step wipe between the two images, with the heatmap as an adjustable layer on the test image, side-by-side panes with synchronized crosshairs and interval sliders whose ticks inset to align with the thumb at both ends.
- **Worker**: Python 3.12, FastAPI, Pillow, NumPy and PyTorch with [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`). Evaluates matching still images up to 4096 px per side across nine desktop, mobile and VR display presets, viewing distances from 0.1 to 10 m and two image sizes, returning a per-pixel difference map and a Just-Objectionable-Difference score paired with a modeled A/B preference estimate. The browser colors the map and keeps recent scores, so switching heatmap modes or going back to an earlier setup needs no new run. Scoring for one gaze point adds six maps at fixed angles from the gaze, which the browser blends for any point, so dragging the gaze never contacts the worker.

## Local development

Use Node.js 22, npm and [uv](https://docs.astral.sh/uv/). Run the worker and web app in separate terminals from the repository root.

### Worker

```sh
cd worker
uv run --python 3.12 uvicorn app:app --reload --port 8000
```

### Web

```sh
cd web
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The Next.js route `/api/compare` forwards requests to `http://127.0.0.1:8000` by default; set `WORKER_URL` in `web/.env.local` to point elsewhere.

## Deployment

Railway runs two services from this repository in the same project.

| Setting | Web | Worker |
| --- | --- | --- |
| Root directory | `/web` | `/worker` |
| Build | Railpack | [Dockerfile](worker/Dockerfile) with CPU-only PyTorch |
| Network | Public | Private |
| Sleeps when idle | No | Yes |
| Health check | `/` | None |
| Variables | `WORKER_URL=http://worker.railway.internal:8000` | `PORT=8000`, `OMP_NUM_THREADS=2` |

`/api/compare` retries the worker's `/health` for up to 60 seconds while it wakes, then sends the comparison once, streaming waking and scoring stages to the UI so runs can be canceled. Keep one web replica because rate limits (30 tries per IP per hour, 300 scored comparisons per 24 hours) and running comparisons (3 per IP, 8 in total) use in-memory counters.

Railway uses `X-Real-IP`. Before deploying on Cloud Run, verify that the last `X-Forwarded-For` entry at the web service is the visitor address. An extra proxy can put its own address there and make visitors share a limit.

Run `python scripts/check_metric.py` in `worker/` to compare the worker's scoring with `pyfvvdp`'s own.

Run `npm run build && npm test` in `web/` to check the limits and dropped scores against a local worker stub (the score check needs Chrome or Edge), and `uv run python -m unittest discover tests` in `worker/` to check image decoding.

## Sample images

The [sample photo](web/public/samples/reference.png) is a 1280×850 version of [*General Rafael Urdaneta Bridge view from the lake to Cabimas side*](https://commons.wikimedia.org/wiki/File:General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg) by Wilfredo Rodríguez (CC0 1.0). The app generates the default JPEG quality 25 test image in the browser.

The [sample script](worker/scripts/generate_samples.py) also saves a [PNG copy](web/public/samples/test.png) of the JPEG quality 25 result.

## Attribution and license

The UI and worker code use the [MIT License](LICENSE). FovVideoVDP uses [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) for non-commercial use.

> Rafał K. Mantiuk, Gyorgy Denes, Alexandre Chapiro, Anton Kaplanyan, Gizem Rufo, Romain Bachy, Trisha Lian, and Anjul Patney. *FovVideoVDP: A visible difference predictor for wide field-of-view video.* ACM Transactions on Graphics (Proc. SIGGRAPH), 40(4), 2021.
