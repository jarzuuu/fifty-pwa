// Rdzen importu (bez zaleznosci od przegladarki, wiec testowalny): mapowanie typow, parsowanie CSV Stravy,
// ocena "czy to ten sam trening" i dopelnianie wpisow. Zasada: NIGDY nie nadpisuje tego, co juz jest, tylko uzupelnia braki.

export const FAM = { run: "run", treadmill: "run", bike: "bike", bike_ind: "bike", swim: "swim", row: "row", walk: "walk", gym: "gym", tri: "tri", other: "other" };
const ICU_TYPE = { run: "run", virtualrun: "treadmill", trailrun: "run", ride: "bike", virtualride: "bike_ind", gravelride: "bike", mountainbikeride: "bike", ebikeride: "bike", handcycle: "bike",
  swim: "swim", openwaterswim: "swim", weighttraining: "gym", workout: "gym", crossfit: "gym", hiit: "gym", rowing: "row", virtualrow: "row", walk: "walk", hike: "walk" };
export const defaultCategory = (sport) => (sport === "bike" || sport === "walk" ? "rekreacja" : "trening");   // rower w terenie i spacer: rekreacja
const num = (v) => { if (v == null || v === "") return null; const n = Number(String(v).replace(",", ".").trim()); return Number.isFinite(n) ? n : null; };
const nn = (v) => (v == null || v === "" || v === 0 || (typeof v === "number" && !Number.isFinite(v)) ? null : v);
const normTxt = (s) => String(s || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const mins = (sec) => (sec > 0 ? +(sec / 60).toFixed(1) : null);

// ------------------------------------------------------------------ Intervals
export function fromIcu(a) {
  let sport = ICU_TYPE[String(a.type || "").toLowerCase()]; if (!sport) return null;
  const start = String(a.start_date_local || ""); if (start.length < 10) return null;
  if (a.trainer) { if (sport === "run") sport = "treadmill"; else if (sport === "bike") sport = "bike_ind"; }
  const sec = a.moving_time || a.elapsed_time || 0, km = (a.distance || 0) / 1000, spd = a.average_speed, hr = a.average_heartrate;
  const ef = sport !== "treadmill" && sport !== "bike_ind" && (sport === "run" || sport === "bike") && spd && hr ? +((spd * 60) / hr).toFixed(3) : null;
  const zones = {}; if (a.icu_hr_zone_times) zones.hr = a.icu_hr_zone_times; if (a.pace_zone_times) zones.pace = a.pace_zone_times; if (a.icu_hr_zones) zones.hr_bounds = a.icu_hr_zones;
  const details = clean({ zones: Object.keys(zones).length ? zones : null, avg_speed_kmh: spd ? +(spd * 3.6).toFixed(2) : null, ef, decoupling: a.decoupling, feel: a.feel, trimp: a.trimp, intensity: a.icu_intensity });
  const name = a.name || "";
  return clean({ sport, name, startLocal: start.slice(0, 19), startMs: new Date(start.slice(0, 19)).getTime(), date: start.slice(0, 10), duration_min: mins(sec), distance_km: km > 0 ? +km.toFixed(2) : null,
    avg_hr: hr ? Math.round(hr) : null, max_hr: a.max_heartrate ? Math.round(a.max_heartrate) : null, calories: a.calories ? Math.round(a.calories) : null, elevation_m: a.total_elevation_gain ? +a.total_elevation_gain : null,
    training_load: a.icu_training_load ? +a.icu_training_load : null, rpe: a.icu_rpe || a.session_rpe || null, sub_type: /interwa|interval/i.test(name) ? "interwaly" : null,
    device: a.device_name || null, ext: { icu: String(a.id) }, source: "intervals", details });
}
export function compactLaps(detail) {
  return ((detail && detail.icu_intervals) || []).map((iv) => clean({ s: iv.moving_time, d: iv.distance, hr: iv.average_heartrate, hrmax: iv.max_heartrate, v: iv.average_speed, zone: iv.zone, type: iv.type, label: iv.label }));
}
export function fromIcuWellness(rows) {
  return (rows || []).map((r) => clean({ day: String(r.id || r.date || "").slice(0, 10), resting_hr: nn(r.restingHR), hrv: nn(r.hrv), sleep_min: r.sleepSecs ? Math.round(r.sleepSecs / 60) : null, weight_kg: nn(r.weight),
    extra: clean({ sleep_score: r.sleepScore, spo2: r.spO2, readiness: r.readiness, soreness: r.soreness, fatigue: r.fatigue, stress: r.stress, mood: r.mood, steps: r.steps, ctl: r.ctl, atl: r.atl }) })).filter((r) => r.day.length === 10);
}
function clean(o) { const r = {}; for (const [k, v] of Object.entries(o)) { if (v == null || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) continue; r[k] = v; } return r; }

// ------------------------------------------------------------------ Strava CSV
export function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false; text = String(text).replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; if (row.length > 1 || row[0] !== "") rows.push(row); row = []; } else f += c; }
  if (f !== "" || row.length) { row.push(f); rows.push(row); } return rows;
}
const HDR = { id: ["activity id", "id aktywnosci"], date: ["activity date", "data aktywnosci", "data"], name: ["activity name", "nazwa aktywnosci"], type: ["activity type", "typ aktywnosci"],
  elapsed: ["elapsed time", "czas, ktory uplynal", "czas ktory uplynal", "czas trwania"], moving: ["moving time", "czas ruchu", "czas w ruchu"], distance: ["distance", "dystans"],
  hr: ["average heart rate", "srednie tetno"], hrmax: ["max heart rate", "maksymalne tetno"], cal: ["calories", "kalorie"], elev: ["elevation gain", "przewyzszenie", "przewyzszenie w gore"] };
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11, sty: 0, lut: 1, kwi: 3, maj: 4, cze: 5, lip: 6, sie: 7, wrz: 8, paz: 9, lis: 10, gru: 11 };
export function parseStravaDate(s) {                       // Strava podaje date w UTC
  s = String(s || "").trim(); let m = s.match(/([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)\.?\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)?/i), d, mo, y, h, mi, se, ap;
  if (m) { [, mo, d, y, h, mi, se, ap] = m; } else if ((m = s.match(/(\d{1,2})\s+([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)\.?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)?/i))) { [, d, mo, y, h, mi, se, ap] = m; }
  else { const t = Date.parse(s.includes("T") || s.includes("Z") ? s : s.replace(" ", "T") + "Z"); return Number.isFinite(t) ? t : null; }
  const mn = MON[normTxt(mo).slice(0, 3)]; if (mn == null) return null; h = +h; if (ap) { const p = ap.toUpperCase(); if (p === "PM" && h < 12) h += 12; if (p === "AM" && h === 12) h = 0; }
  return Date.UTC(+y, mn, +d, h, +mi, +se);
}
export function stravaType(t) {
  const x = normTxt(t); if (!x) return null; const virt = /virtual|wirtual/.test(x);
  if (/(^|\s)(run|bieg)|trail/.test(x)) return virt || /bieznia|treadmill/.test(x) ? "treadmill" : "run";
  if (/ride|rower|bike|cycling/.test(x)) return virt || /stacjonar|indoor|trainer/.test(x) ? "bike_ind" : "bike";
  if (/swim|plyw/.test(x)) return "swim"; if (/row|wioslow/.test(x)) return "row"; if (/walk|hike|spacer|wycieczk|marsz/.test(x)) return "walk";
  if (/weight|silow|workout|crossfit|trening|hiit/.test(x)) return "gym"; return null;
}
export function parseStravaCsv(text) {
  const rows = parseCsv(text); if (rows.length < 2) return { items: [], skipped: 0 };
  const head = rows[0].map(normTxt), idx = {};
  for (const [k, names] of Object.entries(HDR)) idx[k] = head.map((h, i) => (names.includes(h) ? i : -1)).filter((i) => i >= 0);
  const items = []; let skipped = 0;
  for (const r of rows.slice(1)) {
    const g = (k, last) => { const a = idx[k]; if (!a.length) return null; const i = last ? a[a.length - 1] : a[0]; return r[i] ?? null; };
    const sport = stravaType(g("type")), ms = parseStravaDate(g("date")); if (!sport || ms == null) { skipped++; continue; }
    let dist = num(g("distance", true)); if (dist != null && idx.distance.length < 2 && dist < 1000) dist *= 1000;            // jedna kolumna: km albo m
    const sec = num(g("moving")) || num(g("elapsed")) || 0, d = new Date(ms), p2 = (n) => String(n).padStart(2, "0"), name = g("name") || "";
    items.push(clean({ sport, name, startMs: ms, date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, duration_min: mins(sec), distance_km: dist > 0 ? +(dist / 1000).toFixed(2) : null,
      avg_hr: nn(num(g("hr"))) ? Math.round(num(g("hr"))) : null, max_hr: nn(num(g("hrmax"))) ? Math.round(num(g("hrmax"))) : null, calories: nn(num(g("cal"))) ? Math.round(num(g("cal"))) : null,
      elevation_m: nn(num(g("elev"))), sub_type: /interwa|interval/i.test(name) ? "interwaly" : null, ext: g("id") ? { strava: String(g("id")).trim() } : null, source: "strava" }));
  }
  return { items, skipped };
}

// ------------------------------------------------------------------ dopasowanie
const facts = (x) => ({ fam: FAM[x.sport] || "other", ms: x.startMs != null ? x.startMs : x.started_at ? Date.parse(x.started_at) : null, date: x.date || x.workout_date, dur: +x.duration_min || 0, dist: +x.distance_km || 0 });
export function sameWorkout(a, b) {
  const A = facts(a), B = facts(b); if (A.fam !== B.fam) return false;
  if (a.ext && b.external_ids) for (const k of Object.keys(a.ext)) if (b.external_ids[k] && b.external_ids[k] === a.ext[k]) return true;
  const distOk = !A.dist || !B.dist ? true : Math.abs(A.dist - B.dist) <= Math.max(0.3, 0.1 * Math.max(A.dist, B.dist));
  const durOk = !A.dur || !B.dur ? true : Math.abs(A.dur - B.dur) <= Math.max(3, 0.2 * Math.max(A.dur, B.dur));
  if (A.ms != null && B.ms != null) return Math.abs(A.ms - B.ms) <= (A.fam === "gym" ? 45 : 15) * 60000 && distOk;
  if (A.date !== B.date) return false;
  const comparable = (A.dist && B.dist) || (A.dur && B.dur); return !!comparable && distOk && durOk;
}
const gap = (a, b) => { const A = facts(a), B = facts(b); return A.ms != null && B.ms != null ? Math.abs(A.ms - B.ms) : 1e12; };
const richness = (n) => ["avg_hr", "distance_km", "calories", "elevation_m", "training_load"].filter((k) => n[k]).length + (n.details ? Object.keys(n.details).length : 0);
export function dropTwins(list) {                          // ten sam trening zgloszony dwa razy (np. dwa polaczenia zegarka)
  const kept = [];
  for (const n of [...list].sort((a, b) => (a.startMs || 0) - (b.startMs || 0))) {
    const t = kept.find((k) => k.source === n.source && sameWorkout(n, { ...k, started_at: k.startMs != null ? new Date(k.startMs).toISOString() : null, workout_date: k.date, external_ids: null }));
    if (!t) { kept.push({ ...n }); continue; }
    const rich = richness(n) > richness(t), base = rich ? { ...n } : t, other = rich ? t : n;
    for (const k of ["duration_min", "distance_km", "avg_hr", "max_hr", "calories", "elevation_m", "training_load", "rpe", "name", "sub_type"]) if (!base[k] && other[k]) base[k] = other[k];
    base.ext = { ...(other.ext || {}), ...(base.ext || {}) }; base.details = { ...(other.details || {}), ...(base.details || {}) };
    kept[kept.indexOf(t)] = base;
  }
  return kept;
}
const FILL = ["duration_min", "distance_km", "avg_hr", "max_hr", "calories", "elevation_m", "training_load", "rpe"];
export function mergePatch(n, w) {
  const p = {};
  for (const f of FILL) if ((w[f] == null || w[f] === 0 || w[f] === "") && n[f] != null && n[f] !== 0) p[f] = n[f];
  if (!w.name && n.name) p.name = n.name; if (!w.sub_type && n.sub_type) p.sub_type = n.sub_type;
  if (!w.started_at && n.startMs != null) p.started_at = new Date(n.startMs).toISOString();
  const ext = { ...(w.external_ids || {}) }; let ch = false; for (const [k, v] of Object.entries(n.ext || {})) if (ext[k] !== v) { ext[k] = v; ch = true; } if (ch) p.external_ids = ext;
  const det = { ...(w.details || {}) }; let dc = false; for (const [k, v] of Object.entries(n.details || {})) if (det[k] == null && v != null) { det[k] = v; dc = true; }
  const srcs = new Set(det.sources || (w.source ? [w.source] : [])); if (n.source && !srcs.has(n.source)) { srcs.add(n.source); det.sources = [...srcs]; dc = true; }
  if (n.device && !det.device) { det.device = n.device; dc = true; } if (dc) p.details = det;
  return Object.keys(p).length ? p : null;
}
export function toRow(n) {
  const row = { id: globalThis.crypto.randomUUID(), workout_date: n.date, started_at: n.startMs != null ? new Date(n.startMs).toISOString() : null, sport: n.sport, sub_type: n.sub_type || (n.sport === "gym" ? null : "ciagly"),
    category: defaultCategory(n.sport), name: n.name || null, duration_min: n.duration_min, distance_km: n.distance_km, avg_hr: n.avg_hr, max_hr: n.max_hr, calories: n.calories, elevation_m: n.elevation_m,
    training_load: n.training_load, rpe: n.rpe, source: n.source, external_ids: n.ext || {}, details: { ...(n.details || {}), sources: [n.source], ...(n.device ? { device: n.device } : {}) } };
  return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined));
}
export function plan(list, existing) {
  const pool = existing.filter((w) => !w.deleted_at).map((w) => ({ ...w })), creates = [], created = new Map(), patches = new Map(), stats = { new: 0, merged: 0, same: 0 };
  for (const n of dropTwins(list)) {
    let best = null; for (const w of pool) if (sameWorkout(n, w) && (!best || gap(n, w) < gap(n, best))) best = w;
    if (!best) { const r = toRow(n); creates.push(r); created.set(r.id, r); pool.push({ ...r }); stats.new++; continue; }
    const p = mergePatch(n, best); if (!p) { stats.same++; continue; }
    Object.assign(best, p); stats.merged++;
    if (created.has(best.id)) Object.assign(created.get(best.id), p); else patches.set(best.id, { ...(patches.get(best.id) || {}), ...p });
  }
  return { creates, patches: [...patches].map(([id, patch]) => ({ id, patch })), stats };
}
export function planWellness(rows, existing) {              // dni: uzupelnia tylko puste pola
  const by = new Map(existing.filter((d) => !d.deleted_at).map((d) => [d.day, d])), creates = [], patches = []; const seen = new Map();
  for (const r of rows) { const w = by.get(r.day) || seen.get(r.day);
    if (!w) { const row = { id: globalThis.crypto.randomUUID(), ...r }; creates.push(row); seen.set(r.day, row); continue; }
    const p = {}; for (const k of ["resting_hr", "hrv", "sleep_min", "weight_kg"]) if (w[k] == null && r[k] != null) p[k] = r[k];
    const ex = { ...(w.extra || {}) }; let ch = false; for (const [k, v] of Object.entries(r.extra || {})) if (ex[k] == null) { ex[k] = v; ch = true; } if (ch) p.extra = ex;
    if (Object.keys(p).length) { if (seen.has(r.day)) Object.assign(w, p); else patches.push({ id: w.id, patch: p }); } }
  return { creates, patches };
}
