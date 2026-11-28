// Postepy: wykresy sily (tonaz, szacowany 1RM), kondycji (dystans tygodniowy, tempo) i porownanie startow (zawody).
// Wszystko liczone lokalnie z danych w telefonie, dziala offline. Wykresy to czyste SVG z animacja.
import * as sync from "./sync.js";
import * as cardio from "./cardio.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (n, d = 0) => Number(n).toLocaleString("pl-PL", { maximumFractionDigits: d, minimumFractionDigits: 0 });
const plD = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y.slice(2)}`; };
const shortD = (iso) => { const [, m, d] = String(iso).split("-"); return `${d}.${m}`; };

const S = { tab: "sila", per: 12, ex: null, sport: null, cat: "all" };
const PERIODS = [[4, "4 tyg."], [12, "12 tyg."], [26, "6 mies."], [0, "Wszystko"]];
const CATN = { all: "Wszystko", trening: "Trening", zawody: "Zawody", rekreacja: "Rekreacja" };

// ------------------------------------------------------------------ daty i kubelki
const dUTC = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const isoOf = (dt) => dt.toISOString().slice(0, 10);
const mondayOf = (iso) => { const dt = dUTC(iso), w = (dt.getUTCDay() + 6) % 7; dt.setUTCDate(dt.getUTCDate() - w); return isoOf(dt); };
const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
const addDays = (iso, n) => { const dt = dUTC(iso); dt.setUTCDate(dt.getUTCDate() + n); return isoOf(dt); };
const cutoff = () => (S.per ? addDays(mondayOf(todayIso()), -7 * (S.per - 1)) : null);

// pusty kubelek tez ma slupek (0): zwraca [{key, label, from}]
function buckets(firstIso) {
  const start = cutoff() || mondayOf(firstIso || todayIso()), end = mondayOf(todayIso()); const out = [];
  const weeks = Math.round((dUTC(end) - dUTC(start)) / 604800000) + 1;
  if (weeks > 30) {                                  // przy dlugim okresie: miesiace
    let [y, m] = start.split("-").map(Number); const [ey, em] = end.split("-").map(Number);
    while (y < ey || (y === ey && m <= em)) { const k = `${y}-${String(m).padStart(2, "0")}`; out.push({ key: k, label: `${String(m).padStart(2, "0")}.${String(y).slice(2)}`, month: true }); if (++m > 12) { m = 1; y++; } }
  } else for (let i = 0, d = start; i < weeks; i++, d = addDays(d, 7)) out.push({ key: d, label: shortD(d), from: d });
  const month = out.length && out[0].month;
  out.keyOf = (iso) => (month ? iso.slice(0, 7) : mondayOf(iso));
  return out;
}

// ------------------------------------------------------------------ wykresy SVG
const W = 340, H = 176, PL = 40, PR = 10, PT = 12, PB = 24;
function scaleY(vals, zero) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (zero) lo = 0;
  if (hi === lo) { hi = lo + 1; if (!zero) lo = Math.max(0, lo - 1); }
  const pad = zero ? 0 : (hi - lo) * 0.12; hi += zero ? (hi - lo) * 0.08 : pad; if (!zero) lo -= pad;
  return { lo, hi, y: (v) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo)) };
}
function axes(sc, fmtY, labels, xAt) {
  let g = "";
  for (let i = 0; i <= 2; i++) { const v = sc.lo + ((sc.hi - sc.lo) * i) / 2, y = sc.y(v); g += `<line x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}" class="gl"/><text x="${PL - 5}" y="${y + 4}" class="at" text-anchor="end">${esc(fmtY(v))}</text>`; }
  const n = labels.length, step = Math.max(1, Math.ceil(n / 5));
  labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) { if (i !== n - 1 && n - 1 - i < step / 2) return; g += `<text x="${xAt(i)}" y="${H - 6}" class="at" text-anchor="middle">${esc(l)}</text>`; } });
  return g;
}
function wrap(inner, tip0) { return `<div class="ch"><svg viewBox="0 0 ${W} ${H}" role="img">${inner}</svg><div class="tip">${esc(tip0 || "Stuknij punkt, żeby zobaczyć wartość")}</div></div>`; }

function barChart(bars, fmtY, unit = "") {
  if (!bars.length) return `<div class="muted" style="padding:14px 0">Brak danych w tym okresie</div>`;
  const sc = scaleY(bars.map((b) => b.y), true), n = bars.length, bw = (W - PL - PR) / n, w = Math.min(26, bw * 0.68);
  const xAt = (i) => PL + bw * i + bw / 2; let g = axes(sc, fmtY, bars.map((b) => b.l), xAt);
  bars.forEach((b, i) => { const y = sc.y(b.y), h = Math.max(b.y > 0 ? 2 : 0, H - PB - y);
    g += `<rect class="bar" data-t="${esc(b.tip)}" x="${xAt(i) - w / 2}" y="${H - PB - h}" width="${w}" height="${h}" rx="4" style="animation-delay:${Math.min(i * 25, 600)}ms"/><rect class="hit" data-t="${esc(b.tip)}" x="${xAt(i) - bw / 2}" y="${PT}" width="${bw}" height="${H - PT - PB}"/>`; });
  const last = [...bars].reverse().find((b) => b.y > 0) || bars[bars.length - 1];
  return wrap(g, last.tip);
}
function lineChart(pts, fmtY, better) {
  if (!pts.length) return `<div class="muted" style="padding:14px 0">Brak danych w tym okresie</div>`;
  const sc = scaleY(pts.map((p) => p.y), false), n = pts.length;
  const xAt = (i) => (n === 1 ? (PL + W - PR) / 2 : PL + ((W - PL - PR - 8) * i) / (n - 1) + 4);
  let g = axes(sc, fmtY, pts.map((p) => p.l), xAt);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${xAt(i).toFixed(1)} ${sc.y(p.y).toFixed(1)}`).join("");
  if (n > 1) g += `<path d="${d}L${xAt(n - 1).toFixed(1)} ${H - PB}L${xAt(0).toFixed(1)} ${H - PB}Z" class="area"/><path d="${d}" class="ln" pathLength="1"/>`;
  const bi = pts.reduce((b, p, i) => ((better === "low" ? p.y < pts[b].y : p.y > pts[b].y) ? i : b), 0);
  pts.forEach((p, i) => { g += `<circle cx="${xAt(i)}" cy="${sc.y(p.y)}" r="${i === bi ? 5 : 3.5}" class="pt${i === bi ? " best" : ""}" data-t="${esc(p.tip)}" style="animation-delay:${Math.min(i * 40 + 500, 1100)}ms"/><circle cx="${xAt(i)}" cy="${sc.y(p.y)}" r="14" class="hit" data-t="${esc(p.tip)}"/>`; });
  return wrap(g, pts[bi].tip + "  ·  najlepszy");
}
function bindCharts(root) {
  root.querySelectorAll(".ch").forEach((ch) => ch.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-t]"); if (!t) return;
    ch.querySelector(".tip").textContent = t.getAttribute("data-t");
    ch.querySelectorAll(".sel").forEach((x) => x.classList.remove("sel"));
    ch.querySelectorAll(`[data-t="${CSS.escape(t.getAttribute("data-t"))}"]`).forEach((x) => x.classList.add("sel"));
  }));
}

// ------------------------------------------------------------------ dane
async function load() {
  const [w, s, iv] = await Promise.all([sync.list("workouts"), sync.list("workout_sets"), sync.list("workout_intervals")]);
  const wm = new Map(w.map((x) => [x.id, x]));
  return { w, s: s.filter((x) => wm.has(x.workout_id)), iv: iv.filter((x) => wm.has(x.workout_id)), wm };
}
const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30));          // Epley
const kindOf = (sp) => (cardio.SPORT[sp] || { p: "km" }).p;
function paceVal(sp, distKm, durMin) {                          // wartosc liczbowa do wykresu
  if (!(distKm > 0) || !(durMin > 0)) return null; const k = kindOf(sp), sec = durMin * 60;
  if (k === "kmh") return distKm / (sec / 3600); if (k === "100") return sec / (distKm * 10); if (k === "500") return sec / (distKm * 2); return sec / distKm;
}
const paceFmt = (sp) => (v) => (kindOf(sp) === "kmh" ? nf(v, 1) : cardio.fmtDur(v));
const paceBetter = (sp) => (kindOf(sp) === "kmh" ? "high" : "low");
const paceTxt = (w) => w.sport === "tri" ? "" : cardio.paceText(w.sport, (w.distance_km || 0) * 1000, (w.duration_min || 0) * 60);

// ------------------------------------------------------------------ SILA
function viewSila(D) {
  const co = cutoff(), sets = D.s.map((x) => ({ ...x, d: D.wm.get(x.workout_id).workout_date })).filter((x) => x.weight_kg != null && x.reps);
  const inPer = sets.filter((x) => !co || x.d >= co);
  const bk = buckets(inPer.length ? inPer.reduce((m, x) => (x.d < m ? x.d : m), inPer[0].d) : null), tonn = new Map(bk.map((b) => [b.key, 0]));
  for (const x of inPer) { const k = bk.keyOf(x.d); if (tonn.has(k)) tonn.set(k, tonn.get(k) + x.weight_kg * x.reps); }
  const bars = bk.map((b) => ({ l: b.label, y: tonn.get(b.key), tip: `${b.month ? "Miesiąc " : "Tydzień od "}${b.label}: ${nf(tonn.get(b.key))} kg` }));
  const total = inPer.reduce((n, x) => n + x.weight_kg * x.reps, 0), days = new Set(inPer.map((x) => x.d)).size;

  // cwiczenia: najczesciej wykonywane
  const byEx = new Map(); for (const x of sets) { (byEx.get(x.exercise) || byEx.set(x.exercise, []).get(x.exercise)).push(x); }
  const exList = [...byEx.entries()].sort((a, b) => b[1].length - a[1].length);
  if (!S.ex || !byEx.has(S.ex)) S.ex = exList.length ? exList[0][0] : null;
  let exHtml = `<div class="muted" style="padding:6px 0">Zapisz pierwszy trening siłowy, a tu pojawi się postęp.</div>`;
  if (S.ex) {
    const all = byEx.get(S.ex), perDay = new Map();
    for (const x of all) { if (x.reps > 12) continue; const v = e1rm(x.weight_kg, x.reps), c = perDay.get(x.d); if (!c || v > c.v) perDay.set(x.d, { v, w: x.weight_kg, r: x.reps }); }
    const pts = [...perDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).filter(([d]) => !co || d >= co).map(([d, o]) => ({ l: shortD(d), y: o.v, tip: `${plD(d)}: ${nf(o.w, 1)} kg × ${o.r}  →  1RM ≈ ${nf(o.v, 1)} kg` }));
    const allBest = [...perDay.values()].reduce((m, o) => Math.max(m, o.v), 0), maxW = all.reduce((m, x) => Math.max(m, x.weight_kg), 0);
    const heavy = all.filter((x) => x.weight_kg === maxW).sort((a, b) => b.reps - a.reps)[0];
    exHtml = `<select id="exsel">${exList.map(([n, a]) => `<option value="${esc(n)}"${n === S.ex ? " selected" : ""}>${esc(n)} (${a.length})</option>`).join("")}</select>
      ${lineChart(pts, (v) => nf(v), "high")}
      <div class="kv"><span>Szacowany 1RM (rekord)</span><b>${nf(allBest, 1)} kg</b></div>
      <div class="kv"><span>Najcięższa seria</span><b>${nf(maxW, 1)} kg × ${heavy.reps}</b></div>
      <div class="kv"><span>Serii w historii</span><b>${all.length}</b></div>
      <div class="muted" style="font-size:12px;margin-top:8px">1RM liczony wzorem Epleya z najlepszej serii dnia (serie powyżej 12 powtórzeń pomijane).</div>`;
  }
  const rec = exList.map(([n, a]) => ({ n, v: a.filter((x) => x.reps <= 12).reduce((m, x) => Math.max(m, e1rm(x.weight_kg, x.reps)), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8);
  return `<div class="card"><h2>Tonaż ${bk[0] && bk[0].month ? "miesięczny" : "tygodniowy"}</h2>${barChart(bars, (v) => (v >= 1000 ? nf(v / 1000, 1) + "t" : nf(v)))}
    <div class="kv"><span>Razem w okresie</span><b>${nf(total)} kg</b></div><div class="kv"><span>Dni z treningiem</span><b>${days}</b></div></div>
    <div class="card"><h2>Siła ćwiczenia</h2>${exHtml}</div>
    ${rec.length ? `<div class="card"><h2>Rekordy (szac. 1RM)</h2>${rec.map((r) => `<button class="kv rec" data-ex="${esc(r.n)}"><span>${esc(r.n)}</span><b>${nf(r.v, 1)} kg</b></button>`).join("")}</div>` : ""}`;
}

// ------------------------------------------------------------------ KONDYCJA
function viewKond(D) {
  const co = cutoff(), cw = D.w.filter((x) => x.sport !== "gym" && (S.cat === "all" || (x.category || "trening") === S.cat));
  const sports = cardio.ORDER.filter((k) => cw.some((x) => x.sport === k));
  const chips = `<div class="chips" id="catchips" style="margin-bottom:10px">${Object.entries(CATN).map(([k, n]) => `<button data-cat="${k}" class="${S.cat === k ? "on" : ""}">${n}</button>`).join("")}</div>`;
  if (!sports.length) return chips + `<div class="card soon">Brak zapisanych treningów wytrzymałościowych${S.cat !== "all" ? " w tej kategorii" : ""}.</div>`;
  if (!S.sport || !sports.includes(S.sport)) S.sport = sports[0];
  const sp = S.sport, mine = cw.filter((x) => x.sport === sp).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1)), inP = mine.filter((x) => !co || x.workout_date >= co);
  const bk = buckets(inP.length ? inP[0].workout_date : null), km = new Map(bk.map((b) => [b.key, 0]));
  for (const x of inP) { const k = bk.keyOf(x.workout_date); if (km.has(k)) km.set(k, km.get(k) + (x.distance_km || 0)); }
  const unitM = cardio.SPORT[sp].u === "m";
  const bars = bk.map((b) => ({ l: b.label, y: km.get(b.key), tip: `${b.month ? "Miesiąc " : "Tydzień od "}${b.label}: ${nf(km.get(b.key), 1)} km` }));
  const pts = inP.map((x) => ({ x, v: x.sub_type === "interwaly" ? workPace(D, x) : paceVal(sp, x.distance_km, x.duration_min) })).filter((o) => o.v != null)
    .map((o) => ({ l: shortD(o.x.workout_date), y: o.v, tip: `${plD(o.x.workout_date)}: ${o.x.sub_type === "interwaly" ? "odcinki " : ""}${fmtPaceTip(sp, o.v)}${o.x.distance_km ? ` · ${nf(o.x.distance_km, 2)} km` : ""}` }));
  const totKm = inP.reduce((n, x) => n + (x.distance_km || 0), 0), totMin = inP.reduce((n, x) => n + (x.duration_min || 0), 0);
  return `${chips}<div class="chips" id="spchips" style="margin-bottom:12px">${sports.map((k) => `<button data-sp="${k}" class="${k === sp ? "on" : ""}">${esc(cardio.sportName(k))}</button>`).join("")}</div>
    <div class="card"><h2>Dystans ${bk[0] && bk[0].month ? "miesięczny" : "tygodniowy"}</h2>${barChart(bars, (v) => nf(v, v < 10 ? 1 : 0))}
      <div class="kv"><span>Razem w okresie</span><b>${nf(totKm, 1)} km${unitM ? "" : ""}</b></div><div class="kv"><span>Czas</span><b>${nf(Math.floor(totMin / 60))} h ${String(Math.round(totMin % 60)).padStart(2, "0")} min</b></div><div class="kv"><span>Treningów</span><b>${inP.length}</b></div></div>
    <div class="card"><h2>Tempo${kindOf(sp) === "kmh" ? " (km/h, wyżej = lepiej)" : " (niżej = lepiej)"}</h2>${lineChart(pts, paceFmt(sp), paceBetter(sp))}
      <div class="muted" style="font-size:12px;margin-top:8px">Dla interwałów liczone ze średniej odcinków roboczych. Najlepszy wynik zaznaczony większą kropką.</div></div>`;
}
function workPace(D, w) {
  const r = D.iv.filter((x) => x.workout_id === w.id && x.kind === "work" && x.distance_m > 0 && x.duration_s > 0);
  if (!r.length) return paceVal(w.sport, w.distance_km, w.duration_min);
  const dm = r.reduce((n, x) => n + x.distance_m, 0), ts = r.reduce((n, x) => n + x.duration_s, 0); return paceVal(w.sport, dm / 1000, ts / 60);
}
const fmtPaceTip = (sp, v) => { const k = kindOf(sp); return k === "kmh" ? nf(v, 1) + " km/h" : cardio.fmtDur(v) + (k === "100" ? " /100 m" : k === "500" ? " /500 m" : " /km"); };

// ------------------------------------------------------------------ ZAWODY
function viewZaw(D) {
  const race = D.w.filter((x) => x.category === "zawody" && x.duration_min > 0).sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1));
  if (!race.length) return `<div class="card soon">Tu pojawi się porównanie Twoich startów. Przy zapisie treningu cardio wybierz charakter <b>Zawody</b>, wpisz nazwę i format (np. 5 km albo 1/8 IM). Starty o tym samym formacie zostaną ustawione obok siebie.</div>`;
  const groups = new Map(); for (const x of race) { const k = x.sport + "|" + (x.race_dist || "inny"); (groups.get(k) || groups.set(k, []).get(k)).push(x); }
  const sec = (x) => x.duration_min * 60, STG = [["swim", "Pływanie"], ["t1", "T1"], ["bike", "Rower"], ["t2", "T2"], ["run", "Bieg"]];
  let h = `<div class="muted" style="margin:0 2px 12px">Starty: <b style="color:var(--text)">${race.length}</b> · formatów: <b style="color:var(--text)">${groups.size}</b></div>`;
  for (const [k, arr] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const [sp, dist] = k.split("|"), best = Math.min(...arr.map(sec));
    const pts = arr.map((x) => ({ l: shortD(x.workout_date), y: sec(x), tip: `${plD(x.workout_date)} · ${x.race_name || "start"}: ${cardio.fmtDur(sec(x))}` }));
    h += `<div class="card"><h2>${esc(cardio.sportName(sp))} · ${esc(dist === "inny" ? "format niepodany" : dist)}</h2>`;
    h += arr.length > 1 ? lineChart(pts, (v) => cardio.fmtDur(v), "low") : `<div class="muted" style="padding:2px 0 10px">To jedyny start w tym formacie. Kolejny pojawi się na wykresie.</div>`;
    h += `<div class="zt">`;
    arr.slice().reverse().forEach((x) => {
      const i = arr.indexOf(x), prev = i > 0 ? arr[i - 1] : null, dlt = prev ? sec(x) - sec(prev) : null;
      h += `<div class="zr"><div><b>${esc(x.race_name || "Start")}</b><br><small class="muted">${plD(x.workout_date)}${paceTxt(x) ? " · " + esc(paceTxt(x)) : ""}</small></div>
        <div style="text-align:right"><b>${cardio.fmtDur(sec(x))}</b>${sec(x) === best && arr.length > 1 ? ' <span class="pb">PB</span>' : ""}<br>${dlt == null ? "" : `<small style="color:${dlt <= 0 ? "var(--ok)" : "var(--err)"}">${dlt <= 0 ? "−" : "+"}${cardio.fmtDur(Math.abs(dlt))}</small>`}</div></div>`;
    });
    h += `</div>`;
    if (sp === "tri") {
      const split = arr.map((x) => ({ x, st: Object.fromEntries(D.iv.filter((v) => v.workout_id === x.id).map((v) => [v.kind, v.duration_s])) }));
      const mins = Object.fromEntries(STG.map(([c]) => [c, Math.min(...split.map((o) => o.st[c]).filter((v) => v > 0))]));
      h += `<h3 style="margin:14px 0 6px">Etapy</h3><div class="tw"><table class="tt"><tr><th></th>${STG.map(([, n]) => `<th>${n}</th>`).join("")}</tr>
        ${split.map((o) => `<tr><td>${shortD(o.x.workout_date)}</td>${STG.map(([c]) => { const v = o.st[c]; return `<td class="${v > 0 && v === mins[c] && split.length > 1 ? "bst" : ""}">${v > 0 ? cardio.fmtDur(v) : "–"}</td>`; }).join("")}</tr>`).join("")}</table></div>
        <div class="muted" style="font-size:12px;margin-top:6px">Zielone = najlepszy czas etapu spośród Twoich startów.</div>`;
    }
    h += `</div>`;
  }
  return h;
}

// ------------------------------------------------------------------ glowny widok
export async function render(view) {
  const D = await load();
  const tabs = [["sila", "Siła"], ["kond", "Kondycja"], ["zaw", "Zawody"]];
  const paint = () => {
    const per = S.tab === "zaw" ? "" : `<div class="chips" id="perchips" style="margin-bottom:12px">${PERIODS.map(([v, n]) => `<button data-per="${v}" class="${S.per === v ? "on" : ""}">${n}</button>`).join("")}</div>`;
    view.innerHTML = `<h1>Postępy</h1><div class="tabs" id="ptabs">${tabs.map(([k, n]) => `<button data-t="${k}" class="${S.tab === k ? "on" : ""}">${n}</button>`).join("")}</div>${per}<div id="pbody">${S.tab === "sila" ? viewSila(D) : S.tab === "kond" ? viewKond(D) : viewZaw(D)}</div>`;
    bindCharts(view);
  };
  view.onclick = (ev) => {
    const t = ev.target.closest("#ptabs [data-t]"), p = ev.target.closest("#perchips [data-per]"), c = ev.target.closest("#catchips [data-cat]"), s = ev.target.closest("#spchips [data-sp]"), r = ev.target.closest(".rec");
    if (t) S.tab = t.dataset.t; else if (p) S.per = +p.dataset.per; else if (c) S.cat = c.dataset.cat; else if (s) S.sport = s.dataset.sp; else if (r) { S.ex = r.dataset.ex; } else return;
    paint(); if (r) view.querySelector("#exsel")?.scrollIntoView({ block: "center" });
  };
  view.onchange = (ev) => { if (ev.target.id === "exsel") { S.ex = ev.target.value; paint(); } };
  paint();
}
