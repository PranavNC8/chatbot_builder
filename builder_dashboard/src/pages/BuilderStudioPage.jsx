import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  Plug,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Database,
  FileText,
  Globe,
  Key,
  Lock,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import {
  deleteDoc,
  fetchProviderModels,
  getFaqs,
  getProject,
  getProviderCatalog,
  ingestDocUrl,
  listDocs,
  reindexDocs,
  saveFaqs,
  updateProject,
  uploadDocsBatch,
} from "../api/studioClient";
import LivePreviewWidget from "../components/LivePreviewWidget";
import EmbedCodeModal from "../components/EmbedCodeModal";
import ChannelsTab from "../components/ChannelsTab";
import AnalyticsTab from "../components/AnalyticsTab";
import { DEFAULT_MESSAGE_FORMATTING } from "../utils/messageFormatting";

const TABS = [
  { id: "ui", label: "UI, Branding & Size", icon: Palette },
  { id: "identity", label: "Identity & Roles", icon: UserCheck },
  { id: "kb", label: "Knowledge Base & FAQs", icon: Database },
  { id: "tools", label: "Contact & Tools", icon: Wrench },
  { id: "advanced", label: "LLM Providers & Routing", icon: Key },
  { id: "channels", label: "Channels", icon: Plug },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
];

const SIZE_PRESETS = [
  { id: "compact", label: "Compact", width: 340, height: 480, radius: 14 },
  { id: "standard", label: "Standard", width: 380, height: 580, radius: 16 },
  { id: "large", label: "Large", width: 440, height: 680, radius: 18 },
  { id: "custom", label: "Custom", width: null, height: null, radius: null },
];

const FALLBACK_CATALOG = {
  gemini: { label: "Google Gemini", base_url: "https://generativelanguage.googleapis.com/v1beta/openai/", requires_api_key: true, placeholder: "AIzaSy..." },
  openai: { label: "OpenAI", base_url: "https://api.openai.com/v1", requires_api_key: true, placeholder: "sk-proj-..." },
  anthropic: { label: "Anthropic Claude", base_url: "https://api.anthropic.com/v1", requires_api_key: true, placeholder: "sk-ant-..." },
  groq: { label: "Groq Cloud", base_url: "https://api.groq.com/openai/v1", requires_api_key: true, placeholder: "gsk_..." },
  openrouter: { label: "OpenRouter", base_url: "https://openrouter.ai/api/v1", requires_api_key: true, placeholder: "sk-or-v1-..." },
  local: { label: "Local Ollama", base_url: "http://localhost:11434/v1", requires_api_key: false, placeholder: "Optional (default: sk-local)" },
  custom: { label: "Custom OpenAI-Compatible", base_url: "", requires_api_key: true, placeholder: "sk-..." },
};

const DEFAULT_PROVIDER_MODELS = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  groq: "llama-3.1-8b-instant",
  openrouter: "openai/gpt-4o-mini",
  local: "qwen2.5:7b",
  custom: "",
};

const DEFAULT_LLM_ROUTING = {
  primary: {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    base_url: "https://generativelanguage.googleapis.com/v1beta/openai/",
  },
  enable_fallback: false,
  fallback_chain: [],
  temperature: 0.25,
  timeout_seconds: 15.0,
};

export default function BuilderStudioPage({ projectId, onBack, theme = "light", onToggleTheme }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [projectName, setProjectName] = useState("");
  const [config, setConfig] = useState(null);
  const [configuredSecretKeys, setConfiguredSecretKeys] = useState([]);
  const [dirty, setDirty] = useState(false);

  const [activeTab, setActiveTab] = useState("ui");
  const [canvasMode, setCanvasMode] = useState("dark");
  const [previewResetKey, setPreviewResetKey] = useState(0);
  const [previewCommand, setPreviewCommand] = useState(null);

  // KB state
  const [docs, setDocs] = useState([]);
  const [uploadRole, setUploadRole] = useState("general");
  const [uploading, setUploading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [scrapeUrl, setScrapeUrl] = useState("");
  const [scrapeRole, setScrapeRole] = useState("general");
  const [scraping, setScraping] = useState(false);
  const [kbBanner, setKbBanner] = useState(null);

  // FAQ state
  const [faqs, setFaqs] = useState([]);
  const [savingFaqs, setSavingFaqs] = useState(false);

  // Provider Catalog, Slot Secrets & Model Lists
  const [providerCatalog, setProviderCatalog] = useState(FALLBACK_CATALOG);
  const [secretsInput, setSecretsInput] = useState({
    PRIMARY_API_KEY: "",
    FALLBACK_1_API_KEY: "",
    FALLBACK_2_API_KEY: "",
  });
  const [slotModels, setSlotModels] = useState({});
  const [slotStatus, setSlotStatus] = useState({});
  const [customModelMode, setCustomModelMode] = useState({});
  const [showAdvancedTuning, setShowAdvancedTuning] = useState(false);
  const [blockedTopicsText, setBlockedTopicsText] = useState("");
  const [excludeKeywordsText, setExcludeKeywordsText] = useState("");
  const toastTimerRef = useRef(null);

  // Hosted Publish & Embed Modal state
  const [publicBotKey, setPublicBotKey] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const [allowedOrigins, setAllowedOrigins] = useState([]);
  const [showEmbedModal, setShowEmbedModal] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const triggerPreview = (type, text = "") => {
    setPreviewCommand({ id: Date.now(), type, text });
  };

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [proj, docsList, faqData, catData] = await Promise.all([
          getProject(projectId),
          listDocs(projectId),
          getFaqs(projectId),
          getProviderCatalog().catch(() => null),
        ]);
        if (cancelled) return;
        setProjectName(proj.name);
        setConfig(proj.config_json);
        setBlockedTopicsText(((proj.config_json?.guardrails?.blocked_topics) || []).join(", "));
        setExcludeKeywordsText(((proj.config_json?.tools?.contact_support?.exclude_keywords) || []).join(", "));
        setConfiguredSecretKeys(proj.configured_secret_keys || []);
        setPublicBotKey(proj.public_bot_key || "");
        setIsPublished(proj.is_published !== false);
        setAllowedOrigins(Array.isArray(proj.allowed_origins) ? proj.allowed_origins : []);
        setDocs(Array.isArray(docsList) ? docsList : []);
        setFaqs(Array.isArray(faqData?.faqs) ? faqData.faqs : []);
        if (catData?.providers) {
          setProviderCatalog(catData.providers);
        }
        setDirty(false);
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load project");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const updateConfigSection = (section, patch) => {
    setConfig((prev) => ({
      ...prev,
      [section]: { ...(prev?.[section] || {}), ...patch },
    }));
    setDirty(true);
  };

  const handleSaveProject = async () => {
    setSaving(true);
    setError("");
    try {
      const parsedExcluded = excludeKeywordsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedBlocked = blockedTopicsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const nextConfig = {
        ...config,
        tools: {
          ...(config?.tools || {}),
          contact_support: {
            ...(config?.tools?.contact_support || {}),
            exclude_keywords: parsedExcluded,
          },
        },
        guardrails: {
          ...(config?.guardrails || {}),
          blocked_topics: parsedBlocked,
        },
      };
      const payload = {
        name: projectName.trim() || "Chatbot",
        config_json: nextConfig,
      };
      const secretUpdates = {};
      for (const [k, v] of Object.entries(secretsInput)) {
        if (v.trim()) secretUpdates[k] = v.trim();
      }
      if (Object.keys(secretUpdates).length > 0) {
        payload.llm_secrets = secretUpdates;
      }

      const updated = await updateProject(projectId, payload);
      setConfig(updated.config_json);
      setConfiguredSecretKeys(updated.configured_secret_keys || []);
      setSecretsInput({ PRIMARY_API_KEY: "", FALLBACK_1_API_KEY: "", FALLBACK_2_API_KEY: "" });
      setDirty(false);
      showToast("Saved & applied changes");
    } catch (err) {
      setError(err.message || "Failed to save project");
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("Logo must be under 2 MB.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (dataUrl.length > 3000000) {
        setError("Encoded logo exceeds 3,000,000 characters. Please use a smaller image.");
        e.target.value = "";
        return;
      }
      updateConfigSection("ui", { logo_data_url: dataUrl });
      e.target.value = "";
    };
    reader.onerror = () => {
      setError("Failed to read logo file.");
      e.target.value = "";
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = async (e) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    if (selected.length > 4) {
      setKbBanner({ type: "error", text: "You can upload up to 4 files at once." });
      e.target.value = "";
      return;
    }
    setUploading(true);
    setKbBanner(null);
    try {
      const validRoleIds = new Set(["general", ...(config?.roles || []).map((r) => r.id)]);
      const safeUploadRole = validRoleIds.has(uploadRole) ? uploadRole : "general";
      const effectiveRole = config?.ui?.enable_roles ? safeUploadRole : "general";
      const uploaded = await uploadDocsBatch(projectId, selected, effectiveRole);
      const updatedDocs = await listDocs(projectId);
      setDocs(updatedDocs);
      const count = Array.isArray(uploaded) ? uploaded.length : selected.length;
      setKbBanner({ type: "success", text: `Uploaded & indexed ${count} document(s).` });
    } catch (err) {
      setKbBanner({ type: "error", text: err.message || "Upload failed" });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleScrapeUrl = async (e) => {
    e.preventDefault();
    if (!scrapeUrl.trim()) return;
    setScraping(true);
    setKbBanner(null);
    try {
      const validRoleIds = new Set(["general", ...(config?.roles || []).map((r) => r.id)]);
      const safeScrapeRole = validRoleIds.has(scrapeRole) ? scrapeRole : "general";
      const effectiveRole = config?.ui?.enable_roles ? safeScrapeRole : "general";
      const res = await ingestDocUrl(projectId, scrapeUrl.trim(), effectiveRole);
      const updatedDocs = await listDocs(projectId);
      setDocs(updatedDocs);
      setScrapeUrl("");
      setKbBanner({
        type: "success",
        text: `Scraped & indexed ${res.pages_scraped} page(s) (${res.total_chunks} chunks).`,
      });
    } catch (err) {
      setKbBanner({ type: "error", text: err.message || "URL scrape failed" });
    } finally {
      setScraping(false);
    }
  };

  const handleDeleteDoc = async (docId) => {
    setKbBanner(null);
    try {
      await deleteDoc(projectId, docId);
      setDocs((prev) => prev.filter((d) => d.id !== docId));
      setKbBanner({ type: "success", text: "Document removed & index updated." });
    } catch (err) {
      setKbBanner({ type: "error", text: err.message || "Delete failed" });
    }
  };

  const handleReindexAll = async () => {
    setReindexing(true);
    setKbBanner(null);
    try {
      const res = await reindexDocs(projectId);
      const updatedDocs = await listDocs(projectId);
      setDocs(updatedDocs);
      setKbBanner({ type: "success", text: `Reindexed ${res.total_chunks} chunks.` });
    } catch (err) {
      setKbBanner({ type: "error", text: err.message || "Reindex failed" });
    } finally {
      setReindexing(false);
    }
  };

  const handleSaveFaqs = async () => {
    setSavingFaqs(true);
    setKbBanner(null);
    try {
      const res = await saveFaqs(projectId, faqs);
      setFaqs(res.faqs || []);
      setKbBanner({ type: "success", text: "FAQs saved." });
    } catch (err) {
      setKbBanner({ type: "error", text: err.message || "Failed to save FAQs" });
    } finally {
      setSavingFaqs(false);
    }
  };

  const handleVerifyAndLoadModels = async (slotKey, targetObj, onSelectModel) => {
    setSlotStatus((prev) => ({ ...prev, [slotKey]: { loading: true } }));
    try {
      const res = await fetchProviderModels(projectId, {
        provider: targetObj.provider,
        api_key: secretsInput[slotKey]?.trim() || undefined,
        secret_slot: slotKey,
        base_url: targetObj.base_url || undefined,
      });
      setSlotStatus((prev) => ({ ...prev, [slotKey]: { loading: false, result: res } }));
      if (res.ok && Array.isArray(res.models)) {
        setSlotModels((prev) => ({ ...prev, [slotKey]: res.models }));
        if (res.models.length > 0 && !res.models.includes(targetObj.model)) {
          onSelectModel(res.models[0]);
        }
      }
    } catch (err) {
      setSlotStatus((prev) => ({
        ...prev,
        [slotKey]: { loading: false, result: { ok: false, error: err.message || "Failed to load models" } },
      }));
    }
  };

  const renderProviderSlotCard = (slotKey, title, targetObj, onChangeTarget, onRemove = null) => {
    const provKey = targetObj.provider || "gemini";
    const meta = providerCatalog[provKey] || FALLBACK_CATALOG[provKey] || FALLBACK_CATALOG.custom;
    const isSaved = configuredSecretKeys.includes(slotKey);
    const status = slotStatus[slotKey];
    const models = slotModels[slotKey] || [];
    const isCustomModel = Boolean(customModelMode[slotKey]) || models.length === 0;

    return (
      <div key={slotKey} className="section-card">
        <div className="section-row-head">
          <h3>{title}</h3>
          <div className="btn-row">
            <span className={`badge ${isSaved ? "badge-ready" : "badge-draft"}`}>
              {isSaved ? "Saved in vault" : "Not saved"}
            </span>
              {onRemove && (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={onRemove}
                  aria-label={`Remove ${title}`}
                >
                  <Trash2 size={13} aria-hidden="true" /> Remove
                </button>
              )}
          </div>
        </div>

        <div className="provider-grid">
          {Object.entries(providerCatalog).map(([key, pInfo]) => (
            <button
              key={key}
              type="button"
              className={`provider-card-btn ${provKey === key ? "selected" : ""}`}
              onClick={() => {
                setSlotModels((prev) => {
                  const next = { ...prev };
                  delete next[slotKey];
                  return next;
                });
                setSlotStatus((prev) => {
                  const next = { ...prev };
                  delete next[slotKey];
                  return next;
                });
                onChangeTarget({
                  ...targetObj,
                  provider: key,
                  model: DEFAULT_PROVIDER_MODELS[key] ?? "",
                  base_url: pInfo.base_url || "",
                });
              }}
            >
              <strong>{pInfo.label}</strong>
            </button>
          ))}
        </div>

        {(provKey === "local" || provKey === "custom") && (
          <label className="field-group">
            <span>Base URL</span>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={targetObj.base_url || ""}
              placeholder={meta.base_url || "https://your-endpoint.com/v1"}
              onChange={(e) => onChangeTarget({ ...targetObj, base_url: e.target.value })}
            />
          </label>
        )}

        <div className="secret-block">
          <div className="secret-label-row">
            <span className="secret-title">API Key ({slotKey})</span>
            {status?.result && (
              <span className={`badge ${status.result.ok ? "badge-ready" : "badge-failed"}`}>
                {status.result.ok ? `✓ ${status.result.message}` : `✕ ${status.result.error}`}
              </span>
            )}
          </div>
          <div className="secret-input-row">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={`API key for ${slotKey}`}
              value={secretsInput[slotKey] || ""}
              placeholder={isSaved ? "•••••••• (stored in vault)" : meta.placeholder}
              onChange={(e) => {
                setSecretsInput((prev) => ({ ...prev, [slotKey]: e.target.value }));
                setDirty(true);
              }}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={status?.loading}
              onClick={() =>
                handleVerifyAndLoadModels(slotKey, targetObj, (m) =>
                  onChangeTarget({ ...targetObj, model: m })
                )
              }
            >
              {status?.loading ? "Verifying…" : "Verify & Load Models"}
            </button>
          </div>
        </div>

        <div className="field-group" style={{ marginTop: 10 }}>
          <div className="secret-label-row">
            <span>Model</span>
            {models.length > 0 && (
              <button
                type="button"
                className="btn-link-sm"
                onClick={() =>
                  setCustomModelMode((prev) => ({ ...prev, [slotKey]: !prev[slotKey] }))
                }
              >
                {isCustomModel ? "Use fetched dropdown" : "Enter custom model ID"}
              </button>
            )}
          </div>
          {!isCustomModel ? (
            <select
              value={targetObj.model || ""}
              onChange={(e) => onChangeTarget({ ...targetObj, model: e.target.value })}
            >
              {!models.includes(targetObj.model) && targetObj.model && (
                <option value={targetObj.model}>{targetObj.model}</option>
              )}
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              aria-label={`Custom model ID for ${slotKey}`}
              value={targetObj.model || ""}
              placeholder="e.g., gemini-3.5-flash-lite"
              onChange={(e) => onChangeTarget({ ...targetObj, model: e.target.value })}
            />
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="page-shell">
        <div className="empty-state">Loading Studio workspace…</div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="page-shell">
        <div className="empty-state">
          <p>{error || "Failed to load Studio workspace."}</p>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            Back to Projects
          </button>
        </div>
      </div>
    );
  }

  const ui = config.ui || {};
  const identity = config.identity || {};
  const roles = config.roles || [];
  const enableRoles = Boolean(ui.enable_roles);
  const suggestedQuestions = Array.isArray(identity.suggested_questions)
    ? identity.suggested_questions
    : [];
  const tools = config.tools || {};
  const contact = tools.contact_support || {};
  const social = tools.social_media || {};
  const appLinks = tools.app_links || {};
  const guardrails = config.guardrails || {};
  const rag = config.rag || {};
  const llmRouting = { ...DEFAULT_LLM_ROUTING, ...(config.llm_routing || {}) };
  const primaryTarget = { ...DEFAULT_LLM_ROUTING.primary, ...(llmRouting.primary || {}) };
  const fallbackChain = Array.isArray(llmRouting.fallback_chain) ? llmRouting.fallback_chain : [];

  return (
    <div className="studio-shell">
      <header className="studio-topbar">
        <div className="studio-topbar-left">
          <button type="button" className="btn btn-chrome-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Projects</span>
          </button>
          <input
            type="text"
            className="studio-name-input"
            value={projectName}
            onChange={(e) => {
              setProjectName(e.target.value);
              setDirty(true);
            }}
            aria-label="Project Name"
          />
          <span className="topbar-bot-pill">
            {isPublished && <span className="live-dot" aria-hidden="true" />}
            Bot: {identity.bot_name || "Assistant"}
          </span>
          <span className={`badge ${dirty ? "badge-unsaved" : "badge-saved"}`}>
            {dirty ? "Unsaved Changes" : "All Changes Saved"}
          </span>
          {toast && (
            <span className="badge badge-saved" role="status" aria-live="polite">
              <Check size={12} aria-hidden="true" /> {toast}
            </span>
          )}
        </div>

        <div className="studio-topbar-right">
          {onToggleTheme && (
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={onToggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to Hybrid Obsidian Light" : "Switch to Deep Carbon Dark"}
            >
              {theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            className="btn btn-chrome-ghost btn-sm"
            onClick={() => setPreviewResetKey((k) => k + 1)}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Reset Preview Chat</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSaveProject}
            disabled={saving}
          >
            <Save size={14} aria-hidden="true" />
            <span>{saving ? "Saving…" : "Save & Apply"}</span>
          </button>
          <button
            type="button"
            className="btn btn-chrome-embed btn-sm"
            onClick={() => setShowEmbedModal(true)}
          >
            <Code2 size={14} aria-hidden="true" />
            <span>Get Embed Code</span>
          </button>
        </div>
      </header>

      {error && <div className="alert-error studio-alert">{error}</div>}

      <div className="studio-split">
        {/* LEFT PANE: 55% */}
        <section className="studio-editor-pane">
          <aside className="studio-sidebar">
            <div className="sidebar-section-label">WORKSPACE STUDIO</div>
            <nav className="studio-tabs">
              {TABS.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`studio-tab ${activeTab === t.id ? "active" : ""}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    <Icon size={15} />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="sidebar-index-card">
              <div className="sidebar-index-top">
                <span>Vector Index</span>
                <span className={`badge ${docs.length > 0 ? "badge-ready" : "badge-draft"}`}>
                  {docs.length > 0 ? "HEALTHY" : "EMPTY"}
                </span>
              </div>
              <div className="sidebar-index-meta">
                {docs.length} {docs.length === 1 ? "source" : "sources"} ·{" "}
                {docs.reduce((sum, d) => sum + (d.chunk_count || 0), 0)} chunks
              </div>
            </div>
          </aside>

          <div className="studio-tab-body">
            {/* TAB 1: UI & BRANDING */}
            {activeTab === "ui" && (
              <div className="editor-stack">
                <div className="section-card">
                  <h3>Theme Colors</h3>
                  <p className="field-help">Customize widget colors to match your brand palette.</p>
                  <div className="color-grid">
                    {[
                      ["primary_color", "Primary"],
                      ["accent_color", "Accent"],
                      ["bg_color", "Background"],
                      ["surface_color", "Surface"],
                      ["text_color", "Text"],
                    ].map(([key, label]) => (
                      <label key={key} className="color-field">
                        <span>{label}</span>
                        <div className="color-input-row">
                          <input
                            type="color"
                            aria-label={`${label} color picker`}
                            value={ui[key] || "#1D4ED8"}
                            onChange={(e) => updateConfigSection("ui", { [key]: e.target.value })}
                          />
                          <input
                            type="text"
                            aria-label={`${label} hex value`}
                            autoComplete="off"
                            spellCheck={false}
                            value={ui[key] || ""}
                            onChange={(e) => updateConfigSection("ui", { [key]: e.target.value })}
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="section-card">
                  <h3>Launcher & Layout</h3>
                  <div className="form-grid-2">
                    <label className="field-group">
                      <span>Launcher Text</span>
                      <input
                        type="text"
                        value={ui.launcher_text || ""}
                        onChange={(e) => updateConfigSection("ui", { launcher_text: e.target.value })}
                      />
                      <small className="field-help">Text shown when launcher expands into a pill.</small>
                    </label>
                    <label className="field-group">
                      <span>Launcher Style</span>
                      <select
                        value={ui.launcher_style || "morphing_pill"}
                        onChange={(e) => updateConfigSection("ui", { launcher_style: e.target.value })}
                      >
                        <option value="morphing_pill">Morphing Pill</option>
                        <option value="circle_only">Circle Only</option>
                        <option value="pill_static">Static Pill</option>
                      </select>
                      <small className="field-help">Controls floating button appearance when closed.</small>
                    </label>
                    <label className="field-group">
                      <span>Widget Position</span>
                      <select
                        value={ui.position || "bottom-right"}
                        onChange={(e) => updateConfigSection("ui", { position: e.target.value })}
                      >
                        <option value="bottom-right">Bottom Right</option>
                        <option value="bottom-left">Bottom Left</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Launcher Shape</span>
                      <select
                        value={ui.launcher_shape || "circle"}
                        onChange={(e) => updateConfigSection("ui", { launcher_shape: e.target.value })}
                      >
                        <option value="circle">Circle</option>
                        <option value="pill">Pill (With Label)</option>
                        <option value="rounded_square">Rounded Square</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Launcher Icon</span>
                      <select
                        value={ui.launcher_icon || "chat"}
                        onChange={(e) => updateConfigSection("ui", { launcher_icon: e.target.value })}
                      >
                        <option value="chat">Chat Bubble</option>
                        <option value="sparkle">Sparkle</option>
                        <option value="bot">Bot</option>
                        <option value="headset">Support Headset</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Launcher Pill Label (Optional)</span>
                      <input
                        type="text"
                        autoComplete="off"
                        maxLength={40}
                        placeholder="Falls back to Launcher Text…"
                        value={ui.launcher_label || ""}
                        onChange={(e) => updateConfigSection("ui", { launcher_label: e.target.value })}
                      />
                    </label>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={Boolean(ui.launcher_pulse)}
                        onChange={(e) => updateConfigSection("ui", { launcher_pulse: e.target.checked })}
                      />
                      <span>Subtle Launcher Pulse</span>
                    </label>
                    {enableRoles && (
                      <label className="toggle-field">
                        <input
                          type="checkbox"
                          checked={Boolean(ui.show_role_selector)}
                          onChange={(e) =>
                            updateConfigSection("ui", { show_role_selector: e.target.checked })
                          }
                        />
                        <span>Show Role Selector</span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="section-card">
                  <h3>Chatbot Dimensions</h3>
                  <p className="field-help">Pick a preset or fine-tune width, height, and corner radius live.</p>
                  <div className="preset-row">
                    {SIZE_PRESETS.map((p) => {
                      const activePreset = ui.size_preset || "standard";
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`preset-btn ${activePreset === p.id ? "selected" : ""}`}
                          onClick={() => {
                            if (p.id === "custom") {
                              updateConfigSection("ui", { size_preset: "custom" });
                            } else {
                              updateConfigSection("ui", {
                                size_preset: p.id,
                                window_width_px: p.width,
                                window_height_px: p.height,
                                border_radius_px: p.radius,
                              });
                            }
                          }}
                        >
                          <strong>{p.label}</strong>
                          {p.width && <span>{p.width}×{p.height}</span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="slider-grid">
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Width</span>
                        <code>{ui.window_width_px || 380}px</code>
                      </div>
                      <input
                        type="range"
                        min={320}
                        max={560}
                        step={5}
                        value={ui.window_width_px || 380}
                        onChange={(e) =>
                          updateConfigSection("ui", {
                            size_preset: "custom",
                            window_width_px: Number(e.target.value),
                          })
                        }
                      />
                    </label>

                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Height</span>
                        <code>{ui.window_height_px || 580}px</code>
                      </div>
                      <input
                        type="range"
                        min={400}
                        max={780}
                        step={10}
                        value={ui.window_height_px || 580}
                        onChange={(e) =>
                          updateConfigSection("ui", {
                            size_preset: "custom",
                            window_height_px: Number(e.target.value),
                          })
                        }
                      />
                    </label>

                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Corner Radius</span>
                        <code>{ui.border_radius_px ?? 16}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={32}
                        step={1}
                        value={ui.border_radius_px ?? 16}
                        onChange={(e) =>
                          updateConfigSection("ui", {
                            size_preset: "custom",
                            border_radius_px: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                </div>

                <div className="section-card">
                  <h3>Brand Logo (&lt; 2 MB PNG/SVG/JPG/WebP)</h3>
                  <div className="logo-upload-row">
                    {ui.logo_data_url && (
                      <img src={ui.logo_data_url} alt="Logo" className="logo-preview-thumb" />
                    )}
                    <input
                      type="file"
                      aria-label="Upload brand logo"
                      accept=".png,.svg,.jpg,.jpeg,.webp,image/png,image/svg+xml,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                    />
                    {ui.logo_data_url && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => updateConfigSection("ui", { logo_data_url: "" })}
                      >
                        Clear Logo
                      </button>
                    )}
                  </div>
                  <div className="form-grid-2" style={{ marginTop: "12px" }}>
                    <label className="field-group">
                      <span>Logo Fit</span>
                      <select
                        value={ui.logo_fit || "cover"}
                        onChange={(e) => updateConfigSection("ui", { logo_fit: e.target.value })}
                      >
                        <option value="cover">Cover (Full-Bleed)</option>
                        <option value="contain">Contain (Fit Inside)</option>
                        <option value="fill">Stretch Fill</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Logo Position</span>
                      <select
                        value={ui.logo_position || "center"}
                        onChange={(e) => updateConfigSection("ui", { logo_position: e.target.value })}
                      >
                        <option value="center">Center</option>
                        <option value="top">Top</option>
                        <option value="bottom">Bottom</option>
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Logo Shape</span>
                      <select
                        value={ui.logo_shape || "circle"}
                        onChange={(e) => updateConfigSection("ui", { logo_shape: e.target.value })}
                      >
                        <option value="circle">Circle</option>
                        <option value="rounded_square">Rounded Square</option>
                        <option value="square">Square</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Logo Background</span>
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="transparent or #FFFFFF…"
                        value={ui.logo_bg ?? "transparent"}
                        onChange={(e) => updateConfigSection("ui", { logo_bg: e.target.value })}
                      />
                    </label>
                  </div>
                </div>

                <div className="section-card">
                  <h3>Chat Bubbles &amp; Avatars</h3>
                  <p className="field-help">
                    Customize bubble shape, style, and optional user/bot colors (leave blank to inherit your theme palette).
                  </p>
                  <div className="form-grid-2">
                    <label className="field-group">
                      <span>Bubble Style</span>
                      <select
                        value={ui.bubble_style || "filled"}
                        onChange={(e) => updateConfigSection("ui", { bubble_style: e.target.value })}
                      >
                        <option value="filled">Filled (Default)</option>
                        <option value="outlined">Outlined</option>
                        <option value="minimal">Minimal</option>
                      </select>
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Bubble Radius</span>
                        <code>{ui.bubble_radius ?? 14}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={1}
                        value={ui.bubble_radius ?? 14}
                        onChange={(e) =>
                          updateConfigSection("ui", { bubble_radius: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={ui.show_bot_avatar !== false}
                        onChange={(e) =>
                          updateConfigSection("ui", { show_bot_avatar: e.target.checked })
                        }
                      />
                      <span>Show Bot Avatar Beside Replies</span>
                    </label>
                  </div>

                  <div className="color-grid" style={{ marginTop: "12px" }}>
                    {[
                      ["user_bubble_bg", "User Bubble Bg", ui.primary_color || "#1D4ED8"],
                      ["user_bubble_text", "User Bubble Text", "#FFFFFF"],
                      ["bot_bubble_bg", "Bot Bubble Bg", ui.surface_color || "#F8FAFC"],
                      ["bot_bubble_text", "Bot Bubble Text", ui.text_color || "#0F172A"],
                    ].map(([fieldKey, label, fallbackHex]) => (
                      <label key={fieldKey} className="color-field">
                        <span>{label}</span>
                        <div className="color-input-row">
                          <input
                            type="color"
                            aria-label={`${label} color picker`}
                            value={ui[fieldKey] || fallbackHex}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          <input
                            type="text"
                            aria-label={`${label} hex value`}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Inherit…"
                            value={ui[fieldKey] || ""}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          {ui[fieldKey] && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => updateConfigSection("ui", { [fieldKey]: "" })}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="section-card">
                  <h3>Typography</h3>
                  <div className="form-grid-2">
                    <label className="field-group">
                      <span>Font Family</span>
                      <select
                        value={ui.font_family || "inter"}
                        onChange={(e) => updateConfigSection("ui", { font_family: e.target.value })}
                      >
                        <option value="inter">Inter (Default)</option>
                        <option value="system">System UI</option>
                        <option value="poppins">Poppins</option>
                        <option value="roboto">Roboto</option>
                        <option value="mono">Monospace</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Base Font Size</span>
                      <select
                        value={ui.font_size || "14"}
                        onChange={(e) => updateConfigSection("ui", { font_size: e.target.value })}
                      >
                        <option value="13">13px (Compact)</option>
                        <option value="14">14px (Standard)</option>
                        <option value="15">15px (Comfortable)</option>
                        <option value="16">16px (Large)</option>
                      </select>
                    </label>
                  </div>
                </div>

                <div className="section-card">
                  <h3>Cards &amp; Tool Cards</h3>
                  <p className="field-help">
                    Customize FAQ/Role cards and Official Support, Social, and App Download tool cards.
                  </p>
                  <div className="form-grid-2">
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Card Radius</span>
                        <code>{ui.card_radius ?? 12}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={1}
                        value={ui.card_radius ?? 12}
                        onChange={(e) => updateConfigSection("ui", { card_radius: Number(e.target.value) })}
                      />
                    </label>
                    <label className="field-group">
                      <span>Card Border Style</span>
                      <select
                        value={ui.card_border_style || "solid"}
                        onChange={(e) => updateConfigSection("ui", { card_border_style: e.target.value })}
                      >
                        <option value="solid">Solid</option>
                        <option value="dashed">Dashed</option>
                        <option value="none">None</option>
                      </select>
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Card Border Width</span>
                        <code>{ui.card_border_width ?? 1}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={1}
                        value={ui.card_border_width ?? 1}
                        onChange={(e) =>
                          updateConfigSection("ui", { card_border_width: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Tool Card Radius</span>
                        <code>{ui.tool_card_radius ?? 12}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={1}
                        value={ui.tool_card_radius ?? 12}
                        onChange={(e) =>
                          updateConfigSection("ui", { tool_card_radius: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Tool Card Border Width</span>
                        <code>{ui.tool_card_border_width ?? 1}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={1}
                        value={ui.tool_card_border_width ?? 1}
                        onChange={(e) =>
                          updateConfigSection("ui", { tool_card_border_width: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="field-group">
                      <span>Tool Card Shadow</span>
                      <select
                        value={ui.tool_card_shadow || "none"}
                        onChange={(e) => updateConfigSection("ui", { tool_card_shadow: e.target.value })}
                      >
                        <option value="none">None</option>
                        <option value="sm">Subtle (sm)</option>
                        <option value="md">Elevated (md)</option>
                      </select>
                    </label>
                  </div>

                  <div className="color-grid" style={{ marginTop: "12px" }}>
                    {[
                      ["card_border_color", "Card Border", "#E2E8F0"],
                      ["tool_card_bg", "Tool Card Bg", ui.surface_color || "#F8FAFC"],
                      ["tool_card_text", "Tool Card Text", ui.text_color || "#0F172A"],
                      ["tool_card_muted_text", "Tool Muted Text", "#64748B"],
                      ["tool_card_border_color", "Tool Card Border", "#CBD5E1"],
                      ["tool_card_accent", "Tool Card Accent", ui.primary_color || "#1D4ED8"],
                      ["tool_card_button_text", "Tool Button Text", "#FFFFFF"],
                    ].map(([fieldKey, label, fallbackHex]) => (
                      <label key={fieldKey} className="color-field">
                        <span>{label}</span>
                        <div className="color-input-row">
                          <input
                            type="color"
                            aria-label={`${label} color picker`}
                            value={ui[fieldKey] || fallbackHex}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          <input
                            type="text"
                            aria-label={`${label} hex value`}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Inherit…"
                            value={ui[fieldKey] || ""}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          {ui[fieldKey] && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => updateConfigSection("ui", { [fieldKey]: "" })}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="section-card">
                  <h3>Input Bar &amp; Send Button</h3>
                  <div className="form-grid-2">
                    <label className="field-group">
                      <span>Input Style</span>
                      <select
                        value={ui.input_style || "outlined"}
                        onChange={(e) => updateConfigSection("ui", { input_style: e.target.value })}
                      >
                        <option value="outlined">Outlined (Default)</option>
                        <option value="filled">Filled</option>
                        <option value="underlined">Underlined</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Send Button Shape</span>
                      <select
                        value={ui.send_button_shape || "rounded_square"}
                        onChange={(e) => updateConfigSection("ui", { send_button_shape: e.target.value })}
                      >
                        <option value="rounded_square">Rounded Square</option>
                        <option value="circle">Circle</option>
                        <option value="pill">Pill</option>
                      </select>
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Input Radius</span>
                        <code>{ui.input_radius ?? 14}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={1}
                        value={ui.input_radius ?? 14}
                        onChange={(e) => updateConfigSection("ui", { input_radius: Number(e.target.value) })}
                      />
                    </label>
                    <label className="slider-field">
                      <div className="slider-label-row">
                        <span>Input Border Width</span>
                        <code>{ui.input_border_width ?? 1}px</code>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={3}
                        step={1}
                        value={ui.input_border_width ?? 1}
                        onChange={(e) =>
                          updateConfigSection("ui", { input_border_width: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={ui.input_container_border_top !== false}
                        onChange={(e) =>
                          updateConfigSection("ui", { input_container_border_top: e.target.checked })
                        }
                      />
                      <span>Show Top Divider Above Input Bar</span>
                    </label>
                  </div>

                  <div className="color-grid" style={{ marginTop: "12px" }}>
                    {[
                      ["input_bg", "Input Bg", ui.bg_color || "#FFFFFF"],
                      ["input_text", "Input Text", ui.text_color || "#0F172A"],
                      ["input_placeholder_color", "Placeholder", "#94A3B8"],
                      ["input_border_color", "Input Border", "#CBD5E1"],
                      ["input_focus_color", "Focus Ring", ui.primary_color || "#1D4ED8"],
                      ["input_container_bg", "Footer Bg", ui.surface_color || "#F8FAFC"],
                      ["send_button_bg", "Send Button Bg", ui.primary_color || "#1D4ED8"],
                      ["send_button_icon_color", "Send Icon", "#FFFFFF"],
                    ].map(([fieldKey, label, fallbackHex]) => (
                      <label key={fieldKey} className="color-field">
                        <span>{label}</span>
                        <div className="color-input-row">
                          <input
                            type="color"
                            aria-label={`${label} color picker`}
                            value={ui[fieldKey] || fallbackHex}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          <input
                            type="text"
                            aria-label={`${label} hex value`}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="Inherit…"
                            value={ui[fieldKey] || ""}
                            onChange={(e) => updateConfigSection("ui", { [fieldKey]: e.target.value })}
                          />
                          {ui[fieldKey] && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => updateConfigSection("ui", { [fieldKey]: "" })}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {(() => {
                  const msgFmt = {
                    ...DEFAULT_MESSAGE_FORMATTING,
                    ...(ui.message_formatting || {}),
                  };
                  const updateMsgFmt = (patch) => {
                    setConfig((prev) => {
                      const prevUi = prev?.ui || {};
                      const prevFmt = {
                        ...DEFAULT_MESSAGE_FORMATTING,
                        ...(prevUi.message_formatting || {}),
                      };
                      return {
                        ...prev,
                        ui: {
                          ...prevUi,
                          message_formatting: {
                            ...prevFmt,
                            ...patch,
                          },
                        },
                      };
                    });
                    setDirty(true);
                  };
                  const applyPreset = (preset) => {
                    if (preset === "clean_minimal") {
                      updateMsgFmt({
                        preset: "clean_minimal",
                        strip_code_fences: true,
                        enable_section_headers: true,
                        enable_step_cards: false,
                        enable_bullet_cards: false,
                        dashed_section_dividers: false,
                        rich_links: true,
                      });
                    } else if (preset === "structured_cards") {
                      updateMsgFmt({
                        preset: "structured_cards",
                        strip_code_fences: true,
                        enable_section_headers: true,
                        enable_step_cards: true,
                        enable_bullet_cards: true,
                        dashed_section_dividers: true,
                        rich_links: true,
                      });
                    } else if (preset === "compact") {
                      updateMsgFmt({
                        preset: "compact",
                        strip_code_fences: true,
                        enable_section_headers: true,
                        enable_step_cards: true,
                        enable_bullet_cards: true,
                        dashed_section_dividers: false,
                        rich_links: true,
                      });
                    } else if (preset === "clean_editorial") {
                      updateMsgFmt({
                        preset: "clean_editorial",
                        strip_code_fences: true,
                        enable_section_headers: true,
                        enable_step_cards: false,
                        enable_bullet_cards: false,
                        dashed_section_dividers: false,
                        rich_links: true,
                      });
                    } else {
                      updateMsgFmt({
                        preset: "adaptive",
                        strip_code_fences: true,
                        enable_section_headers: true,
                        section_icon: "bar",
                        enable_step_cards: true,
                        enable_bullet_cards: true,
                        dashed_section_dividers: false,
                        rich_links: true,
                      });
                    }
                  };
                  return (
                    <div className="section-card">
                      <h3>Chat Message Formatting</h3>
                      <p className="field-help">
                        Control how AI responses are structured, styled, and revealed in both Studio Preview and the deployed widget.
                      </p>
                      <div className="form-grid-2">
                        <label className="field-group">
                          <span>Formatting Preset</span>
                          <select
                            value={msgFmt.preset || "adaptive"}
                            onChange={(e) => applyPreset(e.target.value)}
                          >
                            <option value="adaptive">Adaptive (Smart Hybrid)</option>
                            <option value="clean_editorial">Clean Editorial</option>
                            <option value="structured_cards">Structured Cards</option>
                            <option value="clean_minimal">Clean Minimal</option>
                            <option value="compact">Compact</option>
                          </select>
                        </label>
                        <label className="field-group">
                          <span>Section Header Icon</span>
                          <select
                            value={msgFmt.section_icon || "none"}
                            onChange={(e) => updateMsgFmt({ section_icon: e.target.value })}
                          >
                            <option value="none">None</option>
                            <option value="dot">Accent Dot</option>
                            <option value="sparkle">Sparkle</option>
                            <option value="chevron">Chevron</option>
                            <option value="bar">Accent Bar</option>
                          </select>
                        </label>
                        <label className="color-field">
                          <span>Accent Badge Color (Optional)</span>
                          <div className="color-input-row">
                            <input
                              type="color"
                              aria-label="Accent badge color picker"
                              value={msgFmt.accent_badge_color || ui.primary_color || "#1D4ED8"}
                              onChange={(e) => updateMsgFmt({ accent_badge_color: e.target.value })}
                            />
                            <input
                              type="text"
                              aria-label="Accent badge hex value"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder="Inherit primary color…"
                              value={msgFmt.accent_badge_color || ""}
                              onChange={(e) => updateMsgFmt({ accent_badge_color: e.target.value })}
                            />
                            {msgFmt.accent_badge_color && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => updateMsgFmt({ accent_badge_color: "" })}
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </label>
                      </div>

                      <div className="form-grid-2" style={{ marginTop: "14px" }}>
                        {[
                          ["strip_code_fences", "Strip outer markdown code fences"],
                          ["enable_section_headers", "Render bold section headers"],
                          ["dashed_section_dividers", "Dashed dividers between sections"],
                          ["enable_step_cards", "Render numbered steps as cards"],
                          ["enable_bullet_cards", "Render bullet lists as cards"],
                          ["rich_links", "Clickable styled HTTP/HTTPS links"],
                          ["defer_tool_cards", "Show tool cards after text finishes"],
                          ["smooth_reveal", "60fps word-boundary smooth reveal"],
                          ["soft_fade_animation", "Soft fade-in on new messages"],
                        ].map(([fieldKey, label]) => (
                          <label key={fieldKey} className="toggle-field">
                            <input
                              type="checkbox"
                              checked={Boolean(msgFmt[fieldKey])}
                              onChange={(e) => updateMsgFmt({ [fieldKey]: e.target.checked })}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="test-preview-bar">
                  <span>Verify theme colors, logo, and live dimensions</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => triggerPreview("close_to_launcher")}
                  >
                    <Play size={13} aria-hidden="true" />
                    <span>Test Theme &amp; Size in Preview →</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: IDENTITY & ROLES */}
            {activeTab === "identity" && (
              <div className="editor-stack">
                <div className="section-card">
                  <h3>Assistant Mode</h3>
                  <p className="field-help">Choose whether visitors chat directly or pick a persona first.</p>
                  <div className="mode-selector-grid">
                    <button
                      type="button"
                      className={`mode-card ${!enableRoles ? "selected" : ""}`}
                      onClick={() => updateConfigSection("ui", { enable_roles: false })}
                    >
                      <div className="mode-card-head">
                        <UserCheck size={16} />
                        <strong>Option A — Single Assistant</strong>
                        <span className="badge badge-ready">Recommended</span>
                      </div>
                      <p>One unified chatbot; visitors open straight into the conversation without picking a role.</p>
                    </button>

                    <button
                      type="button"
                      className={`mode-card ${enableRoles ? "selected" : ""}`}
                      onClick={() => updateConfigSection("ui", { enable_roles: true })}
                    >
                      <div className="mode-card-head">
                        <Users size={16} />
                        <strong>Option B — Multi-Persona Roles</strong>
                      </div>
                      <p>Visitors choose a persona (e.g., Customer, Partner, Staff) with separate prompts and role-filtered knowledge.</p>
                    </button>
                  </div>
                </div>

                <div className="section-card">
                  <h3>Bot Identity</h3>
                  <div className="form-grid-2">
                    {[
                      ["bot_name", "Bot Name", "Displayed in the chat header."],
                      ["company_name", "Company Name", "Used in prompts and support cards."],
                      ["tagline", "Tagline", "Short subtitle below the bot name."],
                      ["placeholder_text", "Input Placeholder", "Hint inside the message box."],
                    ].map(([key, label, help]) => (
                      <label key={key} className="field-group">
                        <span>{label}</span>
                        <input
                          type="text"
                          value={identity[key] || ""}
                          onChange={(e) => updateConfigSection("identity", { [key]: e.target.value })}
                        />
                        <small className="field-help">{help}</small>
                      </label>
                    ))}
                  </div>

                  {[
                    ["welcome_message", "Welcome Message", 2, "First bubble shown when opening the chat."],
                    ["greeting_response", "Greeting Response", 2, "Instant reply when a user says Hi/Hello."],
                    [
                      "system_prompt",
                      enableRoles ? "Base System Prompt" : "Assistant Behavior & System Prompt",
                      4,
                      "Core instructions guiding tone, accuracy, and scope.",
                    ],
                    ["out_of_domain_message", "Out-of-Domain Message", 2, "Reply when asked off-topic questions."],
                    ["fallback_error_message", "Fallback Error Message", 2, "Shown if all LLM providers are unavailable."],
                  ].map(([key, label, rows, help]) => (
                    <label key={key} className="field-group">
                      <span>{label}</span>
                      <textarea
                        rows={rows}
                        value={identity[key] || ""}
                        onChange={(e) => updateConfigSection("identity", { [key]: e.target.value })}
                      />
                      <small className="field-help">{help}</small>
                    </label>
                  ))}
                </div>

                {!enableRoles ? (
                  <div className="section-card">
                    <div className="section-row-head">
                      <div>
                        <h3>Suggested Starter Questions</h3>
                        <p className="field-help">Up to 4 clickable quick-reply chips shown above the input when chat is empty.</p>
                      </div>
                      {suggestedQuestions.length < 4 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            updateConfigSection("identity", {
                              suggested_questions: [...suggestedQuestions, ""],
                            })
                          }
                        >
                          <Plus size={14} /> Add Question
                        </button>
                      )}
                    </div>
                    {suggestedQuestions.length === 0 ? (
                      <p className="field-help">No starter questions configured yet.</p>
                    ) : (
                      suggestedQuestions.map((q, idx) => (
                        <div key={idx} className="chip-editor-row">
                          <input
                            type="text"
                            value={q}
                            placeholder="e.g., What services do you offer?"
                            onChange={(e) => {
                              const next = [...suggestedQuestions];
                              next[idx] = e.target.value;
                              updateConfigSection("identity", { suggested_questions: next });
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-sm"
                            aria-label={`Remove starter question ${idx + 1}`}
                            onClick={() => {
                              const next = suggestedQuestions.filter((_, i) => i !== idx);
                              updateConfigSection("identity", { suggested_questions: next });
                            }}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="section-card">
                    <div className="section-row-head">
                      <h3>Multi-Persona Roles Manager</h3>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          const existingIds = new Set(roles.map((r) => r.id));
                          let nextIdx = 1;
                          while (existingIds.has(`role_${nextIdx}`)) nextIdx += 1;
                          const nextRoles = [
                            ...roles,
                            {
                              id: `role_${nextIdx}`,
                              label: `Role ${nextIdx}`,
                              subtitle: "",
                              system_instruction: "",
                              is_default: roles.length === 0,
                            },
                          ];
                          setConfig((prev) => ({ ...prev, roles: nextRoles }));
                          setDirty(true);
                        }}
                      >
                        <Plus size={14} /> Add Role
                      </button>
                    </div>
                    <p className="field-help" style={{ marginBottom: 10 }}>
                      Roles tailor tone and knowledge per persona, but visitors can switch roles freely—do not upload confidential or access-restricted documents.
                    </p>

                    {roles.map((r, idx) => (
                      <div key={idx} className="subcard">
                        <div className="form-grid-2">
                          <label className="field-group">
                            <span>Role ID</span>
                            <input
                              type="text"
                              value={r.id}
                              onChange={(e) => {
                                const copy = [...roles];
                                copy[idx] = { ...copy[idx], id: e.target.value.toLowerCase() };
                                setConfig((prev) => ({ ...prev, roles: copy }));
                                setDirty(true);
                              }}
                            />
                          </label>
                          <label className="field-group">
                            <span>Label</span>
                            <input
                              type="text"
                              value={r.label}
                              onChange={(e) => {
                                const copy = [...roles];
                                copy[idx] = { ...copy[idx], label: e.target.value };
                                setConfig((prev) => ({ ...prev, roles: copy }));
                                setDirty(true);
                              }}
                            />
                          </label>
                        </div>
                        <label className="field-group">
                          <span>Subtitle</span>
                          <input
                            type="text"
                            value={r.subtitle || ""}
                            onChange={(e) => {
                              const copy = [...roles];
                              copy[idx] = { ...copy[idx], subtitle: e.target.value };
                              setConfig((prev) => ({ ...prev, roles: copy }));
                              setDirty(true);
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>System Instruction</span>
                          <textarea
                            rows={2}
                            value={r.system_instruction || ""}
                            onChange={(e) => {
                              const copy = [...roles];
                              copy[idx] = { ...copy[idx], system_instruction: e.target.value };
                              setConfig((prev) => ({ ...prev, roles: copy }));
                              setDirty(true);
                            }}
                          />
                        </label>
                        <div className="subcard-footer">
                          <label className="toggle-field">
                            <input
                              type="radio"
                              name="default_role"
                              checked={Boolean(r.is_default)}
                              onChange={() => {
                                const copy = roles.map((item, i) => ({
                                  ...item,
                                  is_default: i === idx,
                                }));
                                setConfig((prev) => ({ ...prev, roles: copy }));
                                setDirty(true);
                              }}
                            />
                            <span>Default Role</span>
                          </label>
                          {roles.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-sm"
                              onClick={() => {
                                const copy = roles.filter((_, i) => i !== idx);
                                if (!copy.some((item) => item.is_default) && copy[0]) {
                                  copy[0] = { ...copy[0], is_default: true };
                                }
                                setConfig((prev) => ({ ...prev, roles: copy }));
                                setDirty(true);
                              }}
                            >
                              <Trash2 size={13} /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="test-preview-bar">
                  <span>Send a greeting to verify your persona and welcome behavior</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => triggerPreview("send", "Hi")}
                  >
                    <Play size={13} />
                    <span>Test Greeting & Persona →</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: KNOWLEDGE BASE & FAQS */}
            {activeTab === "kb" && (
              <div className="editor-stack">
                {kbBanner && (
                  <div className={kbBanner.type === "error" ? "alert-error" : "alert-success"}>
                    {kbBanner.text}
                  </div>
                )}

                {enableRoles && (
                  <div className="field-help" style={{ marginBottom: 10, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border-subtle)", background: "var(--bg-surface)" }}>
                    Roles tailor tone and knowledge per persona, but visitors can switch roles freely—do not upload confidential or access-restricted documents.
                  </div>
                )}

                <div className="kb-ingest-grid">
                  {/* Card A: Upload Documents */}
                  <div className="section-card">
                    <h3>Upload Documents (up to 4)</h3>
                    <p className="field-help">Upload up to 4 .pdf, .md, or .txt files at once to index into ChromaDB.</p>
                    {enableRoles && (
                      <label className="field-group">
                        <span>Target Role</span>
                        <select value={uploadRole} onChange={(e) => setUploadRole(e.target.value)}>
                          <option value="general">general</option>
                          {roles
                            .filter((r) => r.id !== "general")
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.id} ({r.label})
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    <label className="upload-dropzone">
                      <Upload size={18} aria-hidden="true" />
                      <span>{uploading ? "Uploading & indexing…" : "Choose up to 4 .pdf, .md, or .txt files"}</span>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.md,.txt"
                        hidden
                        disabled={uploading}
                        onChange={handleFileUpload}
                      />
                    </label>
                  </div>

                  {/* Card B: Import from Website URL */}
                  <div className="section-card">
                    <h3>Import from Website URL</h3>
                    <p className="field-help">Crawls the page & important sub-pages (up to 8 pages) into Markdown.</p>
                    <form onSubmit={handleScrapeUrl}>
                      <label className="field-group">
                        <span>Webpage URL</span>
                        <input
                          type="url"
                          required
                          value={scrapeUrl}
                          onChange={(e) => setScrapeUrl(e.target.value)}
                          placeholder="https://yourwebsite.com/about"
                        />
                      </label>
                      {enableRoles && (
                        <label className="field-group">
                          <span>Target Role</span>
                          <select value={scrapeRole} onChange={(e) => setScrapeRole(e.target.value)}>
                            <option value="general">general</option>
                            {roles
                              .filter((r) => r.id !== "general")
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.id} ({r.label})
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                      <button type="submit" className="btn btn-primary btn-sm btn-full" disabled={scraping}>
                        <Globe size={14} aria-hidden="true" />
                        <span>{scraping ? "Scraping & Indexing…" : "Scrape & Index URL"}</span>
                      </button>
                    </form>
                  </div>
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <h3>Indexed Knowledge Sources</h3>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleReindexAll}
                      disabled={reindexing}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>{reindexing ? "Reindexing…" : "Reindex All"}</span>
                    </button>
                  </div>

                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Role</th>
                        <th>Chunks</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {docs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="table-empty">
                            No documents or web pages indexed yet.
                          </td>
                        </tr>
                      ) : (
                        docs.map((d) => {
                          const isWeb = d.filename.startsWith("web_");
                          return (
                            <tr key={d.id}>
                              <td>
                                <span className="source-cell">
                                  {isWeb ? <Globe size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
                                  <span>{d.filename}</span>
                                </span>
                              </td>
                              <td>
                                <code translate="no">{d.role_tag}</code>
                              </td>
                              <td className="tabular-nums">{d.chunk_count}</td>
                              <td>
                                <span className={`badge badge-${d.status}`}>{d.status}</span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-danger-ghost btn-sm"
                                  onClick={() => handleDeleteDoc(d.id)}
                                  aria-label={`Delete ${d.filename}`}
                                >
                                  <Trash2 size={13} aria-hidden="true" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <div>
                      <h3>Tier-0 FAQs</h3>
                      <p className="field-help">Instant deterministic answers matched before calling an LLM.</p>
                    </div>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setFaqs((prev) => [...prev, { question: "", answer: "", role: "all" }])
                        }
                      >
                        <Plus size={13} /> Add FAQ
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleSaveFaqs}
                        disabled={savingFaqs}
                      >
                        <Save size={13} aria-hidden="true" />
                        <span>{savingFaqs ? "Saving…" : "Save FAQs"}</span>
                      </button>
                    </div>
                  </div>

                  {faqs.map((faq, idx) => (
                    <div key={idx} className="subcard">
                      <label className="field-group">
                        <span>Question</span>
                        <input
                          type="text"
                          value={faq.question}
                          onChange={(e) => {
                            const copy = [...faqs];
                            copy[idx] = { ...copy[idx], question: e.target.value };
                            setFaqs(copy);
                          }}
                        />
                      </label>
                      <label className="field-group">
                        <span>Answer</span>
                        <textarea
                          rows={2}
                          value={faq.answer}
                          onChange={(e) => {
                            const copy = [...faqs];
                            copy[idx] = { ...copy[idx], answer: e.target.value };
                            setFaqs(copy);
                          }}
                        />
                      </label>
                      <div className="subcard-footer">
                        {enableRoles ? (
                          <select
                            value={faq.role || "all"}
                            onChange={(e) => {
                              const copy = [...faqs];
                              copy[idx] = { ...copy[idx], role: e.target.value };
                              setFaqs(copy);
                            }}
                          >
                            <option value="all">all</option>
                            {roles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.id}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="field-help">Applies to all visitors</span>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => setFaqs((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="test-preview-bar">
                  <span>Query your indexed documents and Tier-0 FAQs live</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const sampleQ = faqs[0]?.question?.trim() || "What can you help me with?";
                      triggerPreview("send", sampleQ);
                    }}
                  >
                    <Play size={13} />
                    <span>Test Knowledge Base →</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 4: CONTACT & TOOLS */}
            {activeTab === "tools" && (
              <div className="editor-stack">
                <div className="section-card">
                  <div className="section-row-head">
                    <h3>Contact Support Tool</h3>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={Boolean(contact.enabled)}
                        onChange={(e) =>
                          updateConfigSection("tools", {
                            contact_support: { ...contact, enabled: e.target.checked },
                          })
                        }
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <div className="form-grid-2">
                    {[
                      ["phone", "Phone"],
                      ["email", "Email"],
                      ["hours", "Working Hours"],
                      ["address", "Address"],
                    ].map(([k, label]) => (
                      <label key={k} className="field-group">
                        <span>{label}</span>
                        <input
                          type="text"
                          value={contact[k] || ""}
                          onChange={(e) =>
                            updateConfigSection("tools", {
                              contact_support: { ...contact, [k]: e.target.value },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label className="field-group" style={{ marginTop: 12 }}>
                    <span>Skip helpline card if message mentions…</span>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="dsp, pilot, dealer, farmer…"
                      value={excludeKeywordsText}
                      onChange={(e) => {
                        setExcludeKeywordsText(e.target.value);
                        setDirty(true);
                      }}
                      onBlur={() => {
                        updateConfigSection("tools", {
                          contact_support: {
                            ...contact,
                            exclude_keywords: excludeKeywordsText
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        });
                      }}
                    />
                    <span className="field-help">
                      Comma-separated keywords. Operational queries mentioning these words skip the static helpline card and go to RAG/LLM.
                    </span>
                  </label>
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <h3>Social Media Links</h3>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={Boolean(social.enabled)}
                        onChange={(e) =>
                          updateConfigSection("tools", {
                            social_media: { ...social, enabled: e.target.checked },
                          })
                        }
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <div className="form-grid-2">
                    {["website", "linkedin", "instagram", "youtube", "x"].map((k) => (
                      <label key={k} className="field-group">
                        <span>{k.toUpperCase()}</span>
                        <input
                          type="url"
                          value={(social.links || {})[k] || ""}
                          onChange={(e) =>
                            updateConfigSection("tools", {
                              social_media: {
                                ...social,
                                links: { ...(social.links || {}), [k]: e.target.value },
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <h3>App & Portal Links</h3>
                    <div className="btn-row">
                      <label className="toggle-field">
                        <input
                          type="checkbox"
                          checked={Boolean(appLinks.enabled)}
                          onChange={(e) =>
                            updateConfigSection("tools", {
                              app_links: { ...appLinks, enabled: e.target.checked },
                            })
                          }
                        />
                        <span>Enabled</span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          updateConfigSection("tools", {
                            app_links: {
                              ...appLinks,
                              items: [
                                ...(appLinks.items || []),
                                { label: "Web Portal", url: "https://", platform: "web" },
                              ],
                            },
                          })
                        }
                      >
                        <Plus size={13} /> Add Link
                      </button>
                    </div>
                  </div>

                  {(appLinks.items || []).map((item, idx) => (
                    <div key={idx} className="app-link-row">
                      <input
                        type="text"
                        placeholder="Label"
                        value={item.label}
                        onChange={(e) => {
                          const items = [...(appLinks.items || [])];
                          items[idx] = { ...items[idx], label: e.target.value };
                          updateConfigSection("tools", { app_links: { ...appLinks, items } });
                        }}
                      />
                      <input
                        type="url"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={`App link ${idx + 1} URL`}
                        placeholder="https://…"
                        value={item.url}
                        onChange={(e) => {
                          const items = [...(appLinks.items || [])];
                          items[idx] = { ...items[idx], url: e.target.value };
                          updateConfigSection("tools", { app_links: { ...appLinks, items } });
                        }}
                      />
                      <select
                        aria-label={`App link ${idx + 1} platform`}
                        value={item.platform || "web"}
                        onChange={(e) => {
                          const items = [...(appLinks.items || [])];
                          items[idx] = { ...items[idx], platform: e.target.value };
                          updateConfigSection("tools", { app_links: { ...appLinks, items } });
                        }}
                      >
                        <option value="web">web</option>
                        <option value="android">android</option>
                        <option value="ios">ios</option>
                        <option value="other">other</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        aria-label={`Remove app link ${item.label || idx + 1}`}
                        onClick={() => {
                          const items = (appLinks.items || []).filter((_, i) => i !== idx);
                          updateConfigSection("tools", { app_links: { ...appLinks, items } });
                        }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <h3>Dynamic LLM Tool Calling</h3>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={tools.enable_llm_tool_calling !== false}
                        onChange={(e) =>
                          updateConfigSection("tools", { enable_llm_tool_calling: e.target.checked })
                        }
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <p className="field-help">
                    Passes enabled tool schemas (contact, social, app links, safe AST calculator) to the LLM mid-stream, with automatic fallback if the selected model does not support tool calling.
                  </p>
                </div>

                <div className="section-card">
                  <div className="section-row-head">
                    <h3>Smart Calculator Tool (Zero-Setup)</h3>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={config?.calculator_tool?.enabled !== false}
                        onChange={(e) =>
                          updateConfigSection("calculator_tool", { enabled: e.target.checked })
                        }
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <p className="field-help" style={{ marginBottom: 10 }}>
                    Evaluates arithmetic expressions safely via Python AST using numbers from your uploaded Knowledge Base docs—no manual pricing tables required.
                  </p>
                  <div className="form-grid-2">
                    <label className="field-group">
                      <span>Default Currency</span>
                      <select
                        value={config?.calculator_tool?.default_currency ?? "auto"}
                        onChange={(e) =>
                          updateConfigSection("calculator_tool", { default_currency: e.target.value })
                        }
                      >
                        <option value="auto">auto</option>
                        <option value="USD">USD</option>
                        <option value="INR">INR</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span>Rounding Decimals</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={config?.calculator_tool?.rounding_decimals ?? 2}
                        onChange={(e) =>
                          updateConfigSection("calculator_tool", {
                            rounding_decimals: Math.max(0, Math.min(6, Number(e.target.value) || 0)),
                          })
                        }
                      />
                    </label>
                  </div>
                </div>

                <div className="test-preview-bar">
                  <span>Verify rendered Contact, Social, and App Link cards</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => triggerPreview("send", "How can I contact support?")}
                  >
                    <Play size={13} />
                    <span>Test Contact & Links Card →</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 5: LLM PROVIDERS & ROUTING */}
            {activeTab === "advanced" && (
              <div className="editor-stack">
                {renderProviderSlotCard(
                  "PRIMARY_API_KEY",
                  "Primary LLM Model",
                  primaryTarget,
                  (nextPrimary) =>
                    updateConfigSection("llm_routing", {
                      ...llmRouting,
                      primary: nextPrimary,
                    })
                )}

                <div className="section-card">
                  <div className="section-row-head">
                    <div>
                      <h3>Backup / Fallback Routing</h3>
                      <p className="field-help">
                        OFF by default (single model only). Enable to automatically fail over if the primary model errors.
                      </p>
                    </div>
                    <label className="toggle-field">
                      <input
                        type="checkbox"
                        checked={Boolean(llmRouting.enable_fallback)}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          const nextChain =
                            enabled && fallbackChain.length === 0
                              ? [
                                  {
                                    provider: "groq",
                                    model: DEFAULT_PROVIDER_MODELS.groq,
                                    base_url:
                                      providerCatalog.groq?.base_url ||
                                      "https://api.groq.com/openai/v1",
                                  },
                                ]
                              : fallbackChain;
                          updateConfigSection("llm_routing", {
                            ...llmRouting,
                            enable_fallback: enabled,
                            fallback_chain: nextChain,
                          });
                        }}
                      />
                      <span>Enable Backup / Fallback Model</span>
                    </label>
                  </div>

                  {llmRouting.enable_fallback && (
                    <div style={{ marginTop: 12 }}>
                      {fallbackChain.map((fbTarget, idx) => {
                        const slotKey = `FALLBACK_${idx + 1}_API_KEY`;
                        return renderProviderSlotCard(
                          slotKey,
                          `Fallback Model #${idx + 1}`,
                          fbTarget,
                          (nextFb) => {
                            const nextChain = [...fallbackChain];
                            nextChain[idx] = nextFb;
                            updateConfigSection("llm_routing", {
                              ...llmRouting,
                              fallback_chain: nextChain,
                            });
                          },
                          () => {
                            const nextChain = fallbackChain.filter((_, i) => i !== idx);
                            if (idx === 0 && fallbackChain.length > 1) {
                              setSecretsInput((prev) => {
                                const next = { ...prev };
                                next.FALLBACK_1_API_KEY = prev.FALLBACK_2_API_KEY || "";
                                delete next.FALLBACK_2_API_KEY;
                                return next;
                              });
                              setSlotModels((prev) => {
                                const next = { ...prev };
                                next.FALLBACK_1_API_KEY = prev.FALLBACK_2_API_KEY || [];
                                delete next.FALLBACK_2_API_KEY;
                                return next;
                              });
                              setSlotStatus((prev) => {
                                const next = { ...prev };
                                next.FALLBACK_1_API_KEY = prev.FALLBACK_2_API_KEY || null;
                                delete next.FALLBACK_2_API_KEY;
                                return next;
                              });
                            } else {
                              setSecretsInput((prev) => {
                                const next = { ...prev };
                                delete next[slotKey];
                                return next;
                              });
                              setSlotModels((prev) => {
                                const next = { ...prev };
                                delete next[slotKey];
                                return next;
                              });
                              setSlotStatus((prev) => {
                                const next = { ...prev };
                                delete next[slotKey];
                                return next;
                              });
                            }
                            updateConfigSection("llm_routing", {
                              ...llmRouting,
                              fallback_chain: nextChain,
                            });
                          }
                        );
                      })}

                      {fallbackChain.length < 2 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            updateConfigSection("llm_routing", {
                              ...llmRouting,
                              fallback_chain: [
                                ...fallbackChain,
                                {
                                  provider: "groq",
                                  model: "llama-3.3-70b-versatile",
                                  base_url: "https://api.groq.com/openai/v1",
                                },
                              ],
                            })
                          }
                        >
                          <Plus size={14} /> Add Fallback Model
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="section-card">
                  <button
                    type="button"
                    className="accordion-toggle"
                    onClick={() => setShowAdvancedTuning((v) => !v)}
                  >
                    <span className="btn-row">
                      <Shield size={15} />
                      <strong>Developer Guardrails & RAG Tuning</strong>
                    </span>
                    {showAdvancedTuning ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>

                  {showAdvancedTuning && (
                    <div style={{ marginTop: 14 }}>
                      <div className="security-status-box">
                        <div className="security-status-label">Always-On Platform Security</div>
                        <div className="security-pill-bar">
                          {["XSS Sanitization", "Prompt Injection Shield", "System Secrecy Guard"].map((item) => (
                            <span key={item} className="security-pill">
                              <Lock size={11} aria-hidden="true" />
                              <span>{item}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="security-toggles-box">
                        <div className="security-status-label">Domain-Lock Guards</div>
                        <div className="security-toggle-list">
                          {[
                            ["block_coding_requests", "Block coding requests"],
                            ["block_entertainment", "Block jokes & entertainment"],
                            ["block_off_topic_trivia", "Block off-topic trivia"],
                          ].map(([key, label]) => (
                            <label key={key} className="toggle-field">
                              <input
                                type="checkbox"
                                checked={guardrails[key] !== false}
                                onChange={(e) =>
                                  updateConfigSection("guardrails", { [key]: e.target.checked })
                                }
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                        <label className="field-group" style={{ marginTop: 10 }}>
                          <span>Off-Topic Refusal Message</span>
                          <input
                            type="text"
                            autoComplete="off"
                            placeholder="I can only help with questions related to this platform and its services…"
                            value={guardrails.off_topic_refusal_message ?? "I can only help with questions related to this platform and its services."}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                off_topic_refusal_message: e.target.value,
                              })
                            }
                          />
                        </label>
                      </div>

                      <div className="form-grid-2">
                        <label className="field-group">
                          <span>Max Message Length</span>
                          <input
                            type="number"
                            min={50}
                            max={2000}
                            value={guardrails.max_message_length ?? 400}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                max_message_length: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(guardrails.max_message_length);
                              if (!n || n < 50) updateConfigSection("guardrails", { max_message_length: 400 });
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Max History Turns</span>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={guardrails.max_history_turns ?? 4}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                max_history_turns: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(guardrails.max_history_turns);
                              if (!n || n < 1) updateConfigSection("guardrails", { max_history_turns: 4 });
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Temperature (0.0–2.0)</span>
                          <input
                            type="number"
                            step="0.05"
                            min={0}
                            max={2}
                            value={llmRouting.temperature ?? 0.25}
                            onChange={(e) =>
                              updateConfigSection("llm_routing", {
                                ...llmRouting,
                                temperature: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              if (llmRouting.temperature === "" || Number.isNaN(Number(llmRouting.temperature))) {
                                updateConfigSection("llm_routing", { ...llmRouting, temperature: 0.25 });
                              }
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Timeout Seconds (3–60)</span>
                          <input
                            type="number"
                            step="0.5"
                            min={3}
                            max={60}
                            value={llmRouting.timeout_seconds ?? 15}
                            onChange={(e) =>
                              updateConfigSection("llm_routing", {
                                ...llmRouting,
                                timeout_seconds: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(llmRouting.timeout_seconds);
                              if (!n || n < 3) updateConfigSection("llm_routing", { ...llmRouting, timeout_seconds: 15 });
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Top-K Chunks</span>
                          <input
                            type="number"
                            min={1}
                            max={15}
                            value={rag.rag_top_k ?? 4}
                            onChange={(e) =>
                              updateConfigSection("rag", {
                                rag_top_k: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(rag.rag_top_k);
                              if (!n || n < 1) updateConfigSection("rag", { rag_top_k: 4 });
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>FAQ Cache Threshold (0.5–0.99)</span>
                          <input
                            type="number"
                            step="0.01"
                            min={0.5}
                            max={0.99}
                            value={rag.faq_cache_threshold ?? 0.85}
                            onChange={(e) =>
                              updateConfigSection("rag", {
                                faq_cache_threshold: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(rag.faq_cache_threshold);
                              if (!n || n < 0.5) updateConfigSection("rag", { faq_cache_threshold: 0.85 });
                            }}
                          />
                        </label>
                      </div>
                      <div className="form-grid-2" style={{ marginTop: 12 }}>
                        <label className="field-group">
                          <span>Daily Request Cap (0 = unlimited)</span>
                          <input
                            type="number"
                            min={0}
                            max={100000}
                            value={guardrails.max_daily_requests ?? 1000}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                max_daily_requests: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const raw = guardrails.max_daily_requests;
                              if (raw === "" || Number.isNaN(Number(raw))) {
                                updateConfigSection("guardrails", { max_daily_requests: 1000 });
                              }
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Daily Token Cap (0 = unlimited)</span>
                          <input
                            type="number"
                            min={0}
                            max={50000000}
                            step={1000}
                            value={guardrails.max_daily_tokens ?? 250000}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                max_daily_tokens: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const raw = guardrails.max_daily_tokens;
                              if (raw === "" || Number.isNaN(Number(raw))) {
                                updateConfigSection("guardrails", { max_daily_tokens: 250000 });
                              }
                            }}
                          />
                        </label>
                      </div>
                      <div className="form-grid-2" style={{ marginTop: 12 }}>
                        <label className="field-group">
                          <span>Per-IP Rate Limit (Requests / min)</span>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={guardrails.rate_limit_per_minute ?? 20}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                rate_limit_per_minute: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(guardrails.rate_limit_per_minute);
                              if (!n || n < 1) updateConfigSection("guardrails", { rate_limit_per_minute: 20 });
                            }}
                          />
                        </label>
                        <label className="field-group">
                          <span>Per-IP Rate Limit (Requests / day)</span>
                          <input
                            type="number"
                            min={1}
                            max={50000}
                            value={guardrails.rate_limit_per_day ?? 200}
                            onChange={(e) =>
                              updateConfigSection("guardrails", {
                                rate_limit_per_day: e.target.value === "" ? "" : Number(e.target.value),
                              })
                            }
                            onBlur={() => {
                              const n = Number(guardrails.rate_limit_per_day);
                              if (!n || n < 1) updateConfigSection("guardrails", { rate_limit_per_day: 200 });
                            }}
                          />
                        </label>
                      </div>
                      <label className="field-group">
                        <span>Blocked Topics (comma-separated)</span>
                        <input
                          type="text"
                          value={blockedTopicsText}
                          onChange={(e) => {
                            setBlockedTopicsText(e.target.value);
                            setDirty(true);
                          }}
                          onBlur={() => {
                            updateConfigSection("guardrails", {
                              blocked_topics: blockedTopicsText
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            });
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 6: ANALYTICS */}
            {activeTab === "channels" && <ChannelsTab key={projectId} projectId={projectId} />}
            {activeTab === "analytics" && <AnalyticsTab projectId={projectId} />}
          </div>
        </section>

        {/* RIGHT PANE: 45% LIVE PREVIEW */}
        <section className="studio-preview-pane">
          <div className="preview-toolbar">
            <div className="btn-row">
              <span>Live Preview</span>
              <span className="badge badge-draft" translate="no">
                <Cpu size={11} aria-hidden="true" /> {primaryTarget.provider}:{primaryTarget.model}
              </span>
              <span className="preview-dim-pill">
                {ui.window_width_px || 380} × {ui.window_height_px || 580}px
              </span>
              {llmRouting.enable_fallback && fallbackChain.length > 0 && (
                <span className="badge badge-ready">
                  +{fallbackChain.length} fallback
                </span>
              )}
            </div>
            <div className="btn-row">
              <div className="canvas-toggle">
                <button
                  type="button"
                  className="canvas-btn"
                  onClick={() => triggerPreview("close_to_launcher")}
                >
                  Launcher
                </button>
                <button
                  type="button"
                  className="canvas-btn"
                  onClick={() => triggerPreview("show_home")}
                >
                  Home View
                </button>
                <button
                  type="button"
                  className="canvas-btn"
                  onClick={() => triggerPreview("show_chat")}
                >
                  Chat Window
                </button>
              </div>
              <div className="canvas-toggle" role="group" aria-label="Preview stage backdrop">
                {[
                  { id: "dark", label: "Obsidian" },
                  { id: "light", label: "Light Site" },
                  { id: "grid", label: "Dot Grid" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`canvas-btn ${canvasMode === m.id ? "active" : ""}`}
                    onClick={() => setCanvasMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className={`preview-canvas preview-canvas-${canvasMode}`}>
            <div className="preview-host-watermark">
              Simulated Host Website ({config.identity?.company_name || "Your Site"})
            </div>
            <LivePreviewWidget
              projectId={projectId}
              config={config}
              faqs={faqs}
              resetKey={previewResetKey}
              previewCommand={previewCommand}
              secretsInput={secretsInput}
            />
          </div>
        </section>
      </div>

      <EmbedCodeModal
        isOpen={showEmbedModal}
        onClose={() => setShowEmbedModal(false)}
        projectId={projectId}
        publicBotKey={publicBotKey}
        isPublished={isPublished}
        allowedOrigins={allowedOrigins}
        onProjectMetaUpdate={(updated) => {
          if (updated.public_bot_key) setPublicBotKey(updated.public_bot_key);
          if (typeof updated.is_published === "boolean") setIsPublished(updated.is_published);
          if (Array.isArray(updated.allowed_origins)) setAllowedOrigins(updated.allowed_origins);
        }}
      />
    </div>
  );
}
