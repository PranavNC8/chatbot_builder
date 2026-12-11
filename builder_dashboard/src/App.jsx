import React, { useEffect, useState } from "react";
import { clearToken, getMe, getToken } from "./api/studioClient";
import AuthPage from "./pages/AuthPage";
import BuilderStudioPage from "./pages/BuilderStudioPage";
import ProjectsPage from "./pages/ProjectsPage";

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("studio_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("studio_theme", theme);
    } catch {
      // ignore storage errors
    }
    if (theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === "dark" ? "light" : "dark"));

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    getMe()
      .then((u) => setUser(u))
      .catch(() => {
        clearToken();
        setUser(null);
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLogout = () => {
    clearToken();
    setUser(null);
    setActiveProjectId(null);
  };

  if (checkingAuth) {
    return <div className="empty-state">Checking session…</div>;
  }

  if (!user) {
    return <AuthPage onAuthenticated={(u) => setUser(u)} />;
  }

  if (activeProjectId) {
    return (
      <BuilderStudioPage
        projectId={activeProjectId}
        onBack={() => setActiveProjectId(null)}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <ProjectsPage
      user={user}
      onOpenProject={(pid) => setActiveProjectId(pid)}
      onLogout={handleLogout}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  );
}

