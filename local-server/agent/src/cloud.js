// Κλήσεις προς το cloud (Supabase): μόνο οι συναρτήσεις sync_*, με το μυστικό κλειδί του τοπικού server.
"use strict";
const cfg = require("./config");

// Αν το δίκτυο βγαίνει στο internet μέσω proxy (HTTPS_PROXY), το χρησιμοποιούμε.
if (process.env.HTTPS_PROXY || process.env.https_proxy) {
  const { EnvHttpProxyAgent, setGlobalDispatcher } = require("undici");
  setGlobalDispatcher(new EnvHttpProxyAgent());
}

async function rpc(name, body, timeoutMs = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.cloudUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: cfg.cloudKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(Object.assign({ p_key: cfg.syncKey }, body || {})),
      signal: ctl.signal
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) {
      const err = new Error((data && data.message) || `HTTP ${res.status}`);
      err.status = res.status; err.cloud = true;
      throw err;
    }
    return data;
  } finally { clearTimeout(timer); }
}

// Κλειδιά υπογραφής των συνδέσεων προσωπικού (για να τις δεχόμαστε και χωρίς internet).
async function jwks() {
  const res = await fetch(`${cfg.cloudUrl}/auth/v1/.well-known/jwks.json`, { headers: { apikey: cfg.cloudKey } });
  if (!res.ok) throw new Error(`JWKS HTTP ${res.status}`);
  return res.json();
}

module.exports = { rpc, jwks };
