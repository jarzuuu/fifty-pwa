// Rejestruj -> "Opisz trening (AI)": wpisujesz opis, AI zamienia go na jedna sesje (ten sam format co plan tygodnia),
// mozna ja poprawic kolejnym poleceniem i wystartowac w rejestratorze. Bez kontekstu z Twoich danych: mało tokenów.
import * as api from "./api.js";
import * as week from "./week.js";

const TYPY = ["Siłownia", "Bieganie", "Bieżnia", "Rower", "Rower Stacjonarny", "Ergometr Wioślarski", "Spacer / NEAT", "Pływanie", "Inny"];
const S = { type: "string" }, I = { type: "integer" }, N = { type: "number" };
const EX_KEYS = ["nazwa", "serie", "powtorzenia", "ciezar_kg", "dystans_czas", "tempo", "przerwa", "przerwa_sek", "uwagi", "serie_lista"];
export const SCHEMA = { type: "object", required: ["nazwa", "typ", "cwiczenia"], properties: { nazwa: S, typ: { type: "string", enum: TYPY },
  cwiczenia: { type: "array", items: { type: "object", required: EX_KEYS, properties: { nazwa: S, serie: I, powtorzenia: I, ciezar_kg: N, dystans_czas: S, tempo: S, przerwa: S, przerwa_sek: I, uwagi: S,
    serie_lista: { type: "array", items: { type: "object", required: ["ciezar_kg", "powtorzenia"], properties: { ciezar_kg: N, powtorzenia: I } } } } } } } };

export const SYSTEM = `Jesteś parserem treningów. Zamień opis użytkownika na JEDNĄ sesję treningową w podanym schemacie. Odpowiadaj po polsku.
ZASADY:
- "typ": dokładnie jedna wartość z listy. "nazwa": krótka, bez dnia tygodnia (np. "Interwały 6x500 m").
- Nie wymyślaj liczb, których użytkownik nie podał. Brak ciężaru: ciezar_kg = 0 (rejestrator sam podpowie ciężar z historii). Brak powtórzeń w siłowni: 8, brak serii: 3.
- Siłownia: każde ćwiczenie osobno, "serie_lista" = każda seria osobno (ciezar_kg, powtorzenia), "serie" = ich liczba. Rozgrzewkę dodaj tylko, gdy użytkownik o niej wspomniał. "przerwa_sek": 90, chyba że podano inaczej. Pola dystans_czas, tempo, przerwa, uwagi puste ("").
- Bieg, rower, pływanie i inne cardio: "serie_lista" = [] .
  * Trening ciągły: jedno ćwiczenie, serie 1, "dystans_czas" np. "10 km" albo "45 min", "tempo" tylko jeśli podane.
  * Interwały: ćwiczenia w kolejności: rozgrzewka (serie 1, np. "15 min", tylko jeśli wspomniana), odcinek roboczy (serie = liczba powtórzeń, "dystans_czas" np. "400 m" albo "2:00", "tempo", "przerwa" np. "90 s" i "przerwa_sek"), schłodzenie (serie 1, np. "10 min", tylko jeśli wspomniane).
  * Dystans pisz w "km" lub "m", czas w "min" lub "m:ss".
- Gdy w wiadomości jest OBECNY TRENING (JSON) i POLECENIE ZMIANY, zmodyfikuj ten trening zgodnie z poleceniem i zwróć pełną sesję, nie tylko zmiany.`;

let draft = null, text = "", usage = "", busy = false;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kg = (x) => String(+Number(x).toFixed(2)).replace(".", ",");

export function previewLines(s) {
  return (s.cwiczenia || []).map((e) => {
    if (s.typ === "Siłownia") { const L = e.serie_lista && e.serie_lista.length ? e.serie_lista : Array.from({ length: Math.max(1, e.serie || 1) }, () => ({ ciezar_kg: e.ciezar_kg, powtorzenia: e.powtorzenia }));
      const same = L.every((x) => x.ciezar_kg === L[0].ciezar_kg && x.powtorzenia === L[0].powtorzenia);
      return `${e.nazwa}: ` + (same ? `${L.length}×${L[0].powtorzenia}${+L[0].ciezar_kg ? " @ " + kg(L[0].ciezar_kg) + " kg" : ""}` : L.map((x) => `${x.powtorzenia}${+x.ciezar_kg ? "×" + kg(x.ciezar_kg) : ""}`).join(", ") + " (powt.×kg)"); }
    return `${e.nazwa}: ${e.serie > 1 ? e.serie + " × " : ""}${e.dystans_czas || ""}${e.tempo ? " · " + e.tempo : ""}${e.serie > 1 && e.przerwa ? " · przerwa " + e.przerwa : ""}`; });
}
export function valid(j) { return !!j && typeof j.nazwa === "string" && TYPY.includes(j.typ) && Array.isArray(j.cwiczenia) && j.cwiczenia.length > 0 && j.cwiczenia.every((e) => e && typeof e.nazwa === "string"); }

export function cardHtml() {
  return `<div class="card" id="aiqc"><h2>✨ Opisz trening (AI)</h2>
    <div class="muted" style="font-size:13px;margin-bottom:8px">Napisz po ludzku, np. „Interwały 6×500 m, przerwa 2 min” albo „Siłownia: martwy ciąg 4×5 100 kg”. AI rozpisze trening, a w rejestratorze poprawisz ciężary i serie.</div>
    ${draft ? `<div class="aiq-prev"><b>${esc(draft.nazwa)}</b> <small class="muted">· ${esc(draft.typ)}</small>${previewLines(draft).map((l) => `<div class="aiq-l">${esc(l)}</div>`).join("")}${week.startable(draft) ? "" : '<div class="muted" style="font-size:13px;margin-top:6px">Ten typ nie ma jeszcze rejestratora. Zapisz go jako „Własny sport”.</div>'}</div>` : ""}
    <textarea id="aiq" rows="2" class="aiq-t" placeholder="${draft ? "Co zmienić? np. dodaj martwy ciąg 3×5" : "Jaki trening wygenerować?"}">${esc(text)}</textarea>
    <div class="row2" style="margin-top:8px">${draft ? `<button class="btn sec sm" data-a="aiq_gen"${busy ? " disabled" : ""}>${busy ? "Poprawiam…" : "Popraw"}</button>${week.startable(draft) ? `<button class="btn sm" data-a="aiq_go">▶ Start</button>` : ""}<button class="btn sec sm" data-a="aiq_clear">Wyczyść</button>`
      : `<button class="btn" data-a="aiq_gen"${busy ? " disabled" : ""} style="margin-top:0">${busy ? "Generuję…" : "Wygeneruj"}</button>`}</div>
    ${usage ? `<div class="muted" style="font-size:12px;margin-top:6px">${esc(usage)}</div>` : ""}</div>`;
}

// h = { launch(d), redraw(), toast(msg) }
export async function onAction(a, root, h) {
  const ta = root.querySelector("#aiq"); if (ta) text = ta.value;
  if (a === "aiq_clear") { draft = null; text = ""; usage = ""; return h.redraw(); }
  if (a === "aiq_go") { const d = draft && week.toTemplate(draft); if (!d) return h.toast("Tego typu nie da się wystartować w rejestratorze."); draft = null; text = ""; usage = ""; return h.launch(d); }
  if (busy) return;
  if (!text.trim()) return h.toast("Napisz, jaki trening ma powstać.");
  if (!navigator.onLine) return h.toast("Potrzebny internet.");
  busy = true; await h.redraw();
  try {
    const task = draft ? `OBECNY TRENING (JSON): ${JSON.stringify(draft)}\nPOLECENIE ZMIANY: ${text.trim()}` : `OPIS TRENINGU: ${text.trim()}`;
    const r = await api.fn("gemini-proxy", { system: SYSTEM, contents: [{ role: "user", parts: [{ text: task }] }], schema: SCHEMA, temperature: 0.2 });
    let j; try { j = JSON.parse(r.text); } catch { throw new Error("AI zwróciło nieczytelną odpowiedź. Spróbuj jeszcze raz."); }
    if (!valid(j)) throw new Error("AI nie rozpisało treningu. Opisz go dokładniej i spróbuj jeszcze raz.");
    draft = j; text = ""; usage = r.cap ? `Zużycie dziś: ${r.used}/${r.cap} zapytań` : "Własny klucz Gemini";
  } catch (e) { h.toast(e.message || "Nie udało się wygenerować treningu."); }
  finally { busy = false; }
  return h.redraw();
}
