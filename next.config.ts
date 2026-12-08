import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// cPanel/DirectAdmin ("Setup Node.js App") keeps node_modules in ~/nodevenv/… and links it into the app folder.
// The build only reads files inside its root, so the root becomes the folder containing both the app and the
// real node_modules. Elsewhere (Render, a PC) node_modules is inside the app, and the root is the app itself.
function buildRoot() {
  const app = path.resolve(__dirname);
  let real = app;
  try { real = path.dirname(fs.realpathSync(path.join(app, "node_modules"))); } catch { return app; }
  const a = app.split(path.sep), b = real.split(path.sep);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(0, i).join(path.sep) || path.sep;
}
const root = buildRoot();

const nextConfig: NextConfig = {
  // Pages read live database data and the session on every request, so Cache Components is off
  // and pages render dynamically (see app/layout.tsx).
  cacheComponents: false,
  experimental: {
    serverActions: { bodySizeLimit: "12mb" }, // document uploads (10 MB max per file, checked in code)
  },
  poweredByHeader: false,
  outputFileTracingRoot: root,
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
    ];
    return [{
      // Private files may be shown inside FIRST FLIGHT's own document viewer, never on other sites.
      source: "/api/:area(documents|files)/:path*",
      headers: [...common, { key: "X-Frame-Options", value: "SAMEORIGIN" }],
    }, {
      source: "/((?!api/documents|api/files).*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" }, // other sites' windows can't reach into ours
      ],
    }];
  },
  turbopack: {
    root,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
