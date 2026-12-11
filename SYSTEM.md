# SYSTEM.md — Chatbot Builder Product Context

This document defines what we are building, the repository layout, runtime data flows, configuration contract, and phased delivery plan.

---

## 1. Product Overview

We are building a **White-Label Chatbot Builder Product** on top of our proven FastAPI + ChromaDB + Multi-Tier LLM + Shadow DOM React chatbot engine.

**End-to-End Workflow:**
1. An admin logs into the **Chatbot Builder Studio** (`builder_dashboard/` + `builder_backend/`).
2. Creates a client project and configures:
   - **Identity & Roles:** Bot name, company name, welcome/refusal messages, system prompt, and custom persona roles.
   - **Knowledge Base & FAQs:** Uploads `.pdf`, `.md`, `.txt` guides mapped to roles + manages Tier-0 FAQ entries.
   - **UI & Branding:** Primary/accent/background/surface/text colors, custom logo, launcher text/style, and widget position.
   - **Contact & Tools:** Toggles and populates `contact_support`, `social_media`, and `app_links`.
   - **Advanced Settings:** Guardrails (`max_message_length`, `max_history_turns`, `blocked_topics`), RAG settings (`chunk_size_words`, `rag_top_k`, `faq_cache_threshold`), and LLM provider keys/cascades.
3. Tests the bot live inside the Studio's interactive preview.
4. Clicks **Export Project (`.zip`)** to download a self-contained, Docker-ready client repository (`template/` + client's `bot_config.json` + `raw_docs/` + pre-built `chroma_db/` + compiled `widget/dist/`) ready for deployment on the client's infrastructure.

---

## 2. Repository Structure (`~/chatbot-builder/`)

```text
chatbot-builder/
├── ARCHITECTURE_RULES.md               # Strict engineering & agent guardrails
├── SYSTEM.md                           # This system context & roadmap document
├── .gitignore
├── template/                           # Exportable White-Label Chatbot Engine
│   ├── app/
│   │   ├── main.py                     # FastAPI app, lifespan CPU preload, CORS, SlowAPI, static mount
│   │   ├── api/
│   │   │   └── chat.py                 # /api/v1/chat/stream, /api/v1/public/config, ops controls
│   │   ├── core/
│   │   │   ├── bot_config.py           # Pydantic v2 schema + mtime hot-reloader + to_public_config()
│   │   │   ├── config.py               # .env infra & secret settings loader
│   │   │   └── security.py             # Sanitization, injection guard, config-driven Tier-0 guards
│   │   └── services/
│   │       ├── analytics_logger.py     # Per-IP, per-session atomic JSON logger
│   │       ├── circuit_breaker.py      # Thread-safe per-model cooldown registry
│   │       ├── embeddings.py           # CPU-pinned SentenceTransformer singleton
│   │       ├── faq_cache.py            # Role-filtered NumPy cosine Tier-0 FAQ cache (mtime hot-reload)
│   │       ├── llm_router.py           # Gemini -> Groq -> Local Ollama SSE router + dynamic prompt
│   │       ├── rag_engine.py           # ChromaDB persistent client with dynamic collection & role filter
│   │       └── tools.py                # Config-driven deterministic tool registry
│   ├── config/
│   │   └── bot_config.json             # Single source of truth for client configuration
│   ├── scripts/
│   │   └── build_rag_index.py          # PDF/MD/TXT chunker + manifest role mapper + ChromaDB indexer
│   ├── data/
│   │   ├── raw_docs/                   # Source docs, docs_manifest.json, general_faq.json
│   │   ├── chroma_db/                  # Persistent HNSW vector index (gitignored)
│   │   └── chat_logs/                  # Per-IP, per-session JSON logs (gitignored)
│   ├── widget/                         # Universal Shadow DOM React 18 + Vite widget
│   │   ├── src/
│   │   │   ├── embed.jsx               # Shadow DOM IIFE mount + /api/v1/public/config hydration
│   │   │   ├── App.jsx                 # Standalone wrapper + ?dev=true telemetry
│   │   │   ├── components/             # ChatbotWidget.jsx, ToolCards.jsx, DevUsageTracker.jsx
│   │   │   └── styles/                 # CSS variable-driven stylesheets (--cb-*)
│   │   ├── dist/                       # Compiled chatbot-widget.js & chatbot-widget.css (gitignored)
│   │   ├── vite.config.js
│   │   └── deploy_snippet.html
│   ├── tests/
│   ├── Dockerfile
│   ├── docker-compose.yml
│   ├── requirements.txt
│   └── .env.example
├── builder_backend/                    # Phase 2: Studio FastAPI API (Auth, Projects, KB, Preview, ZIP)
├── builder_dashboard/                  # Phase 3: Studio React Admin Panel
└── workspaces/                         # Runtime per-project working directories (gitignored)