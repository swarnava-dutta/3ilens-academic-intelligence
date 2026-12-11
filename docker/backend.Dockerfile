# syntax=docker/dockerfile:1
# Build context: backend/.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app/backend

COPY requirements.txt ./requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
    python -m pip install -r requirements.txt

# Question bank seed (bank.db + question PNGs) from the `bank` context, artifacts/question_bank.
# Kept outside the mounted /app/artifacts; the entrypoint copies it into an empty bank. Early, so
# code changes reuse this large layer.
COPY --from=bank . /app/seed-bank/

COPY *.py ./
COPY routers/*.py ./routers/
COPY rubrics/ ./rubrics/
COPY branding/ ./branding/
COPY data/ ./data/
# The entrypoint comes from the `docker` build context (docker-compose.yml additional_contexts).
COPY --from=docker backend-entrypoint.py /app/docker/backend-entrypoint.py
# Optional synthetic demo data (run when SEED_DEMO_INSTITUTE=1).
COPY --from=scripts seed_demo_institute.py /app/scripts/seed_demo_institute.py

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).close()"]

ENTRYPOINT ["python", "/app/docker/backend-entrypoint.py"]
