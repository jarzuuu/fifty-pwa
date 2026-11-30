// Obliczenia ciala i wydolnosci (bez AI), port z wersji Streamlit: BMR/TDEE, strefy tetna (Friel), tempa stref, prognozy (Riegel), podpowiedzi.
const HM = 21.0975, MARATHON = 42.195;

export const ageOf = (birthYear, now = new Date()) => (birthYear ? now.getFullYear() - birthYear : null);
export const bmi = (kg, cm) => (kg > 0 && cm > 0 ? kg / (cm / 100) ** 2 : null);
export const bmiLabel = (b) => (b < 18.5 ? "niedowaga" : b < 25 ? "norma" : b < 30 ? "nadwaga" : "otyłość");

// BMR: Katch-McArdle gdy znany % tkanki tluszczowej (370 + 21,6 * masa beztluszczowa), inaczej Mifflin-St Jeor
export function bmr({ kg, cm, age, sex, bf }) {
  if (!(kg > 0)) return null;
  if (bf > 0) return { kcal: 370 + 21.6 * kg * (1 - bf / 100), desc: "Katch-McArdle (% tkanki tłuszczowej)" };
  if (!(cm > 0) || !(age > 0)) return null;
  return { kcal: 10 * kg + 6.25 * cm - 5 * age + (sex === "K" ? -161 : 5), desc: "Mifflin-St Jeor" };
}
// PAL z dziennej liczby krokow (progi jak w Streamlit)
export const palOf = (steps) => (steps >= 12000 ? 1.45 : steps >= 10000 ? 1.35 : steps >= 7000 ? 1.25 : 1.2);
// TDEE = BMR * PAL + srednia dzienna kalorii treningowych z 30 dni
export function tdee({ b, steps, eat30 }) { if (!b) return null; const pal = palOf(steps), neat = b.kcal * pal, eat = (eat30 || 0) / 30; return { bmr: b.kcal, pal, neat, eat, total: neat + eat, desc: b.desc }; }

// ---- strefy tetna: LTHR (Joe Friel) gdy podane, inaczej % HRmax
export function hrZones({ lthr, hrmax }) {
  if (lthr > 0) { const f = (x) => Math.floor(lthr * x); return { src: `LTHR ${lthr} bpm (metoda progu mleczanowego, Joe Friel)`, z: [[0, f(0.81) - 1], [f(0.81), f(0.89)], [f(0.9), f(0.93)], [f(0.94), f(0.99)], [f(1.0), f(1.15)]] }; }
  if (hrmax > 0) { const f = (x) => Math.floor(hrmax * x); return { src: `HRmax ${hrmax} bpm (klasyczne strefy procentowe)`, z: [[f(0.5), f(0.6)], [f(0.6), f(0.7)], [f(0.7), f(0.8)], [f(0.8), f(0.9)], [f(0.9), hrmax]] }; }
  return null;
}
export const ZONE_NAMES = [["Z1", "Regeneracja"], ["Z2", "Wytrzymałość tlenowa (baza)"], ["Z3", "Tempo / próg tlenowy"], ["Z4", "Próg beztlenowy"], ["Z5", "Maksymalny wysiłek (VO2max)"]];

// ---- tempo
export function parsePace(s) { const m = String(s || "").match(/(\d{1,2})\s*[:.]\s*(\d{2})/); if (!m) return null; const sec = +m[1] * 60 + +m[2]; return sec >= 150 && sec <= 720 ? sec : null; }
export const fmtPace = (sec) => { sec = Math.round(sec); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
export const fmtTime = (sec) => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`; };
// Riegel: T2 = T1 * (D2/D1)^1,06; powyzej polmaratonu wykladnik 1,08
export function riegel(t1, d1, d2) { if (d2 <= HM) return t1 * (d2 / d1) ** 1.06; return t1 * (HM / d1) ** 1.06 * (d2 / HM) ** 1.08; }

// biegi do oszacowan: 3-30 km, ostatnie 120 dni, bez interwalow i spacerow, tempo 2:30-9:00
export function recentRuns(ws, todayIso, days = 120) {
  const t0 = Date.parse(todayIso) - days * 864e5;
  return ws.filter((w) => (w.sport === "run" || w.sport === "treadmill") && Date.parse(w.workout_date) >= t0 && w.distance_km >= 3 && w.distance_km <= 30 && w.duration_min > 0 && !/interw|spacer/i.test(w.sub_type || "")
    && (w.duration_min * 60) / w.distance_km >= 150 && (w.duration_min * 60) / w.distance_km <= 540).map((w) => ({ t: w.duration_min * 60, d: +w.distance_km, date: w.workout_date }));
}
export function bestEffort(runs) { let b = null; for (const r of runs) { const t5 = riegel(r.t, r.d, 5); if (!b || t5 < b.t5) b = { ...r, t5 }; } return b; }
// tempo progowe = tempo utrzymywane ok. 1 h
export function thresholdPace(own, runs) {
  const p = parsePace(own); if (p) return { sec: p, src: "Twoje tempo progowe z profilu" };
  const be = bestEffort(runs); if (!be) return null;
  const d60 = be.d * (3600 / be.t) ** (1 / 1.06);
  return { sec: 3600 / d60, src: `szacunek z najlepszego ostatniego biegu (${be.d.toFixed(1)} km, ${be.date}); zaniżony, jeśli nie biegałeś na maksa. Wpisz tempo progowe, żeby go nie używać` };
}
const ZP = [[1.29, null], [1.14, 1.29], [1.06, 1.14], [0.99, 1.06], [null, 0.99]];   // % tempa progowego (wiecej = wolniej)
export function paceZones(thr) { return ZP.map(([lo, hi], i) => (i === 0 ? `wolniej niż ${fmtPace(thr * 1.29)}` : i === 4 ? `szybciej niż ${fmtPace(thr * 0.99)}` : `${fmtPace(thr * lo)} - ${fmtPace(thr * hi)}`)); }

export const TARGETS = [["5 km", 5], ["10 km", 10], ["Półmaraton", HM], ["Maraton", MARATHON]];
const fromRefs = (refs) => TARGETS.map(([n, d]) => [n, d, Math.min(...refs.map((r) => riegel(r.t, r.d, d)))]);
// zrodla prognoz: ostatnie biegi, tempo progowe z profilu, zyciowki (najlepsze biegi na standardowych dystansach)
export function predictionSources(own, runsAll, runsRecent) {
  const out = {};
  const be = bestEffort(runsRecent); if (be) out["Ostatnie biegi"] = { rows: fromRefs([be]), note: `cały bieg ${be.d.toFixed(1)} km w ${fmtTime(be.t)} (${be.date})` };
  const p = parsePace(own); if (p) out["Tempo progowe"] = { rows: fromRefs([{ t: 3600, d: 3600 / p }]), note: `${fmtPace(p)} /km jako wynik z 1 godziny` };
  const pb = [];
  for (const [n, d] of TARGETS) { const c = runsAll.filter((r) => r.d >= d * 0.98 && r.d <= d * 1.05).map((r) => r.t * (d / r.d) ** 1.06); if (c.length) pb.push({ t: Math.min(...c), d, n }); }
  if (pb.length) out["Życiówki"] = { rows: fromRefs(pb), note: "z Twoich najlepszych biegów: " + pb.map((x) => `${x.n} ${fmtTime(x.t)}`).join(", ") };
  return out;
}
export const hrmaxCandidates = (ws, todayIso, days = 365) => { const t0 = Date.parse(todayIso) - days * 864e5; return ws.filter((w) => w.max_hr > 120 && Date.parse(w.workout_date) >= t0).sort((a, b) => b.max_hr - a.max_hr).slice(0, 5).map((w) => ({ bpm: +w.max_hr, date: w.workout_date, sport: w.sport })); };
export function hrmaxProposal(c) { if (!c.length) return null; const top = c[0].bpm, close = c.filter((x) => top - x.bpm <= 3); return { bpm: top, why: close.length >= 2 ? `potwierdzone: ${close.length} treningi w zakresie ${top - 3}-${top} bpm` : "pojedynczy odczyt (czujnik na nadgarstku bywa zawyżony)" + (c[1] ? `; kolejny najwyższy: ${c[1].bpm} bpm` : "") }; }

// ---- szacowanie LTHR (prog mleczanowy w tetnie). Zaden wzor nie jest pomiarem (blad zwykle 5-8 bpm); pokazujemy kilka metod obok siebie.
// 1) % HRmax: 85-91% (91% to gorna granica dla wytrenowanych, stad zawyzone wyniki); 2) rezerwa tetna (Karvonen): spoczynkowe + 80-85% (HRmax - spoczynkowe);
// 3) test terenowy Friela: srednie tetno z 20 min maksymalnego wysilku x 0,95 (dane: najwyzsze h20 z biegow >= 20 min).
export function lthrEstimates({ hrmax, rest, h20 }) {
  const out = [];
  if (hrmax > 0) out.push({ k: "pct", name: "% HRmax (85–91%)", lo: Math.round(hrmax * 0.85), hi: Math.round(hrmax * 0.91), note: "91% to górna granica; typowo 85–90%" });
  if (hrmax > 0 && rest > 0 && hrmax > rest) out.push({ k: "hrr", name: "Rezerwa tętna (Karvonen 80–85%)", lo: Math.round(rest + 0.8 * (hrmax - rest)), hi: Math.round(rest + 0.85 * (hrmax - rest)), note: `tętno spoczynkowe ${Math.round(rest)} bpm` });
  if (h20 > 0) out.push({ k: "h20", name: "Z Twoich biegów (20 min × 0,95)", lo: Math.round(h20 * 0.95), hi: Math.round(h20 * 0.95), note: `najwyższe śr. tętno z 20 min biegu: ${h20} bpm; zaniżone, jeśli nie biegłeś na maksa` });
  return out;
}
