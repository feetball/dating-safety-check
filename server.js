// Dating Safety Check — zero-framework Node server.
// Serves the static app and two AI endpoints. Nothing about a search is
// written to disk or logged.
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runDeepCheck, analyzeMessages, aiAvailable } from "./lib/research.js";

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

// Each deep check runs dozens of web searches, so cap them per client.
const RATE = { windowMs: 60 * 60 * 1000, max: Number(process.env.CHECKS_PER_HOUR) || 6 };
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE.windowMs);
  if (recent.length >= RATE.max) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}

const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: "Forbidden" });
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    });
    res.end(data);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

// Set ALLOWED_ORIGIN (e.g. https://user.github.io) when the frontend is
// hosted separately from this server.
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "";

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || "unknown";
  try {
    if (ALLOWED_ORIGIN && req.url.startsWith("/api/")) {
      res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        return res.end();
      }
    }
    if (req.method === "GET" && req.url === "/api/status") {
      return sendJson(res, 200, { ai: aiAvailable() });
    }

    if (req.method === "POST" && req.url === "/api/check") {
      const body = await readJson(req);
      const subject = {
        name: clean(body.name, 120),
        age: clean(body.age, 20),
        location: clean(body.location, 120),
        occupation: clean(body.occupation, 160),
        handles: clean(body.handles, 300),
        platform: clean(body.platform, 80),
        claims: clean(body.claims, 1500),
      };
      if (subject.name.length < 3) return sendJson(res, 400, { error: "Enter the person's name." });
      if (body.purpose !== true) {
        return sendJson(res, 400, { error: "Confirm this check is for your own dating safety." });
      }
      if (!aiAvailable()) {
        return sendJson(res, 503, { error: "AI research is not configured on this server (ANTHROPIC_API_KEY missing)." });
      }
      if (rateLimited(ip)) return sendJson(res, 429, { error: "Hourly check limit reached. Try again later." });

      // Newline-delimited JSON stream: progress events, then the report.
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      });
      const emit = (event) => res.writable && res.write(JSON.stringify(event) + "\n");
      const abort = new AbortController();
      res.on("close", () => abort.abort());
      try {
        const report = await runDeepCheck(subject, emit, abort.signal);
        emit({ type: "report", report });
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error("deep check failed:", err?.status || "", err?.name || "Error");
          emit({ type: "error", error: err?.userMessage || "The research run failed. Please try again." });
        }
      }
      return res.end();
    }

    if (req.method === "POST" && req.url === "/api/messages") {
      const body = await readJson(req, 128 * 1024);
      const text = typeof body.text === "string" ? body.text.slice(0, 20000) : "";
      if (text.trim().length < 20) return sendJson(res, 400, { error: "Paste more of the conversation." });
      if (!aiAvailable()) return sendJson(res, 503, { error: "AI analysis is not configured on this server." });
      if (rateLimited(ip)) return sendJson(res, 429, { error: "Hourly limit reached. Try again later." });
      return sendJson(res, 200, await analyzeMessages(text));
    }

    if (req.method === "GET") return serveStatic(req, res);
    sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    if (res.headersSent) return res.end();
    sendJson(res, err?.status && err.status < 500 ? err.status : 500, {
      error: err?.userMessage || (err?.status < 500 && err.message) || "Something went wrong.",
    });
  }
});

server.listen(PORT, () => {
  console.log(`Dating Safety Check running at http://localhost:${PORT}`);
  if (!aiAvailable()) console.log("ANTHROPIC_API_KEY not set — AI research disabled; manual toolkit still works.");
});
