"use strict";
const need = k => { const v = process.env[k]; if (!v) throw new Error(`Λείπει η ρύθμιση ${k} (.env)`); return v; };

module.exports = {
  cloudUrl: need("CLOUD_URL").replace(/\/+$/, ""),
  cloudKey: need("CLOUD_KEY"),                 // δημόσιο (publishable) κλειδί
  syncKey: need("SYNC_KEY"),                   // μυστικό κλειδί του τοπικού server
  pg: {
    host: process.env.PGHOST || "db",
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || "postgres",
    password: need("POSTGRES_PASSWORD"),
    database: process.env.PGDATABASE || "postgres"
  },
  restUrl: (process.env.POSTGREST_URL || "http://rest:3000").replace(/\/+$/, ""),
  localJwtSecret: need("LOCAL_JWT_SECRET"),
  port: Number(process.env.PORT || 8080),
  appDir: process.env.APP_DIR || "/app",
  dataDir: process.env.DATA_DIR || "/data",
  repo: process.env.APP_REPO || "https://github.com/xagoraris/hotel.git",
  // Πόσο συχνά (ms)
  healthEvery: Number(process.env.HEALTH_MS || 3000),
  pullEvery: Number(process.env.PULL_MS || 2000),
  failToOffline: Number(process.env.FAILS_TO_OFFLINE || 3),
  okToOnline: Number(process.env.OKS_TO_ONLINE || 2),
  // Τα τοπικά id ξεκινούν από εδώ, ώστε να μη συμπίπτουν ποτέ με του cloud.
  localBase: 1000000000000,
  // Πίνακες που δεν στέλνονται στο cloud (μετρητές, αποτυχίες σύνδεσης, ρυθμίσεις channel manager).
  noPush: ["usage_daily", "guest_login_failures", "screen_pair_failures", "channel_log", "channel_ari_queue", "channel_settings", "sync_keys", "sync_changes"]
};
