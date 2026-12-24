// Import: Intervals.icu (przez proxy w Supabase) i plik activities.csv ze Stravy. Zapis lokalny + synchronizacja jak zwykle.
import * as athcsv from "./athcsv.js";
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as core from "./importcore.js";
import * as detail from "./detail.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const DAYS = [[7, "7 dni"], [14, "14 dni"], [30, "30 dni"], [90, "90 dni"], [365, "rok"], [3650, "cała historia"]];
let running = false;

const meta = async () => (await db.getMeta("icu")) || { aid: "", key: "", days: 14, auto: false, autoDays: 7, last: null, lastRes: null };
async function icu(c, kind, path, params) { return api.fn("intervals-proxy", { athlete: c.aid, key: c.key, kind, path, params }); }

async function saveAll(P) {
  const ws = await sync.list("workouts"), byId = new Map(ws.map((w) => [w.id, w]));
  for (const r of P.creates) await sync.localSave("workouts", r);
  for (const { id, patch } of P.patches) { const w = byId.get(id); if (w) await sync.localSave("workouts", { ...w, ...patch }); }
}
async function saveWellness(PW) {
  const dm = await sync.list("daily_metrics"), byId = new Map(dm.map((d) => [d.id, d]));
  for (const r of PW.creates) await sync.localSave("daily_metrics", r);
  for (const { id, patch } of PW.patches) { const d = byId.get(id); if (d) await sync.localSave("daily_metrics", { ...d, ...patch }); }
}

// HRV z Intervals: zapewnia, ze kazdy dzien z HRV w Intervals ma je tez u nas (niezaleznie od mapowania), i zwraca diagnostyke:
// ostatni dzien z HRV (rMSSD) i z HRV SDNN w Intervals. Nie nadpisuje istniejacych wartosci.
async function healHrv(w) {
  const rows = (Array.isArray(w) ? w : []).filter((x) => x && x.id), val = (x) => (x.hrv != null && +x.hrv > 0 ? +x.hrv : null);
  const lastOf = (f) => rows.filter((x) => f(x) != null).map((x) => String(x.id).slice(0, 10)).sort().pop() || null;
  const dm = await sync.list("daily_metrics"), byDay = new Map(dm.filter((d) => d.day).map((d) => [d.day, d]));
  for (const x of rows) { const v = val(x), d = byDay.get(String(x.id).slice(0, 10)); if (v != null && d && d.hrv == null) await sync.localSave("daily_metrics", { ...d, hrv: Math.round(v * 10) / 10 }); }
  return { last: lastOf(val), sdnn: lastOf((x) => (x.hrvSDNN != null && +x.hrvSDNN > 0 ? +x.hrvSDNN : null)), well: lastOf((x) => x.restingHR ?? x.sleepSecs ?? x.steps ?? null), days: rows.length };
}

// ---- Intervals
export async function syncIntervals({ days, progress } = {}) {
  const c = await meta(); if (!c.aid || !c.key) throw new Error("Wpisz Athlete ID i klucz API z Intervals.");
  days = days || c.days || 14; const p = (t) => progress && progress(t);
  p("Pobieram treningi…");
  const acts = (await icu(c, "athlete", "/activities", { oldest: addDays(-days), newest: today() })) || [];
  const existing = await sync.list("workouts"), have = new Map();
  for (const w of existing) if (w.external_ids && w.external_ids.icu) have.set(w.external_ids.icu, w);
  const list = acts.map((a) => ({ a, n: core.fromIcu(a) })).filter((x) => x.n);
  // okrazenia/interwaly: tylko dla najnowszych 25 treningow, ktore ich jeszcze nie maja
  const need = list.filter((x) => x.a.interval_summary && !(have.get(String(x.a.id)) && have.get(String(x.a.id)).details && have.get(String(x.a.id)).details.laps)).sort((a, b) => (a.n.startLocal < b.n.startLocal ? 1 : -1)).slice(0, 25);
  let detErr = 0;
  for (let i = 0; i < need.length; i++) { p(`Szczegóły ${i + 1}/${need.length}…`);
    try { const d = await icu(c, "activity", "/" + need[i].a.id, { intervals: "true" }); const laps = core.compactLaps(d); if (laps.length) need[i].n.details = { ...(need[i].n.details || {}), laps }; } catch (e) { detErr++; } }
  const P = core.plan(list.map((x) => x.n), existing); await saveAll(P);
  let wel = 0;
  let hrvInfo = null;
  try { p("Pobieram dane zdrowotne…"); const w = await icu(c, "athlete", "/wellness", { oldest: addDays(-Math.max(days, 45)), newest: today() });
    const PW = core.planWellness(core.fromIcuWellness(w), await sync.list("daily_metrics")); await saveWellness(PW); wel = PW.creates.length + PW.patches.length;
    hrvInfo = await healHrv(w); } catch (e) { /* zdrowie opcjonalne */ }
  const res = { ...P.stats, wellness: wel, checked: list.length, detErr, hrv: hrvInfo, at: new Date().toISOString() };
  c.last = today(); c.lastRes = res; await db.setMeta("icu", c); return res;
}
export async function autoSync() {                                 // raz dziennie po otwarciu aplikacji (online)
  const c = await meta(); if (!c.auto || !c.aid || !c.key || c.last === today() || !navigator.onLine || running) return null;
  running = true; try { return await syncIntervals({ days: c.autoDays || 7 }); } catch (e) { return null; } finally { running = false; }
}

// ---- Strava (activities.csv)
export async function importStravaText(text) {
  const { items, skipped } = core.parseStravaCsv(text); if (!items.length) throw new Error("W pliku nie znalazłem treningów. Wybierz plik activities.csv z eksportu Stravy.");
  const P = core.plan(items, await sync.list("workouts")); await saveAll(P);
  return { ...P.stats, checked: items.length, skipped };
}

// ---- karta w zakladce Ja
const line = (r) => r ? `Sprawdzono ${r.checked}: nowych ${r.new}, uzupełnionych ${r.merged}, bez zmian ${r.same}${r.wellness ? `, dni zdrowia ${r.wellness}` : ""}${r.skipped ? `, pominięto ${r.skipped}` : ""}${r.detErr ? `, błędy szczegółów ${r.detErr}` : ""}` : "";
export async function cardHtml() {
  const c = await meta();
  return `<div class="card" id="imp"><h2>Import treningów</h2>
    <div class="muted" style="font-size:13px;margin-bottom:8px">Treningi z różnych źródeł łączą się w jeden wpis (po godzinie startu, dystansie i czasie). Brakujące dane są uzupełniane, nic nie jest nadpisywane i nie dubluje się.</div>
    <h3 style="margin:8px 0 4px">Intervals.icu</h3>
    <label for="ia">Athlete ID</label><input id="ia" inputmode="text" autocomplete="off" value="${esc(c.aid)}" placeholder="np. i123456">
    <label for="ik">Klucz API</label><input id="ik" type="password" autocomplete="off" value="${esc(c.key)}" placeholder="Intervals → Settings → Developer Settings">
    <label for="id">Zakres pobierania</label><select id="id">${DAYS.map(([v, n]) => `<option value="${v}"${v === c.days ? " selected" : ""}>${n}</option>`).join("")}</select>
    <label class="chk"><input type="checkbox" id="iauto" ${c.auto ? "checked" : ""}> Pobieraj automatycznie raz dziennie (ostatnie 7 dni, po otwarciu aplikacji)</label>
    <button class="btn" id="ig">Zapisz i pobierz teraz</button><div class="msg" id="im">${c.lastRes ? esc("Ostatnio " + String(c.last) + ": " + line(c.lastRes)) : ""}</div>
    <div class="muted" style="font-size:12px">Klucz zostaje tylko w tym telefonie. Rower w terenie i spacer zapisują się domyślnie jako Rekreacja (zmienisz ✎ w historii).</div>
    <button class="btn sec" id="idet">Pobierz szczegóły ostatnich biegów i rowerów (do 20)</button><div class="msg" id="idm"></div>
    <h3 style="margin:18px 0 4px">Strava</h3>
    <div class="muted" style="font-size:13px">Plik <b>activities.csv</b> z eksportu danych Stravy (Ustawienia → Moje konto → Pobierz lub usuń konto → Pobierz archiwum). Można wczytać ponownie w dowolnym momencie.</div>
    <input type="file" id="sf" accept=".csv,text/csv" style="margin-top:8px"><button class="btn sec" id="ss">Wczytaj plik</button><div class="msg" id="sm"></div>
    <h3 style="margin:18px 0 4px">Lekkoatletyka (PZLA)</h3>
    <div class="muted" style="font-size:13px">Plik CSV z wynikami (kolumny: konkurencja;sezon;wynik;wiatr;data;miasto;kategoria;id_wyniku). Wpisy trafią do Własnego sportu „Lekkoatletyka” jako Zawody i pojawią się w Postępy → Zawody. Ponowny import nie dubluje.</div>
    <input type="file" id="af" accept=".csv,text/csv" style="margin-top:8px"><button class="btn sec" id="as">Wczytaj wyniki</button><div class="msg" id="am"></div></div>`;
}
export function bindCard(root, toast) {
  const $ = (s) => root.querySelector(s);
  $("#ig").onclick = async (ev) => {
    const b = ev.target, msg = $("#im"); b.disabled = true; msg.textContent = "";
    try { const c = await meta(); c.aid = $("#ia").value.replace(/\s/g, ""); c.key = $("#ik").value.replace(/[\s"']/g, ""); c.days = +$("#id").value; c.auto = $("#iauto").checked; await db.setMeta("icu", c);
      if (!navigator.onLine) throw new Error("Brak internetu. Ustawienia zapisane, pobierzesz po powrocie online.");
      const r = await syncIntervals({ days: c.days, progress: (t) => (msg.textContent = t) }); msg.textContent = "Gotowe. " + line(r); if (toast) toast("Import zakończony"); }
    catch (e) { msg.textContent = e.message || "Nie udało się."; } finally { b.disabled = false; }
  };
  $("#idet").onclick = async (ev) => { const b = ev.target, msg = $("#idm"); b.disabled = true; try { const r = await detail.backfill((t) => (msg.textContent = t)); msg.textContent = r.total ? `Gotowe: ${r.ok} z ${r.total}${r.fail ? `, bez danych ${r.fail}` : ""}.` : "Wszystko już pobrane."; } catch (e) { msg.textContent = e.message || "Nie udało się."; } finally { b.disabled = false; } };
  $("#as").onclick = async (ev) => {
    const f = $("#af").files[0], msg = $("#am"); if (!f) { msg.textContent = "Najpierw wybierz plik."; return; }
    ev.target.disabled = true; msg.textContent = "Wczytuję…";
    try { const r = await athcsv.importText(await f.text()); msg.textContent = `Gotowe: nowych ${r.added}, już były ${r.same}${r.skipped ? ", pominięto " + r.skipped : ""}.`; if (toast) toast("Import zakończony"); } catch (e) { msg.textContent = e.message || "Nie udało się."; } finally { ev.target.disabled = false; }
  };
  $("#ss").onclick = async (ev) => {
    const f = $("#sf").files[0], msg = $("#sm"); if (!f) { msg.textContent = "Najpierw wybierz plik."; return; }
    ev.target.disabled = true; msg.textContent = "Wczytuję…";
    try { const r = await importStravaText(await f.text()); msg.textContent = "Gotowe. " + line(r); if (toast) toast("Import zakończony"); } catch (e) { msg.textContent = e.message || "Nie udało się."; } finally { ev.target.disabled = false; }
  };
}
