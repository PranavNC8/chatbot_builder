# Channels
Status: FINALIZED

Implement the supplied manual WhatsApp Cloud integration per project. Preserve the standalone runtime, encrypted vault, owner checks and public chat pipeline. Defer OAuth, queues, broadcasts and inboxes.

1. Add settings and PostgreSQL tables at startup.
2. Implement the Graph client, signed webhook, deduplication, sender history and analytics.
3. Add Studio setup, testing and channel filtering.
4. Exercise isolated PostgreSQL startup, authenticated and signed requests, formatting, duplicate delivery and the dashboard production build.
