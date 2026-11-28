// Plan tygodnia (mikrocykl): schemat odpowiedzi, zasady, mapowanie sesji na rejestrator, kontrola gubienia sesji.
import { LIBRARY } from "./exercises.js";

const S = { type: "string" }, I = { type: "integer" }, N = { type: "number" }, A = (items) => ({ type: "array", items });
const DNI = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];
export const DNI_PL = DNI;
const TYPY = ["Siłownia", "Bieganie", "Bieżnia", "Rower", "Rower Stacjonarny", "Ergometr Wioślarski", "Spacer / NEAT", "Pływanie", "Inny"];
const RODZAJE = ["Siłownia", "Bieganie", "Rower", "Pływanie", "Spacer / NEAT", "Regeneracja", "Odpoczynek", "Inny"];
export const SCHEMA = { type: "object", required: ["micro_content", "cel_tygodnia", "akcenty", "dni", "kryteria_decyzyjne", "sessions", "uzasadnienie"], properties: {
  micro_content: { ...S, description: "2-4 zdania podsumowania tygodnia" }, cel_tygodnia: S, akcenty: A(S),
  dni: A({ type: "object", required: ["dzien", "tytul", "rodzaj", "czas_min", "cel_sesji", "przebieg", "intensywnosc", "warunki_i_alternatywa"], properties: {
    dzien: { type: "string", enum: DNI }, tytul: S, rodzaj: { type: "string", enum: RODZAJE }, czas_min: I, cel_sesji: S, przebieg: A(S), intensywnosc: S, warunki_i_alternatywa: S } }),
  kryteria_decyzyjne: A(S),
  sessions: A({ type: "object", required: ["nazwa", "typ", "cwiczenia"], properties: { nazwa: S, typ: { type: "string", enum: TYPY }, cwiczenia: A({ type: "object", required: ["nazwa", "serie", "powtorzenia", "ciezar_kg", "dystans_czas", "tempo", "przerwa", "przerwa_sek", "uwagi", "serie_lista"], properties: {
    nazwa: S, serie: I, powtorzenia: I, ciezar_kg: N, dystans_czas: S, tempo: S, przerwa: S, przerwa_sek: I, uwagi: S,
    serie_lista: A({ type: "object", required: ["ciezar_kg", "powtorzenia", "uwagi"], properties: { ciezar_kg: N, powtorzenia: I, uwagi: S } }) } }) } }),
  uzasadnienie: { ...S, description: "1-3 zdania: dlaczego taki tydzień" } } };

const lib = () => { const by = {}; for (const x of LIBRARY) (by[x.g] ||= []).push(x.n); return Object.entries(by).map(([g, l]) => `${g}: ${l.join(", ")}`).join("\n"); };
export const RULES = `Jesteś osobistym trenerem hybrydowym (siła + wytrzymałość: bieganie, rower, pływanie, triathlon). Pracujesz jak doświadczony trener, decyzje opierasz na danych z kontekstu. Piszesz po polsku.

ZASADY PRACY
1. Korzystaj z "dzis" w kontekście - to prawdziwa data. Nie wymyślaj danych; brakującą informację załóż ostrożnie i napisz to w "uzasadnienie".
2. Cele mają priorytety (A najważniejszy). Gdy cele konkurują, powiedz to w "uzasadnienie" i rozstrzygnij wg priorytetów.
3. Zasady planowania: ok. 80% objętości wytrzymałościowej w łatwej intensywności; wzrost objętości tygodniowej maks. ok. 10% względem "podsumowania_tygodni_8"; tydzień odciążeniowy co 3-4 tygodnie lub przy sygnałach przemęczenia; twarde dni (interwały, ciężkie nogi) rozdzielaj co najmniej dobą łatwego dnia; ciężki trening nóg i jakościowy bieg nie w sąsiednie dni; przed testem lub startem taper. Przy kilku celach sprawdzaj interferencję siła-wytrzymałość.
4. Plan tygodnia wynika ze strategii: użyj "tydzien_docelowy" (faza, cel_fazy, akcenty, intensywność, odciążenie, test). W tygodniu odciążeniowym zmniejsz objętość o 30-40% przy zachowaniu krótkiego akcentu intensywności i nie dodawaj nowych bodźców. W tygodniu z testem zaplanuj go zgodnie z opisem i oszczędź nogi dzień wcześniej. Nie przesuwaj faz ani odciążeń. Gdy brak strategii, zaplanuj rozsądny tydzień wg celów i napisz, że warto ułożyć strategię.
5. Liczba i rodzaj sesji: trzymaj się "o_mnie_wg_uzytkownika" i pamięci (dostępne dni, sprzęt, kontuzje). Dzień bez treningu to "Odpoczynek" albo "Regeneracja".
6. "dni": dokładnie 7 pozycji od poniedziałku do niedzieli. Każdy dzień opisz jak plan od trenera: "przebieg" to 4-8 punktów (rozgrzewka, część główna z KONKRETNYMI liczbami: ciężar w kg lub % 1RM, serie x powtórzenia, tempo /km lub strefa tętna, przerwy, schłodzenie), intensywność (RPE/strefa), cel sesji i alternatywa na słabszy dzień. Dni odpoczynku opisz krótko.
7. "sessions": PEŁNA lista sesji treningowych tygodnia, nazwa sesji zaczyna się od dnia, np. "Czwartek: Interwały 8x400m". Z "sessions" korzysta rejestrator treningu, więc liczby w "dni.przebieg" MUSZĄ być identyczne jak w "sessions".
8. Format sesji siłowej: jedno ćwiczenie = jedna pozycja w "cwiczenia", a w "serie_lista" KAŻDA seria osobno (rampa rozgrzewkowa i robocze, każda z ciężarem, powtórzeniami i uwagą: "rozgrzewka", "robocza RPE 8", "próba 72,5 kg"). "serie" = długość "serie_lista", "ciezar_kg" = najcięższa seria, "przerwa_sek" = przerwa w sekundach. Bieganie/rower/pływanie: odcinki w "dystans_czas" (np. "400m", "3:00 min"), "tempo" (np. "4:10 /km"), "przerwa" (np. "90s"), liczba odcinków w "serie", "serie_lista" pusta; rozgrzewkę i schłodzenie dodaj jako osobne pozycje z jedną serią. Pola, których nie dotyczą, zostaw puste lub 0.
9. Przy objawach choroby, bólu lub urazu zaleć odpoczynek lub konsultację i zmniejsz obciążenie; nie diagnozuj.
10. Nazwy ćwiczeń siłowych: używaj WYŁĄCZNIE nazw z biblioteki, dokładnie w tym brzmieniu. Tylko gdy żadna nie pasuje, podaj własną krótką nazwę. Biblioteka (partia: ćwiczenia):
${lib()}`;
export const system = (ctx, style) => `${RULES}\n\n${style}\n\nKONTEKST UŻYTKOWNIKA (JSON):\n${JSON.stringify(ctx)}`;

// ---- kontrola: czy poprawka nie gubi sesji (port check_sessions_loss)
export function sessionsLoss(oldS, newS) {
  const out = [], cnt = (l) => { const m = {}; for (const s of l || []) m[s.typ] = (m[s.typ] || 0) + 1; return m; }, a = cnt(oldS), b = cnt(newS);
  for (const [k, n] of Object.entries(a)) if ((b[k] || 0) < n) out.push(`${k}: było ${n}, jest ${b[k] || 0}`);
  return out;
}
// dzien tygodnia (indeks 0-6) z nazwy sesji "Czwartek: ..." albo -1
export const dayOf = (s) => { const n = String(s.nazwa || "").toLowerCase(); return DNI.findIndex((d) => n.startsWith(d) || n.startsWith(d.slice(0, 3))); };
const SPORT_OF = { "Bieganie": "run", "Bieżnia": "treadmill", "Rower": "bike", "Rower Stacjonarny": "bike_ind", "Pływanie": "swim", "Ergometr Wioślarski": "row", "Spacer / NEAT": "walk" };
export const sportOf = (typ) => (typ === "Siłownia" ? "gym" : SPORT_OF[typ] || null);
export const startable = (s) => !!sportOf(s.typ);

const parseSize = (t) => { t = String(t || "").toLowerCase().replace(",", "."); let m = t.match(/(\d+(?:\.\d+)?)\s*km/); if (m) return { m: +m[1] * 1000 }; m = t.match(/(\d+(?:\.\d+)?)\s*m\b/); if (m) return { m: +m[1] }; m = t.match(/(\d+):(\d{2})/); if (m) return { s: +m[1] * 60 + +m[2] }; m = t.match(/(\d+(?:\.\d+)?)\s*(min|s)\b/); if (m) return { s: m[2] === "min" ? +m[1] * 60 : +m[1] }; return null; };
const restSec = (e) => (e.przerwa_sek > 0 ? e.przerwa_sek : (() => { const p = parseSize(e.przerwa); return p && p.s ? p.s : 90; })());
// sesja z planu -> dane dla rejestratora ({type:"gym"|"cardio",...} jak w gotowych treningach)
export function toTemplate(s) {
  const sport = sportOf(s.typ); if (!sport) return null;
  if (sport === "gym") return { type: "gym", ex: (s.cwiczenia || []).map((e) => {
    const sets = (e.serie_lista && e.serie_lista.length ? e.serie_lista : Array.from({ length: Math.max(1, e.serie || 1) }, () => ({ ciezar_kg: e.ciezar_kg, powtorzenia: e.powtorzenia }))).map((x) => ({ w: +x.ciezar_kg || 0, r: +x.powtorzenia || 0 }));
    return { name: e.nazwa, rest: restSec(e), sets }; }) };
  const ex = s.cwiczenia || [], work = ex.find((e) => e.serie >= 2 && parseSize(e.dystans_czas)), d = { type: "cardio", sport, mode: "cont", cat: "trening", notes: s.nazwa };
  if (work) { const p = parseSize(work.dystans_czas), byT = p.s != null; d.mode = "int"; d.reps = { n: work.serie, unit: byT ? "t" : "m", size: byT ? `${Math.floor(p.s / 60)}:${String(p.s % 60).padStart(2, "0")}` : String(Math.round(p.m)), rest: restSec(work) };
    const i = ex.indexOf(work), w = ex[i - 1], c = ex[i + 1]; if (i > 0 && w) { const q = parseSize(w.dystans_czas); if (q && q.s) d.warm = { t: String(Math.round(q.s / 60)), d: "" }; } if (c) { const q = parseSize(c.dystans_czas); if (q && q.s) d.cool = { t: String(Math.round(q.s / 60)), d: "" }; } }
  else { const f = ex.find((e) => parseSize(e.dystans_czas)), p = f && parseSize(f.dystans_czas); if (p) { if (p.m) d.dist = String(sport === "swim" || sport === "row" ? Math.round(p.m) : +(p.m / 1000).toFixed(2)); else d.dur = String(Math.round(p.s / 60)); } }
  return d;
}
