// Τοπικός server Splendour: εκκίνηση.
"use strict";
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { Pool } = require("pg");
const cfg = require("./config");
const log = require("./log");
const cloud = require("./cloud");
const sync = require("./sync");
const gateway = require("./gateway");

const run = (cmd, args, opts) => new Promise((ok, bad) =>
  execFile(cmd, args, Object.assign({ timeout: 300000 }, opts), (e, out, err) => e ? bad(new Error((err || e.message).toString().trim())) : ok(out)));

// Η εφαρμογή (HTML/JS) έρχεται από το GitHub και ενημερώνεται μόνη της όσο υπάρχει internet.
async function updateApp() {
  try {
    if (!fs.existsSync(path.join(cfg.appDir, ".git"))) {
      await run("git", ["clone", "--depth", "1", cfg.repo, cfg.appDir]);
      log.info("εφαρμογή: κατέβηκε από το GitHub");
    } else {
      const before = (await run("git", ["-C", cfg.appDir, "rev-parse", "HEAD"])).trim();
      await run("git", ["-C", cfg.appDir, "fetch", "--depth", "1", "origin"]);
      await run("git", ["-C", cfg.appDir, "reset", "--hard", "origin/HEAD"]);
      const after = (await run("git", ["-C", cfg.appDir, "rev-parse", "HEAD"])).trim();
      if (before !== after) log.info(`εφαρμογή: ενημερώθηκε (${after.slice(0, 7)})`);
    }
  } catch (e) { log.warn("εφαρμογή: δεν έγινε ενημέρωση", { error: e.message }); }
}

async function updateJwks() {
  try { gateway.saveJwks(await cloud.jwks()); } catch (e) { log.warn("JWKS: δεν ενημερώθηκε", { error: e.message }); }
}

// Καθημερινό αντίγραφο ασφαλείας της τοπικής βάσης (κρατάμε 14 ημέρες).
async function backup() {
  const dir = path.join(cfg.dataDir, "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `splendour-${new Date().toISOString().slice(0, 10)}.dump`);
  try {
    await run("pg_dump", ["-Fc", "-f", file, "-h", cfg.pg.host, "-U", cfg.pg.user, cfg.pg.database], { env: Object.assign({}, process.env, { PGPASSWORD: cfg.pg.password }) });
    const files = fs.readdirSync(dir).filter(f => f.endsWith(".dump")).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 14))) fs.unlinkSync(path.join(dir, f));
    log.info(`αντίγραφο ασφαλείας: ${path.basename(file)}`);
  } catch (e) { log.warn("αντίγραφο ασφαλείας απέτυχε", { error: e.message }); }
}

(async () => {
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const pool = new Pool(Object.assign({ max: 8 }, cfg.pg));
  for (let i = 0; ; i++) {
    try { await pool.query("select 1"); break; }
    catch (e) { if (i > 60) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
  await updateApp();
  await updateJwks();
  gateway.start();
  sync.start(pool).catch(e => log.error("συγχρονισμός σταμάτησε", { error: e.message }));

  setInterval(() => { if (sync.status.mode === "online") { updateApp(); updateJwks(); } }, 10 * 60000);
  let lastBackup = "";
  setInterval(() => {
    const d = new Date(); const day = d.toISOString().slice(0, 10);
    if (d.getHours() === 4 && lastBackup !== day) { lastBackup = day; backup(); }
  }, 60000);
})().catch(e => { log.error("εκκίνηση απέτυχε", { error: e.message }); process.exit(1); });
