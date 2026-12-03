// Odznaki (brąz/srebro/złoto) liczone lokalnie z całej historii + warunki Legendy. Odznaki nie dają XP.
import { LIBRARY } from "./exercises.js";
import * as xp from "./xp.js";

const L3 = ["", "brąz", "srebro", "złoto"];
const LIFT = [
  { id: "bench", name: "Wyciskanie leżąc", ex: "Wyciskanie leżąc", t: { M: [0.75, 1.0, 1.3], K: [0.5, 0.7, 0.9] } },
  { id: "squat", name: "Przysiad", ex: "Przysiad", t: { M: [1.0, 1.5, 1.8], K: [0.75, 1.0, 1.4] } },
  { id: "dead", name: "Martwy ciąg", ex: "Martwy ciąg", t: { M: [1.25, 1.6, 2.0], K: [1.0, 1.3, 1.6] } },
];
const aliasSet = (n) => { const e = LIBRARY.find((x) => x.n === n); return new Set([n, ...((e && e.a) || [])].map((s) => s.toLowerCase().trim())); };
const level = (v, t) => (v >= t[2] ? 3 : v >= t[1] ? 2 : v >= t[0] ? 1 : 0);
const fnum = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toString().replace(".", ",");
const CARDIO = new Set(["run", "treadmill", "bike", "bike_ind", "swim", "row", "walk", "tri"]);

export function evaluate({ workouts, sets, daily, profile, xpTotal = 0, pbCount = 0, today = xp.todayDn() }) {
  const ws = workouts.filter((w) => w.workout_date);
  const body = (profile && profile.settings && profile.settings.body) || {}, sex = body.sex === "K" ? "K" : "M", sexKnown = body.sex === "K" || body.sex === "M";
  const real = ws.filter((w) => w.category !== "rekreacja");
  const out = [];
  // ---- SIŁA: e1RM (Epley, serie do 12 powt.) / masa ciała
  const wts = (daily || []).filter((r) => r.weight_kg != null).map((r) => [r.day, +r.weight_kg]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const latest = wts.length ? wts[wts.length - 1][1] : +(profile && profile.weight_kg) || null;
  const wAt = (day) => { let v = null; for (const [d, k] of wts) { if (d <= day) v = k; else break; } return v || (wts.length ? wts[0][1] : latest); };
  const wDate = new Map(ws.map((w) => [w.id, w.workout_date]));
  for (const lf of LIFT) {
    const al = aliasSet(lf.ex); let best = 0, bestKg = 0, bw = 0;
    for (const s of sets) { if (!al.has(String(s.exercise || "").toLowerCase().trim())) continue; const kg = +s.weight_kg || 0, r = +s.reps || 0, d = wDate.get(s.workout_id); if (!(kg > 0 && r >= 1 && r <= 12 && d)) continue;
      const e1 = kg * (1 + r / 30), w = wAt(d); if (!w) continue; if (e1 / w > best) { best = e1 / w; bestKg = e1; bw = w; } }
    const t = lf.t[sex]; out.push({ id: lf.id, group: "Siła", glyph: "lift", name: lf.name, tiers: t, value: best, level: level(best, t), kg: Math.round(bestKg), unit: "× masa", fmt: (v) => fnum(v, 2) + "× masa" + (bestKg ? ` (1RM ≈ ${Math.round(bestKg)} kg)` : ""), fmtT: (x) => fnum(x, 2) + "×", need: !latest ? "uzupełnij wagę w Ja → Zdrowie" : "" });
  }
  // ---- BIEG / ROWER / PŁYWANIE: najdłuższa sesja i km w miesiącu
  const sumBy = (sports, f) => { const m = new Map(); for (const w of ws) if (sports.includes(w.sport)) { const k = f(w); m.set(k, (m.get(k) || 0) + (+w.distance_km || 0)); } return Math.max(0, ...m.values()); };
  const longest = (sports) => Math.max(0, ...ws.filter((w) => sports.includes(w.sport)).map((w) => +w.distance_km || 0));
  const E = (id, group, glyph, name, tiers, value, f) => out.push({ id, group, glyph, name, tiers, value, level: level(value, tiers), fmt: (v) => f(v), fmtT: (x) => f(x) });
  const km = (v) => fnum(v, 1) + " km";
  E("run_long", "Bieg", "run", "Najdłuższy bieg", [5, 10, 21.0], longest(["run", "treadmill"]), km);
  E("run_month", "Bieg", "run", "Kilometry biegu w miesiącu", [40, 100, 150], sumBy(["run", "treadmill"], (w) => w.workout_date.slice(0, 7)), km);
  E("bike_long", "Rower", "bike", "Najdłuższa jazda", [25, 50, 100], longest(["bike", "bike_ind"]), km);
  E("bike_month", "Rower", "bike", "Kilometry roweru w miesiącu", [100, 250, 500], sumBy(["bike", "bike_ind"], (w) => w.workout_date.slice(0, 7)), km);
  E("swim_long", "Pływanie", "swim", "Najdłuższe pływanie", [0.5, 1.0, 1.9], longest(["swim"]), (v) => Math.round(v * 1000) + " m");
  E("swim_month", "Pływanie", "swim", "Kilometry pływania w miesiącu", [2, 4, 8], sumBy(["swim"], (w) => w.workout_date.slice(0, 7)), km);
  // ---- TRIATHLON (starty w kategorii Zawody) i MULTISPORT (rozne dyscypliny w zawodach)
  const races = ws.filter((w) => w.category === "zawody"), tris = races.filter((w) => w.sport === "tri");
  const triKm = Math.max(0, ...tris.map((w) => +w.distance_km || 0)), txt = tris.map((w) => String(w.race_dist || "")).join(" ");
  const triLevel = tris.length === 0 ? 0 : (triKm >= 105 || /1\/2|ironman|70\.3|half/i.test(txt)) ? 3 : (tris.length >= 2 || triKm >= 52 || /1\/4|olimp/i.test(txt)) ? 2 : 1;
  out.push({ id: "tri", group: "Triathlon", glyph: "tri", name: "Triathlonista", tiers: null, value: tris.length, level: triLevel, steps: ["pierwszy ukończony triathlon", "2. triathlon albo start na 1/4 Ironmana lub więcej", "start na 1/2 Ironmana lub więcej"], fmt: () => `${tris.length} ukończonych${triKm ? ", najdłuższy " + fnum(triKm, 1) + " km" : ""}` });
  const disc = new Set(); for (const w of races) { const s = w.sport; if (s === "tri") ["bieg", "rower", "pływanie"].forEach((x) => disc.add(x)); else if (s === "run" || s === "treadmill") disc.add("bieg"); else if (s === "bike" || s === "bike_ind") disc.add("rower"); else if (s === "swim") disc.add("pływanie"); else if (s === "gym") disc.add("siłownia"); else disc.add(((w.details && w.details.name) || s).toLowerCase()); }
  out.push({ id: "multi", group: "Triathlon", glyph: "multi", name: "Multisport (zawody)", tiers: [2, 3, 4], value: disc.size, level: level(disc.size, [2, 3, 4]), fmt: (v) => `${v} dyscyplin w zawodach${disc.size ? " (" + [...disc].join(", ") + ")" : ""}`, fmtT: (x) => x + " dyscypliny" });
  // ---- REGULARNOŚĆ (najdłuższa seria tygodni) i BALANS (tygodnie z siłą i cardio, ostatnie 52)
  const mons = new Set(real.map((w) => xp.monday(xp.dn(w.workout_date)))), arr = [...mons].sort((a, b) => a - b); let bestS = 0, run = 0;
  arr.forEach((m, i) => { run = i && m - arr[i - 1] === 7 ? run + 1 : 1; bestS = Math.max(bestS, run); });
  E("streak", "Regularność", "reg", "Seria tygodni z treningiem", [13, 26, 52], bestS, (v) => v + " tyg.");
  const wk = new Map(); for (const w of real) { const m = xp.monday(xp.dn(w.workout_date)); if (m < xp.monday(today) - 51 * 7) continue; const o = wk.get(m) || { g: false, c: false }; if (w.sport === "gym") o.g = true; else if (CARDIO.has(w.sport)) o.c = true; wk.set(m, o); }
  const bal = [...wk.values()].filter((o) => o.g && o.c).length;
  E("balans", "Balans", "bal", "Tygodnie z siłą i cardio", [8, 16, 26], bal, (v) => v + " tyg. w ostatnim roku");
  // ---- WSZECHSTRONNOŚĆ: ile różnych dyscyplin (min. 2 treningi każda) w ostatnich 12 miesiącach; własne sporty liczą się po nazwie
  const fam = (w) => (w.sport === "run" || w.sport === "treadmill" ? "bieg" : w.sport === "bike" || w.sport === "bike_ind" ? "rower" : w.sport === "swim" ? "pływanie" : w.sport === "gym" ? "siłownia" : w.sport === "other" ? ((w.details && w.details.name) || "inny").toLowerCase().trim() : w.sport === "tri" ? "triathlon" : w.sport);
  const cnt = new Map(); for (const w of ws) { if (xp.dn(w.workout_date) < today - 365) continue; const k = fam(w); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const kinds = [...cnt.entries()].filter(([, n]) => n >= 2).map(([k]) => k);
  E("variety", "Wszechstronność", "multi", "Różne dyscypliny w ostatnim roku", [3, 5, 8], kinds.length, (v) => `${v} dyscyplin${kinds.length ? " (" + kinds.slice(0, 6).join(", ") + (kinds.length > 6 ? "…" : "") + ")" : ""}`);
  out[out.length - 1].fmtT = (x) => x + " dyscyplin";
  // ---- JEDNORAZOWE
  const run42 = ws.some((w) => (w.sport === "run" || w.sport === "treadmill") && (+w.distance_km || 0) >= 42);
  const once = [{ id: "o1", name: "Pierwszy trening", done: ws.length > 0 }, { id: "o2", name: "Pierwsza życiówka", done: pbCount > 0 }, { id: "o3", name: "Pierwszy start w zawodach", done: races.length > 0 }, { id: "o4", name: "Maraton ukończony", done: run42 }];
  // ---- LEGENDA
  const lv = (ids) => Math.max(0, ...out.filter((o) => ids.includes(o.id)).map((o) => o.level));
  const reqs = [
    { label: "25 000 XP", ok: xpTotal >= 25000, hint: `masz ${xpTotal}` },
    { label: "Siła: co najmniej srebro (wyciskanie, przysiad lub martwy ciąg)", ok: lv(["bench", "squat", "dead"]) >= 2 },
    { label: "Wytrzymałość: co najmniej srebro (bieg, rower lub pływanie)", ok: lv(["run_long", "run_month", "bike_long", "bike_month", "swim_long", "swim_month"]) >= 2 },
    { label: "Balans: co najmniej srebro", ok: lv(["balans"]) >= 2 },
    { label: "Triathlon ukończony albo zawody w 2 różnych dyscyplinach", ok: lv(["tri", "multi"]) >= 1 },
  ];
  return { list: out, once, sexKnown, legend: { ok: reqs.every((r) => r.ok), reqs } };
}
export const levelName = (l) => L3[l] || "";
export const levelTo = (l) => ["", "brązu", "srebra", "złota"][l] || "";

// ---------- grafiki (inline SVG)
const COL = { 0: "#3A3F47", 1: "#CD7F32", 2: "#C4CCD6", 3: "#E8B923" };
const GLYPH = {
  lift: '<path d="M4 12h16M6.5 8v8M17.5 8v8M9 10v4M15 10v4"/>',
  run: '<circle cx="14.5" cy="5.5" r="1.7"/><path d="M5 20l4.5-5.5 2.5-3.5 3.2 2 3.3 3M9.5 10.5l3-3.2 3.2 1.2"/>',
  bike: '<circle cx="6" cy="16" r="3.4"/><circle cx="18" cy="16" r="3.4"/><path d="M6 16l4-7h5l3 7M10 9l3 7M14 6h2.5"/>',
  swim: '<circle cx="16" cy="6.5" r="1.6"/><path d="M3 17c2-2 3 2 5 0s3 2 5 0 3 2 5 0M5 12.5l5-3 3 2"/>',
  tri: '<path d="M7 20V4M7 5h10l-2 4 2 4H7"/>',
  multi: '<circle cx="9.2" cy="12" r="4.8"/><circle cx="14.8" cy="12" r="4.8"/>',
  reg: '<rect x="4.5" y="6" width="15" height="13.5" rx="2"/><path d="M4.5 10h15M9 3.5v4M15 3.5v4M8.5 14l2.2 2 4.3-4"/>',
  bal: '<circle cx="12" cy="12" r="8"/><path d="M12 4a4 4 0 010 8 4 4 0 000 8"/>',
  star: '<path d="M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.5l-5.2 2.9 1.2-5.8-4.4-4 5.9-.7z"/>',
};
export function medal(level, glyph, size = 44) {
  const c = COL[level] || COL[0], on = level > 0;
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17.5" fill="${on ? c + "26" : "none"}" stroke="${c}" stroke-width="${on ? 2.4 : 1.6}"${on ? "" : ' stroke-dasharray="3 3"'}/><g transform="translate(8 8) scale(1)" fill="none" stroke="${on ? c : "#5B626C"}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="transform-box:fill-box">${`<g transform="scale(1)">${GLYPH[glyph] || GLYPH.star}</g>`}</g></svg>`;
}
// emblematy rang: tarcza z szewronami (Rekrut-Zawodnik), gwiazdkami (Weteran-Mistrz), Elita: duza gwiazda, Legenda: zlota korona
export function rankEmblem(i, state, size = 38) {
  const gold = i === 7, col = gold ? "#E8B923" : ["#8E99A4", "#6FA8DC", "#4FA8E3", "#4ade80", "#facc15", "#fb923c", "#B6D6F2"][i] || "#4FA8E3", op = state === "locked" ? 0.35 : 1;
  let g = ""; const chev = (y) => `<path d="M7.5 ${y}l4.5 3 4.5-3" />`, star = (x, y) => `<path transform="translate(${x} ${y}) scale(.34)" d="M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.5l-5.2 2.9 1.2-5.8-4.4-4 5.9-.7z" fill="${col}" stroke="none"/>`;
  if (i <= 2) g = Array.from({ length: i + 1 }, (_, k) => chev(10 + k * 4)).join(""); else if (i <= 5) { const n = i - 2, x0 = 12 - ((n - 1) * 3.6) / 2 - 3; g = Array.from({ length: n }, (_, k) => star(x0 + k * 3.6 - 0.2, 9)).join(""); }
  else if (i === 6) g = `<path transform="translate(6 7) scale(.5)" d="M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.5l-5.2 2.9 1.2-5.8-4.4-4 5.9-.7z" fill="${col}" stroke="none"/>`;
  else g = `<path d="M6.5 15l1-6 3 3 1.5-4.5 1.5 4.5 3-3 1 6z" fill="${col}" stroke="none"/><path d="M7 17.5h10"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="opacity:${op}" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="${col}1F" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/><g fill="none" stroke="${col}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${g}</g></svg>`;
}
