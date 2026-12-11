# Chatbot Builder Studio

Multi-tenant AI Chatbot Builder Studio with live preview, role-based RAG, Tier-0 FAQ caching, deterministic tool cards, and a single-script embeddable widget.

---

## 1-Command Production Deployment

### Prerequisites
- Docker & Docker Compose v2 (`docker compose`)

### Linux / macOS
```bash
git clone <your-repo-url> chatbot-builder && cd chatbot-builder
./deploy.sh
```

### Windows (PowerShell)
```powershell
git clone <your-repo-url> chatbot-builder; cd chatbot-builder
.\deploy.ps1
```

On first run, `deploy.sh` / `deploy.ps1` automatically:
1. Copies `.env.example` to `.env` and generates random `POSTGRES_PASSWORD`, `JWT_SECRET_KEY`, and 32-byte `FERNET_ENCRYPTION_KEY`.
2. Builds the embeddable widget (`template/widget`), pre-caches the SentenceTransformer embedding model (`paraphrase-multilingual-MiniLM-L12-v2`), builds the Studio SPA (`builder_dashboard`), and starts PostgreSQL + FastAPI + Nginx on `APP_PORT` (default `80`).

---

## Architecture (Single Entrypoint)

- **`frontend` (Nginx, port `${APP_PORT:-80}`):** Serves the Studio SPA (`/`), reverse-proxies `/api/` to `backend:8002` with SSE streaming (`proxy_buffering off`), and proxies `/widget/` for external `<script>` embeds.
- **`backend` (FastAPI + Uvicorn, internal port `8002`):** Handles auth, project configs, encrypted API keys, ChromaDB RAG, and public widget endpoints.
- **`db` (PostgreSQL 16):** Stores `users`, `projects`, and `project_docs` in the `postgres_data` volume.
- **`./workspaces/` (Host Bind Mount):** Persists uploaded documents, `general_faq.json`, `bot_config.json`, and ChromaDB vector stores across container rebuilds.

---

## Production HTTPS Setup

Run the stack on an internal port (e.g. set `APP_PORT=8080` in `.env`) and terminate TLS in front of it:
- **Caddy (automatic Let's Encrypt):**
  ```caddyfile
  chat.yourcompany.com {
      reverse_proxy localhost:8080
  }
  ```
- **Cloudflare / Load Balancer:** Point your domain A/CNAME record to your server and proxy HTTP traffic to `APP_PORT`.

---

## Backup & Restore

- **Knowledge Base & Vector Embeddings:** Back up the `./workspaces/` directory.
- **PostgreSQL Database:**
  ```bash
  docker compose exec -T db pg_dump -U postgres chatbot_studio > backup.sql
  ```
  Restore:
  ```bash
  cat backup.sql | docker compose exec -T db psql -U postgres -d chatbot_studio
  ```

