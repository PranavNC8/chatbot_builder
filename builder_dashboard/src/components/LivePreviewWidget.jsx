import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  Building2,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Headphones,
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
import {
  mergeMessageFormatting,
  nextWordBoundaryIndex,
  parseFormattedSections,
  safeHttpUrl,
} from "../utils/messageFormatting";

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

function renderInlineMarkdown(text, richLinks = true) {
  if (!text) return null;
  const linkRe = /\[([^\]]+)\]\(([^\s)]+)\)/g;
  const parts = [];
  let last = 0;
  let m;
  while ((m = linkRe.exec(text)) !== null) {
    if (m.index > last) parts.push({ type: "text", val: text.slice(last, m.index) });
    const safeUrl = safeHttpUrl(m[2]);
    if (safeUrl) {
      parts.push({ type: "link", label: m[1], url: safeUrl });
    } else {
      parts.push({ type: "text", val: m[1] });
    }
    last = linkRe.lastIndex;
  }
  if (last < text.length) parts.push({ type: "text", val: text.slice(last) });

  const renderBoldAndUrls = (str, prefix) =>
    str.split(/(\*\*[^*]+\*\*)/g).map((tok, i) => {
      if (tok.startsWith("**") && tok.endsWith("**")) {
        return <strong key={`${prefix}-b-${i}`}>{tok.slice(2, -2)}</strong>;
      }
      const urlTokens = tok.split(/(https?:\/\/[^\s<]+)/g);
      if (urlTokens.length > 1) {
        return urlTokens.map((u, uIdx) => {
          const safeU = /^https?:\/\//.test(u) ? safeHttpUrl(u.replace(/[.,;)]+$/, "")) : null;
          if (safeU) {
            return (
              <a
                key={`${prefix}-u-${uIdx}`}
                href={safeU}
                target="_blank"
                rel="noreferrer"
                className={richLinks ? "pv-md-link" : "pv-md-link-plain"}
              >
                {safeU}
              </a>
            );
          }
          return u;
        });
      }
      return tok;
    });

  return parts.map((p, idx) =>
    p.type === "link" ? (
      <a
        key={`lnk-${idx}`}
        href={p.url}
        target="_blank"
        rel="noreferrer"
        className={richLinks ? "pv-md-link" : "pv-md-link-plain"}
      >
        {p.label}
      </a>
    ) : (
      <React.Fragment key={`txt-${idx}`}>{renderBoldAndUrls(p.val, `t-${idx}`)}</React.Fragment>
    )
  );
}

function PreviewSectionIcon({ type, accentColor }) {
  if (type === "sparkle") {
    return <Sparkles size={12} aria-hidden="true" style={accentColor ? { color: accentColor } : undefined} />;
  }
  if (type === "dot") {
    return <span className="pv-sec-dot" aria-hidden="true" style={accentColor ? { background: accentColor } : undefined} />;
  }
  if (type === "chevron") {
    return <span className="pv-sec-chevron" aria-hidden="true" style={accentColor ? { color: accentColor } : undefined}>›</span>;
  }
  if (type === "bar") {
    return <span className="pv-sec-bar" aria-hidden="true" style={accentColor ? { background: accentColor } : undefined} />;
  }
  return null;
}

function FormattedPreviewMessage({ text, formatting = null }) {
  if (!text) return <span>…</span>;
  const fmt = mergeMessageFormatting(formatting);
  const sections = parseFormattedSections(text, fmt);
  const accentColor = (fmt.accent_badge_color || "").trim() || undefined;
  const badgeStyle = accentColor ? { background: accentColor } : undefined;
  const textAccentStyle = accentColor ? { color: accentColor } : undefined;
  const isCompact = fmt.preset === "compact";
  const isCleanMinimal = fmt.preset === "clean_minimal";
  const isEditorial = fmt.preset === "clean_editorial";

  return (
    <div
      className={`pv-structured-response ${isCompact ? "is-compact" : ""} ${
        isEditorial ? "is-editorial" : ""
      } ${
        fmt.soft_fade_animation ? "pv-msg-fade" : ""
      }`}
      style={accentColor ? { "--cb-msg-accent": accentColor } : undefined}
    >
      {sections.map((sec, secIdx) => (
        <div
          key={`sec-${secIdx}`}
          className={`pv-msg-section-block ${
            fmt.dashed_section_dividers && secIdx > 0 ? "is-dashed" : ""
          }`}
        >
          {sec.title && (
            <div className="pv-msg-section-title">
              <PreviewSectionIcon type={fmt.section_icon} accentColor={accentColor} />
              <span>{sec.title}</span>
            </div>
          )}

          {sec.blocks.map((blk, bIdx) => {
            if (blk.type === "table") {
              return (
                <div key={`tbl-${bIdx}`} className="pv-msg-table-wrap">
                  <table className="pv-msg-table">
                    <thead>
                      <tr>
                        {blk.headers.map((h, hi) => (
                          <th key={hi}>{renderInlineMarkdown(h, fmt.rich_links)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {blk.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci}>{renderInlineMarkdown(cell, fmt.rich_links)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            if (blk.type === "steps") {
              return blk.items.map((st, sIdx) => (
                <div key={`step-${st.number}-${sIdx}`} className="pv-msg-step-card">
                  <span className="pv-step-num" style={badgeStyle}>
                    {st.number}
                  </span>
                  <div className="pv-step-body">
                    <strong>{st.title}</strong>
                    {st.description && <span>{renderInlineMarkdown(st.description, fmt.rich_links)}</span>}
                    {st.subBullets && st.subBullets.length > 0 && (
                      <div className="pv-step-subbullets">
                        {st.subBullets.map((sb, sbIdx) => (
                          <div key={sbIdx} className="pv-msg-bullet-item">
                            <span className="pv-bullet-dot">•</span>
                            <span>{renderInlineMarkdown(sb, fmt.rich_links)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ));
            }
            if (blk.type === "ordered_list") {
              return (
                <div key={`olist-${bIdx}`} className="pv-msg-ordered-list">
                  {blk.items.map((st, sIdx) => (
                    <div key={`ol-${st.number}-${sIdx}`} className="pv-msg-ordered-item">
                      <span className="pv-ordered-num" style={fmt.accent_badge_color ? { color: fmt.accent_badge_color } : undefined}>
                        {st.number}.
                      </span>
                      <div className="pv-ordered-body">
                        {st.title && <strong>{st.title}{st.description ? ": " : ""}</strong>}
                        {st.description && <span>{renderInlineMarkdown(st.description, fmt.rich_links)}</span>}
                        {st.subBullets && st.subBullets.length > 0 && (
                          <div className="pv-step-subbullets">
                            {st.subBullets.map((sb, sbIdx) => (
                              <div
                                key={sbIdx}
                                className={
                                  fmt.enable_bullet_cards && !isCleanMinimal
                                    ? "pv-msg-bullet-item"
                                    : "pv-msg-bullet-plain"
                                }
                              >
                                <span className="pv-bullet-dot" style={textAccentStyle}>•</span>
                                <span>{renderInlineMarkdown(sb, fmt.rich_links)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            }
            if (blk.type === "bullets") {
              const useCard =
                blk.useCards !== undefined
                  ? blk.useCards
                  : fmt.enable_bullet_cards && !isCleanMinimal;
              return blk.items.map((item, lIdx) => (
                <div
                  key={`b-${bIdx}-${lIdx}`}
                  className={useCard ? "pv-msg-bullet-item" : "pv-msg-bullet-plain"}
                >
                  <span className="pv-bullet-dot" style={textAccentStyle}>•</span>
                  <span>{renderInlineMarkdown(item, fmt.rich_links)}</span>
                </div>
              ));
            }
            if (blk.type === "heading") {
              return (
                <div key={`h-${bIdx}`} className="pv-msg-section-title">
                  <PreviewSectionIcon type={fmt.section_icon} accentColor={accentColor} />
                  <span>{renderInlineMarkdown(blk.text, fmt.rich_links)}</span>
                </div>
              );
            }
            return (
              <p key={`p-${bIdx}`} className="pv-md-p">
                {renderInlineMarkdown(blk.text, fmt.rich_links)}
              </p>
            );
          })}
        </div>
      ))}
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
  const rafRef = useRef(null);

  const cancelRevealRaf = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => {
    streamGenRef.current += 1;
    cancelRevealRaf();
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
    if (screen !== "chat") {
      cancelRevealRaf();
    }
  }, [screen]);

  useEffect(() => {
    return () => {
      streamGenRef.current += 1;
      cancelRevealRaf();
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
    ? identity.suggested_questions.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 4)
    : [];

  const faqQuestions =
    roleFilteredFaqs.length > 0
      ? roleFilteredFaqs.slice(0, 4)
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
    let displayed = "";
    let streamFinished = false;
    let resolvedModel = "";
    let resolvedTools = [];
    const fmt = mergeMessageFormatting(ui.message_formatting);

    const secretsOverride = {};
    if (secretsInput && typeof secretsInput === "object") {
      for (const [k, v] of Object.entries(secretsInput)) {
        if (typeof v === "string" && v.trim()) secretsOverride[k] = v.trim();
      }
    }

    const gen = ++streamGenRef.current;
    cancelRevealRaf();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const patchBotMsg = (text, model, tools, streamingFlag) => {
      setChatsByRole((prev) => ({
        ...prev,
        [targetRoleId]: (prev[targetRoleId] || []).map((m) =>
          m.id === botMsgId ? { ...m, text, model, tools, isStreaming: streamingFlag } : m
        ),
      }));
    };

    const stepReveal = () => {
      if (streamGenRef.current !== gen) {
        rafRef.current = null;
        return;
      }
      if (displayed.length < accumulated.length) {
        const nextIdx = nextWordBoundaryIndex(accumulated, displayed.length);
        displayed = accumulated.slice(0, nextIdx);
        patchBotMsg(displayed, resolvedModel || "streaming...", resolvedTools, true);
        rafRef.current = requestAnimationFrame(stepReveal);
      } else if (!streamFinished) {
        rafRef.current = requestAnimationFrame(stepReveal);
      } else {
        rafRef.current = null;
        patchBotMsg(
          accumulated || identity.fallback_error_message || "No response.",
          resolvedModel || "completed",
          resolvedTools,
          false
        );
      }
    };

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
            if (!fmt.smooth_reveal) {
              displayed = accumulated;
              patchBotMsg(displayed, resolvedModel || "streaming...", resolvedTools, true);
            } else if (!rafRef.current) {
              rafRef.current = requestAnimationFrame(stepReveal);
            }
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

      streamFinished = true;
      if (!fmt.smooth_reveal || displayed.length >= accumulated.length) {
        cancelRevealRaf();
        patchBotMsg(
          accumulated || identity.fallback_error_message || "No response.",
          resolvedModel || "completed",
          resolvedTools,
          false
        );
      } else if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(stepReveal);
      }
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

  const FONT_STACKS = {
    inter: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    poppins: '"Poppins", "Inter", -apple-system, sans-serif',
    roboto: '"Roboto", -apple-system, "Segoe UI", sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  };
  const bubbleStyle = ui.bubble_style || "filled";
  const launcherShape = ui.launcher_shape || "circle";
  const launcherIcon = ui.launcher_icon || "chat";
  const showBotAvatar = ui.show_bot_avatar !== false;
  const resolvedLauncherLabel = (ui.launcher_label || ui.launcher_text || identity.bot_name || "Ask Support AI").trim();
  const logoShapeRadius =
    ui.logo_shape === "square" ? "2px" : ui.logo_shape === "rounded_square" ? "8px" : "999px";
  const toolShadows = {
    none: "none",
    sm: "0 2px 8px rgba(15, 23, 42, 0.08)",
    md: "0 8px 20px rgba(15, 23, 42, 0.14)",
  };
  const inputStyle = ui.input_style || "outlined";
  const sendShape = ui.send_button_shape || "rounded_square";

  const cssVars = {
    "--cb-primary": ui.primary_color || "#1D4ED8",
    "--cb-accent": ui.accent_color || "#10B981",
    "--cb-bg": ui.bg_color || ui.background_color || "#FFFFFF",
    "--cb-surface": ui.surface_color || "#F8FAFC",
    "--cb-text": ui.text_color || "#0F172A",
    "--cb-user-bubble-bg": ui.user_bubble_bg || ui.primary_color || "#1D4ED8",
    "--cb-user-bubble-text": ui.user_bubble_text || "#FFFFFF",
    "--cb-bot-bubble-bg": ui.bot_bubble_bg || ui.surface_color || "#F8FAFC",
    "--cb-bot-bubble-text": ui.bot_bubble_text || ui.text_color || "#0F172A",
    "--cb-bubble-radius": `${ui.bubble_radius ?? 14}px`,
    "--cb-font-family": FONT_STACKS[ui.font_family] || FONT_STACKS.inter,
    "--cb-font-size": `${ui.font_size || "14"}px`,
    "--cb-logo-fit": ui.logo_fit || "cover",
    "--cb-logo-pos": ui.logo_position || "center",
    "--cb-logo-radius": logoShapeRadius,
    "--cb-logo-bg": ui.logo_bg || "transparent",
    "--cb-card-radius": `${ui.card_radius ?? 12}px`,
    "--cb-card-border-w": `${ui.card_border_style === "none" ? 0 : (ui.card_border_width ?? 1)}px`,
    "--cb-card-border-style": ui.card_border_style || "solid",
    "--cb-card-border-color": ui.card_border_color || "color-mix(in srgb, var(--cb-text) 14%, transparent)",
    "--cb-tool-bg": ui.tool_card_bg || ui.surface_color || "#F8FAFC",
    "--cb-tool-text": ui.tool_card_text || ui.text_color || "#0F172A",
    "--cb-tool-muted": ui.tool_card_muted_text || "color-mix(in srgb, var(--cb-text) 65%, transparent)",
    "--cb-tool-border-color": ui.tool_card_border_color || "color-mix(in srgb, var(--cb-text) 16%, transparent)",
    "--cb-tool-border-w": `${ui.tool_card_border_width ?? 1}px`,
    "--cb-tool-radius": `${ui.tool_card_radius ?? 12}px`,
    "--cb-tool-accent": ui.tool_card_accent || ui.primary_color || "#1D4ED8",
    "--cb-tool-btn-text": ui.tool_card_button_text || "#FFFFFF",
    "--cb-tool-shadow": toolShadows[ui.tool_card_shadow] || "none",
    "--cb-input-bg": ui.input_bg || ui.bg_color || ui.background_color || "#FFFFFF",
    "--cb-input-text": ui.input_text || ui.text_color || "#0F172A",
    "--cb-input-placeholder": ui.input_placeholder_color || "color-mix(in srgb, var(--cb-text) 48%, transparent)",
    "--cb-input-border-w": `${ui.input_border_width ?? 1}px`,
    "--cb-input-border-color": ui.input_border_color || "color-mix(in srgb, var(--cb-text) 18%, transparent)",
    "--cb-input-focus-color": ui.input_focus_color || ui.primary_color || "#1D4ED8",
    "--cb-input-radius": `${ui.input_radius ?? 14}px`,
    "--cb-input-container-bg": ui.input_container_bg || ui.surface_color || "#F8FAFC",
    "--cb-input-container-border-top":
      ui.input_container_border_top === false
        ? "none"
        : "1px solid color-mix(in srgb, var(--cb-text) 10%, transparent)",
    "--cb-send-bg": ui.send_button_bg || ui.primary_color || "#1D4ED8",
    "--cb-send-icon": ui.send_button_icon_color || "#FFFFFF",
    "--cb-width": `${ui.window_width_px || 380}px`,
    "--cb-height": `${ui.window_height_px || 580}px`,
    "--cb-radius": `${ui.border_radius_px ?? 16}px`,
  };

  const isLeft = ui.position === "bottom-left";
  const launcherStyle = ui.launcher_style || "morphing_pill";

  const renderLauncherIcon = (size = 18) => {
    if (ui.logo_data_url && ui.logo_data_url.trim()) return renderLogo(size + 2);
    if (launcherIcon === "sparkle") return <Sparkles size={size} aria-hidden="true" />;
    if (launcherIcon === "bot") return <Bot size={size} aria-hidden="true" />;
    if (launcherIcon === "headset") return <Headphones size={size} aria-hidden="true" />;
    return <MessageSquare size={size} aria-hidden="true" />;
  };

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
      className={`pv-widget-anchor ${isLeft ? "pv-left" : "pv-right"} pv-bubble-${bubbleStyle} pv-input-${inputStyle} pv-send-${sendShape}`}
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
                    {msg.sender === "bot" && showBotAvatar && (
                      <div className="pv-msg-avatar" aria-hidden="true">
                        {renderLogo(16)}
                      </div>
                    )}
                    <div className="pv-msg-bubble">
                      {msg.sender === "bot" ? (
                        <FormattedPreviewMessage text={msg.text} formatting={ui.message_formatting} />
                      ) : (
                        <div className="pv-msg-text">{msg.text}</div>
                      )}
                      {msg.sender === "bot" &&
                        !(mergeMessageFormatting(ui.message_formatting).defer_tool_cards && msg.isStreaming) && (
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
        className={`pv-launcher pv-launcher-${launcherStyle} pv-launcher-shape-${launcherShape} ${
          ui.logo_data_url && ui.logo_data_url.trim() ? "has-logo" : ""
        } ${ui.launcher_pulse && !isOpen ? "pv-launcher-pulse" : ""} ${isOpen ? "is-open" : ""}`}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? "Close chat" : resolvedLauncherLabel}
      >
        {isOpen ? (
          <X size={20} aria-hidden="true" />
        ) : (
          <>
            <span className="pv-launcher-icon">
              {renderLauncherIcon(18)}
            </span>
            {(launcherShape === "pill" || (launcherShape === "circle" && launcherStyle !== "circle_only")) && (
              <span className="pv-launcher-label">
                {resolvedLauncherLabel}
              </span>
            )}
          </>
        )}
      </button>
    </div>
  );
}

