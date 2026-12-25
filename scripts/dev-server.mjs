// Локальная раздача статики с прокси /api (--proxy) или встроенным mock API (--mock).
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createMockApi } from "./mock/api.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };

export const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".json": "application/json", ".ico": "image/x-icon", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

// Браузерные тесты используют ту же политику CSP, что и Nginx.
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export async function startServer({ dir, port = 5173, proxy = null, mock = false, host = "127.0.0.1", csp = false }) {
  const api = mock ? createMockApi() : null;
  const target = proxy ? new URL(proxy) : null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (api && (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__mock/"))) return api.handle(req, res, url);
    if (target && url.pathname.startsWith("/api/")) {
      const upstream = http.request({ hostname: target.hostname, port: target.port, path: req.url, method: req.method,
        headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      upstream.on("error", () => { res.writeHead(502, { "Content-Type": "application/json" }); res.end('{"code":"BAD_GATEWAY","message":"Бэкенд недоступен."}'); });
      return req.pipe(upstream);
    }
    let file = path.join(dir, path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
    try { if ((await stat(file)).isDirectory()) file = path.join(file, "index.html"); } catch { file = path.join(dir, "index.html"); if (path.extname(url.pathname)) { res.writeHead(404); return res.end("Not found"); } }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store", ...(csp ? { "Content-Security-Policy": CSP } : {}) });
      res.end(body);
    } catch { res.writeHead(404); res.end("Not found"); }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return { server, api, port: server.address().port, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(root, opt("root", "src"));
  const given = opt("proxy", null);
  const proxy = args.includes("--proxy") ? (given && !given.startsWith("--") ? given : process.env.BACKEND_URL || "http://127.0.0.1:8000") : null;
  const mock = args.includes("--mock");
  const { port } = await startServer({ dir, port: Number(opt("port", 5173)), proxy: mock ? null : proxy, mock });
  console.log(`http://127.0.0.1:${port}/  (${dir}; ${mock ? "mock API" : proxy ? `proxy → ${proxy}` : "без API"})`);
}
