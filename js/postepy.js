// Postepy (odpowiednik wykresow ze starej wersji + porownanie startow): wszystko liczone lokalnie z danych w telefonie.
// Style wykresow sa wstrzykiwane stad, wiec dzialaja niezaleznie od wersji css/app.css.
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as db from "./idb.js";
import * as cardio from "./cardio.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (n, d = 0) => Number(n).toLocaleString("pl-PL", { maximumFractionDigits: d, minimumFractionDigits: 0 });
const fd = (s) => (s < 60 ? s.toFixed(2).replace(".", ",") + " s" : cardio.fmtDur(s));
const plD = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; };
const shortD = (iso) => { const [, m, d] = String(iso).split("-"); return `${d}.${m}`; };

const CSS = `
.ch svg{width:100%;height:auto;display:block;overflow:visible}
.ch .gl{stroke:#2E3238;stroke-width:1}.ch .at{fill:#8A9099;font-size:11px}
.ch .bar{opacity:.92;transform-box:fill-box;transform-origin:bottom;animation:pgrow .6s cubic-bezier(.2,.8,.2,1) both}
.ch .bar.sel{opacity:1;stroke:#EAF5FC;stroke-width:1}
.ch .hit{fill:transparent;cursor:pointer}
.ch .ln{fill:none;stroke:#4FA8E3;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:pdraw 1s ease-out .1s forwards}
.ch .ln2{fill:none;stroke:#E3A84F;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:pdraw 1.1s ease-out .2s forwards}
.ch .goal{stroke:#EAF5FC;stroke-width:1.5;stroke-dasharray:5 4}.ch .gt{fill:#EAF5FC;font-size:11px}
.ch .area{fill:#4FA8E3;opacity:0;animation:pfade .8s ease-out .6s forwards}
.ch .pt{fill:#23262B;stroke:#4FA8E3;stroke-width:2;transform-box:fill-box;transform-origin:center;animation:ppop .35s ease-out both}
.ch .pt.best{fill:#3CB878;stroke:#3CB878}.ch .pt.sel{fill:#4FA8E3}
.ch .sc{fill:#4FA8E3;transform-box:fill-box;transform-origin:center;animation:ppop .35s ease-out both}.ch .sc.sel{stroke:#EAF5FC;stroke-width:2}
.ch .tip{margin-top:8px;min-height:20px;font-size:14px;color:#EAF5FC;background:#1D2025;border-radius:10px;padding:8px 12px}
.lg{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;font-size:13px;color:#EAF5FC}.lg i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px;vertical-align:-1px}
@keyframes pgrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}@keyframes pdraw{to{stroke-dashoffset:0}}@keyframes pfade{to{opacity:.12}}@keyframes ppop{from{opacity:0;transform:scale(.2)}to{opacity:1;transform:scale(1)}}
.pg select{width:100%;height:50px;border-radius:12px;border:1px solid #2E3238;background:#1D2025;color:#EAF5FC;font-size:16px;padding:0 12px;margin-bottom:10px}
.pg .scr{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:10px;scrollbar-width:none}.pg .scr::-webkit-scrollbar{display:none}
.pg .scr button{flex:0 0 auto;border:1px solid #2E3238;background:#1D2025;color:#EAF5FC;border-radius:99px;padding:9px 14px;font-size:14px;display:flex;align-items:center;gap:7px;white-space:nowrap}
.pg .scr button.on{background:#4FA8E3;color:#0B1620;border-color:#4FA8E3;font-weight:700}.pg .scr button img{width:18px;height:18px}
.pg .kp{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;margin:2px 0 14px}
.pg .kp div{background:#23262B;border-radius:14px;padding:10px 12px}.pg .kp small{color:#8A9099;font-size:12px;display:block}.pg .kp b{font-size:17px;display:block;margin:2px 0}.pg .kp em{font-style:normal;font-size:12px;color:#8A9099}
.pg .mt{display:flex;gap:2px;overflow-x:auto;border-bottom:2px solid #2E3238;margin-bottom:12px;scrollbar-width:none}.pg .mt::-webkit-scrollbar{display:none}
.pg .mt button{flex:0 0 auto;background:none;border:0;color:#8A9099;font-size:15px;padding:10px 9px;border-bottom:3px solid transparent;margin-bottom:-2px}.pg .mt button.on{color:#4FA8E3;border-bottom-color:#4FA8E3}
.pg button.kv.rec{width:100%;background:none;border:0;border-bottom:1px solid #2E3238;color:#EAF5FC;text-align:left;font-size:15px}
.pg .zr{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #2E3238;font-size:15px}.pg .zr:last-child{border-bottom:0}
.pg .pb{background:#3CB878;color:#06210F;font-size:11px;font-weight:800;border-radius:6px;padding:2px 6px;vertical-align:middle}
.pg .tw{overflow-x:auto}.pg .tt{border-collapse:collapse;width:100%;font-size:14px}.pg .tt th{color:#8A9099;font-weight:600;text-align:right;padding:6px 4px}.pg .tt td{text-align:right;padding:8px 4px;border-top:1px solid #2E3238}.pg .tt td:first-child,.pg .tt th:first-child{text-align:left}.pg .tt td.bst{color:#3CB878;font-weight:700}
.pg .gi{display:flex;gap:8px;align-items:center;margin-top:10px}.pg .gi input{height:44px;font-size:16px;width:90px}.pg .gi button{height:44px;border-radius:12px;border:1px solid #2E3238;background:#1D2025;color:#EAF5FC;padding:0 14px}
@media (prefers-reduced-motion:reduce){.ch .bar,.ch .ln,.ch .ln2,.ch .pt,.ch .sc,.ch .area{animation:none}.ch .ln,.ch .ln2{stroke-dashoffset:0}.ch .area{opacity:.12}}`;
function ensureCss() { if (document.getElementById("pstyle")) return; const s = document.createElement("style"); s.id = "pstyle"; s.textContent = CSS; document.head.appendChild(s); }

export { lineChart, barChart, bindCharts, ensureCss };
const S = { tab: "wyk", sport: "all", per: 12, met: "dyst", lift: null, perfSport: "run", perfView: "ef", recEx: null };
const PERIODS = [[8, "8 tyg."], [12, "12 tyg."], [26, "6 mies."], [52, "Rok"], [0, "Całość"]];
const COLORS = ["#4FA8E3", "#2A7FC1", "#EAF5FC", "#7FD1C7", "#E3A84F", "#A58FE0", "#E37FA0", "#8A9099"];
const SPN = (k) => (k === "gym" ? "Siłownia" : cardio.sportName(k));
const ICON = (k) => `assets/sport_${k}.svg`;

// ------------------------------------------------------------------ daty i kubelki
const dUTC = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const isoOf = (dt) => dt.toISOString().slice(0, 10);
const mondayOf = (iso) => { const dt = dUTC(iso), w = (dt.getUTCDay() + 6) % 7; dt.setUTCDate(dt.getUTCDate() - w); return isoOf(dt); };
const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
const addDays = (iso, n) => { const dt = dUTC(iso); dt.setUTCDate(dt.getUTCDate() + n); return isoOf(dt); };
const cutoff = () => (S.per ? addDays(mondayOf(todayIso()), -7 * (S.per - 1)) : null);
function buckets(firstIso) {
  const start = cutoff() || mondayOf(firstIso || todayIso()), end = mondayOf(todayIso()); const out = [];
  const weeks = Math.round((dUTC(end) - dUTC(start)) / 604800000) + 1;
  if (weeks > 30) {
    let [y, m] = start.split("-").map(Number); const [ey, em] = end.split("-").map(Number);
    while (y < ey || (y === ey && m <= em)) { out.push({ key: `${y}-${String(m).padStart(2, "0")}`, label: `${String(m).padStart(2, "0")}.${String(y).slice(2)}`, month: true }); if (++m > 12) { m = 1; y++; } }
  } else for (let i = 0, d = start; i < weeks; i++, d = addDays(d, 7)) out.push({ key: d, label: shortD(d) });
  const month = !!(out.length && out[0].month); out.keyOf = (iso) => (month ? iso.slice(0, 7) : mondayOf(iso)); return out;
}

// ------------------------------------------------------------------ wykresy SVG
const W = 340, H = 190, PL = 44, PR = 10, PT = 14, PB = 26;
function scaleY(vals, zero) {
  let lo = Math.min(...vals), hi = Math.max(...vals); if (zero) lo = 0;
  if (hi === lo) { hi = lo + 1; if (!zero) lo = Math.max(0, lo - 1); }
  const pad = (hi - lo) * (zero ? 0.06 : 0.14); hi += pad; if (!zero) lo -= pad;
  return { lo, hi, y: (v) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo)) };
}
const yAxis = (sc, fmtY) => [0, 1, 2].map((i) => { const v = sc.lo + ((sc.hi - sc.lo) * i) / 2, y = sc.y(v); return `<line x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}" class="gl"/><text x="${PL - 6}" y="${y + 4}" class="at" text-anchor="end">${esc(fmtY(v))}</text>`; }).join("");
const wrap = (inner, tip0, legend = "") => `<div class="ch"><svg viewBox="0 0 ${W} ${H}" role="img">${inner}</svg><div class="tip">${esc(tip0 || "Stuknij punkt, żeby zobaczyć wartość")}</div>${legend}</div>`;
const empty = (m = "Brak danych w tym okresie") => `<div class="muted" style="padding:14px 0">${m}</div>`;

function barChart(bars, series, fmtY) {
  if (!bars.length) return empty();
  const sc = scaleY(bars.map((b) => b.tot), true), n = bars.length, bw = (W - PL - PR) / n, w = Math.min(28, bw * 0.7);
  const xAt = (i) => PL + bw * i + bw / 2; let g = yAxis(sc, fmtY);
  const step = Math.max(1, Math.ceil(n / 5)); bars.forEach((b, i) => { if ((i % step === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= step / 2)) g += `<text x="${xAt(i)}" y="${H - 7}" class="at" text-anchor="middle">${esc(b.l)}</text>`; });
  bars.forEach((b, i) => { let acc = 0;
    b.segs.forEach((sg) => { if (!(sg.y > 0)) return; const y1 = sc.y(acc + sg.y), y0 = sc.y(acc); acc += sg.y;
      g += `<rect class="bar" data-t="${esc(b.tip)}" fill="${COLORS[sg.c % COLORS.length]}" x="${xAt(i) - w / 2}" y="${y1}" width="${w}" height="${Math.max(1.5, y0 - y1)}" rx="${b.segs.length > 1 ? 1 : 4}" style="animation-delay:${Math.min(i * 25, 600)}ms"/>`; });
    g += `<rect class="hit" data-t="${esc(b.tip)}" x="${xAt(i) - bw / 2}" y="${PT}" width="${bw}" height="${H - PT - PB}"/>`; });
  const last = [...bars].reverse().find((b) => b.tot > 0) || bars[bars.length - 1];
  const lg = series.length > 1 ? `<div class="lg">${series.map((s) => `<span><i style="background:${COLORS[s.c % COLORS.length]}"></i>${esc(s.n)}</span>`).join("")}</div>` : "";
  return wrap(g, last.tip, lg);
}

const xDate = (t, span) => { const d = new Date(t); const dd = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`; return span > 400 * 86400000 ? dd + "." + String(d.getUTCFullYear()).slice(2) : dd; };
// series: [{pts:[{t,y,tip,nodot}], cls, area}], opts: {fmtY, better, goal, goalLabel}
function lineChart(series, o) {
  const all = series.flatMap((s) => s.pts); if (!all.length) return empty();
  let t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t)); if (t1 === t0) { t0 -= 86400000 * 3; t1 += 86400000 * 3; }
  const ys = all.map((p) => p.y); if (o.goal) ys.push(o.goal); const sc = scaleY(ys, false);
  const xAt = (t) => PL + 6 + ((W - PL - PR - 12) * (t - t0)) / (t1 - t0); let g = yAxis(sc, o.fmtY);
  for (let i = 0; i < 4; i++) { const t = t0 + ((t1 - t0) * i) / 3; g += `<text x="${xAt(t)}" y="${H - 7}" class="at" text-anchor="${i === 0 ? "start" : i === 3 ? "end" : "middle"}">${xDate(t, t1 - t0)}</text>`; }
  if (o.goal) { const y = sc.y(o.goal); g += `<line x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}" class="goal"/><text x="${PL + 4}" y="${y - 5}" class="gt">${esc(o.goalLabel)}</text>`; }
  let bestTip = "";
  series.forEach((s, si) => { const p = s.pts; if (!p.length) return;
    if (p.length > 1) { const d = p.map((q, i) => `${i ? "L" : "M"}${xAt(q.t).toFixed(1)} ${sc.y(q.y).toFixed(1)}`).join("");
      if (s.area) g += `<path d="${d}L${xAt(p[p.length - 1].t).toFixed(1)} ${H - PB}L${xAt(p[0].t).toFixed(1)} ${H - PB}Z" class="area"/>`;
      g += `<path d="${d}" class="${s.cls || "ln"}" pathLength="1"/>`; }
    if (s.dots === false) return;
    const real = p.filter((q) => !q.nodot); const bi = real.reduce((b, q, i) => ((o.better === "low" ? q.y < real[b].y : q.y > real[b].y) ? i : b), 0);
    real.forEach((q, i) => { const isB = si === 0 && i === bi; if (isB) bestTip = q.tip;
      g += `<circle cx="${xAt(q.t)}" cy="${sc.y(q.y)}" r="${isB ? 5.5 : 4}" class="pt${isB ? " best" : ""}" data-t="${esc(q.tip)}" style="animation-delay:${Math.min(i * 40 + 500, 1100)}ms"/><circle cx="${xAt(q.t)}" cy="${sc.y(q.y)}" r="15" class="hit" data-t="${esc(q.tip)}"/>`; }); });
  return wrap(g, bestTip ? bestTip + (o.bestNote === false ? "" : "  ·  najlepszy") : "");
}
function scatterChart(pts, fmtX, fmtY) {
  if (!pts.length) return empty();
  const scy = scaleY(pts.map((p) => p.y), false); let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)); if (x0 === x1) { x0 -= 5; x1 += 5; } const px = (x1 - x0) * 0.08; x0 -= px; x1 += px;
  const xAt = (x) => PL + 6 + ((W - PL - PR - 12) * (x - x0)) / (x1 - x0); let g = yAxis(scy, fmtY);
  for (let i = 0; i < 4; i++) { const x = x0 + ((x1 - x0) * i) / 3; g += `<text x="${xAt(x)}" y="${H - 7}" class="at" text-anchor="${i === 0 ? "start" : i === 3 ? "end" : "middle"}">${esc(fmtX(x))}</text>`; }
  pts.forEach((p, i) => { g += `<circle cx="${xAt(p.x)}" cy="${scy.y(p.y)}" r="5" class="sc" data-t="${esc(p.tip)}" style="opacity:${(0.35 + 0.65 * p.age).toFixed(2)};animation-delay:${Math.min(i * 20, 700)}ms"/><circle cx="${xAt(p.x)}" cy="${scy.y(p.y)}" r="14" class="hit" data-t="${esc(p.tip)}"/>`; });
  return wrap(g, pts[pts.length - 1].tip + "  ·  ostatni trening");
}
function bindCharts(root) {
  root.querySelectorAll(".ch").forEach((ch) => ch.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-t]"); if (!t) return; const v = t.getAttribute("data-t");
    ch.querySelector(".tip").textContent = v; ch.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel"));
    ch.querySelectorAll("[data-t]").forEach((x) => { if (x.getAttribute("data-t") === v && !x.classList.contains("hit")) x.classList.add("sel"); });
  }));
}

// ------------------------------------------------------------------ dane
const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30));
const kindOf = (sp) => (cardio.SPORT[sp] || { p: "km" }).p;
function paceVal(sp, distKm, durMin) {
  if (!(distKm > 0) || !(durMin > 0)) return null; const k = kindOf(sp), sec = durMin * 60;
  if (k === "kmh") return distKm / (sec / 3600); if (k === "100") return sec / (distKm * 10); if (k === "500") return sec / (distKm * 2); return sec / distKm;
}
const paceFmt = (sp) => (v) => (kindOf(sp) === "kmh" ? nf(v, 1) : cardio.fmtDur(v));
const paceTip = (sp, v) => { const k = kindOf(sp); return k === "kmh" ? nf(v, 1) + " km/h" : cardio.fmtDur(v) + (k === "100" ? " /100 m" : k === "500" ? " /500 m" : " /km"); };
const paceTxt = (w) => (w.sport === "tri" ? "" : cardio.paceText(w.sport, (w.distance_km || 0) * 1000, (w.duration_min || 0) * 60));
const tMs = (iso) => dUTC(iso).getTime();
const fmtMin = (m) => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`; };
const fmtT = (v) => (v >= 1000 ? nf(v / 1000, 1) + " t" : nf(v) + " kg");
const fmtKm = (v) => nf(v, 1) + " km";
const LIFTS = ["Wyciskanie leżąc", "Przysiad", "Martwy ciąg"];

async function load() {
  const [w, s, iv, prof] = await Promise.all([sync.list("workouts"), sync.list("workout_sets"), sync.list("workout_intervals"), db.get("profiles", api.userId())]);
  const wm = new Map(w.map((x) => [x.id, x])), sets = s.filter((x) => wm.has(x.workout_id) && x.weight_kg != null && x.reps).map((x) => ({ ...x, d: wm.get(x.workout_id).workout_date }));
  const ton = new Map(); for (const x of sets) ton.set(x.workout_id, (ton.get(x.workout_id) || 0) + x.weight_kg * x.reps);
  return { w, sets, iv: iv.filter((x) => wm.has(x.workout_id)), wm, ton, prof: prof || {} };
}
async function saveGoal(D, lift, kg) {
  const settings = { ...(D.prof.settings || {}) }, g = { ...(settings.goals1rm || {}) }; if (kg > 0) g[lift] = kg; else delete g[lift]; settings.goals1rm = g;
  D.prof = { ...D.prof, user_id: api.userId(), settings }; await sync.localSave("profiles", D.prof);
}
const goalOf = (D, lift) => { const g = (D.prof.settings || {}).goals1rm || {}; return g[lift] != null ? +g[lift] : lift === "Wyciskanie leżąc" ? 90 : null; };

// ------------------------------------------------------------------ WYKRESY
function metricVal(D, w, m) { return m === "dyst" ? w.distance_km || 0 : m === "czas" ? w.duration_min || 0 : m === "ses" ? 1 : m === "kal" ? w.calories || 0 : D.ton.get(w.id) || 0; }
const METS = [["dyst", "Dystans"], ["czas", "Czas"], ["ton", "Tonaż"], ["ses", "Sesje"], ["kal", "Kalorie"], ["rm", "1RM"], ["wyd", "Wydajność"]];

function kpis(wf, D) {
  const cur = mondayOf(todayIso()), prv = addDays(cur, -7), c = wf.filter((x) => mondayOf(x.workout_date) === cur), p = wf.filter((x) => mondayOf(x.workout_date) === prv);
  const sum = (a, m) => a.reduce((n, x) => n + metricVal(D, x, m), 0), tot = (m) => sum(wf, m) > 0;
  const arrow = (a, b, f) => (a === b ? `= ${f(a)}` : `${a > b ? "▲" : "▼"} ${f(Math.abs(a - b))}`);
  const tile = (n, m, f) => `<div><small>${n}</small><b>${f(sum(c, m))}</b><em>${arrow(sum(c, m), sum(p, m), f)}</em></div>`;
  const parts = []; if (tot("dyst")) parts.push(tile("Dystans", "dyst", fmtKm)); parts.push(tile("Czas", "czas", fmtMin));
  if (tot("ton")) parts.push(tile("Tonaż", "ton", fmtT)); parts.push(`<div><small>Sesje</small><b>${c.length}</b><em>${arrow(c.length, p.length, (v) => String(v))}</em></div>`);
  if (tot("kal")) parts.push(tile("Kalorie", "kal", (v) => nf(v) + " kcal"));
  return `<div class="muted" style="font-size:12px;margin:4px 0 4px">Ten tydzień (zmiana vs poprzedni)</div><div class="kp">${parts.join("")}</div>`;
}
function viewMetric(wf, D) {
  const m = S.met, co = cutoff(), inP = wf.filter((x) => !co || x.workout_date >= co);
  if (!inP.length && wf.length === 0) return empty("Brak treningów dla tego sportu.");
  const bk = buckets(inP.length ? inP.reduce((a, x) => (x.workout_date < a ? x.workout_date : a), inP[0].workout_date) : null);
  const keys = [...new Set(wf.map((x) => x.sport))], ser = keys.map((k, i) => ({ k, n: SPN(k), c: COLORS_ORDER(k, i) }));
  const map = new Map(bk.map((b) => [b.key, new Map()]));
  for (const x of inP) { const k = bk.keyOf(x.workout_date), r = map.get(k); if (r) r.set(x.sport, (r.get(x.sport) || 0) + metricVal(D, x, m)); }
  const fmtTip = (v) => (m === "dyst" ? fmtKm(v) : m === "czas" ? fmtMin(v) : m === "ton" ? nf(v) + " kg" : m === "ses" ? String(v) : nf(v) + " kcal");
  const bars = bk.map((b) => { const r = map.get(b.key), segs = ser.map((s) => ({ c: s.c, y: r.get(s.k) || 0 })), tot = segs.reduce((n, x) => n + x.y, 0);
    const det = ser.length > 1 ? " (" + ser.filter((s) => (r.get(s.k) || 0) > 0).map((s) => `${s.n} ${fmtTip(r.get(s.k)).replace(/ kg$| km$| kcal$/, "")}`).join(", ") + ")" : "";
    return { l: b.label, segs, tot, tip: `${b.month ? "Miesiąc " : "Tydzień od "}${b.label}: ${fmtTip(tot)}${tot > 0 ? det : ""}` }; });
  const total = bars.reduce((n, b) => n + b.tot, 0); if (!(total > 0)) return empty(m === "ton" ? "Brak treningów siłowych z ciężarem i powtórzeniami." : m === "dyst" ? "Ta dyscyplina nie ma zapisanego dystansu." : "Brak danych w tym okresie.");
  const avg = total / bars.length, unit = bk[0].month ? "miesiąc" : "tydzień";
  const yf = m === "czas" ? (v) => (v >= 90 ? nf(v / 60, 1) + " h" : nf(v)) : m === "ton" ? (v) => (v >= 1000 ? nf(v / 1000, 1) + "t" : nf(v)) : (v) => nf(v, v < 10 && m === "dyst" ? 1 : 0);
  return barChart(bars, ser.filter((s) => (inP.some((x) => x.sport === s.k))), yf) + `<div class="muted" style="font-size:13px;margin-top:8px">Średnio ${fmtTip(avg)} / ${unit}, razem ${fmtTip(total)}.</div>`;
}
const COLORS_ORDER = (k, i) => { const o = ["run", "bike", "gym", "swim", "row", "treadmill", "bike_ind", "tri"].indexOf(k); return o >= 0 ? o : i; };

function rmData(D, lift) {                         // tylko nowe rekordy (kolejne rosna)
  const per = new Map(); for (const x of D.sets) { if (x.exercise !== lift || x.reps > 12) continue; const v = e1rm(x.weight_kg, x.reps), c = per.get(x.d); if (!c || v > c.v) per.set(x.d, { d: x.d, v, w: x.weight_kg, r: x.reps }); }
  const arr = [...per.values()].sort((a, b) => (a.d < b.d ? -1 : 1)); let best = 0; return arr.filter((o) => (o.v > best + 1e-9 ? ((best = o.v), true) : false));
}
function viewRm(D) {
  const cnt = new Map(); for (const x of D.sets) cnt.set(x.exercise, (cnt.get(x.exercise) || 0) + 1);
  const names = [...cnt.keys()].sort((a, b) => { const ia = LIFTS.indexOf(a), ib = LIFTS.indexOf(b); if (ia >= 0 || ib >= 0) return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib); return cnt.get(b) - cnt.get(a); });
  if (!names.length) return empty("Zapisz trening siłowy z ciężarem i powtórzeniami, a tu pojawi się postęp 1RM.");
  if (!S.lift || !cnt.has(S.lift)) S.lift = names[0];
  const chips = `<div class="scr" id="liftchips">${names.slice(0, 14).map((n) => `<button data-lift="${esc(n)}" class="${n === S.lift ? "on" : ""}">${esc(n)}</button>`).join("")}</div>`;
  const rec = rmData(D, S.lift); if (!rec.length) return chips + empty("Brak serii do 12 powtórzeń dla tego ćwiczenia.");
  const goal = goalOf(D, S.lift), pts = rec.map((o) => ({ t: tMs(o.d), y: o.v, tip: `${plD(o.d)}: ${nf(o.w, 1)} kg × ${o.r}  →  1RM ≈ ${nf(o.v, 1)} kg` }));
  const last = rec[rec.length - 1]; if (tMs(todayIso()) > tMs(last.d)) pts.push({ t: tMs(todayIso()), y: last.v, tip: "Dziś: rekord nadal " + nf(last.v, 1) + " kg", nodot: true });
  const gain = last.v - rec[0].v;
  return chips + lineChart([{ pts, area: true }], { fmtY: (v) => nf(v), better: "high", goal, goalLabel: goal ? `Cel ${nf(goal)} kg` : "", bestNote: false })
    + `<div class="muted" style="font-size:13px;margin-top:8px">Rekord: <b style="color:var(--text)">${nf(last.v, 1)} kg</b> (${nf(last.w, 1)} kg × ${last.r}, ${plD(last.d)}). Od pierwszego rekordu: ${gain >= 0 ? "+" : ""}${nf(gain, 1)} kg w ${rec.length} rekordach. Wykres pokazuje tylko nowe rekordy (wzór Epleya).${goal ? ` Do celu ${nf(goal)} kg brakuje ${nf(Math.max(0, goal - last.v), 1)} kg.` : ""}</div>
    <div class="gi"><span class="muted">Cel (kg)</span><input id="goalin" inputmode="decimal" value="${goal ? nf(goal, 1) : ""}" placeholder="brak"><button id="goalsave">Zapisz</button></div>
    <details style="margin-top:12px"><summary class="muted">Lista rekordów</summary><div class="tw"><table class="tt"><tr><th>Data</th><th>1RM</th><th>Seria</th></tr>${[...rec].reverse().map((o) => `<tr><td>${plD(o.d)}</td><td>${nf(o.v, 1)} kg</td><td>${nf(o.w, 1)} × ${o.r}</td></tr>`).join("")}</table></div></details>`;
}

const PSPORTS = { run: ["run", "treadmill"], bike: ["bike", "bike_ind"] };
function viewWyd(D) {
  const co = cutoff(), grp = PSPORTS[S.perfSport];
  const chips = `<div class="scr" id="pschips">${[["run", "Bieg"], ["bike", "Rower"]].map(([k, n]) => `<button data-ps="${k}" class="${S.perfSport === k ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="scr" id="pvchips">${[["ef", "Efektywność"], ["hr", "Tempo vs tętno"]].map(([k, n]) => `<button data-pv="${k}" class="${S.perfView === k ? "on" : ""}">${n}</button>`).join("")}</div>`;
  const x = D.w.filter((w) => grp.includes(w.sport) && w.avg_hr > 0 && w.distance_km > 0 && w.duration_min > 0 && (!co || w.workout_date >= co)).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1));
  if (x.length < 2) return chips + empty("Za mało treningów z tętnem i dystansem. Wpisuj tętno średnie przy treningach cardio, a tu pojawi się efektywność i tempo względem tętna.");
  const run = S.perfSport === "run", spd = (w) => (w.distance_km * 1000) / w.duration_min;
  if (S.perfView === "ef") {
    const ef = x.map((w) => ({ w, v: spd(w) / w.avg_hr })), roll = ef.map((o, i) => { const a = ef.slice(Math.max(0, i - 3), i + 1); return a.reduce((n, q) => n + q.v, 0) / a.length; });
    return chips + lineChart([{ pts: ef.map((o) => ({ t: tMs(o.w.workout_date), y: o.v, tip: `${plD(o.w.workout_date)}: EF ${nf(o.v, 2)} (${paceTxt(o.w)}, tętno ${nf(o.w.avg_hr)})` })), area: true },
      { pts: ef.map((o, i) => ({ t: tMs(o.w.workout_date), y: roll[i], tip: "Średnia 4 treningów " + nf(roll[i], 2) })), cls: "ln2", dots: false }], { fmtY: (v) => nf(v, 2), better: "high" })
      + `<div class="lg"><span><i style="background:#4FA8E3"></i>EF</span><span><i style="background:#E3A84F"></i>Średnia 4 treningów</span></div><div class="muted" style="font-size:13px;margin-top:8px">EF = prędkość (m/min) na jedno uderzenie serca. Rosnący trend przy podobnym wysiłku oznacza lepszą formę aerobową. Porównuj podobne treningi.</div>`;
  }
  const n = x.length, pts = x.map((w, i) => ({ x: w.avg_hr, y: run ? 3600 / (spd(w) * 60 / 1000) / 1 : spd(w) * 0.06, tip: `${plD(w.workout_date)}: tętno ${nf(w.avg_hr)}, ${paceTxt(w)}`, age: n > 1 ? i / (n - 1) : 1 }));
  for (const p of pts) if (run) p.y = (p.y);
  return chips + scatterChart(pts, (v) => nf(v), run ? (v) => cardio.fmtDur(v) : (v) => nf(v, 1)) + `<div class="muted" style="font-size:13px;margin-top:8px">Oś pionowa: ${run ? "tempo /km (niżej = szybciej)" : "prędkość km/h"}. Każdy punkt to jeden trening, jaśniejsze są nowsze. Gdy chmura przesuwa się w stronę szybciej przy tym samym tętnie, robisz postęp.</div>`;
}

function viewWyk(D) {
  const sports = [...new Set(D.w.map((x) => x.sport))].sort((a, b) => COLORS_ORDER(a, 9) - COLORS_ORDER(b, 9));
  if (!sports.length) return `<div class="card soon">Brak treningów. Zapisz pierwszy w zakładce Rejestruj, a tu pojawią się wykresy.</div>`;
  if (S.sport !== "all" && !sports.includes(S.sport)) S.sport = "all";
  const wf = S.sport === "all" ? D.w : D.w.filter((x) => x.sport === S.sport);
  const chips = `<div class="scr" id="spchips"><button data-sp="all" class="${S.sport === "all" ? "on" : ""}">Wszystkie</button>${sports.map((k) => `<button data-sp="${k}" class="${S.sport === k ? "on" : ""}"><img src="${ICON(k)}" alt="">${esc(SPN(k))}</button>`).join("")}</div>`;
  const per = `<div class="scr" id="perchips">${PERIODS.map(([v, n]) => `<button data-per="${v}" class="${S.per === v ? "on" : ""}">${n}</button>`).join("")}</div>`;
  const mt = `<div class="mt" id="mtabs">${METS.map(([k, n]) => `<button data-m="${k}" class="${S.met === k ? "on" : ""}">${n}</button>`).join("")}</div>`;
  const body = S.met === "rm" ? viewRm(D) : S.met === "wyd" ? viewWyd(D) : viewMetric(wf, D);
  return chips + per + kpis(wf, D) + mt + `<div class="card">${body}</div>`;
}

// ------------------------------------------------------------------ REKORDY
const DISTS = [[400, "400 m"], [800, "800 m"], [1000, "1 km"], [1500, "1,5 km"], [1609.34, "1 mila"], [3000, "3 km"], [5000, "5 km"], [10000, "10 km"], [15000, "15 km"], [21097.5, "Półmaraton"], [42195, "Maraton"]];
function runRecords(D) {
  const best = new Map(), put = (dm, sec, date, src) => { if (!(sec > 0)) return; const c = best.get(dm); if (!c || sec < c.sec) best.set(dm, { sec, date, src }); };
  const near = (m) => DISTS.find(([d]) => Math.abs(m - d) / d <= 0.02);
  for (const v of D.iv) { if (v.kind !== "work" || !(v.distance_m > 0) || !(v.duration_s > 0)) continue; const w = D.wm.get(v.workout_id); if (!w || !["run", "treadmill"].includes(w.sport)) continue; const d = near(v.distance_m); if (d) put(d[0], v.duration_s * (d[0] / v.distance_m), w.workout_date, "odcinek"); }
  for (const w of D.w) { if (!["run", "treadmill"].includes(w.sport) || w.sub_type === "interwaly" || !(w.distance_km > 0) || !(w.duration_min > 0)) continue; const d = near(w.distance_km * 1000); if (d) put(d[0], w.duration_min * 60 * (d[0] / (w.distance_km * 1000)), w.workout_date, w.category === "zawody" ? "start" : "bieg");
    const be = w.best_efforts || (w.details && w.details.det && w.details.det.be); if (be && typeof be === "object") for (const [k, v] of Object.entries(be)) { const dd = near(+k); if (dd) put(dd[0], +v, w.workout_date, "najlepszy odcinek"); } }
  return best;
}
function viewRek(D) {
  const cnt = new Map(); for (const x of D.sets) cnt.set(x.exercise, (cnt.get(x.exercise) || 0) + 1);
  const bestOf = (lift) => { const r = rmData(D, lift); return r.length ? r[r.length - 1] : null; };
  const names = [...cnt.keys()].filter((n) => !LIFTS.includes(n)).sort(); if (!S.recEx || !cnt.has(S.recEx)) S.recEx = names[0] || null;
  const row = (n) => { const b = bestOf(n); return `<div class="zr"><div><b>${esc(n)}</b><br><small class="muted">${b ? `${plD(b.d)} · ${nf(b.w, 1)} kg × ${b.r}` : "brak danych"}</small></div><div style="text-align:right"><b>${b ? nf(b.v, 1) + " kg" : "–"}</b></div></div>`; };
  const strength = `<div class="card"><h2>Siła: szacowane 1RM</h2>${LIFTS.map(row).join("")}${names.length ? `<div style="margin-top:10px"><select id="recsel">${names.map((n) => `<option${n === S.recEx ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>${row(S.recEx)}</div>` : ""}<div class="muted" style="font-size:12px;margin-top:6px">Wzór Epleya z najlepszej serii (do 12 powtórzeń).</div></div>`;
  const rr = runRecords(D);
  const rows = DISTS.filter(([d]) => rr.has(d)).map(([d, n]) => { const r = rr.get(d); return `<tr><td>${n}</td><td>${cardio.fmtDur(r.sec)}</td><td>${cardio.fmtDur(r.sec / (d / 1000))}/km</td><td>${shortD(r.date)}.${r.date.slice(2, 4)}</td></tr>`; }).join("");
  const run = `<div class="card"><h2>Rekordy biegowe</h2>${rows ? `<div class="tw"><table class="tt"><tr><th>Dystans</th><th>Czas</th><th>Tempo</th><th>Data</th></tr>${rows}</table></div>` : `<div class="muted">Rekordy pojawią się, gdy zapiszesz bieg lub odcinek interwałowy o dystansie standardowym (400 m, 800 m, 1 km, 5 km, 10 km i dalej).</div>`}
    <div class="muted" style="font-size:12px;margin-top:8px">Liczone z Twoich zapisów: biegi o dystansie standardowym (±2%) i odcinki interwałowe. Najlepsze odcinki ukryte w dłuższych biegach (np. najszybsze 5 km w długim biegu) dojdą po imporcie z Intervals.</div></div>`;
  return strength + run;
}

// ------------------------------------------------------------------ ZAWODY
function viewZaw(D) {
  const race = D.w.filter((x) => x.category === "zawody" && x.duration_min > 0).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1));
  if (!race.length) return `<div class="card soon">Tu pojawi się porównanie Twoich startów. Przy zapisie treningu cardio wybierz charakter <b>Zawody</b>, wpisz nazwę i format (np. 5 km albo 1/8 IM). Starty o tym samym formacie zostaną ustawione obok siebie.</div>`;
  const groups = new Map(); for (const x of race) { const k = x.sport + "|" + (x.race_dist || "inny"); (groups.get(k) || groups.set(k, []).get(k)).push(x); }
  const sec = (x) => (x.details && x.details.sec) || Math.round(x.duration_min * 6000) / 100, STG = [["swim", "Pływanie"], ["t1", "T1"], ["bike", "Rower"], ["t2", "T2"], ["run", "Bieg"]];
  let h = `<div class="muted" style="margin:0 2px 12px">Starty: <b style="color:var(--text)">${race.length}</b> · formatów: <b style="color:var(--text)">${groups.size}</b></div>`;
  const dd = (d) => { const a = Math.abs(d); return (d <= 0 ? "−" : "+") + (a < 60 ? a.toFixed(2).replace(".", ",") + " s" : cardio.fmtDur(Math.round(a))); };
  const row = (x, arr, best, withDelta) => { const i = arr.indexOf(x), prev = withDelta && i > 0 ? arr[i - 1] : null, dlt = prev ? sec(x) - sec(prev) : null;
    return `<div class="zr"><div><b>${esc(x.race_name || "Start")}</b><br><small class="muted">${plD(x.workout_date)}${paceTxt(x) ? " · " + esc(paceTxt(x)) : ""}</small></div><div style="text-align:right"><b>${fd(sec(x))}</b>${sec(x) === best && arr.length > 1 ? ' <span class="pb">PB</span>' : ""}<br>${dlt == null ? "" : `<small style="color:${dlt <= 0 ? "#3CB878" : "#E36A6A"}">${dd(dlt)}</small>`}</div></div>`; };
  // najpierw dyscypliny z ostatnim startem (najnowsze u góry), reszta jako historia niżej
  const last = (arr) => arr[arr.length - 1].workout_date;
  for (const [k, arr] of [...groups.entries()].sort((a, b) => (last(a[1]) < last(b[1]) ? 1 : last(a[1]) > last(b[1]) ? -1 : b[1].length - a[1].length))) {
    const [sp, dist] = k.split("|"), nm = sp === "other" ? ((arr[0].details && arr[0].details.name) || "Inny") : null, best = Math.min(...arr.map(sec)), bx = arr.find((x) => sec(x) === best);
    h += `<div class="card"><h2>${esc(nm || cardio.sportName(sp))} · ${esc(dist === "inny" ? "format niepodany" : dist)} <small class="muted" style="font-weight:400">· ${arr.length} ${arr.length === 1 ? "start" : "startów"}</small></h2>`;
    h += `<div class="muted" style="font-size:12px">${arr.length > 1 ? "Najlepszy wynik" : "Jedyny start"}</div>${row(bx, arr, best, false)}`;
    if (arr.length > 1 || sp === "tri") {
      h += `<details class="zg"><summary style="cursor:pointer;color:var(--blue,#4da3ff);padding:8px 0">Wykres i wszystkie starty (${arr.length})</summary>`;
      if (arr.length > 1) h += lineChart([{ pts: arr.map((x) => ({ t: tMs(x.workout_date), y: sec(x), tip: `${plD(x.workout_date)} · ${x.race_name || "start"}: ${fd(sec(x))}` })), area: true }], { fmtY: (v) => fd(v), better: "low" });
      h += `<div>${arr.slice().reverse().map((x) => row(x, arr, best, true)).join("")}</div>`;
      if (sp === "tri") {
        const split = arr.map((x) => ({ x, st: Object.fromEntries(D.iv.filter((v) => v.workout_id === x.id).map((v) => [v.kind, v.duration_s])) }));
        const mins = Object.fromEntries(STG.map(([c]) => [c, Math.min(...split.map((o) => o.st[c]).filter((v) => v > 0))]));
        h += `<h3 style="margin:14px 0 6px">Etapy</h3><div class="tw"><table class="tt"><tr><th></th>${STG.map(([, n]) => `<th>${n}</th>`).join("")}</tr>${split.map((o) => `<tr><td>${shortD(o.x.workout_date)}</td>${STG.map(([c]) => { const v = o.st[c]; return `<td class="${v > 0 && v === mins[c] && split.length > 1 ? "bst" : ""}">${v > 0 ? cardio.fmtDur(v) : "–"}</td>`; }).join("")}</tr>`).join("")}</table></div><div class="muted" style="font-size:12px;margin-top:6px">Zielone = najlepszy czas etapu spośród Twoich startów.</div>`;
      }
      h += `</details>`;
    }
    h += `</div>`;
  }
  return h;
}

// ------------------------------------------------------------------ glowny widok
export async function render(view) {
  ensureCss(); let D = await load();
  const tabs = [["wyk", "Wykresy"], ["rek", "Rekordy"], ["zaw", "Zawody"]];
  const paint = () => {
    view.innerHTML = `<div class="pg"><h1>Postępy</h1><div class="tabs" id="ptabs">${tabs.map(([k, n]) => `<button data-t="${k}" class="${S.tab === k ? "on" : ""}">${n}</button>`).join("")}</div><div id="pbody">${S.tab === "wyk" ? viewWyk(D) : S.tab === "rek" ? viewRek(D) : viewZaw(D)}</div></div>`;
    bindCharts(view);
  };
  view.onclick = async (ev) => {
    const q = (s) => ev.target.closest(s); let a;
    if ((a = q("#ptabs [data-t]"))) S.tab = a.dataset.t; else if ((a = q("#perchips [data-per]"))) S.per = +a.dataset.per; else if ((a = q("#spchips [data-sp]"))) S.sport = a.dataset.sp;
    else if ((a = q("#mtabs [data-m]"))) S.met = a.dataset.m; else if ((a = q("#liftchips [data-lift]"))) S.lift = a.dataset.lift; else if ((a = q("#pschips [data-ps]"))) S.perfSport = a.dataset.ps; else if ((a = q("#pvchips [data-pv]"))) S.perfView = a.dataset.pv;
    else if (q("#goalsave")) { const v = parseFloat(String(document.getElementById("goalin").value).replace(",", ".")); await saveGoal(D, S.lift, isFinite(v) ? v : 0); } else return;
    paint();
  };
  view.onchange = (ev) => { if (ev.target.id === "recsel") { S.recEx = ev.target.value; paint(); } };
  paint();
}
