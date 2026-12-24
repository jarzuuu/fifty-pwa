// Szczegoly treningu z Intervals: pobierane leniwie (po stuknieciu), zapis w workouts.details.det, potem dziala offline.
import * as db from "./idb.js";
import * as api from "./api.js";
import * as sync from "./sync.js";
import * as body from "./body.js";
import { compactStreams, zoneSeconds } from "./streams.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pace = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "–");
const dur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`; };
const BE_NAME = { 400: "400 m", 800: "800 m", 1000: "1 km", 1609: "1 mila", 3000: "3 km", 5000: "5 km", 10000: "10 km", 15000: "15 km", 21098: "półmaraton", 42195: "maraton" };
export const canFetch = (w) => !!(w && w.external_ids && w.external_ids.icu && ["run", "treadmill", "bike", "walk"].includes(w.sport));

function polyline(vals, W, H, inv) { const v = vals.map((x, i) => [i, x]).filter((p) => p[1] != null); if (v.length < 2) return ""; const ys = v.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), sp = hi - lo || 1;
  return v.map((p) => `${((p[0] / (vals.length - 1)) * W).toFixed(1)},${(inv ? ((p[1] - lo) / sp) * H : H - ((p[1] - lo) / sp) * H).toFixed(1)}`).join(" "); }
function route(rt) { const la = rt.map((p) => p[0]), ln = rt.map((p) => p[1]), a = Math.min(...la), b = Math.max(...la), c = Math.min(...ln), d = Math.max(...ln); const k = Math.cos(((a + b) / 2) * Math.PI / 180), w = (d - c) * k || 1e-6, h = b - a || 1e-6, S = 200 / Math.max(w, h);
  const pt = (p) => `${(((p[1] - c) * k) * S + 10).toFixed(1)},${((b - p[0]) * S + 10).toFixed(1)}`, W = w * S + 20, H = h * S + 20; return `<svg viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" style="width:100%;max-height:180px"><polyline points="${rt.map(pt).join(" ")}" fill="none" stroke="var(--acc,#4da3ff)" stroke-width="3" stroke-linejoin="round"/><circle cx="${pt(rt[0]).split(",")[0]}" cy="${pt(rt[0]).split(",")[1]}" r="4" fill="#3ecf8e"/><circle cx="${pt(rt[rt.length - 1]).split(",")[0]}" cy="${pt(rt[rt.length - 1]).split(",")[1]}" r="4" fill="#ff6b6b"/></svg>`; }

export function html(w, zones) {
  const d = w.details && w.details.det; if (!d) return "";
  const run = w.sport === "run" || w.sport === "treadmill" || w.sport === "walk"; let h = "";
  const bike = /bike|ride|cycl/i.test(w.sport || "") && !run, kmh = (x) => ((d.unit / x[0]) * 3.6);
  if (w.distance_km && w.duration_min && (run || bike)) { const t = w.duration_min * 60, big = run ? pace((t / w.distance_km)) + "<small> /km</small>" : ((w.distance_km / t) * 3600).toFixed(1).replace(".", ",") + "<small> km/h</small>";
    h += `<div class="gbig">${String(w.distance_km).replace(".", ",")}<small> km</small> · ${big}</div>`; }
  if (d.rt && d.rt.length > 2) h += `<div class="dh">Trasa</div>${route(d.rt)}`;
  if (d.sp && d.sp.length) { const full = d.sp.map((x, i) => [x, i]).filter(([x]) => x[3] === d.unit), val = (x) => (run ? (x[0] * d.unit) / x[3] : bike ? kmh(x) : x[0]), v = full.map(([x]) => val(x)); let h2 = "";
    if (v.length) { const avg = v.reduce((a, b) => a + b, 0) / v.length, fast = run || !bike ? Math.min(...v) : Math.max(...v), lo = Math.min(...v), hi = Math.max(...v), rng = Math.max(1e-9, hi - lo);
      const better = (x) => (run || !bike ? x < avg : x > avg);
      h2 = `<div class="dh">Podziały co ${d.unit / 1000} km</div>` + d.sp.map((x, i) => { const isFull = x[3] === d.unit, per = val(x), good = run || !bike ? (hi > lo ? 1 - (per - lo) / rng : 1) : (hi > lo ? (per - lo) / rng : 1), wd = Math.round((0.3 + 0.7 * good) * 120);
        const col = !isFull ? "#6b7280" : per === fast ? "#ff9f43" : better(per) ? "#3ecf8e" : "#4da3ff";
        return `<div class="gsp"><b>${i + 1}${isFull ? "" : "*"}</b><i style="width:${wd}px;background:${col}"></i><span>${run ? pace(per) + "/km" : bike ? per.toFixed(1).replace(".", ",") + " km/h" : dur(x[0])}${x[1] ? " · " + x[1] + " bpm" : ""}${x[2] ? " · +" + x[2] + " m" : ""}</span></div>`; }).join("");
      const fi = full.find(([x]) => (run || !bike ? val(x) : val(x)) === fast), hrs = full.map(([x]) => x[1]).filter(Boolean);
      const pill = [`Najszybszy odcinek: ${fi[1] + 1} (${run ? pace(fast) + "/km" : bike ? fast.toFixed(1).replace(".", ",") + " km/h" : dur(fast)})`, hrs.length > 1 ? `Tętno ${hrs[0]} → ${hrs[hrs.length - 1]} bpm` : ""].filter(Boolean).join(". ") + ".";
      h2 += `<div class="gpill">${pill}</div>`; }
    h += h2; }
  if (d.pf) { const p = d.pf; if (p.pace && p.pace.some(Boolean) && run) h += `<div class="dh">Tempo wzdłuż trasy (wyżej = szybciej)</div><svg viewBox="0 0 300 50" style="width:100%"><polyline points="${polyline(p.pace, 300, 50, true)}" fill="none" stroke="#4da3ff" stroke-width="2"/></svg>`;
    if (p.hr && p.hr.some(Boolean)) h += `<div class="dh">Tętno wzdłuż trasy</div><svg viewBox="0 0 300 50" style="width:100%"><polyline points="${polyline(p.hr, 300, 50)}" fill="none" stroke="#ff6b6b" stroke-width="2"/></svg>`;
    if (p.alt && p.alt.some((x) => x != null) && d.gain != null) h += `<div class="dh">Wysokość (suma podbiegów ${d.gain} m)</div><svg viewBox="0 0 300 50" style="width:100%"><polyline points="${polyline(p.alt, 300, 50)}" fill="none" stroke="#9aa5b1" stroke-width="2"/></svg>`; }
  if (d.hh && zones) { const z = zoneSeconds(d.hh, zones.z), tot = z.reduce((a, b) => a + b, 0) || 1; h += `<div class="dh">Czas w strefach tętna</div>` + z.map((s, i) => `<div class="dx"><b>${body.ZONE_NAMES[i][0]}</b><span style="display:flex;gap:8px;align-items:center;justify-content:flex-end"><i style="display:inline-block;height:8px;width:${Math.round((s / tot) * 90)}px;background:#4da3ff;border-radius:4px"></i>${dur(s)} · ${Math.round((s / tot) * 100)}%</span></div>`).join(""); }
  if (d.be && Object.keys(d.be).length) h += `<div class="dh">Najlepsze odcinki w tym treningu</div>` + Object.entries(d.be).map(([k, s]) => `<div class="dx"><b>${BE_NAME[k] || k + " m"}</b><span>${dur(s)} · ${pace((s / +k) * 1000)}/km</span></div>`).join("");
  return h;
}
export async function zonesNow() { const p = (await db.get("profiles", api.userId())) || {}; const b = (p.settings && p.settings.body) || {}; return body.hrZones({ lthr: +b.lthr || 0, hrmax: +p.hr_max || 0 }); }

// pobiera strumienie, zapisuje; zwraca true gdy zapisano. Rzuca Error z polskim komunikatem.
export async function fetchDetail(w) {
  const c = await db.getMeta("icu"); if (!c || !c.aid || !c.key) throw new Error("Najpierw zapisz Athlete ID i klucz w Ja → Konto → Import.");
  if (!navigator.onLine) throw new Error("Brak internetu. Szczegóły pobierzesz po powrocie online.");
  const r = await api.fn("intervals-proxy", { athlete: c.aid, key: c.key, kind: "activity", path: "/" + w.external_ids.icu + "/streams.json", params: { types: "time,distance,heartrate,velocity_smooth,altitude,latlng" } });
  const det = compactStreams(Array.isArray(r) ? r : (r && r.streams) || [], w.sport); if (!det) throw new Error("Intervals nie ma szczegółowych danych dla tego treningu.");
  const cur = (await db.get("workouts", w.id)) || w; await sync.localSave("workouts", { ...cur, details: { ...(cur.details || {}), det } }); w.details = { ...(w.details || {}), det }; return true;
}
export async function backfill(progress, max = 20) {
  const ws = (await sync.list("workouts")).filter((w) => canFetch(w) && !(w.details && w.details.det && w.details.det.v >= 4)).sort((a, b) => (b.workout_date > a.workout_date ? 1 : -1)).slice(0, max); let ok = 0, fail = 0;
  for (let i = 0; i < ws.length; i++) { progress && progress(`Szczegóły ${i + 1}/${ws.length}…`); try { await fetchDetail(ws[i]); ok++; } catch (e) { fail++; if (/Najpierw|Brak internetu/.test(e.message)) throw e; } }
  return { ok, fail, total: ws.length };
}
