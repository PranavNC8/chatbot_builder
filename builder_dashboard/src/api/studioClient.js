const TOKEN_KEY = "studio_jwt";
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return null;
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  if (!res.ok) {
    const msg =
      typeof data?.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
        ? data.detail.map((e) => `${(e.loc || []).join(".")}: ${e.msg}`).join("; ")
        : `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export async function register(email, fullName, password) {
  const data = await request("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, full_name: fullName, password }),
  });
  if (data?.access_token) setToken(data.access_token);
  return data;
}

export async function login(email, password) {
  const data = await request("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (data?.access_token) setToken(data.access_token);
  return data;
}

export function getMe() {
  return request("/api/v1/auth/me");
}

export function listProjects() {
  return request("/api/v1/projects");
}

export function createProject(name) {
  return request("/api/v1/projects", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function getProject(projectId) {
  return request(`/api/v1/projects/${projectId}`);
}

export function updateProject(projectId, payload) {
  return request(`/api/v1/projects/${projectId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteProject(projectId) {
  return request(`/api/v1/projects/${projectId}`, {
    method: "DELETE",
  });
}

export function rotateBotKey(projectId) {
  return request(`/api/v1/projects/${projectId}/rotate-bot-key`, {
    method: "POST",
  });
}

export function listDocs(projectId) {
  return request(`/api/v1/projects/${projectId}/docs`);
}

export function uploadDoc(projectId, file, roleTag = "general") {
  const form = new FormData();
  form.append("file", file);
  form.append("role_tag", roleTag);
  return request(`/api/v1/projects/${projectId}/docs`, {
    method: "POST",
    body: form,
  });
}

export function uploadDocsBatch(projectId, files, roleTag = "general") {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file);
  }
  form.append("role_tag", roleTag);
  return request(`/api/v1/projects/${projectId}/docs/batch`, {
    method: "POST",
    body: form,
  });
}

export function ingestUrlDoc(projectId, url, roleTag = "general") {
  return request(`/api/v1/projects/${projectId}/docs/url`, {
    method: "POST",
    body: JSON.stringify({ url, role_tag: roleTag }),
  });
}

export const ingestDocUrl = ingestUrlDoc;

export function getProviderCatalog() {
  return request("/api/v1/projects/providers/catalog");
}

export function fetchProviderModels(projectId, payload) {
  return request(`/api/v1/projects/${projectId}/providers/models`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function testConnection(projectId, payload) {
  return request(`/api/v1/projects/${projectId}/test-connection`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteDoc(projectId, docId) {
  return request(`/api/v1/projects/${projectId}/docs/${docId}`, {
    method: "DELETE",
  });
}

export function reindexDocs(projectId) {
  return request(`/api/v1/projects/${projectId}/reindex`, {
    method: "POST",
  });
}

export function getFaqs(projectId) {
  return request(`/api/v1/projects/${projectId}/faqs`);
}

export function saveFaqs(projectId, faqs) {
  return request(`/api/v1/projects/${projectId}/faqs`, {
    method: "PUT",
    body: JSON.stringify({ faqs }),
  });
}

export function getProjectAnalytics(projectId, days = "30", channel = "all") {
  return request(`/api/v1/projects/${projectId}/analytics?channel=${channel}&days=${encodeURIComponent(days)}`);
}

export function getProjectHistory(projectId, channel = "all") {
  return request(`/api/v1/projects/${projectId}/history?channel=${channel}`);
}

export function getHistorySessionDetail(projectId, fileName) {
  return request(`/api/v1/projects/${projectId}/history/${encodeURIComponent(fileName)}`);
}

export async function downloadHistoryPdf(projectId, fileName) {
  const token = getToken();
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const url = `${API_BASE}/api/v1/projects/${projectId}/history/${encodeURIComponent(fileName)}/pdf`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Failed to export PDF (${res.status})`);
  }
  const blob = await res.blob();
  const stem = fileName.endsWith(".json") ? fileName.slice(0, -5) : fileName;
  const objUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objUrl;
  link.download = `${stem}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objUrl);
}

export async function streamPreviewChat(projectId, payload, handlers = {}) {
  const token = getToken();
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}/api/v1/projects/${projectId}/preview/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: handlers.signal,
  });

  if (!res.ok || !res.body) {
    let detail = `Preview stream failed (${res.status})`;
    try {
      const errJson = await res.json();
      if (Array.isArray(errJson?.detail)) {
        detail = errJson.detail.map((e) => e.msg || JSON.stringify(e)).join("; ");
      } else if (errJson?.detail) {
        detail = String(errJson.detail);
      }
    } catch {}
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let currentEvent = "message";

  const dispatchFrame = (eventName, dataStr) => {
    if (!dataStr) return;
    try {
      const parsed = JSON.parse(dataStr);
      if (eventName === "token" && handlers.onToken) {
        handlers.onToken(parsed.text || "");
      } else if (eventName === "tool_call" && handlers.onToolCall) {
        handlers.onToolCall(parsed.tools || []);
      } else if (eventName === "tool_card" && handlers.onToolCard) {
        handlers.onToolCard(parsed.tools || []);
      } else if (eventName === "usage" && handlers.onUsage) {
        handlers.onUsage(parsed);
      } else if (eventName === "done" && handlers.onDone) {
        handlers.onDone(parsed);
      } else if (eventName === "error" && handlers.onError) {
        handlers.onError(parsed);
      }
    } catch (_e) {}
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        currentEvent = "message";
        continue;
      }
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dispatchFrame(currentEvent, line.slice(5).trim());
      }
    }
  }

  if (buffer.trim().startsWith("data:")) {
    dispatchFrame(currentEvent, buffer.trim().slice(5).trim());
  }
}


export function whatsapp(projectId, action = "", data) {
  return request(`/api/v1/projects/${projectId}/whatsapp${action}`, {
    method: action ? "POST" : data ? "PUT" : "GET",
    body: data ? JSON.stringify(data) : undefined,
  });
}
