import React from 'react';
import { createRoot } from 'react-dom/client';
import ChatbotWidget from './components/ChatbotWidget';
import chatbotCss from './styles/ChatbotWidget.css?inline';

const HOST_ID = 'chatbot-widget-host';
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap';
const CAPTURED_SCRIPT = typeof document !== 'undefined' ? document.currentScript : null;

function resolveEmbedOptions() {
  if (typeof window === 'undefined') {
    return { botKey: '', apiUrl: 'http://localhost:8001' };
  }
  const cfg = window.CHATBOT_CONFIG && typeof window.CHATBOT_CONFIG === 'object' ? window.CHATBOT_CONFIG : {};
  const scriptEl =
    CAPTURED_SCRIPT ||
    (typeof document !== 'undefined'
      ? document.querySelector('script[data-bot-key], script[src*="chatbot-widget"]')
      : null);

  const botKey = String(
    cfg.botKey ||
      scriptEl?.getAttribute('data-bot-key') ||
      ''
  ).trim();

  let rawApi = String(
    cfg.apiUrl ||
      scriptEl?.getAttribute('data-api-url') ||
      window.CHATBOT_API_URL ||
      ''
  ).trim();

  if (!rawApi && scriptEl?.src) {
    try {
      rawApi = new URL(scriptEl.src, window.location.href).origin;
    } catch (_e) {}
  }
  if (!rawApi) {
    rawApi = botKey ? 'http://localhost:8002' : 'http://localhost:8001';
  }

  const apiUrl = rawApi.replace(/\/api(?:\/v1)?\/chat\/?$/, '').replace(/\/+$/, '');
  return { botKey, apiUrl };
}

function getUrls(apiUrl, botKey) {
  if (botKey) {
    const streamUrl = `${apiUrl}/api/v1/public/widget/${encodeURIComponent(botKey)}/chat/stream`;
    return { chatUrl: streamUrl, streamUrl };
  }
  const configured = typeof window !== 'undefined' ? window.CHATBOT_API_URL : null;
  if (configured) {
    const clean = configured.replace(/\/+$/, '');
    if (/\/api(?:\/v1)?\/chat$/.test(clean)) {
      return {
        chatUrl: clean,
        streamUrl: `${clean}/stream`,
      };
    }
    return {
      chatUrl: `${clean}/api/v1/chat`,
      streamUrl: `${clean}/api/v1/chat/stream`,
    };
  }
  return { chatUrl: `${apiUrl}/api/v1/chat`, streamUrl: `${apiUrl}/api/v1/chat/stream` };
}

function getSessionId(botKey) {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  const storageKey = botKey ? `chatbot_${botKey}_session_id` : 'chatbot_session_id';
  let sid = sessionStorage.getItem(storageKey);
  if (!sid) {
    let rawUuid;
    try {
      rawUuid = crypto.randomUUID();
    } catch (_e) {
      rawUuid = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
    }
    sid = `sess_${rawUuid}`;
    sessionStorage.setItem(storageKey, sid);
  }
  return sid;
}

async function sendMessage(query, roleId, language, onChunk, history = [], opts = {}) {
  const { apiUrl, botKey } = opts;
  const { chatUrl, streamUrl } = getUrls(apiUrl, botKey);
  const payload = {
    user_message: query,
    message: query,
    role: roleId || 'general',
    language: language || 'en',
    history: history || [],
    session_id: getSessionId(botKey),
  };

  let fullReply = '';
  let usedModel = '';
  let usedTools = [];
  let started = false;
  let streamError = '';

  try {
    const res = await fetch(streamUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.ok && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEvent = 'message';
      let sawDone = false;
      let finished = false;

      const handleLine = (line) => {
        const t = line.trim();
        if (t.startsWith('event:')) {
          currentEvent = t.slice(6).trim();
          if (currentEvent === 'done') sawDone = true;
          return;
        }
        if (!t.startsWith('data:')) return;
        const dataStr = t.slice(5).trim();
        if (!dataStr) return;
        try {
          const parsed = JSON.parse(dataStr);
          if (currentEvent === 'usage' || parsed.prompt_tokens !== undefined) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('chatbot:usage', { detail: parsed }));
            }
          }
          if (currentEvent === 'error' || parsed.error) {
            streamError = parsed.message || parsed.error || 'Stream error';
          }
          if (Array.isArray(parsed.tools)) {
            usedTools = Array.from(new Set([...usedTools, ...parsed.tools]));
          }
          if (parsed.model) usedModel = parsed.model;
          if (parsed.text) {
            started = true;
            fullReply += parsed.text;
            if (onChunk) onChunk(parsed.text, usedModel, usedTools);
          }
        } catch (_e) {}
        currentEvent = 'message';
        if (sawDone) finished = true;
      };

      while (!finished) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        lines.forEach(handleLine);
      }
      if (buffer) handleLine(buffer);
      if (finished) {
        try { await reader.cancel(); } catch (_e) {}
      }
      if (started) return { text: fullReply, model: usedModel, tools: usedTools };
    }
  } catch (err) {
    console.warn('Chatbot stream error:', err);
  }

  if (started && fullReply) return { text: fullReply, model: usedModel, tools: usedTools };
  if (botKey) {
    throw new Error(streamError || 'Unable to reach chatbot stream');
  }

  const fallback = await fetch(chatUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!fallback.ok) throw new Error(`HTTP ${fallback.status}`);
  const data = await fallback.json();
  const fbTools = Array.isArray(data.tools) ? data.tools : usedTools;
  if (onChunk && data.reply) onChunk(data.reply, data.model, fbTools);
  return { text: data.reply, model: data.model, tools: fbTools };
}

function ensureFont() {
  if (document.querySelector('link[data-chatbot-font]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  link.setAttribute('data-chatbot-font', '');
  document.head.appendChild(link);
}

function mount() {
  if (window.__chatbotWidgetMounted || document.getElementById(HOST_ID)) return;
  window.__chatbotWidgetMounted = true;

  ensureFont();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all: initial;';
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = chatbotCss;
  shadow.appendChild(style);

  const container = document.createElement('div');
  shadow.appendChild(container);

  const { botKey, apiUrl } = resolveEmbedOptions();

  createRoot(container).render(
    <ChatbotWidget
      initialOpen={false}
      initialScreen="home"
      botKey={botKey}
      apiBaseUrl={apiUrl}
      onSendMessage={(q, role, lang, onChunk, hist) =>
        sendMessage(q, role, lang, onChunk, hist, { apiUrl, botKey })
      }
    />
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
