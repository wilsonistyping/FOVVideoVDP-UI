FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

WORKDIR /app

# CPU-only PyTorch keeps the CUDA libraries out of the image.
COPY pyproject.toml .
RUN uv pip install --system --no-cache --torch-backend=cpu -r pyproject.toml

COPY app.py engine.py ./

CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
