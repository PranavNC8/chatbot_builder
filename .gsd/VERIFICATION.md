# Channels verification

Local checks passed. Live Meta delivery remains unverified.

| Check | Evidence |
| --- | --- |
| Schema creation | PostgreSQL 18 on 127.0.0.1 port 55439. Startup ran twice per test in a disposable schema. The test server was stopped. |
| API and worker | Five unittest tests passed. Valid challenge returned 200 with plain text, wrong token and missing or invalid signatures returned 403. Duplicate signed deliveries returned 200 with one pipeline call. |
| Isolation and secrets | Other owners received 404 on all four admin routes. Blank credential updates preserved ciphertext. Simulated Meta error returned 502 with the token redacted. |
| Chat and analytics | Real greeting and contact tool paths, bounded history, non-text fallback, status-only events, destination filtering, disabled state and channel counts passed. |
| Dashboard | npm run build passed with Vite 6.4.6. Headless Chrome loaded the production build with simulated API responses. Saving credentials, submitting a test, switch sizing and selecting WhatsApp in Analytics passed. |

To repeat backend checks in the normal Linux backend environment, set TEST_DATABASE_URL to a disposable PostgreSQL database with schema creation rights. From builder_backend run `python -m unittest discover -s tests -v`. Without TEST_DATABASE_URL the integration tests skip. The Windows verification harness substituted fcntl, chromadb and sentence_transformers at import time. Graph requests were mocked. Live retrieval, provider generation and Meta delivery were outside these checks.

## Changed files

- Settings and startup — `.env.example`, `builder_backend/.env.example`, `builder_backend/app/core/config.py`, `builder_backend/app/main.py`
- Database — `builder_backend/app/models/db_models.py`
- Routes — `builder_backend/app/api/whatsapp.py`, `builder_backend/app/api/preview.py`, `builder_backend/app/api/analytics.py`, `builder_backend/app/api/projects.py`
- Services — `builder_backend/app/services/whatsapp_service.py`, `builder_backend/app/services/whatsapp_worker.py`, `builder_backend/app/services/chat_history_logger.py`
- Tests — `builder_backend/tests/test_whatsapp.py`
- Dashboard — `builder_dashboard/src/api/studioClient.js`, `builder_dashboard/src/components/ChannelsTab.jsx`, `builder_dashboard/src/components/AnalyticsTab.jsx`, `builder_dashboard/src/pages/BuilderStudioPage.jsx`, `builder_dashboard/src/styles/studio.css`
- Project notes — `.gsd/SPEC.md`, `.gsd/VERIFICATION.md`

## Live check

Set WHATSAPP_GRAPH_VERSION, WHATSAPP_GRAPH_BASE_URL, WHATSAPP_REQUEST_TIMEOUT_SEC and PUBLIC_BASE_URL from the example environment. Use the public HTTPS tunnel origin for PUBLIC_BASE_URL and restart the backend. Open Channels in the target project and save the credentials. Copy the displayed callback URL and token into Meta, verify, then subscribe to messages. Enable the channel, save, send a greeting to the business number and confirm the reply and the WhatsApp Analytics entry. Repeat verification after changing the callback address or rotating the bot key or verify token.

The worker uses FastAPI BackgroundTasks in the existing single-worker deployment. A restart after the database claims an event can lose a pending reply. Retried message IDs remain suppressed.
