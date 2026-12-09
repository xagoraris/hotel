// Gateway: σερβίρει την εφαρμογή στο τοπικό δίκτυο και στέλνει τα αιτήματα στο cloud,
// ή, όταν δεν υπάρχει internet, στην τοπική βάση (PostgREST).
"use strict";
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");
const cfg = require("./config");
const log = require("./log");
const sync = require("./sync");

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".wgt": "application/widget",
  ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".sql": "text/plain; charset=utf-8" };

// ---------- Συνδέσεις προσωπικού χωρίς internet ----------
// Δεχόμαστε το token του cloud αν η υπογραφή του είναι έγκυρη (ακόμα κι αν έχει λήξει, έως 7 ημέρες),
// και δίνουμε στην τοπική βάση ένα τοπικό token με τα ίδια στοιχεία.
let jwks = { keys: [] };
const jwksFile = () => path.join(cfg.dataDir, "jwks.json");
function loadJwks() { try { jwks = JSON.parse(fs.readFileSync(jwksFile(), "utf8")); } catch (e) {} }
function saveJwks(j) { jwks = j; try { fs.writeFileSync(jwksFile(), JSON.stringify(j)); } catch (e) {} }

const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64u = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

function verifyCloudJwt(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header, claims;
  try { header = JSON.parse(unb64u(parts[0])); claims = JSON.parse(unb64u(parts[1])); } catch (e) { return null; }
  const jwk = (jwks.keys || []).find(k => k.kid === header.kid) || (jwks.keys || [])[0];
  if (!jwk) return null;
  const data = Buffer.from(parts[0] + "." + parts[1]);
  const sig = unb64u(parts[2]);
  let ok = false;
  try {
    const key = crypto.createPublicKey({ key: jwk, format: "jwk" });
    if (header.alg === "ES256") ok = crypto.verify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig);
    else if (header.alg === "RS256") ok = crypto.verify("sha256", data, key, sig);
  } catch (e) { ok = false; }
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (claims.exp && claims.exp < now - 7 * 24 * 3600) return null;
  return claims;
}
function localJwt(claims) {
  const now = Math.floor(Date.now() / 1000);
  const body = Object.assign({}, claims, { iat: now, exp: now + 3600 });
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(body));
  const s = b64u(crypto.createHmac("sha256", cfg.localJwtSecret).update(h + "." + p).digest());
  return `${h}.${p}.${s}`;
}

// ---------- Proxy ----------
function forward(req, res, target, headers) {
  const url = new URL(target);
  const mod = url.protocol === "https:" ? https : http;
  const opts = { method: req.method, hostname: url.hostname, port: url.port || (url.protocol === "https:" ? 443 : 80),
    path: url.pathname + url.search, headers, timeout: 30000 };
  const up = mod.request(opts, ur => {
    const h = Object.assign({}, ur.headers);
    delete h["content-security-policy"];
    res.writeHead(ur.statusCode, h);
    ur.pipe(res);
  });
  up.on("timeout", () => up.destroy(new Error("timeout")));
  up.on("error", e => {
    if (!res.headersSent) { res.writeHead(502, { "content-type": "application/json" }); }
    res.end(JSON.stringify({ message: "upstream: " + e.message }));
  });
  req.pipe(up);
}

// Προς το cloud με fetch (ακολουθεί και τυχόν proxy του δικτύου).
const HOP = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "content-length", "accept-encoding"]);
async function proxyCloud(req, res) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
  const hasBody = !["GET", "HEAD"].includes(req.method);
  try {
    const up = await fetch(cfg.cloudUrl + req.url, { method: req.method, headers, body: hasBody ? req : undefined, duplex: hasBody ? "half" : undefined, redirect: "manual" });
    const out = {};
    up.headers.forEach((v, k) => { if (!HOP.has(k) && k !== "content-encoding" && k !== "content-security-policy") out[k] = v; });
    res.writeHead(up.status, out);
    if (up.body) { for await (const chunk of up.body) res.write(chunk); }
    res.end();
  } catch (e) {
    if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: "cloud: " + e.message }));
  }
}

function proxyLocal(req, res) {
  const headers = {};
  for (const k of ["content-type", "accept", "prefer", "range", "accept-profile", "content-profile", "content-length"]) if (req.headers[k]) headers[k] = req.headers[k];
  const auth = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (auth.split(".").length === 3) {
    const claims = verifyCloudJwt(auth);
    if (!claims) { res.writeHead(401, { "content-type": "application/json" }); return res.end(JSON.stringify({ message: "JWT invalid (offline)", code: "PGRST301" })); }
    headers.authorization = "Bearer " + localJwt(claims);
  }
  forward(req, res, cfg.restUrl + req.url.replace(/^\/rest\/v1/, ""), headers);
}

// ---------- Εφαρμογή ----------
function sendFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  const noCache = [".html", ".js", ".css", ".webmanifest", ".json"].includes(ext);
  res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", "cache-control": noCache ? "no-cache" : "public, max-age=86400" });
  fs.createReadStream(file).pipe(res);
}
function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/js/config.js") {
    res.writeHead(200, { "content-type": MIME[".js"], "cache-control": "no-cache" });
    return res.end(`// Τοπικός server ξενοδοχείου\nwindow.HOTEL_CONFIG = { url: location.origin, key: ${JSON.stringify(cfg.cloudKey)}, local: true };\n`);
  }
  if (p.endsWith("/")) p += "index.html";
  const file = path.normalize(path.join(cfg.appDir, p));
  if (!file.startsWith(path.normalize(cfg.appDir + path.sep)) || /\/\.git(\/|$)/.test(file)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
    sendFile(res, file);
  });
}

function statusJson() {
  return Object.assign({ server: "splendour-local", cloud: cfg.cloudUrl }, sync.status);
}

function start() {
  loadJwks();
  const server = http.createServer((req, res) => {
    const u = req.url;
    if (u === "/_local/status") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
      return res.end(JSON.stringify(statusJson()));
    }
    const api = /^\/(rest|auth|functions|storage)\/v1\//.test(u);
    if (api) {
      const online = sync.status.mode === "online";
      if (online) return proxyCloud(req, res);
      if (u.startsWith("/rest/v1/")) return proxyLocal(req, res);
      // Χωρίς internet: η σύνδεση/ανανέωση λογαριασμών και οι υπηρεσίες του cloud δεν είναι διαθέσιμες.
      res.writeHead(503, { "content-type": "application/json", "retry-after": "10" });
      return res.end(JSON.stringify({ message: "Χωρίς σύνδεση με το cloud. Δοκιμάστε ξανά σε λίγο.", code: "offline" }));
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    serveStatic(req, res);
  });
  server.listen(cfg.port, () => log.info(`gateway: http://0.0.0.0:${cfg.port}`));
  return server;
}

module.exports = { start, saveJwks };
