// XP, rangi i seria tygodni: liczone lokalnie, deterministycznie z treningow (usuniecie treningu cofa jego punkty).
// Zasady jak w starej wersji: 20 XP za trening (max 2 dziennie), do 40 XP za cel tygodnia, +5 XP/tydz. serii (max +50),
// kary za puste tygodnie (-30, -45, -60), zycowki +100 XP (5K, 10K, polmaraton, maraton, nowe 1RM raz na 30 dni), stare treningi max 2500 XP (dokladnie do rangi Weteran).
export const P = { workout: 20, perDay: 2, weekGoal: 40, streakStep: 5, streakMax: 10, penalties: [30, 45, 60], pb: 100, pbCool: 30, histCap: 2500 };
export const RANKS = [["Rekrut", 0], ["Praktykant", 400], ["Zawodnik", 1200], ["Weteran", 2500], ["Ekspert", 5000], ["Mistrz", 9000], ["Elita", 15000], ["Legenda", 25000]];
const BUCKETS = { "5K": [4.9, 5.5, 5.0], "10K": [9.9, 10.8, 10.0], "Półmaraton": [21.0, 22.3, 21.0975], "Maraton": [42.0, 44.0, 42.195] };

export const dn = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
export const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
export const monday = (n) => n - ((n + 3) % 7);
export const todayDn = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
export const rankIndex = (xp) => { let idx = 0; RANKS.forEach(([, th], i) => { if (xp >= th) idx = i; }); return idx; };

export function targetFor(settings, mon) {
  const list = ((settings && settings.xp && settings.xp.targets) || []).slice().sort((a, b) => (a.from < b.from ? -1 : 1));
  let v = 3; for (const t of list) if (dn(t.from) <= mon) v = t.value; return Math.max(1, v);
}

// workouts: [{id, workout_date, sport, duration_min, distance_km, started_at}], sets: [{workout_id, exercise, weight_kg, reps}]
export function compute({ workouts, sets, settings, today = todayDn(), legend = false }) {
  const xs = (settings && settings.xp) || {};
  const start = xs.start_date ? dn(xs.start_date) : today;
  const excused = new Set((xs.excused || []).map(dn));
  // rekreacja nie liczy sie do XP ani serii
  const wk = workouts.filter((w) => w.workout_date && w.category !== "rekreacja").map((w) => ({ id: w.id, d: dn(w.workout_date), sport: w.sport, dur: Number(w.duration_min) || 0, km: Number(w.distance_km) || 0, o: (w.started_at || "") + "|" + (w.created_at || "") }))
    .sort((a, b) => a.d - b.d || (a.o < b.o ? -1 : a.o > b.o ? 1 : 0) || (a.id < b.id ? -1 : 1));
  const events = [];                                            // [dayNumber, punkty, rodzaj, opis]
  const perDay = new Map(); for (const w of wk) perDay.set(w.d, (perDay.get(w.d) || 0) + 1);
  let hist = 0;
  for (const [d, n] of perDay) { const pts = Math.min(n, P.perDay) * P.workout; if (d < start) hist += pts; else events.push([d, pts, "treningi", `${Math.min(n, P.perDay)} trening(i)`]); }
  if (hist) events.push([start, Math.min(hist, P.histCap), "historia", "Stare treningi"]);

  const weekCnt = new Map(); for (const [d, n] of perDay) weekCnt.set(monday(d), (weekCnt.get(monday(d)) || 0) + Math.min(n, P.perDay));
  const weeks = [];
  for (let cur = monday(start) + 7; cur <= monday(today) - 7; cur += 7) {
    const done = weekCnt.get(cur) || 0;
    weeks.push({ mon: cur, target: targetFor(xs && { xp: xs }, cur), done, status: excused.has(cur) ? "wolny" : done === 0 ? "pusty" : "ok" });
  }
  let c = weekCnt.has(monday(start)) ? monday(start) : monday(start) - 7, streak = 0;
  while (weekCnt.has(c)) { streak++; c -= 7; }
  let empties = 0;
  for (const w of weeks) {
    const sunday = w.mon + 6;
    if (w.status === "ok") {
      streak++; empties = 0;
      events.push([sunday, Math.round(P.weekGoal * Math.min(w.done / w.target, 1)), "tygodnie", `Cel tygodnia ${w.done}/${w.target}`]);
      events.push([sunday, P.streakStep * Math.min(streak, P.streakMax), "serie", `Seria ${streak} tyg.`]);
    } else if (w.status === "pusty") {
      streak = 0; empties++;
      events.push([sunday, -P.penalties[Math.min(empties, 3) - 1], "kary", `Tydzień bez treningu (${empties}. z rzędu)`]);
    }
  }
  // zyciowki (od dnia startu)
  for (const [name, [lo, hi, D]] of Object.entries(BUCKETS)) {
    let best = null;
    for (const w of wk) {
      if (w.sport !== "run" || !(w.km >= lo && w.km <= hi) || !w.dur) continue;
      const t = (w.dur * D) / w.km;
      if (best !== null && t < best * 0.998 && w.d >= start) events.push([w.d, P.pb, "życiówki", `Życiówka ${name}`]);
      best = best === null ? t : Math.min(best, t);
    }
  }
  const setsBy = new Map(); for (const s of sets) { if (!setsBy.has(s.workout_id)) setsBy.set(s.workout_id, []); setsBy.get(s.workout_id).push(s); }
  const bestRm = new Map(), lastAward = new Map();
  for (const w of wk) {
    if (w.sport !== "gym") continue;
    const per = new Map();
    for (const s of setsBy.get(w.id) || []) { const kg = Number(s.weight_kg) || 0, r = Number(s.reps) || 0; if (kg > 0 && r > 0 && r <= 12) per.set(s.exercise, Math.max(per.get(s.exercise) || 0, kg * (1 + r / 30))); }
    for (const [ex, e1] of per) {
      if (bestRm.has(ex) && e1 > bestRm.get(ex) * 1.01 && w.d >= start) {
        const la = lastAward.get(ex);
        if (la === undefined || w.d - la >= P.pbCool) { events.push([w.d, P.pb, "życiówki", `Nowe 1RM: ${ex}`]); lastAward.set(ex, w.d); }
      }
      bestRm.set(ex, Math.max(bestRm.get(ex) || 0, e1));
    }
  }
  // symulacja z podloga rangi (kara nie zrzuca ponizej zdobytej rangi)
  events.sort((a, b) => a[0] - b[0]);
  let total = 0, peak = 0; const byKind = {};
  for (const [, pts, kind] of events) {
    byKind[kind] = (byKind[kind] || 0) + pts; total += pts;
    if (pts < 0) total = Math.max(total, RANKS[peak][1]);
    peak = Math.max(peak, Math.min(rankIndex(total), RANKS.length - (legend ? 1 : 2)));
  }
  let idx = rankIndex(total); if (idx === RANKS.length - 1 && !legend) idx = RANKS.length - 2;     // "Legenda" wymaga spelnienia warunkow z odznak (badges.js)
  const nxt = RANKS[idx + 1] || null, base = RANKS[idx][1];
  const mon = monday(today);
  return { xp: total, idx, rank: RANKS[idx][0], next: nxt, frac: nxt ? Math.max(0, Math.min(1, (total - base) / (nxt[1] - base))) : 1, toNext: nxt ? nxt[1] - total : 0,
    streak, byKind, target: targetFor({ xp: xs }, mon), weekDone: Math.min(weekCnt.get(mon) || 0, 99), xpWeek: events.filter((e) => e[0] >= mon).reduce((a, e) => a + e[1], 0),
    events: events.slice(-15).reverse().map((e) => ({ date: iso(e[0]), pts: e[1], kind: e[2], label: e[3] })), start: iso(start) };
}

// najlepsze czasy biegowe (do karty znajomych): [{label, sec}] dla 5K / 10K / Polmaraton / Maraton
export function pbsOf(workouts) {
  const out = [];
  for (const [label, [lo, hi, D]] of Object.entries(BUCKETS)) {
    let best = null;
    for (const w of workouts) { const km = Number(w.distance_km) || 0, dur = Number(w.duration_min) || 0; if (w.sport !== "run" || w.category === "rekreacja" || !(km >= lo && km <= hi) || !dur) continue; const t = (dur * 60 * D) / km; if (best === null || t < best) best = t; }
    if (best !== null) out.push({ label, sec: Math.round(best) });
  }
  return out;
}
