# FOVVideoVDP UI

Compare two images to see which differences viewers are likely to notice on a particular display.

[Try the live demo](https://fovvideovdp.up.railway.app/)

![A bridge photo beside its JPEG quality 15 heatmap. Red bands mark visible changes in the sky. The score is 8.73 out of 10 on a 4K monitor.](docs/screenshots/comparison.webp)

## Stack

- **Web** — Next.js App Router, React, TypeScript and Tailwind CSS. The browser uses Canvas to generate test images.
- **Worker** — Python, FastAPI and PyTorch. [FovVideoVDP](https://github.com/gfxdisp/FovVideoVDP) (`pyfvvdp`) computes the perceptual quality score and heatmap.

## Local development

Use Node.js 22, npm and [uv](https://docs.astral.sh/uv/). Start each service in a separate terminal from the repository root.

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

Open [localhost:3000](http://localhost:3000). The Next.js route `/api/compare` forwards requests to `http://127.0.0.1:8000` by default. Set `WORKER_URL` in `web/.env.local` to use another worker.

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

Keep one web replica because the rate limits use in-memory counters. The web service allows 30 requests per IP address per hour and 300 total per 24 hours.

## Sample images

The [sample photo](web/public/samples/reference.png) is a 1280×850 version of [*General Rafael Urdaneta Bridge view from the lake to Cabimas side*](https://commons.wikimedia.org/wiki/File:General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg) by Wilfredo Rodríguez (CC0 1.0). The app generates the test image in the browser, starting at JPEG quality 25.

The [sample script](worker/scripts/generate_samples.py) also saves a [PNG copy](web/public/samples/test.png) of the JPEG quality 25 result.

## Attribution and license

The UI and worker code use the [MIT License](LICENSE). FovVideoVDP uses [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) for non-commercial use.

> Rafał K. Mantiuk, Gyorgy Denes, Alexandre Chapiro, Anton Kaplanyan, Gizem Rufo, Romain Bachy, Trisha Lian, and Anjul Patney. *FovVideoVDP: A visible difference predictor for wide field-of-view video.* ACM Transactions on Graphics (Proc. SIGGRAPH), 40(4), 2021.
