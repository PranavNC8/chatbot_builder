# Design System Master File — Chatbot Builder Studio

> **Scope:** Authoritative dual-theme visual & UX specification for `builder_dashboard/` (React 18 + Vite multi-tenant AI Chatbot Builder Studio).
> **Architecture:** Dual-Theme (`:root` = **Option B: Hybrid Obsidian Stage + Crisp Editor** | `[data-theme="dark"]` = **Option C: Deep Carbon Developer Dark**).
> **Design Dials (`ui-ux-pro-max`):** Variance `7/10` (Modern Workbench) · Density `8/10` (Dense Dashboard) · Motion `2/10` (Subtle `150ms` transitions, `prefers-reduced-motion` compliant).

---

## 1. Dual-Theme Architecture & Persistence Contract

### 1.1 Theme Persistence & Toggle (`localStorage`)
- **Storage Key:** `studio_theme`
- **Values:** `"light"` (default — **Option B: Hybrid Obsidian Stage + Crisp Editor**) | `"dark"` (**Option C: Deep Carbon Developer Dark**)
- **Root Attribute:**
  - Default (`"light"`): `:root` (or `data-theme="light"` on `<html>`)
  - Dark (`"dark"`): `document.documentElement.setAttribute("data-theme", "dark")`
- **Boot Initialization:** Initialize before first paint (or in root `App.jsx` effect + inline `<head>` script in `builder_dashboard/index.html` to prevent flash of wrong theme).
- **Header Toggle Control:**
  - Expose a crisp **Light / Dark Mode toggle button** (using Lucide `Sun` / `Moon` icons, `aria-label`, `cursor: pointer`) in both:
    - `.studio-topbar` (`BuilderStudioPage.jsx`, right action cluster)
    - `.topbar` (`ProjectsPage.jsx`, `.topbar-actions`)

### 1.2 Core Visual Principle
- **Zero washed-out white-on-white:** Every surface layer has a distinct luminance step and crisp `1px` structural border.
- **Sharp-edged developer workbench:** Tight radii (`4px` / `6px` / `8px`), zero generic purple/pink AI gradients, tabular monospace figures for keys, model IDs, dimensions, and embed snippets.

---

## 2. Color Tokens

### 2.1 Default Mode (`:root` — Option B: Hybrid Obsidian Stage + Crisp Editor)
*Obsidian chrome & dark live-preview stage frame a high-contrast light editor, eliminating glare while making the live chatbot widget the visual hero.*

| Token | Hex | Role & Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F1F5F9` | Editor pane (`.studio-editor-pane`) & page background (`.page-shell`) |
| `--bg-surface` | `#F8FAFC` | Editor sub-panels, inputs, `.studio-sidebar` rail, `.sidebar-index-card`, `.template-choice-card` |
| `--bg-elevated` | `#FFFFFF` | Bento form cards, `.project-card`, `.auth-card`, `.embed-modal` body |
| `--bg-chrome` | `#0B0F19` | Obsidian `.studio-topbar`, `.topbar`, `.studio-preview-pane` default stage, `.embed-modal-header`, `.test-preview-bar`, `.auth-shell` backdrop |
| `--bg-chrome-elevated` | `#111827` | `.topbar-bot-pill`, `.preview-toolbar`, dark code/snippet blocks |
| `--border-default` | `#CBD5E1` | Crisp `1px` outer borders on editor cards, inputs, and split-pane dividers |
| `--border-subtle` | `#E2E8F0` | Inner card dividers, table row rules, subtle separators |
| `--border-chrome` | `#1E293B` | Borders on obsidian header, preview toolbar, dark stage, and dark code blocks |
| `--text-primary` | `#0F172A` | Primary headings, card titles, and input values on light surfaces |
| `--text-muted` | `#475569` | Helper text, subtitles, secondary labels, timestamps on light surfaces |
| `--text-on-chrome` | `#F8FAFC` | Primary text, icons, and editable project name on obsidian chrome |
| `--text-muted-on-chrome` | `#94A3B8` | Secondary labels, slugs, and pills on obsidian chrome |

### 2.2 Dark Mode (`[data-theme="dark"]` — Option C: Deep Carbon Developer Dark)
*Multi-layer zinc/carbon dark mode built for extended builder sessions with crisp `1px` structural borders and recessed input wells.*

| Token | Hex | Role & Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#09090B` | Base shell (`.page-shell`, `.studio-editor-pane`, `.auth-shell`) & preview stage |
| `--bg-surface` | `#12141A` | `.studio-sidebar` rail, `.studio-topbar`, `.topbar`, recessed wells, code blocks |
| `--bg-elevated` | `#181A20` | Bento form cards, `.project-card`, `.auth-card`, `.embed-modal` |
| `--bg-chrome` | `#12141A` | Topbar, modal headers, `.test-preview-bar` |
| `--bg-chrome-elevated` | `#09090B` | `.topbar-bot-pill`, `.preview-toolbar`, recessed inputs & code blocks |
| `--border-default` | `#27272A` | Crisp `1px` structural borders across cards, rails, and split panes |
| `--border-subtle` | `#3F3F46` | Hover borders, input focus rings, active tab outlines |
| `--border-chrome` | `#27272A` | Chrome & toolbar borders |
| `--text-primary` | `#F4F4F5` | Primary headings, labels, and input values |
| `--text-muted` | `#A1A1AA` | Helper captions, subtitles, and metadata |
| `--text-on-chrome` | `#F4F4F5` | Primary text on chrome surfaces |
| `--text-muted-on-chrome` | `#A1A1AA` | Secondary text on chrome surfaces |

### 2.3 Shared Semantic, Accent & Geometry Tokens
*Applied across both `:root` and `[data-theme="dark"]` unless noted.*

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--accent-primary` | `#3B82F6` | Primary CTAs (`Save & Apply`, `Open Studio`, active focus rings) |
| `--accent-hover` | `#2563EB` | Hover state for primary buttons |
| `--accent-live` | `#0891B2` | Cyan live indicator & active preview connection accents |
| `--accent-soft` | `rgba(59, 130, 246, 0.10)` | Soft selection tint for selected cards/pills |
| `--status-success` | `#10B981` | Published / Live dot, Connected, Ready, All Changes Saved |
| `--status-warning` | `#F59E0B` | Unsaved Changes, Paused, Indexing |
| `--status-danger` | `#EF4444` | Destructive actions & validation error borders (dark text: `#F87171`) |
| `--radius-sm` | `4px` | Badges, tags, `.preview-dim-pill`, `.project-key-pill`, code pills |
| `--radius-md` | `6px` | Inputs, buttons, selects, `.studio-name-input`, `.canvas-btn` |
| `--radius-lg` | `8px` | Bento form cards, `.project-card`, `.auth-card`, `.embed-modal`, `.studio-tab` |

---

## 3. Typography & Font Imports

### 3.1 Font Pairing
- **Display / Section Headings (`--font-display`):** `'Space Grotesk', sans-serif` — weights `600`, `700`, tight tracking `-0.015em` on page titles, modal headers, and tab section headings.
- **Dense UI / Form Labels & Body (`--font-sans`):** `'DM Sans', sans-serif` — weights `400`, `500`, `600` for high legibility at `12.5px–13.5px` in dense forms.
- **Monospace (`--font-mono`):** `'JetBrains Mono', monospace` — weights `400`, `500`, `font-variant-numeric: tabular-nums` for API keys, model IDs, `.preview-dim-pill`, `.project-slug`, `.project-key-pill`, `.embed-key-pill`, and embed code snippets.

### 3.2 Google Fonts `<link>` (`builder_dashboard/index.html`)
Add the following to `<head>` in `builder_dashboard/index.html`:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..600;1,9..40,400..600&family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@600;700&display=swap"
  rel="stylesheet"
/>
```

### 3.3 Type Scale
| Role | Font | Size | Weight | Line Height | Tracking |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Page / Modal Title** | `Space Grotesk` | `18px` | `700` | `1.25` | `-0.015em` |
| **Tab Section Heading** | `Space Grotesk` | `16px` | `700` | `1.3` | `-0.015em` |
| **Bento Card Title (`h3`)** | `Space Grotesk` | `14px` | `600` | `1.35` | `-0.01em` |
| **Body / Input Value** | `DM Sans` | `13.5px` | `400–500` | `1.45` | `0` |
| **Field Label** | `DM Sans` | `12.5px` | `600` | `1.4` | `0` |
| **Helper Caption** | `DM Sans` | `12px` | `400` | `1.4` | `0` |
| **Micro Label / Badge** | `DM Sans` | `11px` | `600` | `1.2` | `+0.05em` (uppercase) |
| **Code / Key / Dimension** | `JetBrains Mono` | `11.5px–12px` | `400–500` | `1.4` | `0` (`tabular-nums`) |

---

## 4. Component & Layout Mapping (`builder_dashboard/src/`)

### 4.1 Studio Top Header (`.studio-topbar` in `BuilderStudioPage.jsx` & `.topbar` in `ProjectsPage.jsx`)
- **Surface:** `background: var(--bg-chrome)`, `border-bottom: 1px solid var(--border-chrome)`, `color: var(--text-on-chrome)`, sticky `54px` height.
- **Left Cluster (`.studio-topbar-left`):**
  - Back button (`btn-ghost` adapted for chrome: `var(--bg-chrome-elevated)` fill, `var(--border-chrome)` border, `var(--text-on-chrome)` text).
  - `.studio-name-input`: `Space Grotesk` `600`, transparent/recessed `var(--bg-chrome-elevated)` background, `1px solid var(--border-chrome)` border, `focus` ring `--accent-primary`.
  - `.topbar-bot-pill`: `var(--bg-chrome-elevated)` fill, `1px solid var(--border-chrome)`, `var(--radius-sm)`, optional `6px` `--status-success` dot when published.
- **Right Cluster (`.studio-topbar-right`):**
  - **Theme Toggle Button:** Compact icon/label button (`Sun` / `Moon`) toggling `studio_theme` (`"light"` ↔ `"dark"`).
  - `Reset Preview Chat` (chrome ghost button), `Save & Apply` (`--accent-primary`), `Get Embed Code` (`var(--bg-chrome-elevated)` with `--accent-live` or `--accent-primary` border/icon).

### 4.2 5-Tab Navigation Rail (`.studio-sidebar` & `.studio-tab`)
- **Rail (`.studio-sidebar`):** `215px` fixed width, `background: var(--bg-surface)`, `border-right: 1px solid var(--border-default)`.
- **Tab Items (`.studio-tab`):** `border-radius: var(--radius-lg)`, `color: var(--text-muted)`, `transition: 150ms ease`.
  - **Light Mode (`:root`):** Active tab uses high-contrast `#0F172A` fill with `#FFFFFF` text and `#3B82F6` icon accent (anchoring the left rail against the `#F1F5F9` editor canvas).
  - **Dark Mode (`[data-theme="dark"]`):** Active tab uses `#181A20` elevated fill, `1px solid #3F3F46` border, `#F4F4F5` text, and `#3B82F6` icon accent.
- **Vector Index Health Card (`.sidebar-index-card`):** Pinned at bottom (`margin-top: auto`), `background: var(--bg-elevated)` (Light) / `#09090B` (Dark), `border: 1px solid var(--border-default)`, `border-radius: var(--radius-lg)`.

### 4.3 Bento Form Cards & Editor Canvas (`.studio-tab-body`)
- **Canvas:** `background: var(--bg-canvas)` (`#F1F5F9` in Light / `#09090B` in Dark).
- **Bento Section Cards:** `background: var(--bg-elevated)` (`#FFFFFF` in Light / `#181A20` in Dark), `border: 1px solid var(--border-default)`, `border-radius: var(--radius-lg)`, `padding: 16px 18px`.
- **Inputs / Selects / Textareas:**
  - Light: `#F8FAFC` resting fill (or `#FFFFFF` with `1px solid #CBD5E1`) focusing to `#FFFFFF` + `2px solid #3B82F6`.
  - Dark: `#09090B` recessed fill with `1px solid #27272A` border focusing to `1px solid #3B82F6`.
- **Provider Cards (`.provider-card-btn`) & Template Cards (`.template-choice-card`):** `var(--bg-surface)` resting state, `var(--accent-soft)` + `1.5px solid var(--accent-primary)` selected state.
- **Test-in-Preview Bar (`.test-preview-bar`):** Anchored strip with `background: var(--bg-chrome)`, `color: var(--text-on-chrome)`, `border: 1px solid var(--border-chrome)`, `border-radius: var(--radius-lg)`.

### 4.4 Live Preview Stage (`.studio-preview-pane`, `.preview-toolbar`, `.preview-canvas`)
- **Toolbar (`.preview-toolbar`):** `background: var(--bg-chrome-elevated)`, `border-bottom: 1px solid var(--border-chrome)`, `color: var(--text-on-chrome)`.
  - `.preview-dim-pill`: `JetBrains Mono`, `tabular-nums`, `var(--bg-chrome)`, `1px solid var(--border-chrome)`, `var(--radius-sm)`.
  - `.canvas-toggle` / `.canvas-btn`: Independent host backdrop switcher (`Light` / `Dark` / `Grid`) so builders can test the widget against different customer website backgrounds regardless of Studio theme:
    - `.preview-canvas-dark` (default in Option B & Dark): `#0B0F19` (with subtle `#1E293B` `1px` grid overlay or vignette)
    - `.preview-canvas-light`: `#F8FAFC`
    - `.preview-canvas-grid`: `#E2E8F0` with `radial-gradient(#94A3B8 1px, transparent 1px)` at `16px 16px` (or `#0F172A` with `#1E293B` dots when in Dark mode)

### 4.5 Auth Screen (`.auth-shell`, `.auth-card` in `AuthPage.jsx`)
- **Light Mode (`:root`):** `.auth-shell` uses `#0B0F19` obsidian backdrop with subtle radial slate-blue vignette; `.auth-card` sits elevated in `#FFFFFF` (`border: 1px solid #1E293B`, `border-radius: var(--radius-lg)`, `box-shadow: 0 20px 45px rgba(0, 0, 0, 0.35)`).
- **Dark Mode (`[data-theme="dark"]`):** `.auth-shell` uses `#09090B`; `.auth-card` uses `#181A20` with `1px solid #27272A` and a `2px` `#3B82F6` top-edge accent hairline.
- **Segmented Auth Tabs (`.auth-tabs` / `.auth-tab`):** `var(--bg-surface)` track with `var(--bg-elevated)` active pill.

### 4.6 Projects Directory (`.projects-container`, `.project-card` in `ProjectsPage.jsx`)
- **Page Shell (`.page-shell`):** `background: var(--bg-canvas)`.
- **Project Cards (`.project-card`):** `background: var(--bg-elevated)`, `border: 1px solid var(--border-default)`, `border-radius: var(--radius-lg)`. Hovering elevates border to `var(--accent-primary)` with subtle `150ms` transition.
- **Monospace Metadata:** `.project-slug` and `.project-key-pill` use `JetBrains Mono` with `var(--bg-surface)` pill fill and `1px solid var(--border-subtle)`.

### 4.7 Embed Code Modal (`.embed-modal` in `EmbedCodeModal.jsx`)
- **Modal Shell (`.embed-modal`):** `background: var(--bg-elevated)`, `border: 1px solid var(--border-default)`, `border-radius: var(--radius-lg)`, overflow hidden.
- **Modal Header (`.embed-modal-header`):** `background: var(--bg-chrome)`, `color: var(--text-on-chrome)`, `border-bottom: 1px solid var(--border-chrome)` (dark obsidian header in Light mode; `#12141A` in Dark mode).
- **Snippet & Key Surfaces:** `.embed-key-pill` and code `<pre>` blocks use `JetBrains Mono`, `background: var(--bg-chrome-elevated)`, `color: var(--text-on-chrome)`, `border: 1px solid var(--border-chrome)`, `border-radius: var(--radius-md)`.
