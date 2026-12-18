import React, { useState, useEffect, useCallback } from "react";
import "../styles/DevUsageTracker.css";

const DEFAULT_TELEMETRY = {
  status: "online",
  dev_local_primary: false,
  mode_name: "Gemini Primary (Cloud Production)",
  active_model: {
    model_id: "gemini:gemini-3.5-flash-lite",
    display_name: "Google Gemini 2.5 Flash",
    provider: "gemini",
    tier: 1,
    tier_label: "Tier 1 Primary (Cloud)",
    status: "READY",
    cost: "Google Free Tier ($0.00)",
    rpm_limit: 15,
  },
  live_usage: {
    current_rpm_used: 0,
    current_rpm_limit: 15,
    current_rpm_percent: 0,
    session_requests: 0,
    session_tokens: 0,
    last_latency_ms: 0,
  },
  pipeline: [
    { tier: 1, name: "Google Gemini", model: "gemini-3.5-flash-lite", limit: "15 RPM", status: "READY", is_primary: true },
    { tier: 2, name: "Groq Cloud", model: "qwen/qwen3.8-27b", limit: "30 RPM", status: "READY", is_primary: false },
    { tier: 3, name: "Local Ollama", model: "qwen2.5:7b", limit: "Unlimited", status: "READY", is_primary: false },
  ],
};

export default function ModelUsageTracker({ initialOpen = false, onTelemetryUpdate = null }) {
  // Developer-only view: URL query parameter check
  const isDevMode = typeof window !== "undefined" && window.location.search.includes("dev=true");

  const [isOpen, setIsOpen] = useState(initialOpen);
  const [telemetry, setTelemetry] = useState(DEFAULT_TELEMETRY);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);

  // Cumulative session token usage broken down by provider (captured live via SSE 'usage' events)
  const [sessionUsage, setSessionUsage] = useState({
    gemini: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    groq: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    local: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  });

  // Array of request timestamps for rolling 60,000ms Live RPM calculation
  const [requestTimestamps, setRequestTimestamps] = useState({
    gemini: [],
    groq: [],
    local: [],
  });

  const [currentTime, setCurrentTime] = useState(() => Date.now());

  // 1-second interval to dynamically expire timestamps older than 60,000ms
  useEffect(() => {
    const ticker = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, []);

  // Listen for real-time SSE 'usage' events dispatched by the frontend stream listener
  useEffect(() => {
    const handleUsageEvent = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      const provider = (detail.provider || "gemini").toLowerCase();
      const prompt = Number(detail.prompt_tokens) || 0;
      const completion = Number(detail.completion_tokens) || 0;
      const now = Date.now();

      setSessionUsage((prev) => {
        const current = prev[provider] || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
        return {
          ...prev,
          [provider]: {
            prompt_tokens: current.prompt_tokens + prompt,
            completion_tokens: current.completion_tokens + completion,
            total_tokens: current.total_tokens + prompt + completion,
          },
        };
      });

      setRequestTimestamps((prev) => ({
        ...prev,
        [provider]: [...(prev[provider] || []), now],
      }));
    };

    if (typeof window !== "undefined") {
      window.addEventListener("chatbot:usage", handleUsageEvent);
      return () => window.removeEventListener("chatbot:usage", handleUsageEvent);
    }
  }, []);

  const getBaseApiUrl = useCallback(() => {
    if (typeof window !== "undefined" && window.CHATBOT_API_URL) {
      return window.CHATBOT_API_URL.replace(/\/api(?:\/v1)?\/chat\/?$/, "").replace(/\/+$/, "");
    }
    return "http://localhost:8001";
  }, []);

  const fetchUsageData = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const res = await fetch(`${getBaseApiUrl()}/api/chat/usage`);
      if (res.ok) {
        const data = await res.json();
        setTelemetry(data);
        if (onTelemetryUpdate) onTelemetryUpdate(data);
      }
    } catch (err) {
      console.warn("Usage telemetry fetch warning:", err);
    } finally {
      setIsRefreshing(false);
    }
  }, [getBaseApiUrl, onTelemetryUpdate]);

  // Polling every 3.5 seconds so changes to .env or chat queries reflect immediately
  useEffect(() => {
    if (!isDevMode) return undefined;
    fetchUsageData();
    const interval = setInterval(fetchUsageData, 3500);
    return () => clearInterval(interval);
  }, [isDevMode, fetchUsageData]);

  // Switch between Local (Dev) and Gemini (Cloud)
  const handleSetMode = async (devLocalPrimary) => {
    try {
      setIsSwitching(true);
      const res = await fetch(`${getBaseApiUrl()}/api/chat/mode`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dev_local_primary: devLocalPrimary }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.usage) {
          setTelemetry(data.usage);
          if (onTelemetryUpdate) onTelemetryUpdate(data.usage);
        } else {
          fetchUsageData();
        }
      }
    } catch (e) {
      console.warn("Set mode warning:", e);
    } finally {
      setIsSwitching(false);
    }
  };

  const handleResetCooldowns = async () => {
    try {
      await fetch(`${getBaseApiUrl()}/api/chat/circuit-breaker/reset`, { method: "POST" });
      await fetchUsageData();
    } catch (e) {
      console.warn("Reset cooldowns notice:", e);
    }
  };

  const activeModel = telemetry.active_model || DEFAULT_TELEMETRY.active_model;
  const liveUsage = telemetry.live_usage || DEFAULT_TELEMETRY.live_usage;
  const pipeline = telemetry.pipeline || DEFAULT_TELEMETRY.pipeline;
  const isDevLocal = !!telemetry.dev_local_primary;
  const isLocalActive = activeModel.provider === "local";

  // Official 2026 Free Tier Limits
  const GEMINI_RPM_LIMIT = 15;
  const GEMINI_DAILY_TOKEN_LIMIT = 1000000; // 1,000,000 tokens per day
  const GROQ_RPM_LIMIT = 30;

  // Real-time calculation: Filter request timestamps for the last 60,000 milliseconds
  const geminiRecent = (requestTimestamps.gemini || []).filter((t) => currentTime - t <= 60000);
  const groqRecent = (requestTimestamps.groq || []).filter((t) => currentTime - t <= 60000);

  const liveGeminiRpm = geminiRecent.length;
  const liveGroqRpm = groqRecent.length;

  // Sync with backend telemetry if backend recorded requests prior to component mount
  const geminiRpm = Math.max(liveGeminiRpm, activeModel.provider === "gemini" ? (liveUsage.current_rpm_used || 0) : 0);
  const groqRpm = Math.max(liveGroqRpm, activeModel.provider === "groq" ? (liveUsage.current_rpm_used || 0) : 0);

  const geminiRpmPercent = Math.min(100, Math.round((geminiRpm / GEMINI_RPM_LIMIT) * 100));
  const groqRpmPercent = Math.min(100, Math.round((groqRpm / GROQ_RPM_LIMIT) * 100));

  const geminiTokens = Math.max(
    sessionUsage.gemini.total_tokens,
    activeModel.provider === "gemini" ? (liveUsage.session_tokens || 0) : 0
  );
  const geminiTokenPercent = Math.min(100, Number(((geminiTokens / GEMINI_DAILY_TOKEN_LIMIT) * 100).toFixed(2)));

  const isGeminiCeiling = geminiRpm >= GEMINI_RPM_LIMIT;
  const isGroqCeiling = groqRpm >= GROQ_RPM_LIMIT;
  const isCeilingHit = isGeminiCeiling || isGroqCeiling;
  const isNearCeiling = geminiRpm >= Math.floor(GEMINI_RPM_LIMIT * 0.8) || groqRpm >= Math.floor(GROQ_RPM_LIMIT * 0.8);

  const indicatorClass = isCeilingHit ? "danger" : isNearCeiling ? "warn" : "active";
  const totalSessionTokens = geminiTokens + sessionUsage.groq.total_tokens + sessionUsage.local.total_tokens;
  const totalSessionRequests = Math.max(
    requestTimestamps.gemini.length + requestTimestamps.groq.length + requestTimestamps.local.length,
    liveUsage.session_requests || 0
  );

  if (!isDevMode) {
    return null;
  }

  return (
    <div className="bm-usage-root" role="region" aria-label="Model Usage Tracker">
      {/* 1. COLLAPSED FLOATING PILL: Shows active model at all times on the bottom-left */}
      {!isOpen && (
        <button
          type="button"
          className="bm-usage-collapsed-pill"
          onClick={() => setIsOpen(true)}
          title="Click to view live model telemetry and usage limits"
          aria-expanded={false}
        >
          <span className={`bm-usage-pulse-dot ${indicatorClass}`} />
          <span className="bm-usage-pill-label">Active Model:</span>
          <span className="bm-usage-pill-model">
            {activeModel.display_name || activeModel.model_name || "Gemini 2.5 Flash"}
          </span>
          <span className="bm-usage-pill-chevron">▲</span>
        </button>
      )}

      {/* 2. EXPANDED SIMPLE DASHBOARD */}
      {isOpen && (
        <div className="bm-usage-panel">
          {/* Header */}
          <div className="bm-usage-hdr">
            <div className="bm-usage-hdr-title">
              <span className={`bm-usage-pulse-dot ${indicatorClass}`} />
              <span>Model & Usage Tracker</span>
            </div>
            <div className="bm-usage-hdr-actions">
              <button
                type="button"
                className="bm-usage-hdr-btn"
                onClick={fetchUsageData}
                title="Refresh Status"
              >
                {isRefreshing ? "…" : "↻"}
              </button>
              <button
                type="button"
                className="bm-usage-hdr-btn"
                onClick={() => setIsOpen(false)}
                title="Minimize Tab"
              >
                —
              </button>
            </div>
          </div>

          <div className="bm-usage-body">
            {/* HERO ACTIVE MODEL CARD */}
            <div className="bm-usage-hero">
              <div className="bm-usage-hero-top">
                <span className="bm-usage-hero-tag">Active Model</span>
                <span className={`bm-usage-hero-status ${isCeilingHit ? "cooldown" : ""}`}>
                  ● {isCeilingHit ? "RPM CEILING HIT" : activeModel.status || "READY"}
                </span>
              </div>
              <div className="bm-usage-hero-name">
                {activeModel.display_name || activeModel.model_name}
              </div>
              <div className="bm-usage-hero-sub">
                <span>{activeModel.tier_label || "Tier 1 Primary"}</span>
                <span>•</span>
                <span>{activeModel.cost || "Free Tier"}</span>
              </div>
            </div>

            {/* REAL-TIME USAGE & LIMIT METERS (OFFICIAL 2026 FREE TIER LIMITS) */}
            <div className="bm-usage-meter-box">
              {/* Gemini 2.5 Flash Live RPM vs 15 Limit */}
              <div className="bm-usage-meter-hdr">
                <span className="bm-usage-meter-lbl">Gemini 2.5 Flash Live RPM</span>
                <span className="bm-usage-meter-val" style={{ color: isGeminiCeiling ? "#EF4444" : geminiRpm >= 12 ? "#F59E0B" : "#F8FAFC" }}>
                  {geminiRpm} / {GEMINI_RPM_LIMIT} RPM ({geminiRpmPercent}%)
                </span>
              </div>
              <div className="bm-usage-progress-bar">
                <div
                  className={`bm-usage-progress-fill ${isGeminiCeiling ? "danger" : geminiRpm >= 12 ? "warn" : ""}`}
                  style={{ width: `${Math.max(5, geminiRpmPercent)}%` }}
                />
              </div>

              {/* Groq Live RPM vs 30 Limit */}
              <div className="bm-usage-meter-hdr" style={{ marginTop: "10px" }}>
                <span className="bm-usage-meter-lbl">Groq Cloud Live RPM</span>
                <span className="bm-usage-meter-val" style={{ color: isGroqCeiling ? "#EF4444" : groqRpm >= 24 ? "#F59E0B" : "#F8FAFC" }}>
                  {groqRpm} / {GROQ_RPM_LIMIT} RPM ({groqRpmPercent}%)
                </span>
              </div>
              <div className="bm-usage-progress-bar">
                <div
                  className={`bm-usage-progress-fill ${isGroqCeiling ? "danger" : groqRpm >= 24 ? "warn" : ""}`}
                  style={{ width: `${Math.max(5, groqRpmPercent)}%` }}
                />
              </div>

              {/* Gemini Daily Token Limit (1M Tokens/Day) */}
              <div className="bm-usage-meter-hdr" style={{ marginTop: "10px" }}>
                <span className="bm-usage-meter-lbl">Gemini Daily Tokens</span>
                <span className="bm-usage-meter-val">
                  {geminiTokens.toLocaleString()} / 1M ({geminiTokenPercent}%)
                </span>
              </div>
              <div className="bm-usage-progress-bar">
                <div
                  className="bm-usage-progress-fill"
                  style={{ width: `${Math.max(3, geminiTokenPercent)}%` }}
                />
              </div>
              <div className="bm-usage-token-sub">
                <span>Prompt: {sessionUsage.gemini.prompt_tokens.toLocaleString()}</span>
                <span>Completion: {sessionUsage.gemini.completion_tokens.toLocaleString()}</span>
              </div>

              {/* Visual Ceiling Alert if Live RPM Hits Ceiling */}
              {isCeilingHit && (
                <div className="bm-usage-ceiling-alert">
                  ⚠️ {isGeminiCeiling ? "Gemini 15 RPM" : "Groq 30 RPM"} ceiling reached! Cascade fallback active.
                </div>
              )}

              {/* 3 Metric Tiles */}
              <div className="bm-usage-metrics-row">
                <div className="bm-usage-m-tile">
                  <div className="bm-usage-m-num">{totalSessionRequests}</div>
                  <div className="bm-usage-m-txt">Requests</div>
                </div>
                <div className="bm-usage-m-tile">
                  <div className="bm-usage-m-num">
                    {liveUsage.last_latency_ms ? `${(liveUsage.last_latency_ms / 1000).toFixed(1)}s` : "—"}
                  </div>
                  <div className="bm-usage-m-txt">Speed</div>
                </div>
                <div className="bm-usage-m-tile">
                  <div className="bm-usage-m-num">{totalSessionTokens.toLocaleString()}</div>
                  <div className="bm-usage-m-txt">Session Tokens</div>
                </div>
              </div>
            </div>

            {/* SIMPLE 3-TIER ROUTE PIPELINE */}
            <div className="bm-usage-pipeline">
              {pipeline.map((p, idx) => {
                const epStatus = telemetry?.cascade_endpoints?.[idx]?.status;
                const isReady = p.status === "READY" || epStatus === "AVAILABLE";
                const displayName = p.name || p.model_id || p.model_name || "Model";
                const displayLimit = p.limit || p.provider || "";
                return (
                  <div
                    key={idx}
                    className={`bm-usage-pipe-row ${p.is_primary ? "active" : ""}`}
                  >
                    <div className="bm-usage-pipe-left">
                      <span
                        className={`bm-usage-pipe-dot ${
                          isReady ? (p.is_primary ? "active" : "") : "cooldown"
                        }`}
                      />
                      <span className="bm-usage-pipe-name">{displayName}</span>
                    </div>
                    <span className="bm-usage-pipe-limit">
                      {p.is_primary ? "Primary Active" : displayLimit}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* ONE-CLICK PRIMARY SWITCHER */}
            <div className="bm-usage-switch-box">
              <span className="bm-usage-switch-lbl">
                Primary Model (Syncs with .env)
              </span>
              <div className="bm-usage-switch-btns">
                <button
                  type="button"
                  className={`bm-usage-sw-btn ${!isDevLocal ? "active" : ""}`}
                  onClick={() => handleSetMode(false)}
                  disabled={isSwitching}
                >
                  ☁️ Gemini (Cloud)
                </button>
                <button
                  type="button"
                  className={`bm-usage-sw-btn ${isDevLocal ? "active" : ""}`}
                  onClick={() => handleSetMode(true)}
                  disabled={isSwitching}
                >
                  🖥️ Qwen (Local)
                </button>
              </div>
            </div>

            {/* Reset cooldowns */}
            <button
              type="button"
              className="bm-usage-footer-link"
              onClick={handleResetCooldowns}
            >
              Reset Circuit Cooldowns
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
