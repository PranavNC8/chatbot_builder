# ARCHITECTURE_RULES.md — Chatbot Builder Product

Strict engineering rules, boundaries, and prohibited patterns for all contributors and coding agents working in `chatbot-builder/`.

---

## 1. Non-Negotiable Architecture Boundaries

1. **Strict Separation of Template vs. Studio**
   - `template/` is the standalone, exportable client chatbot engine. It MUST NEVER import from `builder_backend/`, `builder_dashboard/`, or `workspaces/`.
   - `builder_backend/` manages authentication, project CRUD, per-project workspaces (`workspaces/{project_id}/`), live preview, and `.zip` export packaging.
   - `builder_dashboard/` is the React Admin Studio UI. It communicates ONLY with `builder_backend/` via REST/SSE APIs.

2. **100% White-Label Discipline (Zero Client Hardcoding)**
   - NEVER hardcode any specific brand name (e.g., BhuMeet, PDRL, Nashik), domain URLs, Play Store package IDs, phone numbers, pricing tiers, or client-specific roles (`dsp`, `pilot`, `farmer`) inside `template/` code.
   - All branding, UI colors, logo, welcome/refusal copy, roles, tool payloads, guardrails, and RAG parameters MUST be read dynamically from `config/bot_config.json` via `app.core.bot_config.get_bot_config()`.

3. **Strict Secret Isolation**
   - API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `LOCAL_QWEN_API_KEY`), JWT secrets, and encryption keys live ONLY in `.env` (or encrypted DB columns in `builder_backend/`).
   - NEVER store secrets in `config/bot_config.json`.
   - `GET /api/v1/public/config` MUST ONLY return `get_bot_config().to_public_config()`. Never expose `system_prompt`, role `system_instruction`, `blocked_topics`, RAG thresholds, or `.env` values to the browser.

4. **Zero-Rebuild Dynamic Widget Contract**
   - Do NOT require `npm run build` during client `.zip` export.
   - The compiled widget (`template/widget/dist/chatbot-widget.js`) MUST fetch `GET /api/v1/public/config` on mount and apply all theme colors via CSS custom properties (`--cb-primary`, `--cb-accent`, `--cb-bg`, `--cb-surface`, `--cb-text`).
   - Always keep the widget mounted inside an open **Shadow DOM** (`#chatbot-widget-host`) to prevent CSS/JS collisions with host websites.

---

## 2. Core Engine Rules (`template/`)

1. **CPU/GPU Resource Separation**
   - `EmbeddingSingleton` (`app/services/embeddings.py`) MUST remain pinned to `device="cpu"`. Never move sentence-transformers to CUDA/GPU so VRAM stays free for local LLM inference.

2. **Three-Layer Role Isolation**
   - Whenever a non-default role is active, role filtering MUST be enforced independently at all three layers:
     1. **Tier-0 FAQ Cache** (`faq_cache.py`): pre-filter candidates to `role == active_role` or `role == "all"`.
     2. **ChromaDB RAG** (`rag_engine.py`): enforce `where={"role": active_role}`.
     3. **System Prompt** (`llm_router.py`): inject the active role's `system_instruction`.

3. **Preserve Multi-Tier Resilience & SSE Protocol**
   - Do NOT remove or bypass `CircuitBreaker`, `DEV_LOCAL_PRIMARY` `.env` hot-reloading, repetition-loop detection, or multi-tier failover (`gemini` -> `groq` -> `local`).
   - Preserve the exact SSE event contract: `token`, `tool_call`, `tool_card`, `usage`, `done`, `error`.

4. **Crash-Safe Analytics Logging**
   - Every chat request—including Tier-0 FAQ hits, guardrail refusals, rate-limit blocks, and mid-stream failures—MUST be logged inside a `finally:` block via `AnalyticsLogger`.
   - Keep per-file `asyncio.Lock` and atomic writes (`.tmp` + `os.replace()`) intact.

5. **Dynamic Tools & Knowledge Ingestion**
   - Only expose OpenAI/Gemini tool schemas for tools explicitly enabled (`enabled: true`) in `bot_config.json`.
   - `scripts/build_rag_index.py` MUST support `.pdf`, `.md`, and `.txt` files and resolve role metadata from `data/raw_docs/docs_manifest.json` (falling back to the default role ID).

---

## 3. Builder Studio Rules (`builder_backend/` & `builder_dashboard/`)

1. **Tenant & Owner Isolation**
   - Every `/api/v1/projects/{project_id}/*` endpoint MUST verify `project.owner_id == current_user.id` before reading, mutating, previewing, or exporting.
2. **Workspace Sandboxing**
   - Each project's mutable files live exclusively inside `workspaces/{project_id}/` (`bot_config.json`, `raw_docs/`, `chroma_db/`). Never overwrite files inside `template/` when editing a user's project.
3. **Upload & Export Hygiene**
   - Validate uploaded file extensions (`.pdf`, `.md`, `.txt`) and enforce size limits before writing to disk.
   - `.zip` exports MUST exclude `__pycache__/`, `.git/`, `node_modules/`, `data/chat_logs/`, and dev test artifacts. Never bundle `.env` secrets unless the user explicitly opts in.

---

## 4. Coding Agent Guardrails (What NOT To Do)

- **Strict Scope:** ONLY modify files explicitly listed in the current task prompt. Do not refactor unrelated modules "for cleanliness."
- **No Silent Contract Breaks:** Do not rename API routes, SSE event names, `sessionStorage` keys (`chatbot_session_id`, `chatbot_chats_by_role`, `chatbot_active_role`), or `bot_config.json` schema keys without updating every consumer.
- **No Unrequested Dependencies:** Do not add heavy frameworks, paid SaaS SDKs, or external vector databases. Keep the stack zero-cost, open-source, and self-hostable.
- **No Committing Secrets or Runtime Data:** Never commit `.env`, `workspaces/`, `template/data/chroma_db/`, `template/data/chat_logs/`, or `template/widget/dist/`.
- **Mandatory Verification:** After every task, run the relevant Python import/test check or `npm run build`, and report `git diff --stat` confirming only allowed files were touched.