/**
 * AI Support Chatbot - Vite Build Configuration
 *
 * Bundles the React widget source (src/) into a single embeddable JS + CSS file
 * for drop-in integration on any website.
 *
 * Build output:
 *   widget/dist/chatbot-widget.js   — Self-contained React widget bundle
 *   widget/dist/chatbot-widget.css  — Compiled stylesheet
 *
 * Usage:
 *   cd widget && npm install && npm run build
 */

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  root: __dirname,

  plugins: [react({ jsxRuntime: "classic" })],

  resolve: {
    alias: {
      react: resolve(__dirname, "node_modules/react"),
      "react-dom": resolve(__dirname, "node_modules/react-dom"),
    },
    dedupe: ["react", "react-dom"],
  },

  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },

  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,

    lib: {
      entry: resolve(__dirname, "src", "embed.jsx"),
      name: "ChatbotWidget",
      formats: ["iife"],
      fileName: () => "chatbot-widget.js",
      cssFileName: "chatbot-widget",
    },

    rollupOptions: {
      output: {
        exports: "named",
        entryFileNames: "chatbot-widget.js",
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "chatbot-widget.css";
          }
          return assetInfo.name || "assets/[name][extname]";
        },
      },
    },

    assetsInlineLimit: 8192,
    sourcemap: true,
    minify: "esbuild",
  },

  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8001",
        changeOrigin: true,
      },
    },
  },
});
