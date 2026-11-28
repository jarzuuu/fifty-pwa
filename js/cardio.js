// Cardio: bieg, bieznia, rower, rower stacjonarny, plywanie, ergometr wioslarski, triathlon (z T1 i T2).
// Charakter wpisu: Rekreacja / Trening / Zawody. Wpis ciagly albo interwalowy. Dziala offline.
import * as db from "./idb.js";
import * as sync from "./sync.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// n=nazwa, u=jednostka dystansu w polach (km lub m), p=rodzaj tempa, i=czy sa interwaly
export const SPORT = {
  run: { n: "Bieg", u: "km", p: "km", i: 1 }, treadmill: { n: "Bieżnia", u: "km", p: "km", i: 1 },
  bike: { n: "Rower", u: "km", p: "kmh", i: 1 }, bike_ind: { n: "Rower stacjonarny", u: "km", p: "kmh", i: 1 },
  swim: { n: "Pływanie", u: "m", p: "100", i: 1 }, walk: { n: "Spacer / marsz", u: "km", p: "km", i: 0 }, row: { n: "Wioślarz", u: "m", p: "500", i: 1 }, tri: { n: "Triathlon", u: "km", p: "km", i: 0 },
};
export const ORDER = ["run", "treadmill", "bike", "bike_ind", "swim", "row", "tri"];
export const CATS = { rekreacja: "Rekreacja", trening: "Trening", zawody: "Zawody" };
export const sportName = (s) => (SPORT[s] || { n: s }).n;
const TRI = { "Sprint": [750, 20, 5], "Olimpijski": [1500, 40, 10], "1/8 IM": [475, 22.5, 5.275], "1/4 IM": [950, 45, 10.55], "1/2 IM": [1900, 90, 21.1], "Ironman": [3800, 180, 42.2] };
const RUNPRE = { "5 km": 5, "10 km": 10, "Półmaraton": 21.0975, "Maraton": 42.195 };

let C = null, root = null, onExit = () => {}, saveT = null;
export const hasDraft = () => !!C;
export async function discard() { C = null; clearTimeout(saveT); await db.setMeta("cardio", null); }
export async function load() { C = (await db.getMeta("cardio")) || null; if (C && !C.cat) { C.cat = "trening"; C.race = C.race || { name: "", dist: "" }; C.tri = C.tri || triFresh(); } }
function persist() { clearTimeout(saveT); saveT = setTimeout(() => db.setMeta("cardio", C), 150); }

// ---------- narzedzia
const num = (v) => { v = String(v ?? "").replace(",", ".").trim(); const n = Number(v); return v === "" || !Number.isFinite(n) ? 0 : n; };
export function parseDur(v, bare = "s") {
  v = String(v ?? "").trim().replace(",", "."); if (!v) return 0;
  if (v.includes(":")) { const p = v.split(":").map(Number); if (p.some((x) => !Number.isFinite(x))) return 0; return p.length >= 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; }
  const n = Number(v); if (!Number.isFinite(n)) return 0; return bare === "min" ? n * 60 : n;
}
export function fmtDur(sec) { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(s).padStart(2, "0"); }
const fmtKm = (km) => (+km.toFixed(2)).toString().replace(".", ",");
const localToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
// tempo zaleznie od sportu; distM w metrach, sec w sekundach
export function paceText(sport, distM, sec) {
  if (!(distM > 0) || !(sec > 0)) return "";
  const k = (SPORT[sport] || { p: "km" }).p;
  if (k === "kmh") return (distM / 1000 / (sec / 3600)).toFixed(1).replace(".", ",") + " km/h";
  if (k === "100") return fmtDur(sec / (distM / 100)) + " /100 m";
  if (k === "500") return fmtDur(sec / (distM / 500)) + " /500 m";
  return fmtDur(sec / (distM / 1000)) + " /km";
}
const toM = (sport, v) => num(v) * (SPORT[sport].u === "m" ? 1 : 1000);
const triFresh = () => ({ fmt: "", swT: "", swD: "", t1: "", bkT: "", bkD: "", t2: "", rnT: "", rnD: "" });
function fresh(sport) {
  const bikeLike = sport === "bike" || sport === "bike_ind";
  return { sport, mode: "cont", cat: "trening", race: { name: "", dist: "" }, date: localToday(), dur: "", dist: "", hr: "", rpe: null, kcal: "", notes: "",
    warm: { t: "", d: "" }, cool: { t: "", d: "" }, tri: triFresh(),
    reps: { n: bikeLike ? 4 : 6, unit: bikeLike ? "t" : "m", size: bikeLike ? "3:00" : sport === "swim" ? "100" : sport === "row" ? "500" : "400", rest: 90 }, rows: [] };
}
function syncRows() { const n = Math.max(1, Math.min(40, Math.round(num(C.reps.n)) || 1)); C.reps.n = n; while (C.rows.length < n) C.rows.push({ res: "" }); C.rows.length = n; }
function calc() {
  const s = C.sport;
  if (s === "tri") { const t = C.tri; return { time: ["swT", "t1", "bkT", "t2", "rnT"].reduce((a, k) => a + parseDur(t[k], "min"), 0), distM: num(t.swD) + (num(t.bkD) + num(t.rnD)) * 1000, reps: [] }; }
  if (C.mode === "cont") return { time: parseDur(C.dur, "min"), distM: toM(s, C.dist), reps: [] };
  const reps = []; const byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
  for (const r of C.rows) { const v = byTime ? num(r.res) : parseDur(r.res); if (!(v > 0)) continue; reps.push(byTime ? { distM: v, timeS: size } : { distM: size, timeS: v }); }
  const rest = Math.max(0, num(C.reps.rest)) * Math.max(0, reps.length - 1);
  return { time: parseDur(C.warm.t, "min") + reps.reduce((a, r) => a + r.timeS, 0) + rest + parseDur(C.cool.t, "min"),
    distM: toM(s, C.warm.d) + reps.reduce((a, r) => a + r.distM, 0) + toM(s, C.cool.d), reps };
}

// ---------- start / zamkniecie
export function start(sport, rootEl, exit) { C = fresh(sport); persist(); root = rootEl; onExit = exit; draw(); }
export function startFrom(d, rootEl, exit) {
  C = fresh(d.sport); C.mode = d.mode || "cont"; C.cat = d.cat || "trening";
  if (d.reps) C.reps = { ...C.reps, ...d.reps }; if (d.warm) C.warm = { ...d.warm }; if (d.cool) C.cool = { ...d.cool }; if (d.dist) C.dist = d.dist; if (d.dur) C.dur = d.dur; if (d.notes) C.notes = d.notes;
  if (d.tri) C.tri = { ...C.tri, fmt: d.tri.fmt || "", swD: d.tri.swD || "", bkD: d.tri.bkD || "", rnD: d.tri.rnD || "" }; if (d.race) C.race = { name: "", dist: d.race.dist || "" };
  if (C.mode === "int") syncRows(); persist(); root = rootEl; onExit = exit; draw();
}
async function saveTpl() {
  const name = (prompt("Nazwa gotowego treningu (np. 8×400 m, Dycha spokojna, Basen 1000):") || "").trim(); if (!name) return;
  const d = { type: "cardio", sport: C.sport, mode: C.mode, cat: C.cat, dist: C.dist || "", dur: C.dur || "", reps: { ...C.reps }, warm: { ...C.warm }, cool: { ...C.cool } };
  if (C.sport === "tri") d.tri = { fmt: C.tri.fmt, swD: C.tri.swD, bkD: C.tri.bkD, rnD: C.tri.rnD };
  if (C.cat === "zawody") d.race = { dist: C.race.dist };
  await sync.localSave("favorite_templates", { name, data: d }); const m = $("#cm"); if (m) m.textContent = "Zapisano gotowy trening: " + name;
}
export function resume(rootEl, exit) { root = rootEl; onExit = exit; draw(); }
async function drop() { C = null; clearTimeout(saveT); await db.setMeta("cardio", null); onExit(); }

// ---------- widok
function draw() {
  const s = C.sport, sp = SPORT[s], du = sp.u, int = C.mode === "int" && sp.i, tri = s === "tri";
  const rpe = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-a="rpe" data-v="${n}" class="${C.rpe === n ? "on" : ""}">${n}</button>`).join("");
  const get = (k) => k.split(".").reduce((o, x) => o[x], C);
  const f = (k, label, ph, inputmode = "decimal") => `<div><label>${label}</label><input class="f" data-k="${k}" inputmode="${inputmode}" placeholder="${ph}" value="${esc(get(k))}"></div>`;
  const cats = Object.entries(CATS).map(([k, n]) => `<button data-a="cat" data-v="${k}" class="${C.cat === k ? "on" : ""}">${n}</button>`).join("");
  const presets = tri ? Object.keys(TRI) : (s === "run" || s === "treadmill") ? Object.keys(RUNPRE) : [];
  const race = C.cat === "zawody" ? `<div class="card"><h2>Zawody</h2>${f("race.name", "Nazwa zawodów", "np. Triathlon Susz", "text")}
      ${presets.length ? `<label>Format / dystans</label><div class="chips">${presets.map((p) => `<button data-a="preset" data-v="${p}" class="${(tri ? C.tri.fmt : C.race.dist) === p ? "on" : ""}">${p}</button>`).join("")}</div>` : ""}
      ${tri ? "" : f("race.dist", "Dystans / opis", "np. 5 km", "text")}</div>` : "";
  const seg = (lab, tk, dk, unit, key) => `<div class="tseg"><div class="tl">${lab}</div>${f("tri." + tk, "Czas", "mm:ss", "text")}${dk ? f("tri." + dk, "Dystans (" + unit + ")", "0") : "<div></div>"}<div class="pace" id="tp_${key}"></div></div>`;
  const body = tri ? `<div class="card"><label>Data</label><input class="f" data-k="date" type="date" value="${esc(C.date)}">
      <h2 style="margin-top:14px">Etapy</h2>${seg("Pływanie", "swT", "swD", "m", "sw")}${seg("T1", "t1", "", "", "t1")}${seg("Rower", "bkT", "bkD", "km", "bk")}${seg("T2", "t2", "", "", "t2")}${seg("Bieg", "rnT", "rnD", "km", "rn")}</div>`
    : `<div class="card"><label>Data</label><input class="f" data-k="date" type="date" value="${esc(C.date)}">
  ${int ? `<h2 style="margin-top:16px">Rozgrzewka</h2><div class="row">${f("warm.t", "Czas", "mm:ss", "text")}${f("warm.d", "Dystans (" + du + ")", "0")}</div>
    <h2 style="margin-top:18px">Powtórzenia</h2>
    <div class="row">${f("reps.n", "Liczba", "6", "numeric")}${f("reps.rest", "Przerwa (s)", "90", "numeric")}</div>
    <label>Odcinek</label><div class="row" style="align-items:flex-end"><div><input class="f" data-k="reps.size" inputmode="${C.reps.unit === "t" ? "text" : "decimal"}" value="${esc(C.reps.size)}"></div>
      <div class="seg"><button data-a="unit" data-v="m" class="${C.reps.unit === "m" ? "on" : ""}">metry</button><button data-a="unit" data-v="t" class="${C.reps.unit === "t" ? "on" : ""}">czas</button></div></div>
    <div class="reps" id="reps"></div>
    <div class="row" style="gap:10px"><button class="btn sec sm" data-a="repadd">＋ Odcinek</button><button class="btn sec sm" data-a="repdel">− Odcinek</button></div>
    <h2 style="margin-top:18px">Schłodzenie</h2><div class="row">${f("cool.t", "Czas", "mm:ss", "text")}${f("cool.d", "Dystans (" + du + ")", "0")}</div>`
  : `<div class="row" style="margin-top:6px">${f("dur", "Czas (min lub mm:ss)", "25 lub 25:30", "text")}${f("dist", "Dystans (" + du + ")", "0")}</div>`}</div>`;
  root.innerHTML = `<div class="rjhead"><h1>${sp.n}</h1><button class="ghost" data-a="cx">Odrzuć</button></div>
  <div class="seg full">${cats}</div>
  ${sp.i ? `<div class="tabs" style="margin-top:12px"><button data-a="mode" data-v="cont" class="${!int ? "on" : ""}">Ciągły</button><button data-a="mode" data-v="int" class="${int ? "on" : ""}">Interwały</button></div>` : '<div style="height:12px"></div>'}
  ${race}${body}
  <div class="card"><div class="kv"><span>Czas łącznie</span><b id="tt">–</b></div><div class="kv"><span>Dystans łącznie</span><b id="td">–</b></div><div class="kv"><span>Tempo średnie</span><b id="tp">–</b></div></div>
  <div class="card"><div class="row">${f("hr", "Tętno śr.", "bpm", "numeric")}${f("kcal", "Kalorie", "kcal", "numeric")}</div>
    <label>RPE (opcjonalnie)</label><div class="rpe">${rpe}</div>
    <label>Notatka</label><input class="f" data-k="notes" value="${esc(C.notes)}" placeholder="Jak poszło?"></div>
  <button class="btn sec" data-a="tplsave">⭐ Zapisz jako gotowy trening</button>
  <button class="btn" data-a="save">Zapisz trening</button><div class="msg" id="cm"></div>`;
  root.onclick = onClick; root.oninput = onInput; root.onchange = onInput;
  if (int) drawReps(); totals();
}
function drawReps() {
  syncRows(); const s = C.sport, byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
  $("#reps").innerHTML = C.rows.map((r, i) => {
    const v = byTime ? num(r.res) : parseDur(r.res); const p = v > 0 ? paceText(s, byTime ? v : size, byTime ? size : v) : "";
    return `<div class="rep" data-i="${i}"><div class="no">${i + 1}</div><div class="plan">${byTime ? fmtDur(size) : size + " m"}</div>
      <input class="f" data-k="rows.${i}.res" inputmode="${byTime ? "decimal" : "text"}" placeholder="${byTime ? "dystans (m)" : "czas mm:ss"}" value="${esc(r.res)}"><div class="pace" id="rp${i}">${p}</div></div>`;
  }).join("");
}
function totals() {
  const c = calc(), s = C.sport;
  $("#tt").textContent = c.time > 0 ? fmtDur(c.time) : "–";
  $("#td").textContent = c.distM > 0 ? (SPORT[s].u === "m" && c.distM < 10000 ? Math.round(c.distM) + " m" : fmtKm(c.distM / 1000) + " km") : "–";
  $("#tp").textContent = (s === "tri" ? "" : paceText(s, c.distM, c.time)) || "–";
  if (s === "tri") { const t = C.tri; const set = (id, txt) => { const e = $("#tp_" + id); if (e) e.textContent = txt; };
    set("sw", paceText("swim", num(t.swD), parseDur(t.swT, "min"))); set("bk", paceText("bike", num(t.bkD) * 1000, parseDur(t.bkT, "min"))); set("rn", paceText("run", num(t.rnD) * 1000, parseDur(t.rnT, "min"))); }
}
function setPath(k, v) { const p = k.split("."); let o = C; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = v; }
function onInput(ev) {
  const t = ev.target; if (!C || !t.matches("input.f")) return;
  setPath(t.dataset.k, t.value); persist();
  if (t.dataset.k === "reps.n") drawReps();
  if (/^rows\./.test(t.dataset.k)) { const i = +t.dataset.k.split(".")[1], byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
    const v = byTime ? num(C.rows[i].res) : parseDur(C.rows[i].res); $("#rp" + i).textContent = v > 0 ? paceText(C.sport, byTime ? v : size, byTime ? size : v) : ""; }
  if (t.dataset.k === "reps.size") drawReps();
  totals();
}
async function onClick(ev) {
  const b = ev.target.closest("[data-a]"); if (!b || !C) return; const a = b.dataset.a;
  if (a === "cx") { if (confirm("Odrzucić ten wpis?")) await drop(); return; }
  if (a === "mode") { C.mode = b.dataset.v; persist(); return draw(); }
  if (a === "cat") { C.cat = b.dataset.v; persist(); return draw(); }
  if (a === "preset") { const v = b.dataset.v;
    if (C.sport === "tri") { const [sw, bk, rn] = TRI[v]; Object.assign(C.tri, { fmt: v, swD: String(sw), bkD: String(bk), rnD: String(rn) }); if (!C.race.dist) C.race.dist = v; }
    else { C.race.dist = v; if (C.mode === "cont" && !C.dist) C.dist = String(RUNPRE[v]).replace(".", ","); }
    persist(); return draw(); }
  if (a === "unit") { if (C.reps.unit !== b.dataset.v) { C.reps.unit = b.dataset.v; C.reps.size = b.dataset.v === "t" ? "3:00" : (C.sport === "swim" ? "100" : C.sport === "row" ? "500" : "400"); C.rows.forEach((r) => (r.res = "")); persist(); draw(); } return; }
  if (a === "repadd" || a === "repdel") { C.reps.n = Math.max(1, Math.min(40, (Math.round(num(C.reps.n)) || 1) + (a === "repadd" ? 1 : -1))); const n = root.querySelector('[data-k="reps.n"]'); if (n) n.value = C.reps.n; persist(); drawReps(); totals(); return; }
  if (a === "rpe") { const v = +b.dataset.v; C.rpe = C.rpe === v ? null : v; persist(); root.querySelectorAll("[data-a=rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.v === C.rpe)); return; }
  if (a === "tplsave") return saveTpl();
  if (a === "save") return save(b);
}
async function save(btn) {
  const msg = $("#cm"), c = calc(), s = C.sport, tri = s === "tri", int = C.mode === "int" && SPORT[s].i; msg.textContent = "";
  if (int && !c.reps.length) { msg.textContent = "Wpisz wynik przynajmniej jednego odcinka."; return; }
  if (!(c.time > 0) && !(c.distM > 0)) { msg.textContent = "Podaj czas lub dystans."; return; }
  if (C.cat === "zawody" && !C.race.name.trim()) { msg.textContent = "Wpisz nazwę zawodów."; return; }
  btn.disabled = true;
  const id = crypto.randomUUID(), race = C.cat === "zawody";
  await sync.localSave("workouts", { id, workout_date: C.date || localToday(), sport: s, sub_type: tri ? "triathlon" : int ? "interwaly" : "ciagly", category: C.cat,
    race_name: race ? C.race.name.trim() : null, race_dist: race ? ((tri ? C.tri.fmt : C.race.dist) || C.race.dist || null) : null,
    duration_min: c.time > 0 ? +(c.time / 60).toFixed(2) : null, distance_km: c.distM > 0 ? +(c.distM / 1000).toFixed(3) : null,
    avg_hr: Math.round(num(C.hr)) || null, rpe: C.rpe, calories: Math.round(num(C.kcal)) || null, notes: C.notes.trim() || null, source: "app" });
  let seq = 0; const row = (o) => sync.localSave("workout_intervals", { workout_id: id, seq: ++seq, ...o });
  if (tri) {
    const t = C.tri;
    for (const [kind, tk, dk, mul] of [["swim", "swT", "swD", 1], ["t1", "t1", null, 0], ["bike", "bkT", "bkD", 1000], ["t2", "t2", null, 0], ["run", "rnT", "rnD", 1000]]) {
      const dur = parseDur(t[tk], "min"), dist = dk ? num(t[dk]) * mul : 0; if (!(dur > 0) && !(dist > 0)) continue;
      await row({ kind, duration_s: dur || null, distance_m: dist || null, pace_s_km: dur > 0 && dist > 0 ? Math.round(dur / (dist / 1000)) : null });
    }
  } else if (int) {
    const wt = parseDur(C.warm.t, "min"), wd = toM(s, C.warm.d);
    if (wt > 0 || wd > 0) await row({ kind: "warmup", duration_s: wt || null, distance_m: wd || null, pace_s_km: wt > 0 && wd > 0 ? Math.round(wt / (wd / 1000)) : null });
    const rest = Math.max(0, Math.round(num(C.reps.rest)));
    for (let i = 0; i < c.reps.length; i++) { const r = c.reps[i];
      await row({ kind: "work", distance_m: r.distM, duration_s: r.timeS, pace_s_km: Math.round(r.timeS / (r.distM / 1000)), rest_s: i < c.reps.length - 1 ? rest : null }); }
    const ct = parseDur(C.cool.t, "min"), cd = toM(s, C.cool.d);
    if (ct > 0 || cd > 0) await row({ kind: "cooldown", duration_s: ct || null, distance_m: cd || null, pace_s_km: ct > 0 && cd > 0 ? Math.round(ct / (cd / 1000)) : null });
  }
  C = null; await db.setMeta("cardio", null); onExit("Trening zapisany");
}
