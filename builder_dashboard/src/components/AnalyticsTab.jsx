import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Clock,
  Cpu,
  Download,
  Eye,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import {
  downloadHistoryPdf,
  getHistorySessionDetail,
  getProjectAnalytics,
  getProjectHistory,
} from "../api/studioClient";

const TIME_RANGES = [
  { id: "7", label: "7 Days" },
  { id: "30", label: "30 Days" },
  { id: "all", label: "All Time" },
];

function formatDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function AnalyticsTab({ projectId }) {
  const [channel, setChannel] = useState("all");
  const [days, setDays] = useState("30");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [analytics, setAnalytics] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const [exportingFile, setExportingFile] = useState("");
  const [inspectingFile, setInspectingFile] = useState("");
  const [inspectedSession, setInspectedSession] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const [aData, hData] = await Promise.all([
        getProjectAnalytics(projectId, days, channel),
        getProjectHistory(projectId, channel),
      ]);
      setAnalytics(aData || null);
      setSessions(Array.isArray(hData?.sessions) ? hData.sessions : []);
    } catch (err) {
      if (!silent) setError(err.message || "Failed to load analytics");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [projectId, days, channel]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => loadData(true), 15000);
    const onFocus = () => loadData(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadData]);

  const handleExportPdf = async (fileName) => {
    setExportingFile(fileName);
    setError("");
    try {
      await downloadHistoryPdf(projectId, fileName);
    } catch (err) {
      setError(err.message || "Failed to export PDF");
    } finally {
      setExportingFile("");
    }
  };

  const handleInspect = async (fileName) => {
    setInspectingFile(fileName);
    setLoadingDetail(true);
    setError("");
    try {
      const detail = await getHistorySessionDetail(projectId, fileName);
      setInspectedSession(detail);
    } catch (err) {
      setError(err.message || "Failed to load session transcript");
      setInspectingFile("");
    } finally {
      setLoadingDetail(false);
    }
  };

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      return (
        (s.session_id || "").toLowerCase().includes(q) ||
        (s.ip_prefix || "").toLowerCase().includes(q) ||
        (s.file_name || "").toLowerCase().includes(q) ||
        (s.client_ip || "").toLowerCase().includes(q) ||
        (s.first_question || "").toLowerCase().includes(q)
      );
    });
  }, [sessions, searchQuery]);

  const totalTurns = analytics?.total_turns || 0;
  const llmTurns = analytics?.llm_turns || 0;
  const instantTurns = (analytics?.faq_cache_turns || 0) + (analytics?.tool_turns || 0);
  const offloadPct = totalTurns > 0 ? Math.round((instantTurns / totalTurns) * 100) : 0;
  const dailyTrend = Array.isArray(analytics?.daily_trend) ? analytics.daily_trend : [];
  const providerBreakdown = Array.isArray(analytics?.provider_breakdown)
    ? analytics.provider_breakdown
    : [];

  // SVG Chart 1 geometry
  const chartW = 460;
  const chartH = 152;
  const padLeft = 32;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 24;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const maxY = Math.max(1, ...dailyTrend.map((d) => d.total_requests || 0));

  const getPointX = (i) =>
    dailyTrend.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (i / (dailyTrend.length - 1)) * plotW;

  const getPointY = (val) => padTop + plotH - ((val || 0) / maxY) * plotH;

  const buildPoints = (key) => {
    if (dailyTrend.length === 0) return "";
    if (dailyTrend.length === 1) {
      const y = getPointY(dailyTrend[0][key]).toFixed(1);
      return `${padLeft},${y} ${chartW - padRight},${y}`;
    }
    return dailyTrend
      .map((d, i) => `${getPointX(i).toFixed(1)},${getPointY(d[key]).toFixed(1)}`)
      .join(" ");
  };

  const totalPoints = buildPoints("total_requests");
  const llmPoints = buildPoints("llm_responses");

  const breakdownRows = [
    { label: "RAG + LLM", count: llmTurns, cls: "bar-llm" },
    { label: "Tier-0 FAQ Cache", count: analytics?.faq_cache_turns || 0, cls: "bar-faq" },
    { label: "Tool Cards", count: analytics?.tool_turns || 0, cls: "bar-tool" },
  ];

  return (
    <div className="editor-stack">
      {error && (
        <div className="alert-error" role="alert" aria-live="polite">
          {error}
        </div>
      )}

      {/* Header & Filter Controls */}
      <div className="section-card analytics-header-card">
        <div className="analytics-header-row">
          <div>
            <h3>Analytics &amp; Chat History</h3>
            <p className="field-help">
              Monitor AI usage, zero-cost cache offload, and inspect or export visitor transcripts.
            </p>
          </div>
          <div className="analytics-controls">
            <label className="field-group">
              <span>Channel</span>
              <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
                <option value="all">All</option>
                <option value="web">Web Widget</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </label>
            <span className="preview-dim-pill tabular-nums">
              {analytics?.unique_visitors ?? analytics?.unique_ips ?? 0} Unique Visitors · {analytics?.total_sessions ?? 0} Sessions
            </span>
            <div className="analytics-range-group" role="group" aria-label="Time range">
              {TIME_RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`analytics-range-btn ${days === r.id ? "active" : ""}`}
                  onClick={() => setDays(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => loadData(false)}
              disabled={loading}
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>{loading ? "Refreshing…" : "Refresh"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 High-Signal KPI Bento Cards */}
      <div className="analytics-kpi-grid">
        <div className="section-card analytics-kpi-card">
          <div className="kpi-head">
            <span>Total Requests</span>
            <MessageSquare size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular-nums">{totalTurns}</div>
          <div className="kpi-sub tabular-nums">{analytics?.unique_visitors ?? analytics?.unique_ips ?? 0} unique visitors</div>
        </div>

        <div className="section-card analytics-kpi-card">
          <div className="kpi-head">
            <span>AI (LLM) Responses</span>
            <Sparkles size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular-nums">{llmTurns}</div>
          <div className="kpi-sub">Paid / API model completions</div>
        </div>

        <div className="section-card analytics-kpi-card">
          <div className="kpi-head">
            <span>Zero-Cost Instant Replies</span>
            <Zap size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular-nums">{instantTurns}</div>
          <div className="kpi-sub tabular-nums">{offloadPct}% offloaded from LLM</div>
        </div>

        <div className="section-card analytics-kpi-card">
          <div className="kpi-head">
            <span>Avg Response Latency</span>
            <Clock size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value kpi-mono tabular-nums">{analytics?.avg_latency_ms ?? 0} ms</div>
          <div className="kpi-sub">Across all resolution tiers</div>
        </div>
      </div>

      {/* 2 Essential SVG Charts */}
      <div className="analytics-charts-grid">
        <div className="section-card">
          <div className="section-row-head" style={{ marginTop: 0 }}>
            <h3>Chat Traffic &amp; AI Usage Trend</h3>
            <div className="chart-legend">
              <span className="legend-item">
                <i className="legend-dot dot-total" aria-hidden="true" /> Total
              </span>
              <span className="legend-item">
                <i className="legend-dot dot-llm" aria-hidden="true" /> AI LLM
              </span>
            </div>
          </div>

          {dailyTrend.length === 0 ? (
            <div className="analytics-chart-empty">
              <BarChart3 size={22} aria-hidden="true" />
              <span>No chat traffic recorded in this time window.</span>
            </div>
          ) : (
            <div className="analytics-svg-wrap">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="analytics-svg" role="img" aria-label="Chat traffic and AI usage trend">
                <line x1={padLeft} y1={padTop} x2={chartW - padRight} y2={padTop} stroke="var(--border-subtle)" strokeDasharray="3 3" strokeWidth="1" />
                <line x1={padLeft} y1={padTop + plotH / 2} x2={chartW - padRight} y2={padTop + plotH / 2} stroke="var(--border-subtle)" strokeDasharray="3 3" strokeWidth="1" />
                <line x1={padLeft} y1={padTop + plotH} x2={chartW - padRight} y2={padTop + plotH} stroke="var(--border-subtle)" strokeWidth="1" />
                <text x={padLeft - 6} y={padTop + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">{maxY}</text>
                <text x={padLeft - 6} y={padTop + plotH + 3} textAnchor="end" fontSize="10" fill="var(--text-muted)">0</text>
                <text x={padLeft} y={chartH - 5} textAnchor="start" fontSize="10" fill="var(--text-muted)">{dailyTrend[0]?.date}</text>
                {dailyTrend.length > 1 && (
                  <text x={chartW - padRight} y={chartH - 5} textAnchor="end" fontSize="10" fill="var(--text-muted)">
                    {dailyTrend[dailyTrend.length - 1]?.date}
                  </text>
                )}
                <polyline fill="none" stroke="var(--accent-primary)" strokeWidth="2.2" points={totalPoints} />
                <polyline fill="none" stroke="var(--status-success)" strokeWidth="2.2" points={llmPoints} />
                {dailyTrend.map((d, i) => {
                  const x = getPointX(i);
                  const yTotal = getPointY(d.total_requests);
                  const yLlm = getPointY(d.llm_responses);
                  const isHovered = hoveredIdx === i;
                  return (
                    <g
                      key={d.date}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <rect
                        x={x - 8}
                        y={padTop}
                        width={16}
                        height={plotH}
                        fill="transparent"
                      />
                      <circle
                        cx={x}
                        cy={yTotal}
                        r={isHovered ? 4.5 : (d.total_requests > 0 ? 3 : 2)}
                        fill="var(--accent-primary)"
                      />
                      <circle
                        cx={x}
                        cy={yLlm}
                        r={isHovered ? 4 : (d.llm_responses > 0 ? 2.5 : 1.5)}
                        fill="var(--status-success)"
                      />
                    </g>
                  );
                })}
              </svg>
              {hoveredIdx !== null && dailyTrend[hoveredIdx] && (
                <div className="chart-tooltip tabular-nums">
                  <strong>{dailyTrend[hoveredIdx].date}</strong>: {dailyTrend[hoveredIdx].total_requests} total ·{" "}
                  {dailyTrend[hoveredIdx].llm_responses} AI LLM
                </div>
              )}
            </div>
          )}
        </div>

        <div className="section-card">
          <h3>Resolution Source &amp; AI Provider Breakdown</h3>
          <div className="breakdown-list">
            {breakdownRows.map((row) => {
              const pct = totalTurns > 0 ? Math.round((row.count / totalTurns) * 100) : 0;
              return (
                <div key={row.label} className="breakdown-row">
                  <div className="breakdown-label-row">
                    <span>{row.label}</span>
                    <code className="tabular-nums">
                      {row.count} ({pct}%)
                    </code>
                  </div>
                  <div className="breakdown-track">
                    <div className={`breakdown-fill ${row.cls}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          {providerBreakdown.length > 0 && (
            <div className="provider-mini-list">
              <div className="sidebar-section-label" style={{ padding: 0, marginBottom: 6 }}>
                TOP MODELS
              </div>
              {providerBreakdown.map((p) => (
                <div key={p.label} className="provider-mini-item">
                  <code translate="no">{p.label}</code>
                  <span className="tabular-nums">{p.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Conversation History Table */}
      <div className="section-card">
        <div className="section-row-head" style={{ marginTop: 0 }}>
          <h3>Conversation History</h3>
          <div className="input-with-icon analytics-search-wrap">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              aria-label="Filter sessions by IP, filename, or message"
              placeholder="Filter by IP, filename, or message…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <table className="data-table">
          <thead>
            <tr>
              <th>Session / Masked IP</th>
              <th>First Question</th>
              <th>Turns &amp; Provider</th>
              <th>Last Active</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredSessions.length === 0 ? (
              <tr>
                <td colSpan={5} className="table-empty">
                  {loading ? "Loading chat sessions…" : "No matching conversation logs found."}
                </td>
              </tr>
            ) : (
              filteredSessions.map((s) => {
                const turns = s.summary?.total_turns || 0;
                const isExporting = exportingFile === s.file_name;
                return (
                  <tr key={s.file_name}>
                    <td>
                      <code className="project-key-pill" translate="no">
                        {s.session_id || s.file_name}
                      </code>
                      {s.channel === "whatsapp" ? <small>WhatsApp</small> : (s.ip_prefix || s.client_ip) && (
                        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                          {s.ip_prefix || s.client_ip}
                        </div>
                      )}
                    </td>
                    <td className="analytics-question-cell">{s.first_question || "—"}</td>
                    <td className="tabular-nums">
                      {turns} {turns === 1 ? "turn" : "turns"} ·{" "}
                      <code translate="no">{s.primary_provider || "local"}</code>
                    </td>
                    <td className="tabular-nums">{formatDateTime(s.updated_at)}</td>
                    <td>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleInspect(s.file_name)}
                        >
                          <Eye size={13} aria-hidden="true" />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isExporting}
                          onClick={() => handleExportPdf(s.file_name)}
                        >
                          <Download size={13} aria-hidden="true" />
                          <span>{isExporting ? "Exporting…" : "PDF"}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Session Transcript & Telemetry Inspector Drawer */}
      {(inspectedSession || loadingDetail) && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Session transcript inspector"
          onClick={() => {
            setInspectedSession(null);
            setInspectingFile("");
          }}
        >
          <div className="analytics-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="embed-modal-header">
              <div className="embed-modal-title-wrap">
                <Cpu size={18} aria-hidden="true" />
                <div>
                  <h2>{inspectedSession?.session_id || inspectedSession?.file_name || inspectingFile}</h2>
                  <p>
                    IP Prefix: {inspectedSession?.ip_prefix || inspectedSession?.client_ip || "—"} · Source:{" "}
                    {inspectedSession?.source || "—"}
                  </p>
                </div>
              </div>
              <div className="btn-row">
                {inspectedSession && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={exportingFile === inspectedSession.file_name}
                    onClick={() => handleExportPdf(inspectedSession.file_name)}
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>
                      {exportingFile === inspectedSession.file_name
                        ? "Exporting…"
                        : "Download Conversation PDF"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-chrome-ghost btn-sm"
                  aria-label="Close transcript inspector"
                  onClick={() => {
                    setInspectedSession(null);
                    setInspectingFile("");
                  }}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="analytics-drawer-body">
              {loadingDetail ? (
                <div className="empty-state">Loading transcript…</div>
              ) : (
                (inspectedSession?.messages || []).map((m) => (
                  <div key={m.turn} className="transcript-turn">
                    <div className="transcript-user">
                      <strong>User</strong>
                      <p>{m.user_message}</p>
                    </div>
                    <div className="transcript-bot">
                      <strong>Assistant</strong>
                      <p>{m.assistant_response}</p>
                      <details className="transcript-telemetry">
                        <summary>Technical Telemetry</summary>
                        <div className="telemetry-grid tabular-nums">
                          <span>Source: <code>{m.resolution_source}</code></span>
                          <span>Provider: <code>{m.provider}</code></span>
                          <span>Model: <code>{m.model}</code></span>
                          <span>Latency: <code>{m.latency_ms} ms</code></span>
                          <span>RAG Chunks: <code>{m.rag_chunks_used}</code></span>
                          <span>Fallback: <code>{m.fallback_triggered ? "Yes" : "No"}</code></span>
                        </div>
                      </details>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

