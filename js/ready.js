// Gotowosc: liczby z ostatnich dni na tle Twojej normy z 28 dni (bez werdyktu, same dane) + karta "Na dziś" od trenera.
import * as sync from "./sync.js";
import * as xp from "./xp.js";
import * as coach from "./coach.js";
import * as week from "./week.js";
import { md } from "./trener.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const med = (a) => { a = a.filter((x) => x != null && !isNaN(x)).map(Number).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const r1 = (x) => Math.round(x * 10) / 10;
const loadOf = (w) => (+w.duration_min || 0) * (+w.rpe || (w.category === "rekreacja" ? 3 : 5));

// czysta funkcja: dane -> metryki (testowalna)
export function metrics(dm, ws, todayDn = xp.todayDn()) {
  const rows = dm.filter((d) => d.day && xp.dn(d.day) <= todayDn).sort((a, b) => (a.day < b.day ? -1 : 1));
  const recent = rows.filter((d) => xp.dn(d.day) >= todayDn - 2), base = rows.filter((d) => xp.dn(d.day) < todayDn - 2 && xp.dn(d.day) >= todayDn - 31);
  const wide = rows.filter((d) => xp.dn(d.day) >= todayDn - 6);   // HRV bywa przysylany z opoznieniem: szukamy do 7 dni wstecz
  const last = (k) => { const src = k === "hrv" ? wide : recent; for (let i = src.length - 1; i >= 0; i--) if (src[i][k] != null) return { v: +src[i][k], day: src[i].day }; return null; };
  const out = {};
  for (const [key, k, unit] of [["hrv", "hrv", "ms"], ["rhr", "resting_hr", "bpm"], ["sleep", "sleep_min", "min"]]) {
    const cur = last(k), bs = base.map((d) => d[k]).filter((x) => x != null), n = bs.length;
    out[key] = cur ? { v: cur.v, day: cur.day, ago: todayDn - xp.dn(cur.day), unit, base: n >= 5 ? r1(med(bs)) : null, n } : null;
  }
  const inDays = (a, b) => ws.filter((w) => { const d = xp.dn(w.workout_date); return d >= todayDn - b && d <= todayDn - a; });
  const acute = inDays(0, 6).reduce((s, w) => s + loadOf(w), 0), prev = [inDays(7, 13), inDays(14, 20), inDays(21, 27)].map((l) => l.reduce((s, w) => s + loadOf(w), 0));
  const chronic = prev.filter((x, i) => x > 0 || i === 0).length ? prev.reduce((a, b) => a + b, 0) / 3 : 0;
  out.load = { acute: Math.round(acute), chronic: Math.round(chronic), ratio: chronic > 0 ? r1(acute / chronic) : null, sessions7: inDays(0, 6).length };
  let streak = 0; const days = new Set(ws.map((w) => xp.dn(w.workout_date))); for (let d = todayDn; days.has(d); d--) streak++;
  out.streakDays = streak; out.restedToday = !days.has(todayDn);
  return out;
}
const dot = (lvl) => `<i style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:var(--${lvl})"></i>`;
function level(key, m) {
  if (key === "load") return m.ratio == null ? "mut" : m.ratio > 1.5 ? "err" : m.ratio > 1.3 || m.ratio < 0.6 ? "warn" : "ok";
  if (!m || m.base == null) return "mut";
  const d = m.v - m.base, pct = m.base ? d / m.base : 0;
  if (key === "hrv") return pct < -0.2 ? "err" : pct < -0.1 ? "warn" : "ok";
  if (key === "rhr") return d >= 7 ? "err" : d >= 4 ? "warn" : "ok";
  return m.v < 360 ? "err" : m.v < 420 ? "warn" : "ok";   // sen
}
const fmtSleep = (min) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} min`;
const dmy = (iso) => iso.slice(8, 10) + "." + iso.slice(5, 7);
// wskazowka, dlaczego brak HRV: wynik ostatniej synchronizacji z Intervals (h = res.hrv)
function hrvWhy(h) {
  if (!h) return "";
  if (h.last) return `ostatnie HRV w Intervals: ${dmy(h.last)}`;
  if (h.sdnn) return `Intervals ma tylko HRV typu SDNN (ostatnie ${dmy(h.sdnn)}), a Fifty używa rMSSD`;
  if (h.well) return "Intervals nie dostaje HRV ze źródła (sprawdź synchronizację HRV w Health Sync)";
  return "";
}
export function readyHtml(M, hrvInfo) {
  const row = (label, key, fmt) => { const m = M[key]; if (!m) { const why = key === "hrv" ? hrvWhy(hrvInfo) : ""; return `<div class="kv"><span>${label}</span><b class="muted">${key === "hrv" ? "brak w ostatnich 7 dniach" : "brak danych"}${why ? `<br><small>${esc(why)}</small>` : ""}</b></div>`; }
    const dlt = m.base != null ? ` <small class="muted">(norma ${key === "sleep" ? fmtSleep(m.base) : m.base}${key === "sleep" ? "" : " " + m.unit}, ${m.v - m.base >= 0 ? "+" : ""}${key === "sleep" ? Math.round(m.v - m.base) + " min" : r1(m.v - m.base)})</small>` : ` <small class="muted">(za mało danych na normę)</small>`;
    const old = m.ago > 0 ? ` <small class="muted">[sprzed ${m.ago} dn.]</small>` : "";
    return `<div class="kv"><span>${dot(level(key, m))}${label}</span><b>${fmt(m)}${old}${dlt}</b></div>`; };
  const L = M.load, noWell = !M.hrv && !M.rhr && !M.sleep;
  return `<details class="card fold" id="ready"${(() => { try { return localStorage.getItem("fifty_rdy") === "0" ? "" : " open"; } catch { return " open"; } })()}><summary><h2>Gotowość</h2></summary>${noWell ? '<div class="muted" style="font-size:13px;margin-bottom:6px">Sen, HRV i tętno spoczynkowe pojawią się po imporcie z Intervals (karta Import w Ja).</div>' : ""}
    ${row("HRV", "hrv", (m) => m.v + " ms")}${row("Tętno spoczynkowe", "rhr", (m) => m.v + " bpm")}${row("Sen", "sleep", (m) => fmtSleep(m.v))}
    <div class="kv"><span>${dot(level("load", L))}Obciążenie 7 dni</span><b>${L.acute} <small class="muted">(śr. 3 tyg. ${L.chronic}${L.ratio != null ? ", stosunek " + String(L.ratio).replace(".", ",") : ""})</small></b></div>
    <div class="kv"><span>Dni z rzędu z treningiem</span><b>${M.streakDays}</b></div>
    <div class="muted" style="font-size:12px;margin-top:6px">Obciążenie = minuty × RPE (bez RPE: 5, rekreacja: 3). Kolor: zielony w normie, żółty uwaga, czerwony wyraźne odchylenie.</div></details>`;
}

// ---- Na dziś (AI, jedna odpowiedz na dzien, zapisywana w ai_recommendations)
const DEC = { wg_planu: ["Wg planu", "ok"], lzej: ["Lżej", "warn"], odpoczynek: ["Odpoczynek", "warn"], zmiana: ["Zmiana sesji", "blue"] };
export async function todayRec() { const t = xp.iso(xp.todayDn()); return (await sync.list("ai_recommendations")).filter((r) => r.kind === "na_dzis" && r.day === t).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0] || null; }
export function recHtml(rec, hasPlan) {
  const c = rec && rec.content, d = c && DEC[c.decyzja];
  return `<div class="card" id="nadzis"><h2>Na dziś</h2>
    ${c ? `<div style="margin-bottom:8px"><span style="display:inline-block;padding:3px 10px;border-radius:10px;background:var(--${d ? d[1] : "blue"});color:#0B1620;font-weight:700;font-size:13px">${esc(d ? d[0] : c.decyzja)}</span></div><div style="font-size:15px;line-height:1.45">${md(c.odpowiedz)}</div>${c.zmiana_sesji ? `<div class="muted" style="font-size:14px;margin-top:6px">Propozycja: ${esc(c.zmiana_sesji)}</div>` : ""}`
       : `<div class="muted" style="font-size:14px">${hasPlan ? "Trener oceni dzisiejszy plan na tle gotowości i ostatnich dni." : "Trener podpowie, co zrobić dziś, na podstawie gotowości i ostatnich dni."}</div>`}
    <button class="btn sec sm" id="ndgo">${c ? "Odśwież" : "Zapytaj trenera o dziś"}</button><div class="tinfo" id="ndi"></div></div>`;
}
export function bindRec(root, redraw) {
  const b = root.querySelector("#ndgo"); if (!b) return;
  b.onclick = async () => {
    const i = root.querySelector("#ndi"); if (!navigator.onLine) { i.textContent = "Trener potrzebuje internetu."; return; }
    b.disabled = true; i.textContent = "Trener ocenia dzień…";
    try { const r = await naDzis(); await redraw(); const n = root.querySelector("#ndi"); if (n) n.textContent = (r.cap ? `Zapytań dziś: ${r.used}/${r.cap}` : "Własny klucz Gemini"); }
    catch (e) { i.textContent = e.message || "Błąd"; b.disabled = false; }
  };
}
const SCHEMA = { type: "object", required: ["decyzja", "odpowiedz", "zmiana_sesji"], properties: { decyzja: { type: "string", enum: Object.keys(DEC) }, odpowiedz: { type: "string", description: "2-4 zdania: decyzja i dlaczego, z liczbami z kontekstu" }, zmiana_sesji: { type: "string", description: "konkretna zmiana sesji albo pusty string" } } };
const RULES = `Jesteś trenerem. Użytkownik pyta, co zrobić DZIŚ. Odpowiedz jedną decyzją:
- "wg_planu": plan na dziś jest rozsądny przy obecnej gotowości,
- "lzej": zrób to samo krócej lub łatwiej (podaj jak, z liczbami),
- "odpoczynek": dziś lepiej nie trenować (tylko gdy dane wyraźnie to uzasadniają: wyraźnie niska gotowość, wiele dni z rzędu, choroba w pamięci),
- "zmiana": zamień sesję na inną (podaj jaką).
ZASADY: opieraj się wyłącznie na liczbach z kontekstu ("gotowosc", "ostatnie_treningi", "plan_na_dzis", "tydzien_docelowy"), nie wymyślaj danych. Nie powtarzaj liczb bez wniosku: najpierw decyzja, potem 1-2 kluczowe liczby. Brak danych o śnie/HRV to nie powód do odpoczynku. Gdy brak planu na dziś, zaproponuj rozsądną sesję zgodną z celami i fazą strategii. Odciążenie i test w tygodniu strategii mają pierwszeństwo przed chęcią "dociśnięcia". Przy objawach choroby lub bólu zaleć odpoczynek i nie diagnozuj. Po polsku, bez lania wody.`;
export async function naDzis() {
  const [{ ctx, style }, dm, ws] = await Promise.all([coach.buildContext("zmęczenie sen", { all: true, lite: true }), sync.list("daily_metrics"), sync.list("workouts")]);
  const t = xp.todayDn(), mon = xp.iso(xp.monday(t)), idx = t - xp.monday(t), M = metrics(dm, ws, t);
  ctx.gotowosc = { hrv: M.hrv && { ms: M.hrv.v, norma: M.hrv.base }, tetno_spoczynkowe: M.rhr && { bpm: M.rhr.v, norma: M.rhr.base }, sen_min: M.sleep && { min: M.sleep.v, norma: M.sleep.base }, obciazenie_7dni: M.load, dni_z_rzedu_z_treningiem: M.streakDays, dzis_juz_trenowal: !M.restedToday };
  const W = await coach.activeWeek(mon);
  if (W) { const d = (W.plan.dni || [])[idx]; ctx.plan_na_dzis = { dzien: d && { tytul: d.tytul, rodzaj: d.rodzaj, czas_min: d.czas_min, intensywnosc: d.intensywnosc, alternatywa: d.warunki_i_alternatywa, przebieg: d.przebieg }, sesje: (W.plan.sessions || []).filter((s) => week.dayOf(s) === idx).map((s) => s.nazwa) }; }
  else ctx.plan_na_dzis = null;
  ctx.ostatnie_treningi_14_dni = (ctx.ostatnie_treningi_14_dni || []).slice(0, 5);
  delete ctx.podsumowania_tygodni_8; delete ctx.rekordy_silowe_1rm; delete ctx.profil;
  const { j, used, cap } = await coach.callModel(`${RULES}\n\n${style}\n\nKONTEKST (JSON):\n${JSON.stringify(ctx)}`, "Co mam dziś zrobić?", SCHEMA, 0.3);
  const day = xp.iso(t), old = await todayRec();
  await sync.localSave("ai_recommendations", { ...(old || {}), kind: "na_dzis", day, content: { decyzja: j.decyzja, odpowiedz: j.odpowiedz, zmiana_sesji: j.zmiana_sesji || "" } });
  return { used, cap };
}

export function bindReady(root) { const d = root.querySelector("#ready"); if (d) d.addEventListener("toggle", () => { try { localStorage.setItem("fifty_rdy", d.open ? "1" : "0"); } catch { /* brak pamieci */ } }); }
