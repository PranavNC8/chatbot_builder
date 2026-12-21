import React, { useEffect, useRef, useState } from "react";
import { Check, Code2, Copy, Globe, KeyRound, RefreshCw, X } from "lucide-react";
import { rotateBotKey, updateProject } from "../api/studioClient";

function resolveBackendOrigin() {
  const envPublicUrl = (
    import.meta.env.VITE_PUBLIC_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    ""
  ).trim();
  if (envPublicUrl) {
    return envPublicUrl.replace(/\/+$/, "");
  }
  if (typeof window === "undefined") return "";
  if (window.STUDIO_BACKEND_URL) {
    return String(window.STUDIO_BACKEND_URL).replace(/\/+$/, "");
  }
  return window.location.origin.replace(/\/+$/, "");
}

export default function EmbedCodeModal({
  isOpen,
  onClose,
  projectId,
  publicBotKey,
  isPublished,
  allowedOrigins,
  onProjectMetaUpdate,
}) {
  const [snippetTab, setSnippetTab] = useState("react");
  const [originsText, setOriginsText] = useState("");
  const [savingOrigins, setSavingOrigins] = useState(false);
  const [togglingPublish, setTogglingPublish] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [modalError, setModalError] = useState("");
  const [modalSuccess, setModalSuccess] = useState("");
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setOriginsText(Array.isArray(allowedOrigins) ? allowedOrigins.join(", ") : "");
      setModalError("");
      setModalSuccess("");
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, allowedOrigins]);

  if (!isOpen) return null;

  const backendOrigin = resolveBackendOrigin();
  const safeKey = publicBotKey || "pk_live_…";

  const reactSnippet = `import { useEffect } from "react";

export function ChatbotEmbed() {
  useEffect(() => {
    if (document.getElementById("cb-embed-script")) return;
    window.CHATBOT_CONFIG = {
      botKey: "${safeKey}",
      apiUrl: "${backendOrigin}"
    };
    const script = document.createElement("script");
    script.id = "cb-embed-script";
    script.src = "${backendOrigin}/widget/chatbot-widget.js";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  return null;
}`;

  const htmlSnippet = `<script
  src="${backendOrigin}/widget/chatbot-widget.js"
  data-bot-key="${safeKey}"
  data-api-url="${backendOrigin}"
  async
></script>`;

  const activeSnippet = snippetTab === "react" ? reactSnippet : htmlSnippet;

  const handleTogglePublished = async () => {
    setTogglingPublish(true);
    setModalError("");
    setModalSuccess("");
    try {
      const updated = await updateProject(projectId, { is_published: !isPublished });
      onProjectMetaUpdate(updated);
      setModalSuccess(
        updated.is_published ? "Widget is now Published (Live)." : "Widget is now Paused (Offline)."
      );
    } catch (err) {
      setModalError(err.message || "Failed to update publish status");
    } finally {
      setTogglingPublish(false);
    }
  };

  const handleSaveOrigins = async () => {
    setSavingOrigins(true);
    setModalError("");
    setModalSuccess("");
    try {
      const parsed = originsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const updated = await updateProject(projectId, { allowed_origins: parsed });
      onProjectMetaUpdate(updated);
      setOriginsText((updated.allowed_origins || []).join(", "));
      setModalSuccess("Allowed website domains saved.");
    } catch (err) {
      setModalError(err.message || "Failed to save allowed origins");
    } finally {
      setSavingOrigins(false);
    }
  };

  const handleRotateKey = async () => {
    if (
      !window.confirm(
        "Regenerate public bot key? Existing embedded websites using the old key will stop working until updated."
      )
    ) {
      return;
    }
    setRotatingKey(true);
    setModalError("");
    setModalSuccess("");
    try {
      const updated = await rotateBotKey(projectId);
      onProjectMetaUpdate(updated);
      setModalSuccess("Public bot key regenerated.");
    } catch (err) {
      setModalError(err.message || "Failed to regenerate bot key");
    } finally {
      setRotatingKey(false);
    }
  };

  const handleCopy = async (text, setter) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("Clipboard API unavailable");
      }
      setter(true);
      setTimeout(() => setter(false), 2000);
    } catch (_e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("execCommand copy failed");
        setter(true);
        setTimeout(() => setter(false), 2000);
      } catch (_fallbackErr) {
        setModalError("Clipboard copy failed. Please copy manually.");
      }
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="embed-modal-title"
      onClick={onClose}
    >
      <div className="embed-modal" onClick={(e) => e.stopPropagation()}>
        <div className="embed-modal-header">
          <div className="embed-modal-title-wrap">
            <Code2 size={18} aria-hidden="true" />
            <div>
              <h2 id="embed-modal-title">Deploy &amp; Embed Chatbot</h2>
              <p>Install this widget on any React app or HTML website with live Studio updates.</p>
            </div>
          </div>
          <button type="button" className="btn btn-chrome-ghost btn-sm" onClick={onClose} aria-label="Close embed modal">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {modalError && (
          <div className="alert-error" role="alert" aria-live="polite">
            {modalError}
          </div>
        )}
        {modalSuccess && (
          <div className="alert-success" role="status" aria-live="polite">
            {modalSuccess}
          </div>
        )}

        <div className="embed-section">
          <div className="embed-row-between">
            <div>
              <strong>Live Status</strong>
              <p className="field-help">
                {isPublished
                  ? "Published — live on authorized websites."
                  : "Paused — widget returns offline until re-published."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPublished}
              className={`btn btn-sm ${isPublished ? "btn-primary" : "btn-ghost"}`}
              onClick={handleTogglePublished}
              disabled={togglingPublish}
            >
              {togglingPublish
                ? "Updating…"
                : isPublished
                  ? "Published (Live on Website)"
                  : "Paused (Offline)"}
            </button>
          </div>
        </div>

        <div className="embed-section">
          <div className="embed-label-row">
            <KeyRound size={14} />
            <strong>Public Bot Key</strong>
          </div>
          <div className="embed-key-row">
            <code className="embed-key-pill">{safeKey}</code>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleCopy(safeKey, setCopiedKey)}
            >
              {copiedKey ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedKey ? "Copied!" : "Copy Key"}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleRotateKey}
              disabled={rotatingKey}
            >
              <RefreshCw size={13} />
              <span>{rotatingKey ? "Regenerating…" : "Regenerate Key"}</span>
            </button>
          </div>
        </div>

        <div className="embed-section">
          <div className="embed-label-row">
            <Globe size={14} />
            <strong>Allowed Website Domains</strong>
          </div>
          <p className="field-help">
            Comma-separated origins (e.g. <code>http://localhost:5173, https://myapp.com</code>). Leave empty to allow all domains during testing.
          </p>
          <div className="embed-origins-row">
            <input
              type="text"
              aria-label="Allowed website domains"
              autoComplete="off"
              spellCheck={false}
              value={originsText}
              onChange={(e) => setOriginsText(e.target.value)}
              placeholder="http://localhost:5173, https://myapp.com…"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSaveOrigins}
              disabled={savingOrigins}
            >
              {savingOrigins ? "Saving…" : "Save Domains"}
            </button>
          </div>
        </div>

        <div className="embed-section">
          <div className="embed-snippet-head">
            <div className="embed-tabs">
              <button
                type="button"
                className={`embed-tab-btn ${snippetTab === "react" ? "active" : ""}`}
                onClick={() => setSnippetTab("react")}
              >
                React Component (ChatbotEmbed.jsx)
              </button>
              <button
                type="button"
                className={`embed-tab-btn ${snippetTab === "html" ? "active" : ""}`}
                onClick={() => setSnippetTab("html")}
              >
                Plain HTML &lt;script&gt; Tag
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => handleCopy(activeSnippet, setCopiedCode)}
            >
              {copiedCode ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedCode ? "Copied!" : "Copy Code"}</span>
            </button>
          </div>

          <pre className="embed-code-block">
            <code>{activeSnippet}</code>
          </pre>

          {snippetTab === "react" && (
            <p className="field-help" style={{ marginTop: 8 }}>
              Save as <code>ChatbotEmbed.jsx</code> and render <code>&lt;ChatbotEmbed /&gt;</code> once inside your{" "}
              <code>App.jsx</code> or <code>layout.jsx</code>. Any changes saved in this Studio update live automatically.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

