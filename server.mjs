import http from "http";
import https from "https";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3847;
/** Bind address: 127.0.0.1 for local dev; 0.0.0.0 for Docker / reverse proxy upstream. */
const HOST = process.env.HOST || "127.0.0.1";
const UPSTREAM = "https://www.fleaflicker.com/api";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

function safeStaticPath(urlPath) {
  const decoded = decodeURIComponent(urlPath);
  const joined = path.normalize(path.join(__dirname, decoded));
  if (!joined.startsWith(__dirname)) return null;
  return joined;
}

function serveStatic(res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  if (url.pathname.startsWith("/fleaflicker-api/")) {
    const upstreamPath = url.pathname.replace(/^\/fleaflicker-api/, "") + url.search;
    const target = `${UPSTREAM}${upstreamPath}`;

    const proxyReq = https.get(
      target,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "FleaflickerLocalDashboard/1.0",
        },
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, {
          "Content-Type": upstreamRes.headers["content-type"] || "application/json; charset=utf-8",
        });
        upstreamRes.pipe(res);
      }
    );
    proxyReq.on("error", (e) => {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(`Proxy error: ${e.message}`);
    });
    return;
  }

  let rel = url.pathname === "/" ? "/index.html" : url.pathname;
  const staticPath = safeStaticPath(rel);
  if (!staticPath) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  serveStatic(res, staticPath);
});

server.listen(PORT, HOST, () => {
  const hint = HOST === "0.0.0.0" ? `http://0.0.0.0:${PORT}/ (all interfaces)` : `http://127.0.0.1:${PORT}/`;
  console.log(`Listening ${hint} — API proxy: /fleaflicker-api/…`);
});
