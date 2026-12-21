import React, { useState, useRef, useEffect } from "react";
import { AppDownloadCard, SupportContactCard, SocialMediaCard } from "./ToolCards";
import {
  DEFAULT_MESSAGE_FORMATTING,
  mergeMessageFormatting,
  nextWordBoundaryIndex,
  parseFormattedSections,
  safeHttpUrl,
} from "../utils/messageFormatting";

const DEFAULT_PUBLIC_CONFIG = {
  bot_name: "Support AI Assistant",
  company_name: "Your Company",
  tagline: "Instant AI-powered support",
  welcome_message: "Hi! How can I help you today?",
  placeholder_text: "Ask a question...",
  suggested_questions: [],
  faq_items: [],
  max_message_length: 400,
  ui: {
    primary_color: "#1D4ED8",
    accent_color: "#10B981",
    bg_color: "#FFFFFF",
    surface_color: "#F8FAFC",
    text_color: "#0F172A",
    logo_data_url: "",
    launcher_text: "Ask Support AI",
    launcher_style: "morphing_pill",
    position: "bottom-right",
    enable_roles: false,
    show_role_selector: true,
    size_preset: "standard",
    window_width_px: 380,
    window_height_px: 580,
    border_radius_px: 16,
    bubble_style: "filled",
    user_bubble_bg: "",
    user_bubble_text: "",
    bot_bubble_bg: "",
    bot_bubble_text: "",
    bubble_radius: 14,
    font_family: "inter",
    font_size: "14",
    show_bot_avatar: true,
    launcher_shape: "circle",
    launcher_label: "",
    launcher_icon: "chat",
    launcher_pulse: false,
    logo_fit: "cover",
    logo_position: "center",
    logo_shape: "circle",
    logo_bg: "transparent",
    card_radius: 12,
    card_border_width: 1,
    card_border_style: "solid",
    card_border_color: "",
    tool_card_bg: "",
    tool_card_text: "",
    tool_card_muted_text: "",
    tool_card_border_color: "",
    tool_card_border_width: 1,
    tool_card_radius: 12,
    tool_card_accent: "",
    tool_card_button_text: "",
    tool_card_shadow: "none",
    input_style: "outlined",
    input_bg: "",
    input_text: "",
    input_placeholder_color: "",
    input_border_width: 1,
    input_border_color: "",
    input_focus_color: "",
    input_radius: 14,
    input_container_bg: "",
    input_container_border_top: true,
    send_button_shape: "rounded_square",
    send_button_bg: "",
    send_button_icon_color: "",
    message_formatting: DEFAULT_MESSAGE_FORMATTING,
  },
  roles: [
    {
      id: "general",
      label: "General Support",
      subtitle: "General inquiries and support",
      is_default: true,
    },
  ],
  default_role: "general",
};

const ChatSparkleLogo = ({ size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    <path d="M12 7l1 2.5L15.5 10.5 13 11.5 12 14l-1-2.5-2.5-1 2.5-1L12 7z" fill="currentColor" stroke="none" />
  </svg>
);

const BotAvatarLogo = ({ logoUrl, alt, size = 24 }) => {
  if (logoUrl && logoUrl.trim()) {
    return (
      <img
        src={logoUrl}
        alt={alt || "Assistant"}
        className="bm-bot-logo-img"
        style={{ width: size, height: size }}
      />
    );
  }
  return <ChatSparkleLogo size={size} />;
};

const FaqItemIcon = ({ index }) => {
  const variant = index % 4;
  const props = {
    width: 15,
    height: 15,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "2",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
  };
  if (variant === 0) {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="10" />
        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    );
  }
  if (variant === 1) {
    return (
      <svg {...props}>
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
    );
  }
  if (variant === 2) {
    return (
      <svg {...props}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
};

const FaqChevronIcon = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="bm-faq-item-chevron"
    aria-hidden="true"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

const SparkleIcon = ({ size = 14, color = "currentColor", className = "" }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={color}
    className={className}
    style={{ display: "inline-block", flexShrink: 0 }}
    aria-hidden="true"
  >
    <path d="M12 0L14.59 9.41L24 12L14.59 14.59L12 24L9.41 14.59L0 12L9.41 9.41L12 0Z" />
  </svg>
);

const ExternalLinkIcon = ({ size = 11 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0, marginLeft: 2 }}
  >
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

const renderMarkdownInline = (text, richLinks = true) => {
  if (!text) return null;

  const linkRegex = /\[([^\]]+)\]\(([^\s)]+)\)/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = linkRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", content: text.slice(lastIndex, match.index) });
    }
    const safeUrl = safeHttpUrl(match[2]);
    if (safeUrl) {
      parts.push({ type: "link", label: match[1], url: safeUrl });
    } else {
      parts.push({ type: "text", content: match[1] });
    }
    lastIndex = linkRegex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push({ type: "text", content: text.slice(lastIndex) });
  }

  const parseBoldAndUrls = (str, keyPrefix) => {
    const boldTokens = str.split(/(\*\*[^*]+\*\*)/g);
    return boldTokens.map((token, idx) => {
      if (token.startsWith("**") && token.endsWith("**")) {
        return <strong key={`${keyPrefix}-b-${idx}`}>{token.slice(2, -2)}</strong>;
      }
      const urlTokens = token.split(/(https?:\/\/[^\s<]+)/g);
      if (urlTokens.length > 1) {
        return urlTokens.map((u, uIdx) => {
          const safeU = /^https?:\/\//.test(u) ? safeHttpUrl(u.replace(/[.,;)]+$/, "")) : null;
          if (safeU) {
            return (
              <a
                key={`${keyPrefix}-u-${uIdx}`}
                href={safeU}
                target="_blank"
                rel="noopener noreferrer"
                className={richLinks ? "bm-msg-link" : "bm-msg-link-plain"}
              >
                {safeU} {richLinks && <ExternalLinkIcon size={11} />}
              </a>
            );
          }
          return u;
        });
      }
      return token;
    });
  };

  return parts.map((part, pIdx) => {
    if (part.type === "link") {
      return (
        <a
          key={`link-${pIdx}`}
          href={part.url}
          target="_blank"
          rel="noopener noreferrer"
          className={richLinks ? "bm-msg-link" : "bm-msg-link-plain"}
        >
          {part.label} {richLinks && <ExternalLinkIcon size={11} />}
        </a>
      );
    }
    return parseBoldAndUrls(part.content, `p-${pIdx}`);
  });
};

const SectionBadgeIcon = ({ type, accentColor }) => {
  if (type === "sparkle") return <SparkleIcon size={12} color={accentColor || "var(--cb-primary)"} />;
  if (type === "dot") return <span className="bm-sec-dot" aria-hidden="true" style={accentColor ? { background: accentColor } : undefined} />;
  if (type === "chevron") return <span className="bm-sec-chevron" aria-hidden="true" style={accentColor ? { color: accentColor } : undefined}>›</span>;
  if (type === "bar") return <span className="bm-sec-bar" aria-hidden="true" style={accentColor ? { background: accentColor } : undefined} />;
  return null;
};

const FormattedBotMessage = ({
  text,
  tools = [],
  toolsData = null,
  companyName = "",
  formatting = null,
  isStreaming = false,
}) => {
  if (!text) return null;

  const fmt = mergeMessageFormatting(formatting);
  const toolSet = new Set(Array.isArray(tools) ? tools : []);
  const shouldHideCards = fmt.defer_tool_cards && isStreaming;
  const showAppCard =
    !shouldHideCards &&
    Boolean(toolsData?.app_links?.enabled) &&
    (toolSet.has("get_app_links") || /download\s+(?:the\s+)?app|app\s+links?|web\s+portal/i.test(text));
  const showSupportCard =
    !shouldHideCards &&
    Boolean(toolsData?.contact_support?.enabled) &&
    (toolSet.has("contact_support") || /helpline|contacts?(?:\s+(?:support|us))?|support\s+(?:email|phone|hours)/i.test(text));
  const showSocialCard =
    !shouldHideCards &&
    Boolean(toolsData?.social_media?.enabled) &&
    (toolSet.has("get_social_media") || /socials?(?:\s*(?:media|channels?|links?))?|facebook|instagram|linkedin|youtube/i.test(text));

  const sections = parseFormattedSections(text, fmt);
  const accentColor = (fmt.accent_badge_color || "").trim() || undefined;
  const badgeStyle = accentColor ? { background: accentColor } : undefined;
  const textAccentStyle = accentColor ? { color: accentColor } : undefined;
  const isCompact = fmt.preset === "compact";
  const isCleanMinimal = fmt.preset === "clean_minimal";
  const isEditorial = fmt.preset === "clean_editorial";

  return (
    <div
      className={`bm-structured-response ${isCompact ? "is-compact" : ""} ${
        isEditorial ? "is-editorial" : ""
      } ${
        fmt.soft_fade_animation ? "bm-msg-fade" : ""
      }`}
      style={accentColor ? { "--cb-msg-accent": accentColor } : undefined}
    >
      {sections.map((sec, secIdx) => (
        <div
          key={`sec-${secIdx}`}
          className={`bm-msg-section-block ${
            fmt.dashed_section_dividers && secIdx > 0 ? "is-dashed" : ""
          }`}
        >
          {sec.title && (
            <div className="bm-msg-section-title">
              <SectionBadgeIcon type={fmt.section_icon} accentColor={accentColor} />
              <span>{sec.title}</span>
            </div>
          )}

          {sec.blocks.map((blk, bIdx) => {
            if (blk.type === "table") {
              return (
                <div key={`tbl-${bIdx}`} className="bm-msg-table-wrap">
                  <table className="bm-msg-table">
                    <thead>
                      <tr>
                        {blk.headers.map((h, hi) => (
                          <th key={hi}>{renderMarkdownInline(h, fmt.rich_links)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {blk.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci}>{renderMarkdownInline(cell, fmt.rich_links)}</td>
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
                <div key={`step-${st.number}-${sIdx}`} className="bm-msg-step-card">
                  <span className="bm-step-num" style={badgeStyle}>
                    {st.number}
                  </span>
                  <div className="bm-step-body">
                    <strong>{st.title}</strong>
                    {st.description && <span>{renderMarkdownInline(st.description, fmt.rich_links)}</span>}
                    {st.subBullets && st.subBullets.length > 0 && (
                      <div className="bm-step-subbullets">
                        {st.subBullets.map((sb, sbIdx) => (
                          <div key={sbIdx} className="bm-msg-bullet-item">
                            <span className="bm-bullet-dot">•</span>
                            <span>{renderMarkdownInline(sb, fmt.rich_links)}</span>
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
                <div key={`olist-${bIdx}`} className="bm-msg-ordered-list">
                  {blk.items.map((st, sIdx) => (
                    <div key={`ol-${st.number}-${sIdx}`} className="bm-msg-ordered-item">
                      <span className="bm-ordered-num" style={fmt.accent_badge_color ? { color: fmt.accent_badge_color } : undefined}>
                        {st.number}.
                      </span>
                      <div className="bm-ordered-body">
                        {st.title && <strong>{st.title}{st.description ? ": " : ""}</strong>}
                        {st.description && <span>{renderMarkdownInline(st.description, fmt.rich_links)}</span>}
                        {st.subBullets && st.subBullets.length > 0 && (
                          <div className="bm-step-subbullets">
                            {st.subBullets.map((sb, sbIdx) => (
                              <div
                                key={sbIdx}
                                className={
                                  fmt.enable_bullet_cards && !isCleanMinimal
                                    ? "bm-msg-bullet-item"
                                    : "bm-msg-bullet-plain"
                                }
                              >
                                <span className="bm-bullet-dot" style={textAccentStyle}>•</span>
                                <span>{renderMarkdownInline(sb, fmt.rich_links)}</span>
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
                  className={useCard ? "bm-msg-bullet-item" : "bm-msg-bullet-plain"}
                >
                  <span className="bm-bullet-dot" style={textAccentStyle}>•</span>
                  <span>{renderMarkdownInline(item, fmt.rich_links)}</span>
                </div>
              ));
            }
            if (blk.type === "heading") {
              return (
                <div key={`h-${bIdx}`} className="bm-msg-section-title">
                  <SectionBadgeIcon type={fmt.section_icon} accentColor={accentColor} />
                  <span>{renderMarkdownInline(blk.text, fmt.rich_links)}</span>
                </div>
              );
            }
            return (
              <p key={`p-${bIdx}`} className="bm-msg-paragraph">
                {renderMarkdownInline(blk.text, fmt.rich_links)}
              </p>
            );
          })}
        </div>
      ))}

      {showAppCard && (
        <AppDownloadCard
          items={toolsData?.app_links?.items || []}
          companyName={companyName}
        />
      )}

      {showSupportCard && (
        <SupportContactCard
          contact={toolsData?.contact_support || {}}
          companyName={companyName}
        />
      )}

      {showSocialCard && (
        <SocialMediaCard
          links={toolsData?.social_media?.links || {}}
          companyName={companyName}
        />
      )}
    </div>
  );
};

function resolveApiBaseUrl(explicitBase) {
  if (explicitBase) return explicitBase.replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.CHATBOT_API_URL) {
    return window.CHATBOT_API_URL.replace(/\/api(?:\/v1)?\/chat\/?$/, "").replace(/\/+$/, "");
  }
  return "http://localhost:8001";
}

function buildInitialChatsMap(roles, savedChats = {}) {
  const map = { ...(savedChats && typeof savedChats === "object" ? savedChats : {}) };
  for (const r of roles) {
    map[r.id] = Array.isArray(savedChats?.[r.id]) ? savedChats[r.id] : [];
  }
  return map;
}

export function ChatbotWidget({
  initialOpen = true,
  initialScreen = "home",
  onSendMessage,
  botKey = "",
  apiBaseUrl = null,
  publicConfig = null,
  toolsData: initialToolsData = null,
}) {
  const roleStorageKey = botKey ? `chatbot_${botKey}_role` : "chatbot_active_role";
  const chatsStorageKey = botKey ? `chatbot_${botKey}_chats` : "chatbot_chats_by_role";
  const [config, setConfig] = useState(publicConfig || DEFAULT_PUBLIC_CONFIG);
  const [toolsData, setToolsData] = useState(initialToolsData || null);

  const roles =
    Array.isArray(config.roles) && config.roles.length > 0
      ? config.roles
      : DEFAULT_PUBLIC_CONFIG.roles;
  const ui = { ...DEFAULT_PUBLIC_CONFIG.ui, ...(config.ui || {}) };
  const defaultRoleId =
    config.default_role ||
    roles.find((r) => r.is_default)?.id ||
    roles[0].id;
  const showRoleSelector = Boolean(ui.enable_roles && ui.show_role_selector && roles.length > 1);

  const [isOpen, setIsOpen] = useState(initialOpen);
  const [screen, setScreen] = useState(initialScreen);
  const [showFaqModal, setShowFaqModal] = useState(false);
  const [language] = useState("EN");
  const [inputValue, setInputValue] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [isTeaserActive, setIsTeaserActive] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(Boolean(publicConfig));

  const [activeRole, setActiveRole] = useState(() => {
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        const saved = sessionStorage.getItem(roleStorageKey);
        if (saved && saved.trim()) {
          return saved.trim().toLowerCase();
        }
      } catch (_e) {}
    }
    return defaultRoleId;
  });

  const [chats, setChats] = useState(() => {
    let parsed = {};
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        const saved = sessionStorage.getItem(chatsStorageKey);
        if (saved) {
          const obj = JSON.parse(saved);
          if (obj && typeof obj === "object") parsed = obj;
        }
      } catch (_e) {}
    }
    return buildInitialChatsMap(roles, parsed);
  });

  // Fetch public config and tools data on mount
  useEffect(() => {
    if (publicConfig) {
      if (publicConfig.tools && typeof publicConfig.tools === "object") {
        setToolsData(publicConfig.tools);
      }
      return;
    }
    let cancelled = false;
    const base = resolveApiBaseUrl(apiBaseUrl);

    async function loadConfig() {
      const configUrl = botKey
        ? `${base}/api/v1/public/widget/${encodeURIComponent(botKey)}/config`
        : `${base}/api/v1/public/config`;
      try {
        const res = await fetch(configUrl);
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data && typeof data === "object") {
            setConfig((prev) => ({
              ...prev,
              ...data,
              ui: { ...prev.ui, ...(data.ui || {}) },
              roles: Array.isArray(data.roles) && data.roles.length > 0 ? data.roles : prev.roles,
            }));
            if (data.tools && typeof data.tools === "object") {
              setToolsData(data.tools);
            }
          }
        }
      } catch (err) {
        console.warn("Could not fetch public config, using defaults:", err);
      } finally {
        if (!cancelled) setConfigLoaded(true);
      }

      if (!botKey) {
        try {
          const tRes = await fetch(`${base}/api/v1/public/tools-data`);
          if (tRes.ok) {
            const tData = await tRes.json();
            if (!cancelled && tData && typeof tData === "object") {
              setToolsData(tData);
            }
          }
        } catch (_err) {}
      }
    }

    loadConfig();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, botKey, publicConfig]);

  // Sync chats map & activeRole whenever config.roles updates
  useEffect(() => {
    if (!configLoaded) return;
    const validIds = new Set(roles.map((r) => r.id));
    setChats((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const r of roles) {
        if (!Array.isArray(next[r.id])) {
          next[r.id] = [];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (!validIds.has(activeRole)) {
      setActiveRole(defaultRoleId);
    }
    if (!hasInteracted && initialScreen === "home" && screen === "chat") {
      setScreen("home");
    }
  }, [configLoaded, roles, defaultRoleId, activeRole, screen, hasInteracted, initialScreen]);

  // Persist chats and activeRole to sessionStorage
  useEffect(() => {
    if (!configLoaded) return;
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        sessionStorage.setItem(chatsStorageKey, JSON.stringify(chats));
        sessionStorage.setItem(roleStorageKey, activeRole);
      } catch (_e) {}
    }
  }, [configLoaded, chats, activeRole, chatsStorageKey, roleStorageKey]);

  const currentRoleKey = roles.some((r) => r.id === activeRole)
    ? activeRole
    : defaultRoleId;
  const selectedRole = roles.find((r) => r.id === currentRoleKey) || roles[0];

  const getInitialRoleMessage = (roleId) => {
    const roleObj = roles.find((r) => r.id === roleId);
    const baseWelcome = config.welcome_message || DEFAULT_PUBLIC_CONFIG.welcome_message;
    const text =
      roleObj && roles.length > 1 && !roleObj.is_default
        ? `${baseWelcome} (${roleObj.label})`
        : baseWelcome;
    const now = new Date();
    return {
      id: `welcome-${roleId}`,
      sender: "bot",
      text,
      time: now.toTimeString().slice(0, 5),
    };
  };

  const rawRoleMessages = chats[currentRoleKey] || [];
  const messages =
    rawRoleMessages.length > 0
      ? rawRoleMessages
      : [getInitialRoleMessage(currentRoleKey)];

  // Smart Trigger: Auto-expand teaser when chat is closed (only in morphing_pill mode)
  useEffect(() => {
    if (isOpen || hasInteracted || ui.launcher_style !== "morphing_pill") {
      setIsTeaserActive(false);
      return;
    }

    let collapseTimer = null;
    const initialTimer = setTimeout(() => {
      setIsTeaserActive(true);
      collapseTimer = setTimeout(() => setIsTeaserActive(false), 4000);
    }, 2000);

    const periodicTimer = setInterval(() => {
      setIsTeaserActive(true);
      collapseTimer = setTimeout(() => setIsTeaserActive(false), 4000);
    }, 15000);

    return () => {
      clearTimeout(initialTimer);
      if (collapseTimer) clearTimeout(collapseTimer);
      clearInterval(periodicTimer);
    };
  }, [isOpen, hasInteracted, ui.launcher_style]);

  const chatEndRef = useRef(null);
  const rafRef = useRef(null);
  const revealGenRef = useRef(0);
  const maxChars = Number(config.max_message_length) || 400;

  useEffect(() => {
    if (screen !== "chat" && rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      revealGenRef.current += 1;
    }
  }, [screen]);

  useEffect(() => {
    return () => {
      revealGenRef.current += 1;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (screen === "chat" && isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, screen, isOpen, isTyping]);

  const getCurrentTime = () => new Date().toTimeString().slice(0, 5);

  const handleSelectRole = (role) => {
    const roleId = role.id;
    setHasInteracted(true);
    setActiveRole(roleId);
    setScreen("chat");

    setChats((prev) => {
      const existing = prev[roleId] || [];
      if (existing.length > 0) return prev;
      return {
        ...prev,
        [roleId]: [getInitialRoleMessage(roleId)],
      };
    });
  };

  const handleSwitchRole = () => {
    setScreen("home");
  };

  const sendText = async (rawText) => {
    const trimmed = (rawText || "").trim();
    if (!trimmed) return;
    setHasInteracted(true);
    setShowFaqModal(false);

    const targetRole = screen === "home" ? defaultRoleId : currentRoleKey;

    if (screen === "home") {
      setActiveRole(defaultRoleId);
      setScreen("chat");
    }

    const userMsg = {
      id: `user-${Date.now()}`,
      sender: "user",
      text: trimmed,
      time: getCurrentTime(),
    };

    const currentThread =
      chats[targetRole] && chats[targetRole].length > 0
        ? chats[targetRole]
        : [getInitialRoleMessage(targetRole)];

    const updatedThread = [...currentThread, userMsg];

    setChats((prev) => ({
      ...prev,
      [targetRole]: updatedThread,
    }));
    setInputValue("");
    setIsTyping(true);

    const botMsgId = `bot-${Date.now()}`;
    let targetText = "";
    let displayedText = "";
    let botMsgCreated = false;
    let detectedModel = "";
    let detectedTools = [];
    let isDone = false;
    const fmt = mergeMessageFormatting(ui.message_formatting);
    const activeRevealGen = ++revealGenRef.current;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const updateBotMessage = (text, model, tools, streamingFlag) => {
      if (!botMsgCreated) {
        botMsgCreated = true;
        setIsTyping(false);
      }
      setChats((prev) => {
        const thread = prev[targetRole] || updatedThread;
        const exists = thread.some((msg) => msg.id === botMsgId);
        if (!exists) {
          return {
            ...prev,
            [targetRole]: [
              ...thread,
              {
                id: botMsgId,
                sender: "bot",
                text,
                time: getCurrentTime(),
                model,
                tools,
                isStreaming: streamingFlag,
              },
            ],
          };
        }
        return {
          ...prev,
          [targetRole]: thread.map((msg) =>
            msg.id === botMsgId ? { ...msg, text, model, tools, isStreaming: streamingFlag } : msg
          ),
        };
      });
    };

    const stepReveal = () => {
      if (revealGenRef.current !== activeRevealGen) {
        rafRef.current = null;
        return;
      }
      if (displayedText.length < targetText.length) {
        const nextIdx = nextWordBoundaryIndex(targetText, displayedText.length);
        displayedText = targetText.slice(0, nextIdx);
        updateBotMessage(displayedText, detectedModel, detectedTools, true);
        rafRef.current = requestAnimationFrame(stepReveal);
      } else if (!isDone) {
        rafRef.current = requestAnimationFrame(stepReveal);
      } else {
        rafRef.current = null;
        updateBotMessage(targetText, detectedModel, detectedTools, false);
        setIsTyping(false);
      }
    };

    const handleChunk = (token, chunkModel, chunkTools) => {
      if (!token || revealGenRef.current !== activeRevealGen) return;
      setIsTyping(false);
      targetText += token;
      if (chunkModel) detectedModel = chunkModel;
      if (Array.isArray(chunkTools) && chunkTools.length > 0) {
        detectedTools = Array.from(new Set([...detectedTools, ...chunkTools]));
      }
      if (!fmt.smooth_reveal) {
        displayedText = targetText;
        updateBotMessage(displayedText, detectedModel, detectedTools, true);
        return;
      }
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(stepReveal);
      }
    };

    try {
      let replyResult;
      const apiHistory = currentThread.slice(-8).map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text || "",
      }));

      if (onSendMessage) {
        replyResult = await onSendMessage(trimmed, targetRole, language, handleChunk, apiHistory);
      } else {
        await new Promise((res) => setTimeout(res, 250));
        const demoReply = `Thank you for reaching out to ${config.company_name}. Please connect the backend API to enable live responses.`;
        for (let i = 0; i < demoReply.length; i += 5) {
          handleChunk(demoReply.slice(i, i + 5));
          await new Promise((res) => setTimeout(res, 15));
        }
      }

      isDone = true;
      const replyText = typeof replyResult === "object" ? replyResult.text : replyResult;
      const replyModel =
        typeof replyResult === "object" && replyResult.model ? replyResult.model : detectedModel;
      const replyTools =
        typeof replyResult === "object" && Array.isArray(replyResult.tools)
          ? replyResult.tools
          : detectedTools;

      if (replyText && replyText.length > targetText.length) {
        targetText = replyText;
      }
      if (replyModel) detectedModel = replyModel;
      if (replyTools.length > 0) detectedTools = replyTools;

      if (!fmt.smooth_reveal) {
        displayedText = targetText;
        updateBotMessage(targetText, detectedModel, detectedTools, false);
      } else if (!rafRef.current && displayedText.length < targetText.length) {
        rafRef.current = requestAnimationFrame(stepReveal);
      }
    } catch (_err) {
      if (!botMsgCreated) {
        setChats((prev) => {
          const thread = prev[targetRole] || updatedThread;
          return {
            ...prev,
            [targetRole]: [
              ...thread,
              {
                id: `err-${Date.now()}`,
                sender: "bot",
                text: `Connection issue while reaching ${config.bot_name}. Please try again in a moment.`,
                time: getCurrentTime(),
              },
            ],
          };
        });
      }
    } finally {
      isDone = true;
      setIsTyping(false);
    }
  };

  const handleSend = async (e) => {
    if (e) e.preventDefault();
    await sendText(inputValue);
  };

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
  const resolvedLauncherLabel = (ui.launcher_label || ui.launcher_text || config.bot_name || "Ask Support AI").trim();
  const logoShapeRadius =
    ui.logo_shape === "square" ? "2px" : ui.logo_shape === "rounded_square" ? "8px" : "999px";
  const toolShadows = {
    none: "none",
    sm: "0 2px 8px rgba(15, 23, 42, 0.08)",
    md: "0 8px 20px rgba(15, 23, 42, 0.14)",
  };
  const inputStyle = ui.input_style || "outlined";
  const sendShape = ui.send_button_shape || "rounded_square";

  const rootStyle = {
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

  const roleFilteredFaqs = (Array.isArray(config.faq_items) ? config.faq_items : [])
    .filter((f) => {
      const q = String(f?.question || "").trim();
      if (!q) return false;
      if (!showRoleSelector) return true;
      const r = String(f?.role || "all").trim().toLowerCase();
      return r === "all" || r === currentRoleKey.toLowerCase();
    })
    .map((f) => String(f.question).trim());

  const cleanedSuggested = Array.isArray(config.suggested_questions)
    ? config.suggested_questions.map((q) => String(q || "").trim()).filter(Boolean).slice(0, 4)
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

  const positionClass = ui.position === "bottom-left" ? "bm-pos-left" : "bm-pos-right";
  const launcherStyleClass =
    ui.launcher_style === "circle_only"
      ? "bm-launcher-circle"
      : ui.launcher_style === "pill_static"
      ? "bm-launcher-pill-static"
      : "bm-launcher-morphing";

  const botInitials = (config.bot_name || "AI")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");

  return (
    <div className={`bm-widget-root ${positionClass} bm-bubble-${bubbleStyle} bm-input-${inputStyle} bm-send-${sendShape}`} style={rootStyle}>
      {isOpen && (
        <div className="bm-widget-container" role="dialog" aria-label={config.bot_name}>
          <div className={`bm-header ${screen === "home" ? "bm-header-home" : "bm-header-chat"}`}>
            <div className="bm-header-top">
              <div className="bm-bot-identity">
                <div className="bm-bot-avatar">
                  <BotAvatarLogo logoUrl={ui.logo_data_url} alt={config.bot_name} size={28} />
                  <span className="bm-status-dot" />
                </div>
                <div>
                  <span className="bm-bot-name">{config.bot_name}</span>
                  {screen === "chat" && showRoleSelector && (
                    <div className="bm-header-role-subtitle">{selectedRole.label}</div>
                  )}
                  {screen === "home" && config.tagline && (
                    <div className="bm-header-role-subtitle">{config.tagline}</div>
                  )}
                </div>
              </div>

              <div className="bm-header-controls">
                {screen === "chat" && (
                  <button
                    type="button"
                    className="bm-close-hdr-btn"
                    onClick={() => {
                      setHasInteracted(true);
                      setShowFaqModal(false);
                      setScreen("home");
                    }}
                    title={showRoleSelector ? "Switch Role" : "Back to Home"}
                    aria-label="Back to Home"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                  </button>
                )}
                <button
                  type="button"
                  className="bm-close-hdr-btn"
                  onClick={() => setIsOpen(false)}
                  aria-label={`Close ${config.bot_name}`}
                >
                  ✕
                </button>
              </div>
            </div>

            {screen === "chat" && showRoleSelector && (
              <div className="bm-active-role-bar">
                <div className="bm-role-nav-pills">
                  {roles.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`bm-role-nav-pill ${currentRoleKey === r.id ? "active" : ""}`}
                      onClick={() => {
                        setActiveRole(r.id);
                        setChats((prev) => {
                          if (prev[r.id] && prev[r.id].length > 0) return prev;
                          return {
                            ...prev,
                            [r.id]: [getInitialRoleMessage(r.id)],
                          };
                        });
                      }}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <span
                  className="bm-header-change-role-link"
                  onClick={handleSwitchRole}
                  title="Return to role selection"
                >
                  ‹ Change Role
                </span>
              </div>
            )}
          </div>

          <div className="bm-stage">
            {screen === "home" ? (
              <div className="bm-body-home">
              <div className="bm-welcome-card">
                <div className="bm-welcome-top">
                  <div className="bm-badge-bm">
                    {ui.logo_data_url ? (
                      <BotAvatarLogo logoUrl={ui.logo_data_url} alt={config.bot_name} size={24} />
                    ) : (
                      botInitials || "AI"
                    )}
                  </div>
                  <div className="bm-welcome-title">{config.welcome_message}</div>
                </div>
                {config.tagline && <div className="bm-welcome-sub">{config.tagline}</div>}
              </div>

              {showRoleSelector ? (
                <>
                  <div className="bm-section-label">
                    <span>CHOOSE YOUR ROLE</span>
                  </div>

                  <div className="bm-role-list">
                    {roles.map((role) => (
                      <div
                        key={role.id}
                        className="bm-role-card"
                        onClick={() => handleSelectRole(role)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            handleSelectRole(role);
                          }
                        }}
                      >
                        <div className="bm-role-icon icon-generic">
                          <ChatSparkleLogo size={18} />
                        </div>
                        <div className="bm-role-info">
                          <div className="bm-role-head">
                            <span className="bm-role-name">{role.label}</span>
                            <span className="bm-role-cta">Chat →</span>
                          </div>
                          {role.subtitle && <div className="bm-role-desc">{role.subtitle}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="bm-section-label bm-section-head">
                    <span>FREQUENTLY ASKED QUESTIONS</span>
                    <span className="bm-section-hint">Tap to ask</span>
                  </div>

                  <div className="bm-role-list">
                    {faqQuestions.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="bm-faq-item-card"
                        onClick={() => {
                          setHasInteracted(true);
                          sendText(q);
                        }}
                      >
                        <span className="bm-faq-item-icon">
                          <FaqItemIcon index={idx} />
                        </span>
                        <span className="bm-faq-item-content">
                          <span className="bm-faq-item-q">{q}</span>
                        </span>
                        <FaqChevronIcon />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className={`bm-body-chat ${showFaqModal ? "is-blurred" : ""}`}>
              {messages.map((msg) =>
                msg.sender === "bot" ? (
                  <div key={msg.id} className="bm-msg-row bm-bot">
                    {showBotAvatar && (
                      <div className="bm-msg-avatar">
                        <BotAvatarLogo logoUrl={ui.logo_data_url} alt={config.bot_name} size={18} />
                      </div>
                    )}
                    <div className="bm-msg-bubble">
                      <FormattedBotMessage
                        text={msg.text}
                        tools={msg.tools}
                        toolsData={toolsData}
                        companyName={config.company_name}
                        formatting={ui.message_formatting}
                        isStreaming={Boolean(msg.isStreaming)}
                      />
                      <div className="bm-msg-meta-row">
                        <span className="bm-msg-time">{msg.time}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="bm-msg-row bm-user">
                    <div className="bm-msg-bubble">
                      <p className="bm-msg-paragraph">{msg.text}</p>
                      <div className="bm-msg-meta-row">
                        <span className="bm-msg-time">{msg.time}</span>
                      </div>
                    </div>
                  </div>
                )
              )}

              {isTyping && (
                <div className="bm-msg-row bm-bot">
                  <div className="bm-msg-avatar">
                    <BotAvatarLogo logoUrl={ui.logo_data_url} alt={config.bot_name} size={18} />
                  </div>
                  <div className="bm-msg-bubble bm-typing-bubble">
                    <span className="bm-dot" />
                    <span className="bm-dot" />
                    <span className="bm-dot" />
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          )}

            {screen === "chat" && showFaqModal && faqQuestions.length > 0 && (
              <div className="bm-faq-popover" role="dialog" aria-label="Frequently Asked Questions">
                <div className="bm-faq-popover-head">
                  <span>FREQUENTLY ASKED QUESTIONS</span>
                  <button
                    type="button"
                    className="bm-faq-popover-close"
                    onClick={() => setShowFaqModal(false)}
                    aria-label="Close FAQs"
                  >
                    ✕
                  </button>
                </div>
                <div className="bm-faq-popover-list">
                  {faqQuestions.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="bm-role-card"
                      onClick={() => {
                        setHasInteracted(true);
                        sendText(q);
                      }}
                    >
                      <div className="bm-role-icon icon-generic">
                        <ChatSparkleLogo size={16} />
                      </div>
                      <div className="bm-role-info">
                        <div className="bm-role-head">
                          <span className="bm-role-name">{q}</span>
                          <span className="bm-role-cta">Ask →</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {screen === "chat" &&
            rawRoleMessages.length === 0 &&
            !showRoleSelector &&
            cleanedSuggested.length > 0 && (
              <div className="bm-suggested-chips">
                {cleanedSuggested.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="bm-suggested-chip"
                    onClick={() => sendText(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

          <div className="bm-footer">
            <form className="bm-input-row" onSubmit={handleSend}>
              {screen === "chat" && faqQuestions.length > 0 && (
                <button
                  type="button"
                  className={`bm-faq-btn ${showFaqModal ? "active" : ""}`}
                  onClick={() => setShowFaqModal((prev) => !prev)}
                  title="Quick FAQs"
                  aria-label="Toggle Quick FAQs"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                  <span>FAQs</span>
                </button>
              )}
              <div className="bm-input-box">
                <input
                  type="text"
                  maxLength={maxChars}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={config.placeholder_text || "Ask a question..."}
                />
              </div>
              <button
                type="submit"
                className={`bm-send-btn ${
                  inputValue.trim().length > 0 || screen === "chat" ? "bm-send-active" : ""
                }`}
                aria-label="Send message"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`bm-launcher-btn ${launcherStyleClass} bm-launcher-shape-${launcherShape} ${
          ui.logo_data_url && ui.logo_data_url.trim() ? "has-logo" : ""
        } ${ui.launcher_pulse && !isOpen ? "bm-launcher-pulse" : ""} ${
          isOpen ? "is-open" : ""
        } ${isTeaserActive ? "is-expanded" : ""}`}
        onClick={() => {
          setHasInteracted(true);
          setIsOpen((prev) => !prev);
        }}
        onMouseEnter={() => setHasInteracted(true)}
        onFocus={() => setHasInteracted(true)}
        aria-label={isOpen ? `Close ${config.bot_name}` : resolvedLauncherLabel}
        title={resolvedLauncherLabel}
      >
        {isOpen ? (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        ) : (
          <>
            <span className="bm-launcher-icon-wrap">
              {ui.logo_data_url ? (
                <span className="bm-launcher-logo-clip">
                  <BotAvatarLogo logoUrl={ui.logo_data_url} alt={config.bot_name} size={26} />
                </span>
              ) : launcherIcon === "sparkle" ? (
                <SparkleIcon size={22} color="#FFFFFF" />
              ) : launcherIcon === "bot" ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="11" width="18" height="10" rx="2" />
                  <circle cx="12" cy="5" r="2" />
                  <path d="M12 7v4" />
                  <line x1="8" y1="16" x2="8" y2="16" />
                  <line x1="16" y1="16" x2="16" y2="16" />
                </svg>
              ) : launcherIcon === "headset" ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                  <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              )}
              <span className="bm-launcher-badge-dot" title="AI Assistant Online" />
            </span>
            {(launcherShape === "pill" || launcherShape === "circle") && (
              <span className="bm-launcher-label">
                <span className="bm-launcher-text">{resolvedLauncherLabel}</span>
                <SparkleIcon size={14} color="var(--cb-accent)" className="bm-launcher-sparkle" />
              </span>
            )}
          </>
        )}
      </button>
    </div>
  );
}

export default ChatbotWidget;
