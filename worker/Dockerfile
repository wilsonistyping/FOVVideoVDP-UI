FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

WORKDIR /app

# CPU-only PyTorch keeps the CUDA libraries out of the image.
COPY pyproject.toml .
RUN uv pip install --system --no-cache --torch-backend=cpu -r pyproject.toml

COPY app.py engine.py ./

# Reuse freed tensor memory and back it with huge pages. By default glibc returns
# large buffers to the OS on every op, and page faults dominate scoring on Railway.
# A single arena applies this to the scoring thread too.
ENV MALLOC_ARENA_MAX=1 \
    MALLOC_MMAP_MAX_=0 \
    MALLOC_TRIM_THRESHOLD_=17179869184 \
    GLIBC_TUNABLES=glibc.malloc.hugetlb=1

CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
