// Rejestruj: trening silowy offline (serie, ✓, przerwa, POPPRZEDNIO). Stan aktywnego treningu jest na biezaco zapisywany w telefonie.
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import { LIBRARY } from "./exercises.js";
import * as cardio from "./cardio.js";
import * as edit from "./edit.js";
import * as other from "./other.js";
import * as coach from "./coach.js";
import * as aiq from "./aiquick.js";
import * as week from "./week.js";
import * as xp from "./xp.js";
import * as gymcard from "./gymcard.js";
const isTimed = gymcard.isTimed;

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "");
const parse = (v) => { v = String(v ?? "").replace(",", ".").trim(); const n = Number(v); return v === "" || !Number.isFinite(n) ? 0 : n; };
const fmtN = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2))).replace(".", ",");
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(s % 60).padStart(2, "0"); };
const localDate = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const plDate = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; };

let A = null;                 // aktywny trening: {id, startedAt, ex:[{name, rest, sets:[{w,r,done}]}], restEnd, restTotal, restFired}
let prev = null;              // Map nazwa -> {date, sets:[{w,r}]}
let rests = {};               // ostatnio uzyta przerwa na cwiczenie
let goTab = () => {}, rootEl = null, saveT = null, actx = null, beeps = [];

// ------------------------------------------------------------------ stan
function persist() { clearTimeout(saveT); saveT = setTimeout(() => db.setMeta("active", A), 150); }
async function loadState() { A = (await db.getMeta("active")) || null; rests = (await db.getMeta("rests")) || {}; }
let bodyKg = 0;
const isBW = (name) => /pompk|podci[aą]g|zwis|dipy(?!.*maszyn)/i.test(name || "");       // cwiczenia z masa ciala: domyslny ciezar = waga uzytkownika
async function buildPrev() {
  try { const pr = await db.get("profiles", api.userId()); bodyKg = Number(pr && pr.weight_kg) || 0; } catch (e) { bodyKg = 0; }
  const [ws, ss] = await Promise.all([sync.list("workouts"), sync.list("workout_sets")]);
  const wd = new Map(ws.filter((w) => w.sport === "gym").map((w) => [w.id, w]));
  const best = new Map();                                  // cwiczenie -> najnowszy trening z tym cwiczeniem
  for (const s of ss) {
    const w = wd.get(s.workout_id); if (!w) continue;
    const key = (w.started_at || w.workout_date) + "|" + w.id;
    let b = best.get(s.exercise); if (!b || key > b.key) { b = { key, date: w.workout_date, sets: [] }; best.set(s.exercise, b); }
    if (b.key === key) b.sets.push({ n: s.set_no, w: Number(s.weight_kg) || 0, r: Number(s.reps) || 0 });
  }
  prev = new Map(); for (const [k, b] of best) prev.set(k, { date: b.date, sets: b.sets.sort((x, y) => x.n - y.n) });
}
function defaultSets(name) {
  const p = prev && prev.get(name);
  if (isTimed(name)) return [0, 1, 2].map((i) => ({ w: 0, r: p && p.sets[i] && p.sets[i].r > 5 ? p.sets[i].r : p && p.sets.length && p.sets[p.sets.length - 1].r > 5 ? p.sets[p.sets.length - 1].r : 30, done: false }));
  if (p && p.sets.length) return p.sets.map((s) => ({ w: s.w, r: s.r, done: false }));
  return [0, 1, 2].map(() => ({ w: isBW(name) ? bodyKg : 0, r: 8, done: false }));
}
const newEx = (name) => ({ name, rest: rests[name] || 90, sets: defaultSets(name) });

// ------------------------------------------------------------------ dzwiek i przerwa
function audio() {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {}
  return actx;
}
function scheduleBeeps(sec) {
  const c = audio(); if (!c) return; cancelBeeps();
  for (let i = 0; i < 3; i++) {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + sec + i * 0.28;
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.22); beeps.push(o);
  }
}
function cancelBeeps() { for (const o of beeps) { try { o.stop(); } catch (e) {} } beeps = []; }
function startRest(sec) {
  if (!A || !(sec > 0)) return;
  A.restEnd = Date.now() + sec * 1000; A.restTotal = sec; A.restFired = false; scheduleBeeps(sec); persist(); tick();
}
function skipRest() { if (!A) return; A.restEnd = null; cancelBeeps(); persist(); tick(); }

// ------------------------------------------------------------------ pasek na dole (widoczny na kazdej zakladce)
export function mountBar(go) {
  goTab = go;
  const b = $("#bar"); if (b) b.onclick = (e) => { if (e.target.closest("[data-skip]")) { skipRest(); return; } goTab("rejestruj"); };
  tick();
}
function tick() {
  const bar = $("#bar"); if (!bar) return;
  if (!A) { bar.hidden = true; document.body.classList.remove("hasbar"); return; }
  const now = Date.now(); let rest = "";
  if (A.restEnd) {
    const left = (A.restEnd - now) / 1000;
    if (left > 0) rest = `<b class="rest">Przerwa ${mmss(Math.ceil(left))}</b><i data-skip>Pomiń</i>`;
    else {
      if (!A.restFired) { A.restFired = true; try { navigator.vibrate && navigator.vibrate([250, 120, 250, 120, 250]); } catch (e) {} persist(); }
      if (now - A.restEnd < 6000) rest = `<b class="rest end">Koniec przerwy</b>`; else { A.restEnd = null; persist(); }
    }
  }
  lockPaint();
  bar.hidden = false; document.body.classList.add("hasbar");
  bar.innerHTML = `<span>⏱ ${mmss((now - A.startedAt) / 1000)}</span><span class="rs">${rest || '<em>Trening trwa</em>'}</span>`;
  const el = $("#elapsed"); if (el) el.textContent = mmss((now - A.startedAt) / 1000);
}
setInterval(tick, 500);
export async function init(go) { goTab = go; await loadState(); await cardio.load(); lockOn = !!(await db.getMeta("lockscreen")); tick(); }

// ---- EKSPERYMENT: przerwa na ekranie blokady / pasku powiadomien przez Media Session (cichy dzwiek + kontrolki odtwarzacza)
let lockOn = false, lockAudio = null, lockTitle = "";
function silenceUrl() {
  const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n), v = new DataView(buf), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}
export function setLock(on) { lockOn = on; if (on && A) lockEnsure(); else lockStop(); }
function lockEnsure() {                                    // wolac z gestu uzytkownika (klik)
  if (!lockOn || !A || !("mediaSession" in navigator)) return;
  try {
    if (!lockAudio) { lockAudio = new Audio(silenceUrl()); lockAudio.loop = true;
      const ms = navigator.mediaSession;
      ms.setActionHandler("nexttrack", () => doneNext());
      ms.setActionHandler("pause", () => { skipRest(); lockAudio && lockAudio.play().catch(() => {}); });
      ms.setActionHandler("play", () => lockAudio && lockAudio.play().catch(() => {}));
    }
    lockAudio.play().catch(() => {}); lockPaint(true);
  } catch (e) {}
}
function lockStop() { try { if (lockAudio) lockAudio.pause(); if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; } } catch (e) {} lockTitle = ""; }
function curEx() { if (!A) return null; return A.ex.find((e) => e.sets.some((s) => !s.done)) || A.ex[A.ex.length - 1] || null; }
function lockPaint(force) {
  if (!lockOn || !A || !lockAudio || !("mediaSession" in navigator)) return;
  const now = Date.now(), left = A.restEnd ? Math.ceil((A.restEnd - now) / 1000) : 0, e = curEx();
  const title = left > 0 ? "Przerwa " + mmss(left) : A.restEnd ? "Koniec przerwy" : "Trening " + mmss((now - A.startedAt) / 1000);
  const artist = e ? e.name : "Fifty";
  if (!force && title === lockTitle) return; lockTitle = title;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: "Fifty" }); navigator.mediaSession.playbackState = "playing"; } catch (e2) {}
}
function doneNext() {
  if (!A) return; const e = curEx(); if (!e) return; const s = e.sets.find((x) => !x.done); if (!s) return;
  s.done = true; startRest(e.rest); persist();
  if (rootEl && document.body.contains(rootEl) && $(".ex", rootEl)) drawActive();
}

// ------------------------------------------------------------------ ekran Rejestruj
export async function render(view) {
  if (!prev) await buildPrev();
  view.innerHTML = '<div id="rj"></div>'; rootEl = $("#rj", view);
  rootEl.onclick = onClick; rootEl.oninput = onInput; rootEl.onchange = onInput;
  if (A) drawActive();
  else if (cardio.hasDraft()) cardio.resume(rootEl, backToStart);
  else await drawStart();
}
async function backToStart(msg) {
  const v = document.getElementById("view"); if (v) await render(v);
  if (msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
}


// karta "Plan tygodnia": sesje z zatwierdzonego planu AI na biezacy tydzien (start jednym kliknieciem, ✓ gdy zrobione)
async function planCard(ws) {
  try {
    const t = localDate(Date.now()), monday = xp.iso(xp.monday(xp.dn(t))), W = await coach.activeWeek(monday); if (!W || !W.plan) return "";
    const sess = W.plan.sessions || [], mine = ws.filter((w) => w.workout_date >= monday && w.workout_date <= xp.iso(xp.dn(monday) + 6)), used = new Set(), DS = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];
    const rows = sess.map((x, i) => { const sp = week.sportOf(x.typ); if (!sp) return null; const d = week.dayOf(x), dayIso = d >= 0 ? xp.iso(xp.dn(monday) + d) : null;
      const done = mine.some((w, k) => !used.has(k) && w.sport === sp && (!dayIso || w.workout_date === dayIso) && (used.add(k), true));
      return { i, x, d, done }; }).filter(Boolean);
    if (!rows.length) return "";
    rows.sort((a, b) => (a.done - b.done) || ((a.d < 0 ? 9 : a.d) - (b.d < 0 ? 9 : b.d)));
    const nm = (x) => String(x.nazwa || "").replace(/^[^:]{2,12}:\s*/, "");
    return `<div class="card"><h2>Plan tygodnia</h2>${rows.map((r) => `<div class="kv hist"><button class="tplgo" data-a="plango" data-i="${r.i}"${r.done ? ' style="opacity:.55"' : ""}><img class="hi" src="${ICON[week.sportOf(r.x.typ)] || "assets/sport_other.svg"}" alt=""><b>${r.done ? "✓ " : ""}${esc(nm(r.x))}</b><br><small class="muted">${r.d >= 0 ? DS[r.d] + " " + xp.iso(xp.dn(monday) + r.d).slice(8) + "." + xp.iso(xp.dn(monday) + r.d).slice(5, 7) : "w tygodniu"}${r.done ? " · zrobione" : ""}</small></button></div>`).join("")}</div>`;
  } catch { return ""; }
}
async function planGo(i) {
  const t = localDate(Date.now()), W = await coach.activeWeek(xp.iso(xp.monday(xp.dn(t)))), x = W && (W.plan.sessions || [])[i], d = x && week.toTemplate(x); if (d) return launch(d);
}
const ICON = Object.fromEntries([["gym", "assets/sport_gym.svg"], ...cardio.ORDER.map((k) => [k, `assets/sport_${k}.svg`])]);
async function drawStart() {
  const ws = (await sync.list("workouts")).sort((a, b) => ((b.started_at || b.workout_date) > (a.started_at || a.workout_date) ? 1 : -1));
  const gymWs = ws.filter((w) => w.sport === "gym");
  const ss = await sync.list("workout_sets");
  const cnt = new Map(); for (const s of ss) { const c = cnt.get(s.workout_id) || { sets: 0, ex: new Set() }; c.sets++; c.ex.add(s.exercise); cnt.set(s.workout_id, c); }
  const last = gymWs[0];
  const line = (w) => {
    if (w.sport === "gym") { const c = cnt.get(w.id) || { sets: 0, ex: new Set() }; return `${c.ex.size} ćw. · ${c.sets} serii${w.duration_min ? " · " + Math.round(w.duration_min) + " min" : ""}`; }
    const parts = [(other.nameOf(w) || cardio.sportName(w.sport)) + (w.sub_type === "interwaly" ? " (interwały)" : "") + (w.category === "zawody" ? " 🏁 " + (w.race_name || "zawody") : w.category === "rekreacja" ? " · rekreacja" : "")];
    if (w.distance_km) parts.push((+Number(w.distance_km).toFixed(2)).toString().replace(".", ",") + " km");
    if (w.duration_min) parts.push(cardio.fmtDur(w.duration_min * 60));
    const p = cardio.paceText(w.sport, w.distance_km * 1000, w.duration_min * 60); if (p && w.sub_type !== "interwaly") parts.push(p);
    return parts.join(" · ");
  };
  const tpls = (await sync.list("favorite_templates")).sort((a, b) => (a.name || "").localeCompare(b.name || "", "pl"));
  const tplLine = (t) => { const d = t.data || {}; if (d.type === "gym") return `${(d.ex || []).length} ćw. · ${(d.ex || []).reduce((n, e) => n + e.sets.length, 0)} serii`;
    return cardio.sportName(d.sport) + (d.mode === "int" ? ` · ${d.reps ? d.reps.n + "×" + d.reps.size + (d.reps.unit === "t" ? "" : " m") : "interwały"}` : d.dist ? " · " + d.dist + " " + (cardio.SPORT[d.sport] || { u: "km" }).u : ""); };
  const pc = await planCard(ws);
  rootEl.innerHTML = `<h1>Rejestruj</h1>
    ${pc}
    ${aiq.cardHtml()}
    ${tpls.length ? `<div class="card"><h2>Gotowe treningi</h2>${tpls.map((t) => `<div class="kv hist"><button class="tplgo" data-a="tplgo" data-id="${t.id}"><img class="hi" src="${ICON[(t.data || {}).type === "gym" ? "gym" : (t.data || {}).sport] || "assets/sport_other.svg"}" alt=""><b>${esc(t.name)}</b><br><small class="muted">${esc(tplLine(t))}</small></button><button class="ghost" data-a="tplmenu" data-id="${t.id}">⋯</button></div>`).join("")}</div>` : ""}
    <div class="card"><h2>Siłownia</h2>
      <button class="btn" data-a="new" style="margin-top:0">Zacznij pusty trening</button>
      ${last ? `<button class="btn sec" data-a="repeat">Powtórz ostatni (${plDate(last.workout_date)})</button>` : ""}
    </div>
    <div class="card"><h2>Cardio</h2>
      <div class="sports">${cardio.ORDER.map((k) => `<button data-a="cardio" data-sport="${k}"><img src="${ICON[k]}" alt="">${cardio.sportName(k)}</button>`).join("")}<button data-a="other"><img src="assets/sport_other.svg" alt="">Własny sport</button></div>
      <div class="muted" style="font-size:13px;margin-top:10px">Rekreacja, trening albo zawody. Wpis ciągły lub z interwałami (triathlon z T1 i T2). Data domyślnie dzisiejsza, można wpisać zaległy trening.</div></div>`;
}

function setRow(si, s, p, name) {
  const pv = p && p.sets[si];
  if (isTimed(name)) return `<div class="set tset${s.done ? " done" : ""}" data-s="${si}"><div class="no">${si + 1}</div>
    <div class="num tnum"><button data-a="rm" aria-label="mniej sekund">−</button><input class="r" inputmode="numeric" value="${s.r || ""}" placeholder="0 s"><button data-a="rp" aria-label="więcej sekund">＋</button></div>
    <button class="chk${s.done ? " on" : ""}" data-a="chk" aria-label="Seria zrobiona">✓</button></div>
    ${pv && pv.r > 5 ? `<div class="prev" data-a="fill">Poprzednio: ${pv.r} s</div>` : ""}`;
  return `<div class="set${s.done ? " done" : ""}" data-s="${si}"><div class="no">${si + 1}</div>
    <div class="num"><button data-a="wm" aria-label="mniej kg">−</button><input class="w" inputmode="decimal" value="${s.w ? fmtN(s.w) : ""}" placeholder="0"><button data-a="wp" aria-label="więcej kg">＋</button></div>
    <div class="num"><button data-a="rm" aria-label="mniej powt.">−</button><input class="r" inputmode="numeric" value="${s.r || ""}" placeholder="0"><button data-a="rp" aria-label="więcej powt.">＋</button></div>
    <button class="chk${s.done ? " on" : ""}" data-a="chk" aria-label="Seria zrobiona">✓</button></div>
    ${pv ? `<div class="prev" data-a="fill">Poprzednio: ${fmtN(pv.w)} kg × ${pv.r}</div>` : ""}`;
}
function drawActive() {
  rootEl.innerHTML = `<div class="rjhead"><h1>Trening</h1><span class="clock" id="elapsed">00:00</span></div>
    ${A.ex.map((e, i) => { const p = prev && prev.get(e.name);
      return `<section class="card ex" data-i="${i}"><div class="exh"><button class="exn" data-a="swap">${esc(e.name)} <small>▾</small></button>
        <button class="sq" data-a="up" ${i === 0 ? "disabled" : ""}>▲</button><button class="sq" data-a="dn" ${i === A.ex.length - 1 ? "disabled" : ""}>▼</button><button class="sq" data-a="rmex">✕</button></div>
        <div class="exm"><label>Przerwa (s)</label><div class="num rs"><button data-a="restm">−</button><input class="rest" inputmode="numeric" value="${e.rest}"><button data-a="restp">＋</button></div></div>
        ${isTimed(e.name) ? `<div class="sh tsh"><span>#</span><span>CZAS (s)</span><span>✓</span></div>` : `<div class="sh"><span>#</span><span>KG</span><span>POWT.</span><span>✓</span></div>`}
        ${e.sets.map((s, si) => setRow(si, s, p, e.name)).join("")}
        <div class="row" style="gap:10px"><button class="btn sec sm" data-a="addset">＋ Seria</button><button class="btn sec sm" data-a="delset">− Seria</button></div></section>`; }).join("")}
    <button class="btn sec" data-a="addex">＋ Dodaj ćwiczenie</button>
    <button class="btn sec" data-a="tplsave">⭐ Zapisz jako gotowy trening</button>
    <button class="btn" data-a="finish">Zakończ trening</button>
    <button class="btn sec" data-a="discard" style="margin-bottom:10px">Odrzuć trening</button>`;
  tick();
}

// ------------------------------------------------------------------ zdarzenia
function onInput(ev) {
  const t = ev.target; if (!A || !t.matches("input")) return;
  const exEl = t.closest(".ex"); if (!exEl) return; const e = A.ex[+exEl.dataset.i];
  if (t.classList.contains("rest")) { e.rest = Math.max(0, Math.round(parse(t.value))); rests[e.name] = e.rest; db.setMeta("rests", rests); }
  else { const s = e.sets[+t.closest(".set").dataset.s]; if (t.classList.contains("w")) s.w = parse(t.value); else s.r = Math.round(parse(t.value)); }
  persist();
}
async function onClick(ev) {
  const b = ev.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
  if (a === "new") { A = { id: crypto.randomUUID(), startedAt: Date.now(), ex: [] }; persist(); lockEnsure(); drawActive(); return openPicker((n) => { A.ex.push(newEx(n)); persist(); drawActive(); }); }
  if (a === "repeat") return repeatLast();
  if (a === "other") return other.start(rootEl, backToStart);
  if (a === "cardio") return cardio.start(b.dataset.sport, rootEl, backToStart);
  if (a === "delw") return delWorkout(b.dataset.id);
  if (a === "edw") { const w = (await sync.list("workouts")).find((x) => x.id === b.dataset.id); if (w) edit.openEdit(w, () => backToStart()); return; }
  if (a.startsWith("aiq_")) return aiq.onAction(a, rootEl, { launch, toast, redraw: async () => { if (rootEl.querySelector("#aiqc")) await drawStart(); } });
  if (a === "plango") return planGo(+b.dataset.i);
  if (a === "tplgo") return tplGo(b.dataset.id);
  if (a === "tplmenu") return tplMenu(b.dataset.id);
  if (!A) return;
  if (a === "tplsave") return tplSaveGym();
  if (a === "addex") return openPicker((n) => { A.ex.push(newEx(n)); persist(); drawActive(); scrollTo(0, document.body.scrollHeight); });
  if (a === "finish") return openFinish();
  if (a === "discard") { if (confirm("Odrzucić cały trening? Nic nie zostanie zapisane.")) { A = null; cancelBeeps(); lockStop(); await db.setMeta("active", null); tick(); drawStart(); } return; }
  const exEl = b.closest(".ex"); if (!exEl) return; const i = +exEl.dataset.i, e = A.ex[i];
  const setEl = b.closest(".set"), si = setEl ? +setEl.dataset.s : -1, s = e.sets[si];
  const bump = (cls, d, step) => { const inp = $("." + cls, setEl); s[cls] = Math.max(0, +((s[cls] || 0) + d * step).toFixed(2)); inp.value = s[cls] ? fmtN(s[cls]) : ""; persist(); };
  switch (a) {
    case "wm": return bump("w", -1, 2.5);
    case "wp": return bump("w", 1, 2.5);
    case "rm": return bump("r", -1, isTimed(e.name) ? 5 : 1);
    case "rp": return bump("r", 1, isTimed(e.name) ? 5 : 1);
    case "chk": s.done = !s.done; setEl.classList.toggle("done", s.done); b.classList.toggle("on", s.done); persist(); if (s.done) { audio(); lockEnsure(); startRest(e.rest); } return;
    case "fill": { const pv = prev.get(e.name).sets[+b.previousElementSibling.dataset.s]; if (pv) { s_fill(b.previousElementSibling, e, pv); } return; }
    case "addset": { const l = e.sets[e.sets.length - 1] || { w: 0, r: 8 }; e.sets.push({ w: l.w, r: l.r, done: false }); persist(); return drawActive(); }
    case "delset": if (e.sets.length > 1) { e.sets.pop(); persist(); drawActive(); } return;
    case "up": case "dn": { const j = i + (a === "up" ? -1 : 1); if (j < 0 || j >= A.ex.length) return; [A.ex[i], A.ex[j]] = [A.ex[j], A.ex[i]]; persist(); return drawActive(); }
    case "rmex": if (confirm(`Usunąć ćwiczenie „${e.name}” z treningu?`)) { A.ex.splice(i, 1); persist(); drawActive(); } return;
    case "swap": return openPicker((n) => { A.ex[i] = newEx(n); persist(); drawActive(); });
    case "restm": case "restp": { e.rest = Math.max(0, e.rest + (a === "restp" ? 15 : -15)); rests[e.name] = e.rest; db.setMeta("rests", rests); $(".rest", exEl).value = e.rest; persist(); return; }
  }
}
// ------------------------------------------------------------------ gotowe treningi (favorite_templates)
async function tplSaveGym() {
  const ex = A.ex.filter((e) => e.sets.length).map((e) => ({ name: e.name, rest: e.rest, sets: e.sets.map((s) => ({ w: s.w || 0, r: s.r || 0 })) }));
  if (!ex.length) { toast("Dodaj najpierw ćwiczenia"); return; }
  const name = (prompt("Nazwa gotowego treningu (np. Push, Nogi, Całe ciało A):") || "").trim(); if (!name) return;
  await sync.localSave("favorite_templates", { name, data: { type: "gym", ex } }); toast("Zapisano gotowy trening: " + name);
}
async function tplGo(id) {
  const t = (await sync.list("favorite_templates")).find((x) => x.id === id); if (!t || !t.data) return; return tplData(t.data);
}
// start z planu tygodnia: przechodzi do Rejestruj i wczytuje sesje (gdy trwa inny trening, pyta)
export async function launch(d) {
  if ((A || cardio.hasDraft()) && !confirm("Trwa już inny trening. Zastąpić go treningiem z planu?")) { goTab("rejestruj"); return; }
  if (A) { A = null; await persist(); } await cardio.discard?.();
  await goTab("rejestruj"); return tplData(d);
}
async function tplData(d) {
  if (d.type === "gym") {
    if (!prev) await buildPrev();
    const ex = (d.ex || []).map((e) => { const p = prev.get(e.name); const sets = p && p.sets.length ? e.sets.map((s, i) => { const q = p.sets[Math.min(i, p.sets.length - 1)]; return { w: q.w, r: q.r || s.r, done: false }; }) : e.sets.map((s) => ({ w: s.w, r: s.r, done: false }));
      return { name: e.name, rest: rests[e.name] || e.rest || 90, sets }; });
    A = { id: crypto.randomUUID(), startedAt: Date.now(), ex }; persist(); lockEnsure(); return drawActive();
  }
  return cardio.startFrom(d, rootEl, backToStart);
}
async function tplMenu(id) {
  const t = (await sync.list("favorite_templates")).find((x) => x.id === id); if (!t) return;
  const v = (prompt(`„${t.name}”\nWpisz nową nazwę albo zostaw puste i wpisz USUŃ, aby usunąć:`, t.name) || "").trim(); if (!v || v === t.name) return;
  if (v.toUpperCase() === "USUŃ" || v.toUpperCase() === "USUN") { await sync.localDelete("favorite_templates", id); toast("Usunięto"); } else { await sync.localSave("favorite_templates", { ...t, name: v }); }
  const el = document.getElementById("view"); if (el) await render(el);
}
function toast(m) { const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2400); }
function s_fill(setEl, e, pv) {
  const s = e.sets[+setEl.dataset.s]; s.w = pv.w; s.r = pv.r;
  const wi = $(".w", setEl); if (wi) wi.value = pv.w ? fmtN(pv.w) : ""; $(".r", setEl).value = pv.r || ""; persist();
}
async function repeatLast() {
  const ws = (await sync.list("workouts")).filter((w) => w.sport === "gym").sort((a, b) => ((b.started_at || b.workout_date) > (a.started_at || a.workout_date) ? 1 : -1));
  if (!ws[0]) return;
  const ss = (await sync.list("workout_sets")).filter((s) => s.workout_id === ws[0].id).sort((a, b) => a.ex_order - b.ex_order || a.set_no - b.set_no);
  const exs = []; const idx = new Map();
  for (const s of ss) { if (!idx.has(s.exercise)) { idx.set(s.exercise, exs.length); exs.push({ name: s.exercise, rest: rests[s.exercise] || 90, sets: [] }); } exs[idx.get(s.exercise)].sets.push({ w: Number(s.weight_kg) || 0, r: Number(s.reps) || 0, done: false }); }
  A = { id: crypto.randomUUID(), startedAt: Date.now(), ex: exs }; persist(); lockEnsure(); drawActive();
}
async function delWorkout(id) {
  if (!confirm("Usunąć ten trening?")) return;
  await sync.deleteWorkout(id); prev = null; await buildPrev(); drawStart();
}

// ------------------------------------------------------------------ wybor cwiczenia
async function openPicker(onPick) {
  const custom = (await sync.list("exercises")).filter((x) => x.user_id).map((x) => ({ n: x.name, g: x.muscle_group || "Własne", a: x.aliases || [] }));
  const lib = [...LIBRARY, ...custom.filter((c) => !LIBRARY.some((l) => norm(l.n) === norm(c.n)))];
  const recent = [...(prev || new Map()).entries()].sort((a, b) => (b[1].date > a[1].date ? 1 : -1)).slice(0, 8).map((x) => x[0]);
  const sh = document.createElement("div"); sh.className = "sheet";
  sh.innerHTML = `<div class="sin"><div class="sbar"><input id="sq" placeholder="Szukaj ćwiczenia…" autocomplete="off"><button class="ghost" id="sx">Zamknij</button></div><div class="chips" id="sg" style="padding:8px 16px 4px;flex-wrap:nowrap;overflow-x:auto"></div><div id="sl"></div></div>`;
  document.body.appendChild(sh);
  const close = () => sh.remove();
  let grp = "";
  const gnames = [...new Set(lib.map((x) => x.g))];
  const drawG = () => { $("#sg", sh).innerHTML = ["", ...gnames].map((g) => `<button data-g="${esc(g)}" class="${g === grp ? "on" : ""}" style="white-space:nowrap">${g ? esc(g) : "Wszystkie"}</button>`).join(""); };
  $("#sg", sh).onclick = (ev) => { const b = ev.target.closest("[data-g]"); if (!b) return; grp = b.dataset.g; drawG(); draw(); };
  const draw = () => {
    const q = norm($("#sq", sh).value).trim(), toks = q.split(/\s+/).filter(Boolean); let h = "";
    const item = (n, g) => `<button class="pi" data-n="${esc(n)}">${esc(n)}<small>${esc(g || "")}</small></button>`;
    if (!toks.length) {
      if (recent.length && !grp) h += `<h3>Ostatnio</h3>` + recent.map((n) => item(n, "")).join("");
      const groups = grp ? [grp] : gnames; for (const g of groups) h += `<h3>${esc(g)}</h3>` + lib.filter((x) => x.g === g).map((x) => item(x.n, "")).join("");
    } else {
      const hit = lib.filter((x) => (!grp || x.g === grp)).filter((x) => { const hay = norm(x.n + " " + (x.a || []).join(" ")); return toks.every((t) => hay.includes(t)); });
      h += hit.slice(0, 40).map((x) => item(x.n, x.g)).join("");
      const typed = $("#sq", sh).value.trim();
      if (typed && !lib.some((x) => norm(x.n) === q)) h += `<button class="pi add" data-new="${esc(typed)}">＋ Dodaj własne: „${esc(typed)}”</button>`;
    }
    $("#sl", sh).innerHTML = h || '<div class="muted" style="padding:20px">Brak wyników</div>';
  };
  sh.addEventListener("click", async (ev) => {
    if (ev.target.closest("#sx")) return close();
    const p = ev.target.closest(".pi"); if (!p) return;
    if (p.dataset.new) { const name = p.dataset.new.trim(); await sync.localSave("exercises", { name, muscle_group: "Własne", aliases: [] }); close(); return onPick(name); }
    close(); onPick(p.dataset.n);
  });
  $("#sq", sh).oninput = draw; drawG(); draw(); setTimeout(() => $("#sq", sh).focus(), 50);
}

// ------------------------------------------------------------------ zakonczenie
function openFinish() {
  const done = A.ex.map((e) => ({ name: e.name, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length);
  const nSets = done.reduce((n, e) => n + e.sets.length, 0), vol = done.reduce((n, e) => n + e.sets.reduce((m, s) => m + s.w * s.r, 0), 0);
  const sh = document.createElement("div"); sh.className = "sheet";
  sh.innerHTML = `<div class="sin"><div class="sbar"><b style="font-size:18px">Zakończ trening</b><button class="ghost" id="fx">Wróć</button></div><div style="padding:6px 16px 30px">
    ${nSets ? `<div class="card"><div class="kv"><span>Ćwiczeń</span><b>${done.length}</b></div><div class="kv"><span>Serii wykonanych</span><b>${nSets}</b></div><div class="kv"><span>Tonaż</span><b>${fmtN(Math.round(vol))} kg</b></div><div class="kv"><span>Czas</span><b>${mmss((Date.now() - A.startedAt) / 1000)}</b></div></div>
    <label for="fd">Data treningu</label><input id="fd" type="date" value="${localDate(A.startedAt)}">
    <label>RPE (opcjonalnie)</label><div class="rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-rpe="${n}">${n}</button>`).join("")}</div>
    <label for="fn">Notatka (opcjonalnie)</label><input id="fn" placeholder="Jak poszło?"><button class="btn" id="fs">Zapisz trening</button>`
    : `<div class="card soon">Żadna seria nie jest zaznaczona ✓. Zapisują się tylko wykonane serie.</div>`}
    </div></div>`;
  document.body.appendChild(sh);
  let rpe = null;
  sh.addEventListener("click", async (ev) => {
    if (ev.target.closest("#fx")) return sh.remove();
    const r = ev.target.closest("[data-rpe]"); if (r) { rpe = rpe === +r.dataset.rpe ? null : +r.dataset.rpe; sh.querySelectorAll("[data-rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.rpe === rpe)); return; }
    if (ev.target.closest("#fs")) {
      ev.target.disabled = true;
      const id = A.id, ended = Date.now();
      const day = $("#fd", sh).value || localDate(A.startedAt), startIso = day === localDate(A.startedAt) ? new Date(A.startedAt).toISOString() : edit.combine(day, "", new Date(A.startedAt).toISOString());
      await sync.localSave("workouts", { id, workout_date: day, started_at: startIso, sport: "gym",
        duration_min: +(((ended - A.startedAt) / 60000)).toFixed(1), rpe, notes: $("#fn", sh).value.trim() || null, source: "app" });
      let order = 0;
      for (const e of A.ex) { const ds = e.sets.filter((s) => s.done); if (!ds.length) continue;
        let n = 0; for (const s of ds) await sync.localSave("workout_sets", { workout_id: id, exercise: e.name, ex_order: order, set_no: ++n, weight_kg: s.w, reps: s.r });
        order++; }
      const wNew = { id, workout_date: day, sport: "gym", duration_min: +(((ended - A.startedAt) / 60000)).toFixed(1) };
      cancelBeeps(); lockStop(); A = null; await db.setMeta("active", null); prev = null; sh.remove(); tick();
      const v = document.getElementById("view"); if (v) await render(v);
      try { await showSummary(wNew); } catch (e) {}
      const t = document.createElement("div"); t.className = "toast"; t.textContent = "Trening zapisany"; document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
    }
  });
}
async function showSummary(w) {
  const allS = await sync.list("workout_sets"), allW = await sync.list("workouts");
  const c = gymcard.compute(w, allS.filter((x) => x.workout_id === w.id), allW, allS); if (!c.nSets) return;
  const q = await gymcard.quoteFor(c.ton);
  const sh = document.createElement("div"); sh.className = "sheet";
  sh.innerHTML = `<div class="sin"><div style="padding:16px 16px 30px"><b style="font-size:18px">Trening zapisany ✓</b>${gymcard.html(c, q, "Siłownia · " + w.workout_date)}<button class="btn" id="gd">Gotowe</button></div></div>`;
  document.body.appendChild(sh); sh.querySelector("#gd").onclick = () => sh.remove();
}
export const active = () => A;
