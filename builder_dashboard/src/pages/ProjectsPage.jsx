import React, { useEffect, useState } from "react";
import { Bot, FileText, FolderOpen, LogOut, Moon, Plus, Sun, Trash2 } from "lucide-react";
import { createProject, deleteProject, listProjects, updateProject } from "../api/studioClient";

export default function ProjectsPage({ user, onOpenProject, onLogout, theme = "light", onToggleTheme }) {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [modalError, setModalError] = useState("");
  const [newName, setNewName] = useState("");
  const [templateMode, setTemplateMode] = useState("single");
  const [creating, setCreating] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listProjects();
      setProjects(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || "Failed to load projects");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setModalError("");
    try {
      const created = await createProject(newName.trim());
      if (templateMode === "roles" && created?.id) {
        await updateProject(created.id, {
          config_json: {
            ...(created.config_json || {}),
            ui: { ...(created.config_json?.ui || {}), enable_roles: true },
          },
        });
      }
      setNewName("");
      setTemplateMode("single");
      setShowModal(false);
      onOpenProject(created.id);
    } catch (err) {
      setModalError(err.message || "Failed to create project");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (proj) => {
    if (!window.confirm(`Delete "${proj.name}" and its knowledge base?`)) return;
    try {
      await deleteProject(proj.id);
      setProjects((prev) => prev.filter((p) => p.id !== proj.id));
    } catch (err) {
      setError(err.message || "Failed to delete project");
    }
  };

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="topbar-logo">
            <Bot size={18} />
          </div>
          <div>
            <div className="topbar-title">Chatbot Builder Studio</div>
            <div className="topbar-sub">{user?.email}</div>
          </div>
        </div>
        <div className="topbar-actions">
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
            className="btn btn-primary"
            onClick={() => {
              setModalError("");
              setNewName("");
              setTemplateMode("single");
              setShowModal(true);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            <span>New Chatbot Project</span>
          </button>
          <button type="button" className="btn btn-chrome-ghost" onClick={onLogout}>
            <LogOut size={15} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="projects-container">
        <div className="section-header">
          <div>
            <h2>Your Chatbot Projects</h2>
            <p>Select a workspace to customize branding, roles, knowledge base, and test live.</p>
          </div>
        </div>

        {error && <div className="alert-error">{error}</div>}

        {loading ? (
          <div className="empty-state">Loading projects…</div>
        ) : projects.length === 0 ? (
          <div className="empty-state">
            <Bot size={36} className="muted-icon" />
            <h3>No chatbot projects yet</h3>
            <p>Create your first chatbot project to start configuring its UI, prompts, and docs.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
              setModalError("");
              setNewName("");
              setTemplateMode("single");
              setShowModal(true);
            }}
            >
              <Plus size={15} />
              <span>New Chatbot Project</span>
            </button>
          </div>
        ) : (
          <div className="projects-grid">
            {projects.map((proj) => (
              <div key={proj.id} className="project-card">
                <div className="project-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h3>{proj.name}</h3>
                    <code className="project-slug" translate="no">{proj.slug}</code>
                    {proj.public_bot_key && (
                      <div>
                        <code className="project-key-pill" translate="no">
                          {proj.public_bot_key.slice(0, 16)}…
                        </code>
                      </div>
                    )}
                  </div>
                  <div className="btn-row">
                    <span className={`badge ${proj.is_published !== false ? "badge-ready" : "badge-unsaved"}`}>
                      {proj.is_published !== false && <span className="live-dot" aria-hidden="true" />}
                      {proj.is_published !== false ? "Published" : "Paused"}
                    </span>
                    <span className={`badge badge-${proj.status}`}>{proj.status}</span>
                  </div>
                </div>

                <div className="project-meta">
                  <span className="meta-item">
                    <FileText size={14} aria-hidden="true" />
                    {proj.doc_count} {proj.doc_count === 1 ? "doc" : "docs"}
                  </span>
                  <span className="meta-item">
                    Updated {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(proj.updated_at))}
                  </span>
                </div>

                <div className="project-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenProject(proj.id)}
                  >
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>Open Studio</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => handleDelete(proj)}
                    title="Delete project"
                    aria-label={`Delete ${proj.name}`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-project-title"
          onClick={() => setShowModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 id="new-project-title">New Chatbot Project</h3>
            <p>Enter a name and choose a starting assistant layout.</p>
            {modalError && (
              <div className="alert-error" role="alert" aria-live="polite">
                {modalError}
              </div>
            )}
            <form onSubmit={handleCreate}>
              <div className="template-choice-grid" role="group" aria-label="Starting template">
                <button
                  type="button"
                  className={`template-choice-card ${templateMode === "single" ? "active" : ""}`}
                  onClick={() => setTemplateMode("single")}
                >
                  <strong>Single Assistant</strong>
                  <span>FAQ-driven support &amp; KB</span>
                </button>
                <button
                  type="button"
                  className={`template-choice-card ${templateMode === "roles" ? "active" : ""}`}
                  onClick={() => setTemplateMode("roles")}
                >
                  <strong>Multi-Persona Roles</strong>
                  <span>Role-isolated knowledge &amp; prompts</span>
                </button>
              </div>
              <label className="field-group">
                <span>Project Name</span>
                <input
                  type="text"
                  name="project_name"
                  autoComplete="off"
                  required
                  minLength={2}
                  maxLength={120}
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Acme Support Bot…"
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? "Creating…" : "Create Project"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

