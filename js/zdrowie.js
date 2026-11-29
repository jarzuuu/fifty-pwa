// Ja -> Zdrowie: regeneracja (sen, tetno spoczynkowe, HRV, kroki, forma), waga, badania. Dane tylko lokalnie i w Twojej bazie; badania nie trafiaja do czatu AI.
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as xp from "./xp.js";
import { lineChart, barChart, bindCharts, ensureCss } from "./postepy.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const RANGES = [[8, "8 tyg."], [12, "12 tyg."], [26, "6 mies."], [52, "Rok"]];
const MARKERS = [["total_chol", "Cholesterol całkowity", "mg/dL", "orientacyjnie poniżej 190", 38.67], ["ldl", "LDL", "mg/dL", "zależnie od ryzyka; często poniżej 115, przy wysokim ryzyku niżej", 38.67], ["hdl", "HDL", "mg/dL", "orientacyjnie powyżej 40 (mężczyźni) / 45 (kobiety)", 38.67],
  ["triglycerides", "Trójglicerydy", "mg/dL", "orientacyjnie poniżej 150", 88.57], ["glucose", "Glukoza na czczo", "mg/dL", "orientacyjnie 70-99", 18.016], ["hba1c", "HbA1c", "%", "orientacyjnie poniżej 5,7", 1], ["systolic", "Ciśnienie skurczowe", "mmHg", "orientacyjnie poniżej 130", 1], ["diastolic", "Ciśnienie rozkurczowe", "mmHg", "orientacyjnie poniżej 85", 1]];
const MMOL = new Set(["total_chol", "ldl", "hdl", "triglycerides", "glucose"]);
let st = { sub: "reg", rng: 12, chart: "sleep" };
const plDate = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const short = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}`;
const num = (x) => { const v = parseFloat(String(x ?? "").replace(",", ".")); return isNaN(v) ? null : v; };
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const f1 = (x, d = 1) => String(Math.round(x * 10 ** d) / 10 ** d).replace(".", ",");
const fx = (x, d = 1) => x.toFixed(d).replace(".", ",");   // stala liczba miejsc (+4,0)

// ---- zapis dziennego wskaznika (jeden wiersz na dzien: unikalne user_id + day)
export async function upsertMetric(day, mut) {
  const row = (await db.all("daily_metrics")).find((r) => r.day === day) || { user_id: api.userId(), day, extra: {} };
  const nr = { ...row, deleted_at: null, extra: { ...(row.extra || {}) } }; mut(nr);
  return sync.localSave("daily_metrics", nr);
}

const chips = (items) => `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px">${items.map(([a, b, c]) => `<div style="background:#1D2025;border-radius:12px;padding:8px 12px;min-width:44%;flex:1"><div class="muted" style="font-size:12px">${esc(a)}</div><b style="font-size:17px">${esc(b)}</b>${c ? `<div class="muted" style="font-size:12px">${esc(c)}</div>` : ""}</div>`).join("")}</div>`;
const seg = (id, items, cur) => `<div class="seg scroll" id="${id}">${items.map(([k, n]) => `<button data-k="${k}" class="${String(k) === String(cur) ? "on" : ""}">${n}</button>`).join("")}</div>`;
const pts = (rows, key, mapf = (x) => x) => rows.filter((r) => r[key] != null).map((r) => ({ t: Date.parse(r.day), y: mapf(+r[key]), tip: `${plDate(r.day)}: ${f1(mapf(+r[key]))}`, day: r.day }));
function withAvg(p, name, n = 7) { const out = p.map((q, i) => { const w = p.slice(Math.max(0, i - n + 1), i + 1); return w.length >= 3 ? { t: q.t, y: avg(w.map((x) => x.y)), tip: `${plDate(q.day)}: średnia ${n} pom. ${f1(avg(w.map((x) => x.y)))}`, nodot: true } : null; }).filter(Boolean); return [{ pts: p }, { pts: out, cls: "ln2", dots: false }]; }
const wkBars = (p, unit, fmt = f1) => { const by = new Map(); for (const q of p) { const d = new Date(q.t), w = (d.getUTCDay() + 6) % 7, m = xp.iso(Math.round(q.t / 864e5) - w); (by.get(m) || by.set(m, []).get(m)).push(q.y); } return [...by].sort().map(([m, a]) => { const v = avg(a); return { l: short(m), tot: v, tip: `tydzień od ${short(m)}: ${fmt(v)} ${unit}`, segs: [{ y: v, c: 0 }] }; }); };

// ---------------------------------------------------------------- regeneracja
async function recovery(el) {
  const t = xp.todayDn(), since = t - st.rng * 7;
  const rows = (await sync.list("daily_metrics")).filter((r) => xp.dn(r.day) >= since - 40).sort((a, b) => (a.day < b.day ? -1 : 1)).map((r) => ({ ...r, sleep_h: r.sleep_min >= 180 ? r.sleep_min / 60 : null, steps: r.extra && r.extra.steps, ctl: r.extra && r.extra.ctl, atl: r.extra && r.extra.atl }));
  if (!rows.some((r) => r.hrv != null || r.resting_hr != null || r.sleep_h != null)) { el.innerHTML = '<div class="muted" style="padding:10px 0">Brak danych regeneracji. Pobierz je w Ja → Konto → Import z Intervals.</div>'; return; }
  const win = (key, a, b) => rows.filter((r) => { const d = xp.dn(r.day); return d > t - a && d <= t - b && r[key] != null; }).map((r) => +r[key]);
  const items = [], tile = (name, key, a, unit, d = 0) => { const x = avg(win(key, 7, 0)), n = avg(win(key, 37, 7)); if (x != null) items.push([name, `${f1(x, d)} ${unit}`, n != null ? `${x - n >= 0 ? "+" : ""}${fx(x - n)} vs norma 30 dni` : ""]); };
  tile("Tętno spocz. (7 dni)", "resting_hr", 7, "bpm", 0); tile("HRV (7 dni)", "hrv", 7, "ms", 0);
  const s7 = avg(win("sleep_h", 7, 0)); if (s7 != null) items.push(["Sen (7 dni)", `${f1(s7)} h`, ""]);
  const k7 = avg(win("steps", 7, 0)); if (k7 != null) items.push(["Kroki (7 dni)", Math.round(k7).toLocaleString("pl-PL"), ""]);
  const lc = rows.filter((r) => r.ctl != null && r.atl != null).pop(); if (lc) items.push(["Forma (CTL-ATL)", `${lc.ctl - lc.atl >= 0 ? "+" : ""}${fx(lc.ctl - lc.atl)}`, `sprawność ${Math.round(lc.ctl)}, zmęczenie ${Math.round(lc.atl)}`]);
  const inR = rows.filter((r) => xp.dn(r.day) >= since);
  let ch = "", cap = "";
  if (st.chart === "sleep") { const p = pts(inR, "sleep_h"); ch = p.length ? barChart(wkBars(p, "h"), [], (v) => f1(v)) : ""; cap = "Średnia tygodniowa snu. Pomijam noce krótsze niż 3 h (drzemki, niepełne zapisy)."; }
  else if (st.chart === "steps") { const p = pts(inR, "steps"); ch = p.length ? barChart(wkBars(p, "", (v) => Math.round(v)), [], (v) => Math.round(v)) : ""; cap = "Średnia dobowa liczba kroków w tygodniu."; }
  else if (st.chart === "load") { const a = inR.filter((r) => r.ctl != null).map((r) => ({ t: Date.parse(r.day), y: +r.ctl, tip: `${plDate(r.day)}: sprawność (CTL) ${f1(r.ctl)}`, day: r.day })), b = inR.filter((r) => r.atl != null).map((r) => ({ t: Date.parse(r.day), y: +r.atl, tip: `${plDate(r.day)}: zmęczenie (ATL) ${f1(r.atl)}`, day: r.day, nodot: true }));
    ch = a.length ? lineChart([{ pts: a }, { pts: b, cls: "ln2", dots: false }], { fmtY: (v) => Math.round(v), bestNote: false }) + '<div class="lg"><span><i style="background:#4FA8E3"></i>Sprawność (CTL)</span><span><i style="background:#E3A84F"></i>Zmęczenie (ATL)</span></div>' : ""; cap = "CTL to długoterminowe obciążenie (forma bazowa), ATL krótkoterminowe (zmęczenie). Gdy ATL mocno przewyższa CTL, jesteś zmęczony względem swojej bazy."; }
  else { const key = st.chart === "rhr" ? "resting_hr" : "hrv", p = pts(inR, key); ch = p.length ? lineChart(withAvg(p), { fmtY: (v) => Math.round(v), better: key === "hrv" ? "high" : "low", bestNote: false }) + '<div class="lg"><span><i style="background:#4FA8E3"></i>Dziennie</span><span><i style="background:#E3A84F"></i>Średnia 7 pomiarów</span></div>' : "";
    cap = key === "hrv" ? "Porównuj tylko swoje wartości między sobą. Różne zegarki liczą HRV inaczej." : "Wzrost średniej o kilka uderzeń ponad Twoją normę przez dwa dni z rzędu bywa sygnałem przemęczenia lub infekcji."; }
  el.innerHTML = chips(items) + seg("rch", [["sleep", "Sen"], ["rhr", "Tętno spocz."], ["hrv", "HRV"], ["steps", "Kroki"], ["load", "Obciążenie"]], st.chart) + (ch || '<div class="muted" style="padding:14px 0">Brak danych w tym okresie</div>') + `<div class="muted" style="font-size:13px;margin-top:8px">${cap}</div>`;
  el.querySelectorAll("#rch button").forEach((b) => (b.onclick = () => { st.chart = b.dataset.k; recovery(el); }));
  bindCharts(el);
}

// ---------------------------------------------------------------- waga
async function weight(el, toast, redraw) {
  const t = xp.todayDn(), all = (await sync.list("daily_metrics")).filter((r) => r.weight_kg != null).sort((a, b) => (a.day < b.day ? -1 : 1)), inR = all.filter((r) => xp.dn(r.day) >= t - st.rng * 7);
  const p = inR.map((r) => ({ t: Date.parse(r.day), y: +r.weight_kg, tip: `${plDate(r.day)}: ${f1(+r.weight_kg)} kg`, day: r.day }));
  let txt = ""; const wk = new Map(); for (const q of all) { const w = (new Date(q.day).getUTCDay() + 6) % 7, m = xp.iso(xp.dn(q.day) - w); (wk.get(m) || wk.set(m, []).get(m)).push(+q.weight_kg); }
  const wa = [...wk].sort().map(([, a]) => avg(a));
  if (wa.length >= 2) { const a = wa[wa.length - 1], b = wa[wa.length - 2], chg = ((a - b) / b) * 100; txt = `Zmiana tygodniowa: ${chg >= 0 ? "+" : ""}${fx(chg, 2)}% (${a - b >= 0 ? "+" : ""}${fx(a - b)} kg).` + (chg < -1 ? " Spadek szybszy niż 1% tygodniowo; przy redukcji sprawdź, czy nie ucierpiała wydajność i regeneracja." : ""); }
  const last = all[all.length - 1];
  el.innerHTML = `<div class="row"><div><label for="wd">Data pomiaru</label><input id="wd" type="date" value="${xp.iso(t)}"></div><div><label for="wv">Waga (kg)</label><input id="wv" inputmode="decimal" value="${last ? f1(+last.weight_kg) : ""}"></div></div><button class="btn" id="wadd">Dodaj wagę</button>
    ${p.length ? lineChart(withAvg(p), { fmtY: (v) => f1(v), better: "low", bestNote: false }) + '<div class="lg"><span><i style="background:#4FA8E3"></i>Waga</span><span><i style="background:#E3A84F"></i>Średnia 7 pomiarów</span></div>' : '<div class="muted" style="padding:10px 0">Brak pomiarów w tym zakresie.</div>'}
    ${txt ? `<div class="muted" style="font-size:13px;margin-top:8px">${txt}</div>` : ""}
    ${all.length ? `<details class="ph"><summary><span>Ostatnie pomiary</span></summary><div class="pb">${all.slice(-15).reverse().map((r) => `<div class="kv"><span>${plDate(r.day)}</span><b>${f1(+r.weight_kg)} kg <a href="#" data-wdel="${r.day}" style="color:var(--blue);margin-left:10px">usuń</a></b></div>`).join("")}</div></details>` : ""}`;
  el.querySelector("#wadd").onclick = async () => { const v = num(el.querySelector("#wv").value), d = el.querySelector("#wd").value; if (!(v >= 30 && v <= 250) || !d) { toast("Podaj datę i wagę 30-250 kg"); return; }
    await upsertMetric(d, (r) => { r.weight_kg = v; });
    const p0 = (await db.get("profiles", api.userId())) || {}, newest = all.every((r) => r.day <= d);
    if (newest) await sync.localSave("profiles", { ...p0, user_id: api.userId(), weight_kg: v });
    toast("Waga zapisana"); weight(el, toast, redraw); };
  el.querySelectorAll("[data-wdel]").forEach((a) => (a.onclick = async (e) => { e.preventDefault(); if (!confirm("Usunąć ten pomiar?")) return; await upsertMetric(a.dataset.wdel, (r) => { r.weight_kg = null; }); weight(el, toast, redraw); }));
  bindCharts(el);
}

// ---------------------------------------------------------------- badania
async function tests(el, toast) {
  const rows = (await sync.list("daily_metrics")).filter((r) => r.extra && r.extra.tests).sort((a, b) => (a.day < b.day ? -1 : 1));
  const mm = el.querySelector("input[name=tu]:checked")?.value || "mg/dL";
  el.innerHTML = `<div class="muted" style="font-size:13px;margin-bottom:8px">Wpisz tylko to, co masz. Data może być wsteczna. Wyniki zostają u Ciebie i nie trafiają do czatu AI. Zakresy są orientacyjne; ocenę wyników zawsze zostaw lekarzowi.</div>
    <div class="row"><div><label for="td">Data badania</label><input id="td" type="date" value="${xp.iso(xp.todayDn())}"></div><div><label for="tu">Jednostki (cholesterol, glukoza, trójglicerydy)</label><select id="tu"><option>mg/dL</option><option>mmol/L</option></select></div></div>
    <div class="row" style="flex-wrap:wrap">${MARKERS.map(([k, n, u]) => `<div style="flex:1 1 45%"><label for="m_${k}">${esc(n)} (<span data-u="${k}">${u}</span>)</label><input id="m_${k}" inputmode="decimal" placeholder="puste = nie badałem"></div>`).join("")}</div>
    <label for="tn">Notatka (np. laboratorium, na czczo)</label><input id="tn"><button class="btn" id="tsave">Zapisz badanie</button>
    ${rows.length ? MARKERS.map(([k, n, u, rng]) => { const p = rows.filter((r) => r.extra.tests[k] != null).map((r) => ({ t: Date.parse(r.day), y: +r.extra.tests[k], tip: `${plDate(r.day)}: ${f1(+r.extra.tests[k])} ${u}`, day: r.day })); if (!p.length) return "";
      return `<div style="margin-top:14px"><b>${esc(n)}</b> (${u}), ostatnio ${f1(p[p.length - 1].y)} z ${plDate(p[p.length - 1].day)}${p.length >= 2 ? lineChart([{ pts: p }], { fmtY: (v) => f1(v), bestNote: false }) : ""}<div class="muted" style="font-size:13px">Zakres ${esc(rng)}.</div></div>`; }).join("") + `<details class="ph"><summary><span>Wszystkie wpisy i usuwanie</span></summary><div class="pb">${rows.slice().reverse().map((r) => `<div class="kv"><span><b>${plDate(r.day)}</b> ${MARKERS.filter(([k]) => r.extra.tests[k] != null).map(([k, n]) => `${esc(n)}: ${f1(+r.extra.tests[k])}`).join(", ")}${r.extra.tests.note ? " · " + esc(r.extra.tests.note) : ""}</span><a href="#" data-tdel="${r.day}" style="color:var(--blue)">usuń</a></div>`).join("")}</div></details>` : '<div class="muted" style="padding:10px 0">Brak zapisanych badań.</div>'}`;
  const unitSel = el.querySelector("#tu"); unitSel.value = mm;
  unitSel.onchange = () => el.querySelectorAll("[data-u]").forEach((s) => { const k = s.dataset.u, d = MARKERS.find((m) => m[0] === k); s.textContent = MMOL.has(k) ? unitSel.value : d[2]; });
  el.querySelector("#tsave").onclick = async () => {
    const out = {}, bad = [];
    for (const [k, n, , , conv] of MARKERS) { const raw = el.querySelector("#m_" + k).value.trim(); if (!raw) continue; let v = num(raw); if (!(v > 0)) { bad.push(n); continue; } if (unitSel.value === "mmol/L" && MMOL.has(k)) v = Math.round(v * conv * 10) / 10; out[k] = v; }
    if (bad.length) { toast("Nieprawidłowa wartość: " + bad.join(", ")); return; } if (!Object.keys(out).length) { toast("Wpisz przynajmniej jeden wynik"); return; }
    const note = el.querySelector("#tn").value.trim(); if (note) out.note = note;
    await upsertMetric(el.querySelector("#td").value, (r) => { r.extra.tests = { ...(r.extra.tests || {}), ...out }; }); toast("Badanie zapisane"); tests(el, toast); };
  el.querySelectorAll("[data-tdel]").forEach((a) => (a.onclick = async (e) => { e.preventDefault(); if (!confirm("Usunąć wpis z tego dnia?")) return; await upsertMetric(a.dataset.tdel, (r) => { delete r.extra.tests; }); tests(el, toast); }));
  bindCharts(el);
}

export async function render(el, toast) {
  ensureCss();
  el.innerHTML = `<div class="card"><h2>Zdrowie</h2>${seg("zsub", [["reg", "Regeneracja"], ["w", "Waga"], ["b", "Badania"]], st.sub)}${st.sub !== "b" ? seg("zrng", RANGES, st.rng) : ""}<div id="zbody"></div></div>`;
  el.querySelectorAll("#zsub button").forEach((b) => (b.onclick = () => { st.sub = b.dataset.k; render(el, toast); }));
  el.querySelectorAll("#zrng button").forEach((b) => (b.onclick = () => { st.rng = +b.dataset.k; render(el, toast); }));
  const body = el.querySelector("#zbody"); if (st.sub === "reg") await recovery(body); else if (st.sub === "w") await weight(body, toast, () => render(el, toast)); else await tests(body, toast);
}
