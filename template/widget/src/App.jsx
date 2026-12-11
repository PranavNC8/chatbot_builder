import React, { useState } from "react";
import ChatbotWidget from "./components/ChatbotWidget";
import DevUsageTracker from "./components/DevUsageTracker";

function getSessionId() {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  let sid = sessionStorage.getItem("chatbot_session_id");
  if (!sid) {
    try {
      sid = crypto.randomUUID();
    } catch (_e) {
      sid = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
    }
    sessionStorage.setItem("chatbot_session_id", sid);
  }
  return sid;
}

function getBaseApiUrl() {
  if (typeof window !== "undefined" && window.CHATBOT_API_URL) {
    return window.CHATBOT_API_URL.replace(/\/api(?:\/v1)?\/chat\/?$/, "").replace(/\/+$/, "");
  }
  return "http://localhost:8001";
}

export default function App() {
  const [telemetry, setTelemetry] = useState(null);

  const handleChatApi = async (query, roleId, language, onChunk, history = []) => {
    const base = getBaseApiUrl();
    let streamUrl = `${base}/api/v1/chat/stream`;
    let fallbackUrl = `${base}/api/v1/chat`;

    if (typeof window !== "undefined" && window.CHATBOT_API_URL) {
      const configured = window.CHATBOT_API_URL.replace(/\/+$/, "");
      if (/\/api(?:\/v1)?\/chat$/.test(configured)) {
        fallbackUrl = configured;
        streamUrl = `${configured}/stream`;
      }
    }

    const payload = {
      user_message: query,
      message: query,
      role: roleId || "general",
      language: language || "en",
      history: history || [],
      session_id: getSessionId(),
    };

    let fullReply = "";
    let usedModel = "";
    let usedTools = [];
    let streamStarted = false;

    try {
      const response = await fetch(streamUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.ok && response.body && typeof response.body.getReader === "function") {
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        let currentEvent = "message";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith("event:")) {
              currentEvent = trimmed.slice(6).trim();
            } else if (trimmed.startsWith("data:")) {
              const dataStr = trimmed.slice(5).trim();
              if (!dataStr) continue;
              try {
                const parsed = JSON.parse(dataStr);
                if (currentEvent === "usage" || parsed.prompt_tokens !== undefined) {
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new CustomEvent("chatbot:usage", { detail: parsed }));
                  }
                }
                if (Array.isArray(parsed.tools)) {
                  usedTools = Array.from(new Set([...usedTools, ...parsed.tools]));
                }
                if (parsed.text) {
                  streamStarted = true;
                  fullReply += parsed.text;
                  if (onChunk) onChunk(parsed.text, parsed.model || usedModel, usedTools);
                }
                if (parsed.model) {
                  usedModel = parsed.model;
                }
              } catch (_e) {}
              currentEvent = "message";
            }
          }
        }

        if (buffer.trim()) {
          const trimmed = buffer.trim();
          if (trimmed.startsWith("data:")) {
            try {
              const parsed = JSON.parse(trimmed.slice(5).trim());
              if (currentEvent === "usage" || parsed.prompt_tokens !== undefined) {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("chatbot:usage", { detail: parsed }));
                }
              }
              if (Array.isArray(parsed.tools)) {
                usedTools = Array.from(new Set([...usedTools, ...parsed.tools]));
              }
              if (parsed.text) {
                streamStarted = true;
                fullReply += parsed.text;
                if (onChunk) onChunk(parsed.text, parsed.model || usedModel, usedTools);
              }
              if (parsed.model) {
                usedModel = parsed.model;
              }
            } catch (_e) {}
          }
        }

        if (streamStarted || fullReply) {
          return { text: fullReply, model: usedModel, tools: usedTools };
        }
      }
    } catch (streamErr) {
      console.warn("SSE stream error:", streamErr);
    }

    if (streamStarted && fullReply) {
      return { text: fullReply, model: usedModel, tools: usedTools };
    }

    const fallbackRes = await fetch(fallbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!fallbackRes.ok) {
      throw new Error(`HTTP ${fallbackRes.status}`);
    }

    const data = await fallbackRes.json();
    const fbTools = Array.isArray(data.tools) ? data.tools : usedTools;
    if (onChunk && data.reply) {
      onChunk(data.reply, data.model, fbTools);
    }
    return { text: data.reply, model: data.model, tools: fbTools };
  };

  const isDevMode = typeof window !== "undefined" && window.location.search.includes("dev=true");

  return (
    <div style={{ backgroundColor: "#FFFFFF", minHeight: "100vh", width: "100%" }}>
      {isDevMode && (
        <DevUsageTracker
          initialOpen={false}
          onTelemetryUpdate={setTelemetry}
        />
      )}

      <ChatbotWidget
        initialOpen={true}
        initialScreen="home"
        apiBaseUrl={getBaseApiUrl()}
        onSendMessage={handleChatApi}
        activeModel={telemetry?.active_model}
        devLocalPrimary={telemetry?.dev_local_primary}
      />
    </div>
  );
}
