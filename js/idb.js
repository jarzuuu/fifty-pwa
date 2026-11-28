// Lokalna baza w telefonie (IndexedDB): kopie tabel + kolejka "do wyslania" (outbox) + drobne ustawienia.
export const TABLES = ["profiles", "workouts", "workout_sets", "workout_intervals", "exercises",
  "favorite_templates", "goals", "plans", "ai_recommendations", "daily_metrics", "xp_events"]; // rodzice przed dziecmi
export const PK = { profiles: "user_id" };
export const pkOf = (t) => PK[t] || "id";

const NAME = "fifty", VER = 1;
let _db;
export function open() {
  if (_db) return _db;
  _db = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const t of TABLES) if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath: pkOf(t) });
      if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
      if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "k" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { _db = null; rej(r.error); };
  });
  return _db;
}
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
async function store(name, mode = "readonly") { return (await open()).transaction(name, mode).objectStore(name); }
export const get = async (t, k) => wrap((await store(t)).get(k));
export const put = async (t, v) => wrap((await store(t, "readwrite")).put(v));
export const del = async (t, k) => wrap((await store(t, "readwrite")).delete(k));
export const all = async (t) => wrap((await store(t)).getAll());
export const count = async (t) => wrap((await store(t)).count());
export const clear = async (t) => wrap((await store(t, "readwrite")).clear());
export async function putMany(t, arr) {
  if (!arr.length) return;
  const d = await open(); const tx = d.transaction(t, "readwrite"); const s = tx.objectStore(t);
  arr.forEach((v) => s.put(v));
  return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}
export const getMeta = async (k) => (await get("meta", k))?.v;
export const setMeta = (k, v) => put("meta", { k, v });
export async function wipe() { for (const t of [...TABLES, "outbox", "meta"]) await clear(t); }
