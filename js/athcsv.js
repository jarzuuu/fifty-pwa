// Import wyników lekkoatletycznych (CSV z PZLA: konkurencja;sezon;wynik;wiatr;data;miasto;kategoria;id_wyniku).
// Zapis jako "Własny sport" = Lekkoatletyka, charakter Zawody. Ponowny import nie dubluje (external_ids.pzla).
import * as sync from "./sync.js";
export const NAME = "Lekkoatletyka";
const NUM = (s) => { const n = Number(String(s ?? "").replace(",", ".").replace(/^\+/, "").trim()); return Number.isFinite(n) ? n : null; };
// "11.11" -> 11.11 s; "1:52.30" -> 112.3 s
const secOf = (s) => { s = String(s || "").trim(); if (s.includes(":")) { const p = s.split(":").map(NUM); if (p.some((x) => x == null)) return null; return p.reduce((a, x) => a * 60 + x, 0); } return NUM(s); };
export function parse(text) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim()); if (lines.length < 2) return { items: [], skipped: 0 };
  const hd = lines[0].split(";").map((x) => x.trim().toLowerCase()), ix = (n) => hd.indexOf(n);
  for (const n of ["konkurencja", "wynik", "data"]) if (ix(n) < 0) throw new Error("To nie wygląda na plik PZLA (brak kolumny „" + n + "”).");
  const items = []; let skipped = 0;
  for (const l of lines.slice(1)) {
    const c = l.split(";"), g = (n) => (ix(n) >= 0 ? (c[ix(n)] || "").trim() : ""), s = secOf(g("wynik")), dt = g("data");
    if (!(s > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(dt) || !g("konkurencja")) { skipped++; continue; }
    const wind = g("wiatr") === "" ? null : NUM(g("wiatr")), hala = /hala/i.test(g("sezon")), ev = g("konkurencja"), assisted = wind != null && wind > 2.0;
    const dist = ev + (hala ? " (hala)" : "") + (assisted ? " (wiatr >2,0)" : "");
    const notes = [hala ? "hala" : "stadion", g("kategoria"), wind != null ? "wiatr " + (wind > 0 ? "+" : "") + String(wind).replace(".", ",") + " m/s" + (assisted ? " (nieuznawany)" : "") : "", "PZLA"].filter(Boolean).join(" · ");
    items.push({ id: g("id_wyniku"), row: { workout_date: dt, sport: "other", sub_type: "inny", category: "zawody", race_name: (g("miasto") || "Start") + (g("kategoria") ? " (" + g("kategoria") + ")" : ""), race_dist: dist,
      duration_min: +(s / 60).toFixed(6), distance_km: null, notes, source: "app", external_ids: { pzla: g("id_wyniku") }, details: { name: NAME, wind, sec: s } } });
  }
  return { items, skipped };
}
export async function importText(text) {
  const { items, skipped } = parse(text); if (!items.length) throw new Error("W pliku nie znalazłem wyników.");
  const have = new Set((await sync.list("workouts")).map((w) => w.external_ids && w.external_ids.pzla).filter(Boolean)); let added = 0, same = 0;
  for (const it of items) { if (it.id && have.has(it.id)) { same++; continue; } await sync.localSave("workouts", it.row); added++; }
  return { checked: items.length, added, same, skipped };
}
