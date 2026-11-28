// Bieg / rower / plywanie: wpis ciagly albo interwalowy (rozgrzewka, powtorzenia, przerwy, schlodzenie). Dziala offline.
import * as db from "./idb.js";
import * as sync from "./sync.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SPORT = { run: ["Bieg", "km"], bike: ["Rower", "km"], swim: ["Pływanie", "m"] };
export const sportName = (s) => (SPORT[s] || [s])[0];

let C = null, root = null, onExit = () => {}, saveT = null;
export const hasDraft = () => !!C;
export async function load() { C = (await db.getMeta("cardio")) || null; }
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
  if (sport === "bike") return (distM / 1000 / (sec / 3600)).toFixed(1).replace(".", ",") + " km/h";
  if (sport === "swim") return fmtDur(sec / (distM / 100)) + " /100 m";
  return fmtDur(sec / (distM / 1000)) + " /km";
}
const toM = (sport, v) => num(v) * (sport === "swim" ? 1 : 1000);      // pola dystansu: km (bieg, rower) lub m (plywanie)

function fresh(sport) {
  return { sport, mode: "cont", date: localToday(), dur: "", dist: "", hr: "", rpe: null, kcal: "", notes: "",
    warm: { t: "", d: "" }, cool: { t: "", d: "" },
    reps: { n: sport === "bike" ? 4 : 6, unit: sport === "bike" ? "t" : "m", size: sport === "bike" ? "3:00" : sport === "swim" ? "100" : "400", rest: 90 },
    rows: [] };
}
function syncRows() { const n = Math.max(1, Math.min(40, Math.round(C.reps.n) || 1)); C.reps.n = n; while (C.rows.length < n) C.rows.push({ res: "" }); C.rows.length = n; }
// suma interwalow: {time, distM, reps:[{distM,timeS}]}
function calc() {
  const s = C.sport;
  if (C.mode === "cont") return { time: parseDur(C.dur, "min"), distM: toM(s, C.dist), reps: [] };
  const reps = []; const byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
  for (const r of C.rows) {
    const v = byTime ? num(r.res) * (s === "swim" ? 1 : 1) : parseDur(r.res);    // czasowy odcinek: wynik = dystans (m); dystansowy: wynik = czas
    if (!(v > 0)) continue;
    reps.push(byTime ? { distM: v, timeS: size } : { distM: size, timeS: v });
  }
  const rest = Math.max(0, num(C.reps.rest)) * Math.max(0, reps.length - 1);
  const time = parseDur(C.warm.t, "min") + reps.reduce((a, r) => a + r.timeS, 0) + rest + parseDur(C.cool.t, "min");
  const distM = toM(s, C.warm.d) + reps.reduce((a, r) => a + r.distM, 0) + toM(s, C.cool.d);
  return { time, distM, reps };
}

// ---------- start / zamkniecie
export function start(sport, rootEl, exit) { C = fresh(sport); persist(); root = rootEl; onExit = exit; draw(); }
export function resume(rootEl, exit) { root = rootEl; onExit = exit; draw(); }
async function drop() { C = null; clearTimeout(saveT); await db.setMeta("cardio", null); onExit(); }

// ---------- widok
function draw() {
  const s = C.sport, du = SPORT[s][1], int = C.mode === "int";
  const rpe = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-a="rpe" data-v="${n}" class="${C.rpe === n ? "on" : ""}">${n}</button>`).join("");
  const f = (k, label, ph, inputmode = "decimal", val = null) => `<div><label>${label}</label><input class="f" data-k="${k}" inputmode="${inputmode}" placeholder="${ph}" value="${esc(val ?? k.split(".").reduce((o, x) => o[x], C))}"></div>`;
  root.innerHTML = `<div class="rjhead"><h1>${SPORT[s][0]}</h1><button class="ghost" data-a="cx">Odrzuć</button></div>
  <div class="tabs"><button data-a="mode" data-v="cont" class="${!int ? "on" : ""}">Ciągły</button><button data-a="mode" data-v="int" class="${int ? "on" : ""}">Interwały</button></div>
  <div class="card"><label>Data</label><input class="f" data-k="date" type="date" value="${esc(C.date)}">
  ${int ? `<h2 style="margin-top:16px">Rozgrzewka</h2><div class="row">${f("warm.t", "Czas", "mm:ss", "text")}${f("warm.d", "Dystans (" + du + ")", "0")}</div>
    <h2 style="margin-top:18px">Powtórzenia</h2>
    <div class="row">${f("reps.n", "Liczba", "6", "numeric")}${f("reps.rest", "Przerwa (s)", "90", "numeric")}</div>
    <label>Odcinek</label><div class="row" style="align-items:flex-end"><div><input class="f" data-k="reps.size" inputmode="${C.reps.unit === "t" ? "text" : "decimal"}" value="${esc(C.reps.size)}"></div>
      <div class="seg"><button data-a="unit" data-v="m" class="${C.reps.unit === "m" ? "on" : ""}">metry</button><button data-a="unit" data-v="t" class="${C.reps.unit === "t" ? "on" : ""}">czas</button></div></div>
    <div class="reps" id="reps"></div>
    <div class="row" style="gap:10px"><button class="btn sec sm" data-a="repadd">＋ Odcinek</button><button class="btn sec sm" data-a="repdel">− Odcinek</button></div>
    <h2 style="margin-top:18px">Schłodzenie</h2><div class="row">${f("cool.t", "Czas", "mm:ss", "text")}${f("cool.d", "Dystans (" + du + ")", "0")}</div>`
  : `<div class="row" style="margin-top:6px">${f("dur", "Czas (min lub mm:ss)", "25 lub 25:30", "text")}${f("dist", "Dystans (" + du + ")", "0")}</div>`}
  </div>
  <div class="card"><div class="kv"><span>Czas łącznie</span><b id="tt">–</b></div><div class="kv"><span>Dystans łącznie</span><b id="td">–</b></div><div class="kv"><span>Tempo średnie</span><b id="tp">–</b></div></div>
  <div class="card"><div class="row">${f("hr", "Tętno śr.", "bpm", "numeric")}${f("kcal", "Kalorie", "kcal", "numeric")}</div>
    <label>RPE (opcjonalnie)</label><div class="rpe">${rpe}</div>
    <label>Notatka</label><input class="f" data-k="notes" value="${esc(C.notes)}" placeholder="Jak poszło?"></div>
  <button class="btn" data-a="save">Zapisz trening</button><div class="msg" id="cm"></div>`;
  root.onclick = onClick; root.oninput = onInput; root.onchange = onInput;
  if (int) drawReps(); totals();
}
function drawReps() {
  syncRows(); const s = C.sport, byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
  $("#reps").innerHTML = C.rows.map((r, i) => {
    const v = byTime ? num(r.res) : parseDur(r.res);
    const p = v > 0 ? paceText(s, byTime ? v : size, byTime ? size : v) : "";
    return `<div class="rep" data-i="${i}"><div class="no">${i + 1}</div><div class="plan">${byTime ? fmtDur(size) : size + " m"}</div>
      <input class="f" data-k="rows.${i}.res" inputmode="${byTime ? "decimal" : "text"}" placeholder="${byTime ? "dystans (m)" : "czas mm:ss"}" value="${esc(r.res)}"><div class="pace" id="rp${i}">${p}</div></div>`;
  }).join("");
}
function totals() {
  const c = calc(), du = C.sport === "swim" ? c.distM : c.distM / 1000;
  $("#tt").textContent = c.time > 0 ? fmtDur(c.time) : "–";
  $("#td").textContent = c.distM > 0 ? (C.sport === "swim" ? Math.round(du) + " m" : fmtKm(du) + " km") : "–";
  $("#tp").textContent = paceText(C.sport, c.distM, c.time) || "–";
}
function setPath(k, v) { const p = k.split("."); let o = C; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = v; }
function onInput(ev) {
  const t = ev.target; if (!C || !t.matches("input.f")) return;
  setPath(t.dataset.k, t.value); persist();
  if (t.dataset.k === "reps.n") drawReps();
  if (/^rows\./.test(t.dataset.k)) { const i = +t.dataset.k.split(".")[1], byTime = C.reps.unit === "t", size = byTime ? parseDur(C.reps.size) : num(C.reps.size);
    const v = byTime ? num(C.rows[i].res) : parseDur(C.rows[i].res); $("#rp" + i).textContent = v > 0 ? paceText(C.sport, byTime ? v : size, byTime ? size : v) : ""; }
  if (t.dataset.k === "reps.size" || t.dataset.k === "reps.unit") drawReps();
  totals();
}
async function onClick(ev) {
  const b = ev.target.closest("[data-a]"); if (!b || !C) return; const a = b.dataset.a;
  if (a === "cx") { if (confirm("Odrzucić ten wpis?")) await drop(); return; }
  if (a === "mode") { C.mode = b.dataset.v; persist(); return draw(); }
  if (a === "unit") { if (C.reps.unit !== b.dataset.v) { C.reps.unit = b.dataset.v; C.reps.size = b.dataset.v === "t" ? "3:00" : (C.sport === "swim" ? "100" : "400"); C.rows.forEach((r) => (r.res = "")); persist(); draw(); } return; }
  if (a === "repadd" || a === "repdel") { C.reps.n = Math.max(1, Math.min(40, (Math.round(num(C.reps.n)) || 1) + (a === "repadd" ? 1 : -1))); const n = root.querySelector('[data-k="reps.n"]'); if (n) n.value = C.reps.n; persist(); drawReps(); totals(); return; }
  if (a === "rpe") { const v = +b.dataset.v; C.rpe = C.rpe === v ? null : v; persist(); root.querySelectorAll("[data-a=rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.v === C.rpe)); return; }
  if (a === "save") return save(b);
}
async function save(btn) {
  const msg = $("#cm"), c = calc(); msg.textContent = "";
  if (C.mode === "int" && !c.reps.length) { msg.textContent = "Wpisz wynik przynajmniej jednego odcinka."; return; }
  if (!(c.time > 0) && !(c.distM > 0)) { msg.textContent = "Podaj czas lub dystans."; return; }
  btn.disabled = true;
  const id = crypto.randomUUID(), s = C.sport;
  await sync.localSave("workouts", { id, workout_date: C.date || localToday(), sport: s, sub_type: C.mode === "int" ? "interwaly" : "ciagly",
    duration_min: c.time > 0 ? +(c.time / 60).toFixed(2) : null, distance_km: c.distM > 0 ? +(c.distM / 1000).toFixed(3) : null,
    avg_hr: Math.round(num(C.hr)) || null, rpe: C.rpe, calories: Math.round(num(C.kcal)) || null, notes: C.notes.trim() || null, source: "app" });
  if (C.mode === "int") {
    let seq = 0; const row = (o) => sync.localSave("workout_intervals", { workout_id: id, seq: ++seq, ...o });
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
