# Stage 1: Build the self-contained embeddable widget bundle
FROM node:20-alpine AS widget-builder

WORKDIR /build/widget
COPY template/widget/package*.json ./
RUN npm ci
COPY template/widget/ ./
RUN npm run build

# Stage 2: FastAPI + RAG Runtime
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/opt/hf_cache \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch first to keep the image compact
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

COPY builder_backend/requirements.txt /app/builder_backend/requirements.txt
RUN pip install --no-cache-dir -r /app/builder_backend/requirements.txt

# Pre-download and cache the multilingual SentenceTransformer model at build time
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', device='cpu')"

# Copy backend application and required template modules
COPY builder_backend/ /app/builder_backend/
COPY template/app/ /app/template/app/
COPY template/config/ /app/template/config/
COPY template/scripts/ /app/template/scripts/
COPY --from=widget-builder /build/widget/dist/ /app/template/widget/dist/

RUN mkdir -p /app/workspaces

WORKDIR /app/builder_backend
EXPOSE 8002

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8002", "--workers", "1"]

