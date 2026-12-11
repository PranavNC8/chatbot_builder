# ==============================================================================
# AI Support Chatbot - Production Backend Dockerfile
# Multi-stage build: installs Python deps, pre-builds the RAG vector index,
# and ships a ready-to-serve FastAPI image.
# ==============================================================================

FROM python:3.11-slim AS builder

# System dependencies for building native wheels (numpy, torch, chromadb)
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc g++ libffi-dev && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies first (layer caching optimisation)
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# --------------------------------------------------------------------------
# Final runtime image
# --------------------------------------------------------------------------
FROM python:3.11-slim

# Minimal runtime libs (libgomp for torch, sqlite3 for chromadb)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 curl && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy installed packages from builder
COPY --from=builder /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

# Copy application source code
COPY app/          app/
COPY config/       config/
COPY scripts/      scripts/
COPY data/raw_docs data/raw_docs/
COPY widget/       widget/
COPY .env.example  .env.example

# Pre-build the ChromaDB RAG vector index at image build time so the
# container ships ready-to-serve with zero cold-start indexing.
# NOTE: Requires .env or .env.example at build time for config defaults.
#       In production, real keys are injected at runtime via docker-compose.
RUN cp .env.example .env && \
    python scripts/build_rag_index.py && \
    rm .env

EXPOSE 8001

# Health check: lightweight /health endpoint probe
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8001/health || exit 1

# Run with uvicorn — single-worker is fine for SSE streaming workloads.
# Scale horizontally by running multiple container replicas behind a load balancer.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1", "--proxy-headers"]

