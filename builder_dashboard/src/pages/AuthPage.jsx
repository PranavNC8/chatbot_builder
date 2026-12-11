import React, { useState } from "react";
import { Bot, Lock, Mail, User } from "lucide-react";
import { login, register } from "../api/studioClient";

export default function AuthPage({ onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await login(email, password)
          : await register(email, fullName, password);
      if (onAuthenticated) {
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-logo" aria-hidden="true">
            <Bot size={22} />
          </div>
          <div>
            <h1>Chatbot Builder Studio</h1>
            <p>Configure, train, and deploy custom AI assistants</p>
          </div>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create Account
          </button>
        </div>

        {error && (
          <div className="alert-error" role="alert" aria-live="polite">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "register" && (
            <label className="field-group">
              <span>Full Name</span>
              <div className="input-with-icon">
                <User size={15} aria-hidden="true" />
                <input
                  type="text"
                  name="full_name"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Doe…"
                />
              </div>
            </label>
          )}

          <label className="field-group">
            <span>Email</span>
            <div className="input-with-icon">
              <Mail size={15} aria-hidden="true" />
              <input
                type="email"
                name="email"
                autoComplete="email"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com…"
              />
            </div>
          </label>

          <label className="field-group">
            <span>Password</span>
            <div className="input-with-icon">
              <Lock size={15} aria-hidden="true" />
              <input
                type="password"
                name="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Min 8 characters…" : "••••••••"}
              />
            </div>
          </label>

          <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
            {loading
              ? "Please wait…"
              : mode === "login"
              ? "Sign In to Studio"
              : "Create Studio Account"}
          </button>
        </form>
      </div>
    </div>
  );
}

