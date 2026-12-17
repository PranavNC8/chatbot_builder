import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  Home,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Send,
  Smartphone,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { streamPreviewChat } from "../api/studioClient";

function getPreviewSessionId() {
  if (typeof window === "undefined" || !window.sessionStorage) return "preview-session";
  let sid = sessionStorage.getItem("studio_preview_session_id");
  if (!sid) {
    sid = `preview-${Date.now()}`;
    sessionStorage.setItem("studio_preview_session_id", sid);
  }
  return sid;
}

function safeExternalUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch {}
  return null;
}

const SOCIAL_META = {
  facebook: { label: "Facebook", cls: "social-facebook" },
  instagram: { label: "Instagram", cls: "social-instagram" },
  linkedin: { label: "LinkedIn", cls: "social-linkedin" },
  youtube: { label: "YouTube", cls: "social-youtube" },
  x: { label: "X (Twitter)", cls: "social-x" },
  website: { label: "Website", cls: "social-website" },
};

function PreviewToolCards({ tools = [], toolsConfig = {}, companyName = "" }) {
  const toolSet = new Set(tools || []);
  if (toolSet.size === 0) return null;

  const contact = toolsConfig?.contact_support || {};
  const social = toolsConfig?.social_media || {};
  const apps = toolsConfig?.app_links || {};
  const brandTitle = (companyName || "").trim() || "Support";

  const hasContactData = Boolean(
    contact.enabled &&
      (String(contact.phone || "").trim() ||
        String(contact.email || "").trim() ||
        String(contact.hours || "").trim() ||
        String(contact.address || "").trim())
  );
  const activeSocial = Object.entries(social.links || {}).filter(([, v]) => v && v.trim());
  const hasSocialData = Boolean(social.enabled && activeSocial.length > 0);
  const activeApps = (apps.items || []).filter((i) => i.label && i.url);
  const hasAppsData = Boolean(apps.enabled && activeApps.length > 0);

  return (
    <div className="pv-tool-stack">
      {toolSet.has("contact_support") &&
        (hasContactData ? (
          <div className="pv-tool-card">
            <div className="pv-tool-head pv-tool-head-divider">
              <span className="pv-tool-head-emoji">
                <Building2 size={15} />
              </span>
              <span className="pv-tool-title">{brandTitle} &bull; Official Support</span>
            </div>
            <div className="pv-tool-kv-list">
              {contact.phone && (
                <div className="pv-tool-kv-row">
                  <span className="pv-tool-kv-label">Helpline:</span>
                  <a href={`tel:${contact.phone.replace(/\s+/g, "")}`} className="pv-tool-chip-btn">
                    <Phone size={12} />
                    <span>{contact.phone}</span>
                  </a>
                </div>
              )}
              {contact.email && (
                <div className="pv-tool-kv-row">
                  <span className="pv-tool-kv-label">Email:</span>
                  <a href={`mailto:${contact.email}`} className="pv-tool-chip-btn">
                    <Mail size={12} />
                    <span>{contact.email}</span>
                  </a>
                </div>
              )}
            </div>
            {(contact.address || contact.hours) && (
              <div className="pv-tool-address-row">
                <MapPin size={13} className="pv-tool-pin" />
                <span>
                  {contact.address}
                  {contact.hours ? ` (Support: ${contact.hours})` : ""}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="pv-tool-card pv-tool-empty">
            <div className="pv-tool-head pv-tool-head-divider">
              <span className="pv-tool-head-emoji">
                <Building2 size={15} />
              </span>
              <span className="pv-tool-title">{brandTitle} &bull; Official Support</span>
            </div>
            <div className="pv-tool-empty-text">No contact details configured yet.</div>
          </div>
        ))}

      {toolSet.has("get_social_media") &&
        (hasSocialData ? (
          <div className="pv-tool-card">
            <div className="pv-tool-head pv-tool-head-divider">
              <span className="pv-tool-head-emoji">
                <Globe size={15} />
              </span>
              <span className="pv-tool-title">{brandTitle} Official Social Channels</span>
            </div>
            <div className="pv-tool-grid">
              {activeSocial.map(([k, url]) => {
                const safeHref = safeExternalUrl(url);
                if (!safeHref) return null;
                const meta = SOCIAL_META[k.toLowerCase()] || { label: k, cls: "social-website" };
                return (
                  <a
                    key={k}
                    href={safeHref}
                    target="_blank"
                    rel="noreferrer"
                    className={`pv-social-btn ${meta.cls}`}
                  >
                    <Globe size={13} />
                    <span>{meta.label}</span>
                  </a>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="pv-tool-card pv-tool-empty">
            <div className="pv-tool-head pv-tool-head-divider">
              <span className="pv-tool-head-emoji">
                <Globe size={15} />
              </span>
              <span className="pv-tool-title">{brandTitle} Official Social Channels</span>
            </div>
            <div className="pv-tool-empty-text">No social media or website links configured yet.</div>
          </div>
        ))}

      {toolSet.has("get_app_links") &&
        (hasAppsData ? (
          <div className="pv-app-card">
            <div className="pv-app-header-row">
              <div className="pv-app-title-group">
                <div className="pv-app-icon-squircle">
                  <Smartphone size={17} aria-hidden="true" />
                </div>
                <div>
                  <div className="pv-app-name-text">{brandTitle} Apps &amp; Portals</div>
                  <div className="pv-app-rating-text">Verified Official Links</div>
                </div>
              </div>
              <span className="pv-app-verified-tag">Official</span>
            </div>
            <div className="pv-app-actions">
              {activeApps.map((item, idx) => {
                const safeHref = safeExternalUrl(item.url);
                if (!safeHref) return null;
                const pLabel = { android: "Android", ios: "iOS", web: "Web Portal", other: "Link" }[item.platform] || "Link";
                return (
                  <a
                    key={idx}
                    href={safeHref}
                    target="_blank"
                    rel="noreferrer"
                    className={idx === 0 ? "pv-app-primary-btn" : "pv-app-secondary-btn"}
                  >
                    <span>{item.label}</span>
                    <span className="pv-app-action-meta">
                      <span className="pv-app-platform-pill">{pLabel}</span>
                      <ExternalLink size={11} aria-hidden="true" />
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="pv-tool-card pv-tool-empty">
            <div className="pv-tool-head pv-tool-head-divider">
              <span className="pv-tool-head-emoji">
                <Smartphone size={15} />
              </span>
              <span className="pv-tool-title">{brandTitle} Apps & Portals</span>
            </div>
            <div className="pv-tool-empty-text">No app or portal links configured yet.</div>
          </div>
        ))}
    </div>
  );
}

function renderInlineMarkdown(text) {
  if (!text) return null;
  const linkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const parts = [];
  let last = 0;
  let m;
  while ((m = linkRe.exec(text)) !== null) {
    if (m.index > last) parts.push({ type: "text", val: text.slice(last, m.index) });
    parts.push({ type: "link", label: m[1], url: m[2] });
    last = linkRe.lastIndex;
  }
  if (last < text.length) parts.push({ type: "text", val: text.slice(last) });

  const renderBold = (str, prefix) =>
    str.split(/(\*\*[^*]+\*\*)/g).map((tok, i) =>
      tok.startsWith("**") && tok.endsWith("**") ? (
        <strong key={`${prefix}-b-${i}`}>{tok.slice(2, -2)}</strong>
      ) : (
        tok
      )
    );

  return parts.map((p, idx) =>
    p.type === "link" ? (
      <a key={`lnk-${idx}`} href={p.url} target="_blank" rel="noreferrer" className="pv-md-link">
        {p.label}
      </a>
    ) : (
      <React.Fragment key={`txt-${idx}`}>{renderBold(p.val, `t-${idx}`)}</React.Fragment>
    )
  );
}

function FormattedPreviewMessage({ text }) {
  if (!text) return <span>...</span>;
  const lines = text.split("\n");
  const blocks = [];
  let listItems = [];
  let listType = null;

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: listType, items: listItems });
      listItems = [];
      listType = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    const numMatch = line.match(/^(\d+)\.\s+(.+)$/);
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);

    if (headingMatch) {
      flushList();
      blocks.push({ type: "heading", text: headingMatch[1] });
    } else if (bulletMatch) {
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      listItems.push(bulletMatch[1]);
    } else if (numMatch) {
      if (listType && listType !== "ol") flushList();
      listType = "ol";
      listItems.push(numMatch[2]);
    } else {
      flushList();
      blocks.push({ type: "p", text: line });
    }
  }
  flushList();

  return (
    <div className="pv-md-body">
      {blocks.map((b, idx) => {
        if (b.type === "heading") {
          return (
            <div key={idx} className="pv-md-heading">
              {renderInlineMarkdown(b.text)}
            </div>
          );
        }
        if (b.type === "ul") {
          return (
            <ul key={idx} className="pv-md-list">
              {b.items.map((it, i) => (
                <li key={i}>{renderInlineMarkdown(it)}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "ol") {
          return (
            <ol key={idx} className="pv-md-list pv-md-ol">
              {b.items.map((it, i) => (
                <li key={i}>{renderInlineMarkdown(it)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} className="pv-md-p">
            {renderInlineMarkdown(b.text)}
          </p>
        );
      })}
    </div>
  );
}

export default function LivePreviewWidget({
  projectId,
  config,
  faqs = [],
  resetKey,
  previewCommand = null,
  secretsInput = null,
}) {
  const identity = config?.identity || {};
  const ui = config?.ui || {};
  const guardrails = config?.guardrails || {};
  const roles =
    Array.isArray(config?.roles) && config.roles.length > 0
      ? config.roles
      : [{ id: "general", label: "General Support", subtitle: "", is_default: true }];

  const defaultRoleId =
    roles.find((r) => r.is_default)?.id || roles[0].id;
  const showRoleSelector = Boolean(ui.enable_roles && ui.show_role_selector && roles.length > 1);

  const [isOpen, setIsOpen] = useState(true);
  const [screen, setScreen] = useState("home");
  const [activeRole, setActiveRole] = useState(defaultRoleId);
  const [chatsByRole, setChatsByRole] = useState({});
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [showFaqModal, setShowFaqModal] = useState(false);

  const chatEndRef = useRef(null);
  const abortControllerRef = useRef(null);
  const streamGenRef = useRef(0);

  useEffect(() => {
    streamGenRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setChatsByRole({});
    setIsStreaming(false);
    setActiveRole(defaultRoleId);
    setScreen("home");
    setShowFaqModal(false);
  }, [resetKey, projectId]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (!roles.some((r) => r.id === activeRole)) {
      setActiveRole(defaultRoleId);
    }
  }, [roles, activeRole, defaultRoleId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatsByRole, isStreaming, screen, isOpen]);

  const currentRole = roles.find((r) => r.id === activeRole) || roles[0];
  const rawRoleMessages = chatsByRole[currentRole.id] || [];
  const currentMessages =
    rawRoleMessages.length > 0
      ? rawRoleMessages
      : [
          {
            id: "welcome",
            sender: "bot",
            text: identity.welcome_message || "Hi! How can I help you today?",
            model: "welcome",
          },
        ];

  const roleFilteredFaqs = (Array.isArray(faqs) ? faqs : [])
    .filter((f) => {
      const q = String(f?.question || "").trim();
      if (!q) return false;
      if (!showRoleSelector) return true;
      const r = String(f?.role || "all").trim().toLowerCase();
      return r === "all" || r === currentRole.id.toLowerCase();
    })
    .map((f) => String(f.question).trim());

  const cleanedSuggested = Array.isArray(identity.suggested_questions)
    ? identity.suggested_questions.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 5)
    : [];

  const faqQuestions =
    roleFilteredFaqs.length > 0
      ? roleFilteredFaqs.slice(0, 5)
      : cleanedSuggested.length > 0
        ? cleanedSuggested
        : [
            "What services or features do you offer?",
            "How can I contact customer support?",
          ];
  const faqIcons = [HelpCircle, BookOpen, FileText, MapPin];

  const handleSelectRole = (role) => {
    setActiveRole(role.id);
    setShowFaqModal(false);
    setScreen("chat");
  };

  const sendText = async (rawText) => {
    const trimmed = (rawText || "").trim();
    if (!trimmed || isStreaming) return;

    setShowFaqModal(false);
    const targetRoleId = screen === "home" ? defaultRoleId : currentRole.id;
    if (screen === "home") {
      setActiveRole(defaultRoleId);
      setScreen("chat");
    }

    const userMsg = {
      id: `u-${Date.now()}`,
      sender: "user",
      text: trimmed,
    };

    const existing = chatsByRole[targetRoleId] || [];
    const baseThread =
      existing.length > 0
        ? existing
        : [
            {
              id: "welcome",
              sender: "bot",
              text: identity.welcome_message || "Hi! How can I help you today?",
              model: "welcome",
            },
          ];

    const updatedThread = [...baseThread, userMsg];
    const botMsgId = `b-${Date.now()}`;

    setChatsByRole((prev) => ({
      ...prev,
      [targetRoleId]: [
        ...updatedThread,
        { id: botMsgId, sender: "bot", text: "", model: "streaming...", tools: [] },
      ],
    }));
    setInputValue("");
    setIsStreaming(true);

    const history = baseThread.slice(-8).map((m) => ({
      role: m.sender === "user" ? "user" : "assistant",
      content: m.text,
    }));

    let accumulated = "";
    let resolvedModel = "";
    let resolvedTools = [];

    const secretsOverride = {};
    if (secretsInput && typeof secretsInput === "object") {
      for (const [k, v] of Object.entries(secretsInput)) {
        if (typeof v === "string" && v.trim()) secretsOverride[k] = v.trim();
      }
    }

    const gen = ++streamGenRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamPreviewChat(
        projectId,
        {
          user_message: trimmed,
          role: targetRoleId,
          language: "en",
          history,
          session_id: getPreviewSessionId(),
          config_override: config,
          secrets_override: Object.keys(secretsOverride).length > 0 ? secretsOverride : undefined,
        },
        {
          signal: controller.signal,
          onToken: (tok) => {
            if (streamGenRef.current !== gen) return;
            accumulated += tok;
            setChatsByRole((prev) => ({
              ...prev,
              [targetRoleId]: (prev[targetRoleId] || []).map((m) =>
                m.id === botMsgId ? { ...m, text: accumulated } : m
              ),
            }));
          },
          onToolCall: (tools) => {
            resolvedTools = Array.from(new Set([...resolvedTools, ...(tools || [])]));
          },
          onToolCard: (tools) => {
            resolvedTools = Array.from(new Set([...resolvedTools, ...(tools || [])]));
          },
          onDone: (info) => {
            resolvedModel = info?.model || resolvedModel || "done";
          },
          onError: (err) => {
            resolvedModel = err?.error || "error";
          },
        }
      );

      setChatsByRole((prev) => ({
        ...prev,
        [targetRoleId]: (prev[targetRoleId] || []).map((m) =>
          m.id === botMsgId
            ? {
                ...m,
                text: accumulated || identity.fallback_error_message || "No response.",
                model: resolvedModel || "completed",
                tools: resolvedTools,
              }
            : m
        ),
      }));
    } catch (err) {
      if (err?.name === "AbortError" || streamGenRef.current !== gen) {
        return;
      }
      setChatsByRole((prev) => ({
        ...prev,
        [targetRoleId]: (prev[targetRoleId] || []).map((m) =>
          m.id === botMsgId
            ? {
                ...m,
                text: err.message || "Preview stream error.",
                model: "error",
              }
            : m
        ),
      }));
    } finally {
      if (streamGenRef.current === gen) {
        setIsStreaming(false);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    }
  };

  const handleSend = async (e) => {
    if (e) e.preventDefault();
    await sendText(inputValue);
  };

  useEffect(() => {
    if (!previewCommand || !previewCommand.id) return;
    if (previewCommand.type === "close_to_launcher") {
      setIsOpen(false);
    } else if (previewCommand.type === "show_home") {
      setIsOpen(true);
      setScreen("home");
    } else if (previewCommand.type === "show_chat") {
      setIsOpen(true);
      setScreen("chat");
    } else if (previewCommand.type === "send" && previewCommand.text) {
      setIsOpen(true);
      setScreen("chat");
      sendText(previewCommand.text);
    }
  }, [previewCommand?.id]);

  const cssVars = {
    "--cb-primary": ui.primary_color || "#1D4ED8",
    "--cb-accent": ui.accent_color || "#10B981",
    "--cb-bg": ui.bg_color || ui.background_color || "#FFFFFF",
    "--cb-surface": ui.surface_color || "#F8FAFC",
    "--cb-text": ui.text_color || "#0F172A",
    "--cb-width": `${ui.window_width_px || 380}px`,
    "--cb-height": `${ui.window_height_px || 580}px`,
    "--cb-radius": `${ui.border_radius_px ?? 16}px`,
  };

  const isLeft = ui.position === "bottom-left";
  const launcherStyle = ui.launcher_style || "morphing_pill";

  const renderLogo = (size = 20) => {
    if (ui.logo_data_url && ui.logo_data_url.trim()) {
      return (
        <img
          src={ui.logo_data_url}
          alt={identity.bot_name || "Bot"}
          className="pv-logo-img"
          style={{ width: size, height: size }}
        />
      );
    }
    return <Sparkles size={size - 4} />;
  };

  return (
    <div
      className={`pv-widget-anchor ${isLeft ? "pv-left" : "pv-right"}`}
      style={cssVars}
    >
      {isOpen && (
        <div className="pv-window">
          <div className="pv-header">
            <div className="pv-header-top">
              <div className="pv-brand">
                <div className="pv-avatar">
                  {renderLogo(24)}
                  <span className="pv-online-dot" />
                </div>
                <div>
                  <div className="pv-bot-name">{identity.bot_name || "Support AI Assistant"}</div>
                  <div className="pv-bot-sub">
                    {screen === "chat" && showRoleSelector
                      ? currentRole.label
                      : identity.tagline || "Instant AI-powered support"}
                  </div>
                </div>
              </div>
              <div className="pv-header-actions">
                {screen === "chat" && (
                  <button
                    type="button"
                    className="pv-close-btn"
                    onClick={() => {
                      setShowFaqModal(false);
                      setScreen("home");
                    }}
                    title={showRoleSelector ? "Switch Role" : "Back to Home"}
                    aria-label="Back to Home"
                  >
                    <Home size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="pv-close-btn"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close preview widget"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {screen === "chat" && showRoleSelector && (
              <div className="pv-role-bar">
                <div className="pv-role-pills">
                  {roles.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`pv-role-pill ${currentRole.id === r.id ? "active" : ""}`}
                      onClick={() => setActiveRole(r.id)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pv-stage">
            {screen === "home" ? (
              <div className="pv-body pv-body-home">
                <div className="pv-welcome-card">
                  <div className="pv-welcome-top">
                    <div className="pv-welcome-badge">
                      {renderLogo(20)}
                    </div>
                    <div className="pv-welcome-title">
                      {identity.welcome_message || `Welcome to ${identity.company_name || "our assistant"}!`}
                    </div>
                  </div>
                  <div className="pv-welcome-sub">
                    {identity.tagline || "Ask any question below or pick a topic for instant guidance."}
                  </div>
                </div>

                {showRoleSelector ? (
                  <div className="pv-roles-list">
                    <div className="pv-section-head">
                      <span>CHOOSE YOUR ROLE</span>
                      <span className="pv-section-hint">Tap to select</span>
                    </div>
                    {roles.map((role) => (
                      <button
                        key={role.id}
                        type="button"
                        className="pv-item-card"
                        onClick={() => handleSelectRole(role)}
                      >
                        <span className="pv-item-icon">
                          <Users size={16} />
                        </span>
                        <span className="pv-item-content">
                          <span className="pv-item-title">{role.label}</span>
                          {role.subtitle && (
                            <span className="pv-item-sub">{role.subtitle}</span>
                          )}
                        </span>
                        <ChevronRight size={15} className="pv-item-chevron" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="pv-roles-list">
                    <div className="pv-section-head">
                      <span>FREQUENTLY ASKED QUESTIONS</span>
                      <span className="pv-section-hint">Tap to ask</span>
                    </div>
                    {faqQuestions.map((q, idx) => {
                      const IconComp = faqIcons[idx % faqIcons.length];
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="pv-item-card"
                          onClick={() => sendText(q)}
                        >
                          <span className="pv-item-icon">
                            <IconComp size={15} />
                          </span>
                          <span className="pv-item-content">
                            <span className="pv-item-q">{q}</span>
                          </span>
                          <ChevronRight size={15} className="pv-item-chevron" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className={`pv-body pv-body-chat ${showFaqModal ? "is-blurred" : ""}`}>
                {currentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`pv-msg-row ${msg.sender === "user" ? "pv-user" : "pv-bot"}`}
                  >
                    <div className="pv-msg-bubble">
                      {msg.sender === "bot" ? (
                        <FormattedPreviewMessage text={msg.text} />
                      ) : (
                        <div className="pv-msg-text">{msg.text}</div>
                      )}
                      {msg.sender === "bot" && (
                        <PreviewToolCards
                          tools={msg.tools}
                          toolsConfig={config?.tools}
                          companyName={identity.company_name}
                        />
                      )}
                      {msg.sender === "bot" && msg.model && (
                        <div className="pv-model-badge">{msg.model}</div>
                      )}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
            )}

            {screen === "chat" && showFaqModal && (
              <div className="pv-faq-popover">
                <div className="pv-faq-popover-head">
                  <span>FREQUENTLY ASKED QUESTIONS</span>
                  <button
                    type="button"
                    className="pv-faq-popover-close"
                    onClick={() => setShowFaqModal(false)}
                    aria-label="Close FAQs"
                  >
                    <X size={13} />
                  </button>
                </div>
                <div className="pv-faq-popover-list">
                  {faqQuestions.map((q, idx) => {
                    const IconComp = faqIcons[idx % faqIcons.length];
                    return (
                      <button
                        key={idx}
                        type="button"
                        className="pv-item-card"
                        onClick={() => sendText(q)}
                      >
                        <span className="pv-item-icon">
                          <IconComp size={15} />
                        </span>
                        <span className="pv-item-content">
                          <span className="pv-item-q">{q}</span>
                        </span>
                        <ChevronRight size={15} className="pv-item-chevron" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {screen === "chat" &&
            rawRoleMessages.length === 0 &&
            !showRoleSelector &&
            cleanedSuggested.length > 0 && (
              <div className="pv-suggested-chips">
                {cleanedSuggested.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="pv-suggested-chip"
                    onClick={() => sendText(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

          <form className="pv-footer" onSubmit={handleSend}>
            {screen === "chat" && faqQuestions.length > 0 && (
              <button
                type="button"
                className={`pv-faq-btn ${showFaqModal ? "active" : ""}`}
                onClick={() => setShowFaqModal((prev) => !prev)}
                title="Quick FAQs"
              >
                <HelpCircle size={14} />
                <span>FAQs</span>
              </button>
            )}
            <input
              type="text"
              maxLength={Number(guardrails.max_message_length) || 400}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={identity.placeholder_text || "Ask anything..."}
            />
            <button type="submit" className="pv-send-btn" disabled={isStreaming}>
              <Send size={14} />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className={`pv-launcher pv-launcher-${launcherStyle} ${isOpen ? "is-open" : ""}`}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        {isOpen ? (
          <X size={20} />
        ) : (
          <>
            <span className="pv-launcher-icon">
              {ui.logo_data_url ? renderLogo(20) : <MessageSquare size={18} />}
            </span>
            {launcherStyle !== "circle_only" && (
              <span className="pv-launcher-label">
                {ui.launcher_text || identity.bot_name || "Ask Support AI"}
              </span>
            )}
          </>
        )}
      </button>
    </div>
  );
}

