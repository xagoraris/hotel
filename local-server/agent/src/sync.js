// Συγχρονισμός: cloud → τοπικός (αρχικό αντίγραφο + ροή αλλαγών) και τοπικός → cloud (μετά από διακοπή).
"use strict";
const fs = require("fs");
const path = require("path");
const cfg = require("./config");
const cloud = require("./cloud");
const schema = require("./schema");
const log = require("./log");

const q = s => '"' + String(s).replace(/"/g, '""') + '"';

const status = {
  mode: "starting",          // starting | online | offline | resync
  since: new Date().toISOString(),
  lastPull: null,            // πότε πήραμε τελευταία φορά αλλαγές
  lastChange: 0,             // αριθμός τελευταίας αλλαγής του cloud που έχουμε
  pending: 0,                // τοπικές αλλαγές που περιμένουν να σταλούν
  pushErrors: 0,
  lastError: null
};
function setMode(m) {
  if (status.mode !== m) { status.mode = m; status.since = new Date().toISOString(); log.info(`κατάσταση: ${m}`); }
}

let pool, tables = {};          // tables: name → { cols: [..], pk: [..], identity: name|null }

async function getState(k, def) {
  const r = await pool.query("select v from sync.state where k = $1", [k]);
  return r.rows[0] ? r.rows[0].v : def;
}
async function setState(client, k, v) {
  await (client || pool).query("insert into sync.state (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [k, JSON.stringify(v)]);
}

async function loadTables() {
  const r = await pool.query(`
    select c.relname as t,
      array_agg(a.attname::text order by a.attnum) filter (where a.attgenerated = '') as cols,
      max(a.attname::text) filter (where a.attidentity <> '') as ident
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where n.nspname = 'public' and c.relkind = 'r' group by c.relname`);
  const pks = await getState("pks", {});
  tables = {};
  for (const row of r.rows) tables[row.t] = { cols: row.cols || [], pk: pks[row.t] || [], identity: row.ident || null };
}

// Γράφει γραμμές του cloud στον τοπικό (χωρίς να τρέξουν triggers ή έλεγχοι foreign key: session_replication_role = replica).
async function upsertRows(client, tbl, rows) {
  const t = tables[tbl]; if (!t || !rows.length || !t.pk.length) return;
  const cols = t.cols.filter(c => rows[0] && Object.prototype.hasOwnProperty.call(rows[0], c));
  const set = cols.filter(c => !t.pk.includes(c)).map(c => `${q(c)} = excluded.${q(c)}`).join(", ");
  const list = cols.map(q).join(", ");
  await client.query(
    `insert into public.${q(tbl)} (${list}) ${t.identity ? "overriding system value" : ""}
     select ${list} from jsonb_populate_recordset(null::public.${q(tbl)}, $1::jsonb)
     on conflict (${t.pk.map(q).join(", ")}) do ${set ? "update set " + set : "nothing"}`, [JSON.stringify(rows)]);
}
async function deleteRows(client, tbl, pks) {
  const t = tables[tbl]; if (!t || !pks.length || !t.pk.length) return;
  const cond = t.pk.map(c => `x.${q(c)} = r.${q(c)}`).join(" and ");
  await client.query(`delete from public.${q(tbl)} x using jsonb_populate_recordset(null::public.${q(tbl)}, $1::jsonb) r where ${cond}`, [JSON.stringify(pks)]);
}

async function withReplica(fn) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local session_replication_role = replica");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) { await client.query("rollback").catch(() => {}); throw e; }
  finally { client.release(); }
}

async function refreshSchema() {
  const s = await cloud.rpc("sync_schema", {}, 30000);
  const changed = await schema.apply(pool, s);
  if (changed || !Object.keys(tables).length) await loadTables();
  return changed;
}

async function refreshUsers() {
  const users = await cloud.rpc("sync_users", {}, 15000);
  await withReplica(async c => {
    await c.query(`insert into auth.users (id, email) select id, email from jsonb_to_recordset($1::jsonb) as x(id uuid, email text)
                   on conflict (id) do update set email = excluded.email`, [JSON.stringify(users)]);
  });
}

// Πρώτο πλήρες αντίγραφο (ή ξανά, αν χαθεί η συνέχεια της ροής αλλαγών).
async function snapshot() {
  log.info("πλήρες αντίγραφο από το cloud…");
  const head = await cloud.rpc("sync_head");
  const names = Object.keys(tables);
  for (const tbl of names) {
    let offset = 0, total = 0;
    for (;;) {
      const rows = await cloud.rpc("sync_snapshot", { p_tbl: tbl, p_offset: offset, p_limit: 1000 }, 30000);
      if (!rows.length) break;
      await withReplica(c => upsertRows(c, tbl, rows));
      offset += rows.length; total += rows.length;
      if (rows.length < 1000) break;
    }
    log.info(`  ${tbl}: ${total}`);
  }
  await setState(null, "last_change", head);
  status.lastChange = head;
  log.info(`αντίγραφο έτοιμο (μέχρι την αλλαγή ${head})`);
}

// Νέες αλλαγές από το cloud.
async function pull() {
  let n = 0;
  for (;;) {
    const changes = await cloud.rpc("sync_pull", { p_after: status.lastChange, p_limit: 1000 }, 15000);
    if (!changes.length) break;
    await withReplica(async c => {
      for (const ch of changes) {
        if (!tables[ch.tbl]) continue;
        if (ch.op === "D") await deleteRows(c, ch.tbl, [ch.pk]);
        else await upsertRows(c, ch.tbl, [ch.row]);
      }
      await setState(c, "last_change", changes[changes.length - 1].id);
    });
    status.lastChange = changes[changes.length - 1].id;
    n += changes.length;
    if (changes.length < 1000) break;
  }
  status.lastPull = new Date().toISOString();
  return n;
}

// Στέλνει στο cloud ό,τι έγινε τοπικά όσο δεν υπήρχε internet. Επιστρέφει true όταν δεν μένει τίποτα.
async function push() {
  let map = await getState("idmap", {});
  for (;;) {
    const r = await pool.query("select id, tbl, op, pk, row from sync.outbox order by id limit 200");
    if (!r.rows.length) break;
    const ops = r.rows.map(o => ({ tbl: o.tbl, op: o.op, pk: o.pk, row: o.row }));
    const res = await cloud.rpc("sync_apply", { p_ops: ops, p_map: map }, 60000);
    map = res.map || map;
    if (res.errors && res.errors.length) {
      status.pushErrors += res.errors.length;
      log.warn(`${res.errors.length} τοπικές αλλαγές δεν πέρασαν στο cloud`, res.errors.slice(0, 5));
      const errs = (await getState("push_errors", [])).concat(res.errors.map(e => Object.assign({ at: new Date().toISOString() }, e))).slice(-500);
      await setState(null, "push_errors", errs);
    }
    // Αποθηκεύουμε τον χάρτη id και σβήνουμε τις αλλαγές που στάλθηκαν μαζί, ώστε να μη σταλούν δεύτερη φορά.
    const client = await pool.connect();
    try {
      await client.query("begin");
      await setState(client, "idmap", map);
      await client.query("delete from sync.outbox where id <= $1", [r.rows[r.rows.length - 1].id]);
      await client.query("commit");
    } catch (e) { await client.query("rollback").catch(() => {}); throw e; } finally { client.release(); }
    log.info(`στάλθηκαν ${res.done}/${ops.length} τοπικές αλλαγές στο cloud`);
  }
  // Οι τοπικές γραμμές (id ≥ 10^12) αντικαθίστανται από τις «επίσημες» του cloud, που έρχονται με τη ροή αλλαγών.
  await withReplica(async c => {
    for (const [tbl, t] of Object.entries(tables)) {
      if (t.identity) await c.query(`delete from public.${q(tbl)} where ${q(t.identity)} >= ${cfg.localBase}`);
    }
    await setState(c, "idmap", {});
  });
  await countPending();
  return status.pending === 0;
}

async function countPending() {
  const r = await pool.query("select count(*)::int as n from sync.outbox");
  status.pending = r.rows[0].n;
}

// Δοκιμή βλάβης: αν υπάρχει το αρχείο /data/force-offline, κάνουμε σαν να μην υπάρχει internet.
const forced = () => fs.existsSync(path.join(cfg.dataDir, "force-offline"));

async function healthy() {
  if (forced()) return false;
  try { await cloud.rpc("sync_head", {}, 4000); return true; } catch (e) { return false; }
}

async function start(p) {
  pool = p;
  let fails = 0, oks = 0, busy = false, lastSchema = 0, lastUsers = 0;

  // Εκκίνηση: σχήμα + αντίγραφο (περιμένουμε internet αν χρειάζεται, αλλιώς δουλεύουμε με ό,τι έχουμε).
  for (;;) {
    try {
      await refreshSchema(); await refreshUsers();
      status.lastChange = Number(await getState("last_change", 0)) || 0;
      if (!status.lastChange) await snapshot();
      await countPending();
      if (status.pending) { setMode("resync"); await push(); }
      await pull();
      setMode("online");
      lastSchema = lastUsers = Date.now();
      break;
    } catch (e) {
      status.lastError = e.message;
      const ready = await getState("last_change", 0);
      if (ready) { await loadTables().catch(() => {}); await countPending().catch(() => {}); setMode("offline"); break; }
      log.warn("περιμένω σύνδεση με το cloud για το πρώτο αντίγραφο…", { error: e.message });
      await new Promise(r => setTimeout(r, 10000));
    }
  }

  setInterval(async () => {
    if (busy) return; busy = true;
    try {
      const ok = await healthy();
      if (ok) { oks++; fails = 0; } else { fails++; oks = 0; }
      if (status.mode === "online" && fails >= cfg.failToOffline) setMode("offline");
      if ((status.mode === "offline" || status.mode === "resync") && oks >= cfg.okToOnline) {
        setMode("resync");
        await countPending();
        const done = await push();
        await pull();
        if (done) setMode("online");
      } else if (status.mode === "online" && ok) {
        await pull();
        if (Date.now() - lastSchema > 10 * 60000) { lastSchema = Date.now(); await refreshSchema(); }
        if (Date.now() - lastUsers > 10 * 60000) { lastUsers = Date.now(); await refreshUsers(); }
      } else if (status.mode === "offline") {
        await countPending();
      }
      status.lastError = null;
    } catch (e) {
      status.lastError = e.message;
      log.error("σφάλμα συγχρονισμού", { error: e.message });
      if (/ERR_SYNC_KEY/.test(e.message)) log.error("λάθος SYNC_KEY: έλεγξε το αρχείο .env");
    } finally { busy = false; }
  }, cfg.healthEvery);
}

module.exports = { start, status, pushNow: push, pullNow: pull };
