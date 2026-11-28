// Synchronizacja offline-first: zapis zawsze najpierw lokalnie, potem kolejka -> Supabase; pobieranie zmian po updated_at.
import * as db from "./idb.js";
import * as api from "./api.js";

export const bus = new EventTarget();
export const state = { syncing: false, online: null, lastOk: null, error: null, pending: 0, failed: 0 };
const notify = () => bus.dispatchEvent(new Event("change"));
const PAGE = 1000;

export async function refreshCounts() {
  const ob = await db.all("outbox");
  state.pending = ob.filter((e) => !e.failed).length; state.failed = ob.filter((e) => e.failed).length;
}

// Zapis lokalny (+ kolejka). Zwraca zapisany wiersz.
export async function localSave(table, row) {
  const pk = db.pkOf(table); const uid = api.userId();
  row = { ...row };
  if (!row[pk]) row[pk] = crypto.randomUUID();
  if (table !== "exercises" || row.user_id !== null) row.user_id = row.user_id || uid;
  await db.put(table, row);
  await db.put("outbox", { table, pk: row[pk], at: Date.now() });
  await refreshCounts(); notify(); schedule();
  return row;
}
// Kasowanie "miekkie": wiersz zostaje z deleted_at, zeby zmiana dotarla na inne urzadzenia.
export async function localDelete(table, id) {
  const row = await db.get(table, id); if (!row) return;
  return localSave(table, { ...row, deleted_at: new Date().toISOString() });
}
// Usuwa trening razem z seriami i odcinkami (miekko, zmiana dojdzie na inne urzadzenia).
export async function deleteWorkout(id) {
  for (const t of ["workout_sets", "workout_intervals"]) for (const r of await list(t)) if (r.workout_id === id) await localDelete(t, r.id);
  await localDelete("workouts", id);
}
export async function list(table) { return (await db.all(table)).filter((r) => !r.deleted_at); }

const SKIP = new Set(["created_at", "updated_at"]);
function payload(row) { const o = {}; for (const k of Object.keys(row)) if (!SKIP.has(k) && row[k] !== undefined) o[k] = row[k]; return o; }
const denied = (e) => /permission denied|row-level security|could not find the .* column|does not exist/i.test(e.raw || e.message || "");
// bledy "chwilowe lub konfiguracyjne": nie odrzucamy danych, tylko czekamy i probujemy pozniej
const fatal = (e) => e.network || !e.status || e.status >= 500 || e.status === 401 || e.status === 429 || ((e.status === 403 || e.status === 400 || e.status === 404) && denied(e));

async function push() {
  const ob = (await db.all("outbox")).filter((e) => !e.failed || denied({ raw: e.err }));   // odrzucone przez uprawnienia: ponawiamy
  if (!ob.length) return;
  const by = new Map();
  for (const e of ob) { if (!by.has(e.table)) by.set(e.table, new Map()); const m = by.get(e.table); if (!m.has(e.pk)) m.set(e.pk, []); m.get(e.pk).push(e.seq); }
  for (const table of db.TABLES) {
    const m = by.get(table); if (!m) continue;
    const items = [];
    for (const [pk, seqs] of m) { const row = await db.get(table, pk); if (row) items.push({ pk, seqs, row: payload(row) }); else for (const s of seqs) await db.del("outbox", s); }
    // jeden request na zestaw kluczy (PostgREST wymaga takich samych kluczy w paczce)
    const sig = new Map();
    for (const it of items) { const k = Object.keys(it.row).sort().join(","); if (!sig.has(k)) sig.set(k, []); sig.get(k).push(it); }
    for (const group of sig.values()) {
      for (let i = 0; i < group.length; i += 200) {
        const chunk = group.slice(i, i + 200);
        const path = `${table}?on_conflict=${db.pkOf(table)}`; const hdr = { Prefer: "resolution=merge-duplicates,return=minimal" };
        try {
          await api.rest("POST", path, chunk.map((c) => c.row), hdr);
          for (const c of chunk) for (const s of c.seqs) await db.del("outbox", s);
        } catch (e) {
          if (fatal(e)) throw e;
          for (const c of chunk) {                       // paczka odrzucona: sprawdz po jednym
            try { await api.rest("POST", path, [c.row], hdr); for (const s of c.seqs) await db.del("outbox", s); }
            catch (e2) { if (fatal(e2)) throw e2; for (const s of c.seqs) await db.put("outbox", { seq: s, table, pk: c.pk, failed: true, err: e2.raw || e2.message }); }
          }
        }
      }
    }
  }
}

async function pullTable(table) {
  const pk = db.pkOf(table);
  let since = await db.getMeta("since_" + table);
  const pending = new Set((await db.all("outbox")).filter((e) => e.table === table).map((e) => e.pk));
  for (let guard = 0; guard < 200; guard++) {
    let q = `${table}?select=*&order=updated_at.asc&limit=${PAGE}`;
    if (since) q += `&updated_at=gte.${encodeURIComponent(since)}`;
    const rows = await api.rest("GET", q);
    if (!rows.length) break;
    await db.putMany(table, rows.filter((r) => !pending.has(r[pk])));
    const last = rows[rows.length - 1].updated_at;
    const same = last === since; since = last; await db.setMeta("since_" + table, since);
    if (rows.length < PAGE || same) break;
  }
}
async function pull() { await Promise.all(db.TABLES.map(pullTable)); }

let running = false, again = false, timer = null;
export function schedule(ms = 700) { clearTimeout(timer); timer = setTimeout(syncNow, ms); }
export async function syncNow() {
  if (!api.getSession()) return;
  if (running) { again = true; return; }
  running = true; state.syncing = true; notify();
  try {
    await push(); await pull();
    state.lastOk = Date.now(); state.error = null; state.online = true;
    await db.setMeta("lastOk", state.lastOk);
  } catch (e) {
    state.error = e.message; if (e.network) state.online = false;
  } finally {
    running = false; state.syncing = false; await refreshCounts(); notify();
    if (again) { again = false; schedule(300); }
  }
}
export async function start() {
  state.lastOk = (await db.getMeta("lastOk")) || null;
  await refreshCounts(); notify();
  window.addEventListener("online", () => schedule(200));
  window.addEventListener("offline", () => { state.online = false; notify(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") schedule(300); });
  setInterval(() => { if (document.visibilityState === "visible") schedule(100); }, 60000);
  schedule(100);
}
