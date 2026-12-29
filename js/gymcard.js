// Karta podsumowania treningu siłowego (bez AI: wszystko liczone na urządzeniu).
import * as db from "./idb.js";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtN = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(1))).replace(".", ",");
const fmtK = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
// ćwiczenia izometryczne (czas zamiast ciężaru i powtórzeń): reps = sekundy, kg = 0
export const isTimed = (name) => /plank|deska|hang|zwis|wis\b|wall.?sit|hollow|l-?sit|izometr|statyk|wytrzym|przytrzym/i.test(String(name || ""));
export const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30));

// forma rzeczownika: [1, 2-4, 5+]
export function plural(n, f) { n = Math.round(n); const a = n % 10, b = n % 100; if (n === 1) return f[0]; if (a >= 2 && a <= 4 && !(b >= 12 && b <= 14)) return f[1]; return f[2]; }

// kg jednostki + tekst. {n} = liczba, {u} = odmieniona nazwa
export const UNITS = [
  { id: "worek", kg: 25, f: ["worek cementu", "worki cementu", "worków cementu"], t: "Fundament stoi, nikt nie musiał mieszać." },
  { id: "pralka", kg: 65, f: ["pralka", "pralki", "pralek"], t: "Pełny obieg zaliczony bez taryfy ulgowej." },
  { id: "lodowka", kg: 70, f: ["lodówka", "lodówki", "lodówek"], t: "Wniesione na 4. piętro, bez dźwigu i bez targowania." },
  { id: "baran", kg: 90, f: ["baran", "barany", "baranów"], t: "Całe stado przeniesione przez bramę po kawałku." },
  { id: "sejf", kg: 300, f: ["sejf pancerny", "sejfy pancerne", "sejfów pancernych"], t: "Cały skarbiec przerzucony bez klucza." },
  { id: "paleta", kg: 1000, f: ["paleta cegieł", "palety cegieł", "palet cegieł"], t: "Materiał na ściany już jest." },
  { id: "kontener", kg: 2300, f: ["pusty kontener morski", "puste kontenery morskie", "pustych kontenerów morskich"], t: "Logistyka domknięta." },
  { id: "furgon", kg: 3500, f: ["furgon dostawczy", "furgony dostawcze", "furgonów dostawczych"], t: "Kurier nie miałby dziś co robić." },
  { id: "slon", kg: 5000, f: ["słoń", "słonie", "słoni"], t: "Cała grupa przeniesiona z gracją." },
  { id: "autobus", kg: 11000, f: ["autobus miejski", "autobusy miejskie", "autobusów miejskich"], t: "Cała zajezdnia ruszyła z miejsca." },
  { id: "humbak", kg: 30000, f: ["humbak", "humbaki", "humbaków"], t: "Morze zrobiło miejsce." },
];
export function pickUnit(ton, last, rnd = Math.random) {
  if (!(ton > 0)) return null;
  let c = UNITS.filter((u) => ton / u.kg >= 2 && ton / u.kg <= 500);
  if (!c.length) c = [UNITS.reduce((b, u) => (Math.abs(Math.log(ton / u.kg / 3)) < Math.abs(Math.log(ton / b.kg / 3)) ? u : b))];
  const d = c.filter((u) => u.id !== last); if (d.length) c = d;
  return c[Math.floor(rnd() * c.length)];
}
export function quote(ton, last, rnd) {
  const u = pickUnit(ton, last, rnd); if (!u) return null;
  const n = Math.round(ton / u.kg);
  return { id: u.id, text: `To ${fmtK(n)} ${plural(n, u.f)}. ${u.t}` };
}
export async function quoteFor(ton) {
  let last = null; try { last = await db.getMeta("gcLast"); } catch (e) {}
  const q = quote(ton, last); if (q) { try { await db.setMeta("gcLast", q.id); } catch (e) {} }
  return q;
}

const tonOf = (l) => l.reduce((n, s) => n + (Number(s.weight_kg) || 0) * (Number(s.reps) || 0), 0);
// sets: serie tego treningu; allW/allS: cała historia (soft-deleted odfiltrowane przez sync.list)
export function compute(w, sets, allW, allS) {
  const by = new Map(); for (const s of sets.slice().sort((a, b) => a.ex_order - b.ex_order || a.set_no - b.set_no)) { if (!by.has(s.exercise)) by.set(s.exercise, []); by.get(s.exercise).push(s); }
  const ton = tonOf(sets), exs = [], newPr = [];
  const others = (allS || []).filter((s) => s.workout_id !== w.id);
  for (const [name, l] of by) {
    let best = null; for (const s of l) { const kg = Number(s.weight_kg) || 0, r = Number(s.reps) || 0; if (!r) continue; if (!best || kg > best.w || (kg === best.w && r > best.r)) best = { w: kg, r }; }
    exs.push({ name, best, n: l.length });
    const prior = others.filter((s) => s.exercise === name && (Number(s.weight_kg) || 0) > 0 && s.reps <= 12);
    if (!prior.length) continue;
    const pb = Math.max(...prior.map((s) => e1rm(Number(s.weight_kg), Number(s.reps))));
    const cur = Math.max(0, ...l.filter((s) => s.reps <= 12 && Number(s.weight_kg) > 0).map((s) => e1rm(Number(s.weight_kg), Number(s.reps))));
    if (cur > pb + 0.01) newPr.push({ name, e1: cur });
  }
  const pastW = (allW || []).filter((x) => x.sport === "gym" && x.id !== w.id), tons = pastW.map((x) => tonOf((allS || []).filter((s) => s.workout_id === x.id))).filter((t) => t > 0);
  let vs = null; if (tons.length >= 3 && ton > 0) { const avg = tons.reduce((a, b) => a + b, 0) / tons.length; vs = Math.round((ton / avg - 1) * 100); }
  return { ton, nEx: exs.length, nSets: sets.length, min: w.duration_min ? Math.round(w.duration_min) : null, exs, newPr: newPr.sort((a, b) => b.e1 - a.e1).slice(0, 3), vs };
}
export function html(c, q, title) {
  const rows = c.exs.slice(0, c.exs.length > 6 ? 5 : 6), more = c.exs.length - rows.length;
  return `<div class="gcard"><div class="gc-h">${esc(title || "Trening siłowy")}</div>
    <div class="gc-big">${fmtK(c.ton)} <small>kg</small></div><div class="gc-sub">łączny tonaż${c.vs != null ? ` · ${c.vs >= 0 ? "+" : "−"}${Math.abs(c.vs)}% względem średniej` : ""}</div>
    <div class="gc-chips"><span><b>${c.nEx}</b> ćw.</span><span><b>${c.nSets}</b> serii</span>${c.min ? `<span><b>${c.min}</b> min</span>` : ""}</div>
    ${c.newPr.map((p) => `<div class="gc-pr">Nowe 1RM: ${esc(p.name)} ${fmtN(Math.round(p.e1 * 2) / 2)} kg</div>`).join("")}
    <div class="gc-l">${rows.map((e) => `<div><b>${esc(e.name)}</b><span>${e.best ? (isTimed(e.name) ? e.best.r + " s" : fmtN(e.best.w) + " × " + e.best.r) : "—"}</span></div>`).join("")}${more > 0 ? `<div><b style="color:var(--mut)">+${more} więcej</b><span></span></div>` : ""}</div>
    ${q ? `<div class="gc-q">${esc(q.text)}</div>` : ""}</div>`;
}
