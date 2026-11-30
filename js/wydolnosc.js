// Ja -> Profil (cialo: BMI, BMR, TDEE) i Wydolnosc (strefy tetna i tempa, prognozy, podpowiedzi). Wzory jak w wersji Streamlit (body.js).
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as xp from "./xp.js";
import * as B from "./body.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (x) => { const v = parseFloat(String(x ?? "").replace(",", ".")); return isNaN(v) ? null : v; };
const f1 = (x, d = 1) => String(Math.round(x * 10 ** d) / 10 ** d).replace(".", ",");
export const bodyOf = (p) => ((p && p.settings && p.settings.body) || {});
export async function saveBody(patch, profPatch = {}) {
  const p = (await db.get("profiles", api.userId())) || {}, b = { ...bodyOf(p), ...patch };
  return sync.localSave("profiles", { ...p, ...profPatch, user_id: api.userId(), settings: { ...(p.settings || {}), body: b } });
}
async function data() {
  const [p, ws, dm] = [(await db.get("profiles", api.userId())) || {}, await sync.list("workouts"), await sync.list("daily_metrics")], t = xp.todayDn(), today = xp.iso(t);
  const lastW = dm.filter((r) => r.weight_kg != null).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  return { p, b: bodyOf(p), ws, dm, t, today, kg: lastW ? +lastW.weight_kg : +p.weight_kg || null };
}
const card = (title, inner, id = "") => `<div class="card"${id ? ` id="${id}"` : ""}><h2>${title}</h2>${inner}</div>`;
const kv = (a, b, c = "") => `<div class="kv"><span>${a}</span><b>${b}${c ? ` <small class="muted">${c}</small>` : ""}</b></div>`;

// ---------------- Profil: karta Cialo (pod formularzem w app.js)
export async function bodyHtml() {
  const { p, b, ws, dm, t, kg } = await data(), age = B.ageOf(p.birth_year), cm = +p.height_cm || null;
  const bm = B.bmi(kg, cm), bf = +b.bf || 0, sex = b.sex || "M";
  const br = B.bmr({ kg, cm, age, sex, bf });
  const steps14 = dm.filter((r) => xp.dn(r.day) >= t - 13 && r.extra && r.extra.steps > 0).map((r) => +r.extra.steps), stepsAvg = steps14.length >= 3 ? steps14.reduce((a, c) => a + c, 0) / steps14.length : 8000;
  const eat30 = ws.filter((w) => xp.dn(w.workout_date) >= t - 29 && w.calories > 0).reduce((s, w) => s + +w.calories, 0), td = B.tdee({ b: br, steps: stepsAvg, eat30 });
  let h = "";
  if (!kg) h += '<div class="muted" style="font-size:14px">Dodaj wagę (Zdrowie → Waga albo w profilu), żeby policzyć wskaźniki.</div>';
  else {
    if (bm) h += kv("BMI", f1(bm), B.bmiLabel(bm));
    if (bf > 0 && bf < 5) h += '<div class="warn" style="margin:8px 0"><b>Uwaga:</b> tkanka tłuszczowa poniżej 5% to zakres, który trudno i niebezpiecznie utrzymywać. Sprawdź wpisaną wartość.</div>';
    if (bf > 0) h += kv("Masa beztłuszczowa", f1(kg * (1 - bf / 100)) + " kg", `przy ${f1(bf)}% tkanki tłuszczowej`);
    if (td) h += `<div style="font-weight:600;margin:12px 0 4px">Bilans energetyczny (TDEE)</div>${kv(`BMR <small class="muted">(${td.desc})</small>`, Math.round(td.bmr) + " kcal")}${kv("NEAT (codzienny ruch)", "~" + Math.round(td.neat) + " kcal", `BMR × ${String(td.pal).replace(".", ",")}, ${steps14.length >= 3 ? "śr. " + Math.round(stepsAvg).toLocaleString("pl-PL") + " kroków" : "przyjęto 8 000 kroków (brak danych)"}`)}${kv("EAT (treningi, średnia z 30 dni)", "+" + Math.round(td.eat) + " kcal / dzień")}${kv("Zapotrzebowanie całkowite (TDEE)", "~" + Math.round(td.total) + " kcal")}
      <div class="muted" style="font-size:12px;margin-top:8px">TDEE = BMR × współczynnik aktywności (z kroków) + średnie kalorie z treningów. BMR: Katch-McArdle (370 + 21,6 × masa beztłuszczowa), gdy podasz % tkanki tłuszczowej, inaczej Mifflin-St Jeor. Kalorie treningów pochodzą z zegarka lub importu.</div>`;
    else h += '<div class="muted" style="font-size:14px;margin-top:6px">Uzupełnij wzrost i rok urodzenia (albo % tkanki tłuszczowej), żeby policzyć BMR i TDEE.</div>';
  }
  return card("Ciało", h);
}

// ---------------- Wydolnosc
const ZC = ["#4FA8E3", "#4ade80", "#facc15", "#fb923c", "#f87171"];
export async function render(el, toast) {
  const { p, b, ws, dm, t, today, kg } = await data(), age = B.ageOf(p.birth_year), hrDefault = age ? 220 - age : null;
  const runsAll = B.recentRuns(ws, today, 3650), runsRec = B.recentRuns(ws, today, 120);
  const hz = B.hrZones({ lthr: +b.lthr, hrmax: +p.hr_max || hrDefault }), thr = B.thresholdPace(b.thr_pace, runsRec), pz = thr ? B.paceZones(thr.sec) : null;
  const ind = `<div class="row"><div><label for="hm">HRmax (bpm)</label><input id="hm" inputmode="numeric" value="${esc(p.hr_max ?? "")}" placeholder="${hrDefault ? hrDefault + " (220 − wiek)" : ""}"></div><div><label for="lt">LTHR, tętno progowe (bpm)</label><input id="lt" inputmode="numeric" value="${esc(b.lthr ?? "")}"></div></div>
    <div class="row"><div><label for="vo">VO2max (ml/kg/min)</label><input id="vo" inputmode="decimal" value="${esc(b.vo2max ?? "")}"></div><div><label for="tp">Tempo progowe (np. 4:30 /km)</label><input id="tp" value="${esc(b.thr_pace ?? "")}" placeholder="tempo na ok. 1 godzinę"></div></div><button class="btn" id="wsave">Zapisz wskaźniki</button>`;
  const tbl = hz ? `<table class="zt"><tr><th>Strefa</th><th>Tętno</th><th>Tempo /km</th></tr>${hz.z.map((r, i) => `<tr style="border-left:4px solid ${ZC[i]}"><td><b>${B.ZONE_NAMES[i][0]}</b><br><small class="muted">${B.ZONE_NAMES[i][1]}</small></td><td>${r[0]} - ${r[1]} bpm</td><td>${pz ? pz[i] : "-"}</td></tr>`).join("")}</table>
    <div class="muted" style="font-size:13px;margin-top:8px">Tętno: ${hz.src}.${+b.lthr > 0 ? "" : " Wpisz LTHR i zapisz, żeby przejść na dokładniejszy model progowy."} Tempa: ${thr ? "strefy Friela jako % tempa progowego; " + thr.src : "brak tempa progowego i biegów do oszacowania. Wpisz tempo progowe albo dodaj biegi (min. 3 km z ostatnich 4 miesięcy)."}.</div>` : '<div class="muted" style="font-size:14px">Podaj HRmax lub LTHR (albo rok urodzenia w profilu), żeby zobaczyć strefy.</div>';
  const ps = B.predictionSources(b.thr_pace, runsAll, runsRec), cols = Object.keys(ps);
  const pred = cols.length ? `<table class="zt"><tr><th>Dystans</th>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>${B.TARGETS.map(([n, d], i) => `<tr><td><b>${n}</b></td>${cols.map((c) => { const t = ps[c].rows[i][2]; return `<td>${B.fmtTime(t)}<br><small class="muted">${B.fmtPace(t / d)}/km</small></td>`; }).join("")}</tr>`).join("")}</table>
    <div class="muted" style="font-size:13px;margin-top:8px">Wzór Riegela. ${cols.map((c) => `${c}: ${ps[c].note}`).join(" | ")}. Wynik z ostatnich biegów jest zaniżony, jeśli nie biegałeś na maksa. Życiówka pokazuje to, co kiedyś potrafiłeś, a nie aktualną formę. Maraton wymaga solidnej bazy, to wartość teoretyczna.</div>` : '<div class="muted" style="font-size:14px">Za mało danych: wpisz tempo progowe albo dodaj biegi (min. 3 km z ostatnich 4 miesięcy).</div>';
  const rhs = dm.filter((r) => r.resting_hr != null && r.day >= xp.iso(t - 30)).map((r) => +r.resting_hr).sort((a, c) => a - c), restHr = rhs.length ? rhs[Math.floor(rhs.length / 2)] : null;
  const h20best = Math.max(0, ...ws.filter((x) => x.details && x.details.det && x.details.det.h20 && x.workout_date >= xp.iso(t - 120)).map((x) => x.details.det.h20));
  const lthrLine = (hm, rest, h20) => { const e = B.lthrEstimates({ hrmax: hm, rest, h20 }); return `<b>LTHR (próg tętna) – kilka metod, żadna nie jest pomiarem:</b><br>` + e.map((x) => `${x.name}: <b>${x.lo === x.hi ? x.lo : x.lo + "–" + x.hi} bpm</b> <small class="muted">(${x.note})</small>`).join("<br>") + `<br><small class="muted">Najpewniej: 30 min biegu na maksa solo, średnie tętno z ostatnich 20 min. Do czasu testu rozsądniej brać dolne wartości zakresów niż 91% HRmax.${h20 ? "" : " Dane „z Twoich biegów” pojawią się po pobraniu szczegółów biegów (Ja → Import)."}</small>`; };
  const cands = B.hrmaxCandidates(ws, today), hp = B.hrmaxProposal(cands), sug = [];
  if (hp) { sug.push(`<b>HRmax:</b> ${hp.bpm} bpm, ${hp.why}. Najwyższe: ${cands.slice(0, 3).map((c) => `${c.bpm} (${c.date.slice(5)})`).join(", ")}.`); sug.push(lthrLine(hp.bpm, restHr, h20best)); }
  const be = B.bestEffort(runsRec); if (be) { const d60 = be.d * (3600 / be.t) ** (1 / 1.06), est = 3600 / d60; sug.push(`<b>Tempo progowe:</b> około ${B.fmtPace(est)} /km (z biegu ${be.d.toFixed(1)} km w ${B.fmtTime(be.t)}, ${be.date}). Ostrożny szacunek; przy maksymalnym wysiłku wyjdzie szybciej.`);
    const mine = B.parsePace(b.thr_pace); if (mine && mine > est * 1.05) sug.push(`Uwaga: Twoje tempo progowe (${esc(b.thr_pace)}) jest wolniejsze niż wynika z ostatnich biegów. Jeśli to wartość z zegarka, a nie z testu, rozważ jej zmianę.`); }
  el.innerHTML = card("Wskaźniki wydolności", ind) + card("Strefy tętna i tempa", tbl) + card("Prognozy wyników", pred) + card("Propozycje z Twoich danych", sug.length ? sug.map((x) => `<div style="padding:6px 0;font-size:14px;line-height:1.45">• ${x}</div>`).join("") + '<div class="muted" style="font-size:12px;margin-top:6px">To szacunki z danych zegarka, nie test laboratoryjny. Nic nie jest wpisywane do profilu automatycznie.</div>' : '<div class="muted" style="font-size:14px">Za mało danych. Zaimportuj treningi z tętnem (Ja → Konto → Import).</div>');
  if (!document.getElementById("wy-style")) { const s = document.createElement("style"); s.id = "wy-style"; s.textContent = ".zt{width:100%;border-collapse:collapse;background:#23262B;border-radius:12px;overflow:hidden;font-size:14px}.zt th{background:#2B2E33;padding:10px 8px;text-align:left}.zt td{padding:10px 8px;border-top:1px solid #2B2E33}"; document.head.appendChild(s); }
  el.querySelector("#wsave").onclick = async () => {
    const hm = num(el.querySelector("#hm").value), lt = num(el.querySelector("#lt").value), vo = num(el.querySelector("#vo").value), tp = el.querySelector("#tp").value.trim();
    if (hm != null && (hm < 100 || hm > 230)) return toast("HRmax: 100-230"); if (lt != null && (lt < 80 || lt > 220)) return toast("LTHR: 80-220"); if (vo != null && (vo < 15 || vo > 90)) return toast("VO2max: 15-90"); if (tp && !B.parsePace(tp)) return toast("Tempo progowe w formacie m:ss, np. 4:30");
    await saveBody({ lthr: lt ? Math.round(lt) : null, vo2max: vo || null, thr_pace: tp || null }, { hr_max: hm ? Math.round(hm) : null }); toast("Zapisano"); render(el, toast);
  };
}

// wspolne style podzakladek (Ja moze byc otwarte przed Plany)
export function ensureUi() {
  if (document.getElementById("ja-style")) return; const s = document.createElement("style"); s.id = "ja-style";
  s.textContent = `.seg{display:flex;gap:8px;margin-bottom:10px}.seg button{white-space:nowrap;flex:1;height:42px;border-radius:12px;border:1px solid var(--line);background:none;color:var(--text);font-size:15px}.seg button.on{background:var(--blue);color:#0B1620;border-color:var(--blue);font-weight:700}
.seg.scroll{overflow-x:auto;scrollbar-width:none}.seg.scroll button{flex:0 0 auto;padding:0 14px}
.ph{border-top:1px solid var(--line)}.ph summary{padding:12px 0;list-style:none;display:flex;gap:8px;align-items:center}.ph summary::-webkit-details-marker{display:none}.ph .pb{padding:0 0 12px;font-size:14px;line-height:1.45}
.warn{background:#3A3022;border-radius:12px;padding:10px 12px;font-size:14px}.warn b{color:var(--warn)}select{width:100%;height:48px;border-radius:12px;border:1px solid var(--line);background:#1D2025;color:var(--text);font-size:16px;padding:0 12px}`;
  document.head.appendChild(s);
}
