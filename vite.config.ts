import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { ServerResponse } from "node:http";
import { fileURLToPath, URL } from "node:url";

// The browser only ever talks to http://localhost:5173.
// This dev proxy forwards exactly two things:
//   /api/auth/*  -> deployed dev backend (login, refresh, logout only)
//   /n8n/webhook/* and /n8n/webhook-test/*  -> local n8n (every chat message)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  const apiTarget = env.VITE_API_PROXY_TARGET || "https://apid.erp.dev.intteq.com";
  const n8nTarget = env.VITE_N8N_PROXY_TARGET || "http://localhost:5678";

  // Basic browser protections for the sign-in and chat pages
  const securityHeaders = {
    "X-Frame-Options": "DENY", // no embedding in other sites (clickjacking)
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    // Microphone only for this site (voice notes); never for embedded content
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=(), payment=()",
  };

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    preview: { headers: securityHeaders },
    server: {
      port: 5173,
      strictPort: true,
      host: "localhost", // only this PC can open the dev site
      headers: securityHeaders,
      proxy: {
        "/api/auth": {
          target: apiTarget,
          changeOrigin: true,
          secure: true,
          // Keep the backend's refresh-token cookie on localhost
          cookieDomainRewrite: "localhost",
          configure: (proxy) => {
            // Send the request like a same-site call, so backend CORS rules don't block it
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.removeHeader("origin");
              proxyReq.removeHeader("referer");
            });
          },
        },
        // Only n8n's webhook paths are reachable, not the n8n editor or its REST API
        "^/n8n/webhook(-test)?/": {
          target: n8nTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/n8n/, ""),
          configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.removeHeader("origin");
              proxyReq.removeHeader("referer");
            });
            // n8n not running -> a clear 502 the chat page can recognise
            proxy.on("error", (_err, _req, res) => {
              const out = res as ServerResponse;
              if (out && !out.headersSent && typeof out.writeHead === "function") {
                out.writeHead(502, { "Content-Type": "application/json" });
                out.end(JSON.stringify({ proxyError: "n8n_unreachable" }));
              }
            });
          },
        },
      },
    },
  };
});
