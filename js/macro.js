// Strategia (makrocykl): schemat odpowiedzi modelu, zasady, uklad dat i walidacja liczone w KODZIE (daty nigdy sie nie rozjada).
import * as xp from "./xp.js";

const TYPES = ["baza", "budowanie", "szczyt", "taper", "przejsciowa"];
export const TYPE_NAME = { baza: "Baza", budowanie: "Budowanie", szczyt: "Szczyt", taper: "Taper", przejsciowa: "Przejściowa" };
export const TYPE_COLOR = { baza: "#3E7CA6", budowanie: "#4FA8E3", szczyt: "#EAF5FC", taper: "#9AC7E8", przejsciowa: "#6B7078" };
const S = { type: "string" }, I = { type: "integer" };
export const SCHEMA = { type: "object", required: ["nazwa", "filozofia", "cele", "fazy", "testy", "zasady_adaptacji"], properties: {
  nazwa: S, filozofia: S,
  cele: { type: "array", items: { type: "object", required: ["nazwa", "priorytet", "metryka", "termin", "stan_obecny", "strategia"], properties: { nazwa: S, priorytet: { type: "string", enum: ["A", "B", "C"] }, metryka: S, termin: { type: "string", description: "YYYY-MM-DD" }, stan_obecny: S, strategia: S } } },
  fazy: { type: "array", items: { type: "object", required: ["nazwa", "typ", "tygodnie", "cel_fazy", "akcent_wytrzymalosc", "akcent_sila", "intensywnosc", "tygodnie_odciazenia"], properties: {
    nazwa: S, typ: { type: "string", enum: TYPES }, tygodnie: I, cel_fazy: S, akcent_wytrzymalosc: S, akcent_sila: S, intensywnosc: S, tygodnie_odciazenia: { type: "array", items: I, description: "numery tygodni WEWNĄTRZ fazy od 1" } } } },
  testy: { type: "array", items: { type: "object", required: ["tydzien_planu", "opis"], properties: { tydzien_planu: I, opis: S } } },
  zasady_adaptacji: { type: "array", items: S } } };

export const RULES = `Jesteś trenerem układającym makrocykl (plan wielotygodniowy) dla sportowca hybrydowego
(siła + wytrzymałość: bieganie, rower, pływanie, triathlon). Pracuj jak doświadczony trener. Wszystko po polsku.

ZASADY
1. Planuj wstecz od celów. Cele A są nadrzędne, B i C są wspierane, o ile nie szkodzą A. Jeśli użytkownik podał priorytety, zachowaj je; jeśli nie, nadaj je sam i uzasadnij w "filozofia".
2. Plan zaczyna się w poniedziałek START_DATE i trwa do terminu najdalszego celu A (maks. 52 tygodnie). Cele w kontekście mają "dni_do_terminu". Jeśli cel nie ma terminu, nie zgaduj - zaproponuj termin orientacyjny i dopisz w "strategia": (termin do potwierdzenia).
3. Cele konkurujące rozwiązuj SEKWENCJĄ, nie równoległym forsowaniem wszystkiego: bliski termin dostaje krótki blok szczytowania (wytrzymałość tylko utrzymywana), potem budowanie dalszego celu. W "filozofia" napisz wprost, co jest poświęcane, a co utrzymywane.
4. Fazy: baza, budowanie, szczyt, taper, przejsciowa. Każda ma liczbę tygodni, mierzalny cel_fazy, konkretne akcenty (rozkład tygodnia: ile sesji siłowych, biegowych, rowerowych/pływackich) i intensywność. Sumy tygodni w fazach to długość planu.
5. Odciążenie co 3. lub 4. tydzień w fazach baza i budowanie (numery tygodni w obrębie fazy w "tygodnie_odciazenia"). Nie ustawiaj odciążeń w taperze; faza szczyt maks. 3 tygodnie.
6. Przed celem A lub B z terminem w czasie planu: faza szczyt i/lub taper (1-2 tygodnie) kończąca się w tygodniu terminu.
7. Testy kontrolne co 4-6 tygodni (np. 5 km na czas, test 1RM lub serie wielopowtórzeniowe), w tygodniu odciążeniowym lub tuż po nim, nie w tygodniu twardego treningu.
8. Wzrost objętości wytrzymałościowej maks. ok. 10% tygodniowo. Ok. 80% objętości wytrzymałościowej łatwo. Twarde dni rozdzielaj łatwymi. Uwzględnij interferencję siła-wytrzymałość.
9. Opieraj się na danych z kontekstu (1RM, życiówki, objętości ostatnich tygodni, liczba sesji, o_mnie_wg_uzytkownika). Nie wymyślaj poziomu, którego nie ma w danych; przy braku danych załóż ostrożnie i napisz to w "filozofia".
10. "zasady_adaptacji": 3-6 krótkich reguł, jak reagować na chorobę, opuszczone sesje, przesunięty termin celu (co zmienia się w mikrocyklu, a kiedy trzeba przebudować makrocykl).`;

export const mondayOf = (iso) => xp.iso(xp.monday(xp.dn(iso)));
const addDays = (iso, n) => xp.iso(xp.dn(iso) + n);

// odpowiedz modelu -> pelna struktura z datami i numerami tygodni
export function layout(m, startIso) {
  const start = mondayOf(startIso); let cursor = start, nr = 1; const phases = [], weeks = [];
  for (const f of m.fazy || []) {
    const n = Math.max(1, Math.min(52, Math.round(+f.tygodnie) || 1)), typ = TYPES.includes(f.typ) ? f.typ : "budowanie";
    const del = typ === "taper" ? [] : [...new Set((f.tygodnie_odciazenia || []).map(Number).filter((i) => i >= 1 && i <= n))].sort((a, b) => a - b);
    phases.push({ nazwa: f.nazwa, typ, tydzien_od: nr, tydzien_do: nr + n - 1, tygodni: n, data_od: cursor, data_do: addDays(cursor, n * 7 - 1), cel_fazy: f.cel_fazy, akcent_wytrzymalosc: f.akcent_wytrzymalosc, akcent_sila: f.akcent_sila, intensywnosc: f.intensywnosc, odciazenia_nr: del.map((i) => nr + i - 1) });
    for (let i = 1; i <= n; i++) { weeks.push({ nr, poniedzialek: cursor, faza: f.nazwa, typ_fazy: typ, tydzien_w_fazie: i, tygodni_w_fazie: n, odciazenie: del.includes(i) }); nr++; cursor = addDays(cursor, 7); }
  }
  const total = nr - 1, tests = [];
  for (const t of m.testy || []) if (t.tydzien_planu >= 1 && t.tydzien_planu <= total) { const w = weeks[t.tydzien_planu - 1]; w.test = t.opis; tests.push({ tydzien_planu: t.tydzien_planu, poniedzialek: w.poniedzialek, opis: t.opis }); }
  return { nazwa: m.nazwa, filozofia: m.filozofia, start, koniec: addDays(cursor, -1), liczba_tygodni: total, cele: m.cele || [], fazy: phases, tygodnie: weeks, testy: tests.sort((a, b) => a.tydzien_planu - b.tydzien_planu), zasady_adaptacji: m.zasady_adaptacji || [] };
}

export function validate(L, todayIso) {
  const out = []; if (!L.fazy.length) return ["Makrocykl nie ma żadnych faz."];
  if (L.liczba_tygodni > 52) out.push(`Plan trwa ${L.liczba_tygodni} tygodni - to ponad rok; rozważ krótszy horyzont.`);
  if (L.liczba_tygodni < 4) out.push(`Plan trwa tylko ${L.liczba_tygodni} tyg. - to raczej mikrocykl, nie makrocykl.`);
  const k = xp.dn(L.koniec), s = xp.dn(L.start);
  for (const c of L.cele) { if (!/^\d{4}-\d{2}-\d{2}$/.test(c.termin || "")) continue; const t = xp.dn(c.termin), nm = `'${c.nazwa}' (${c.priorytet}, ${c.termin})`;
    if (t < s) { out.push(`Termin celu ${nm} jest przed startem planu.`); continue; }
    if (c.priorytet === "A" && k < t - 14) out.push(`Plan kończy się ${Math.floor((t - k) / 7)} tyg. przed terminem celu ${nm}.`);
    if (t > k + 6) continue;
    if (c.priorytet === "A" || c.priorytet === "B") if (!L.fazy.some((p) => (p.typ === "szczyt" || p.typ === "taper") && t - 21 <= xp.dn(p.data_do) && xp.dn(p.data_do) <= t + 6)) out.push(`Cel ${nm} nie ma fazy szczytu lub taperu tuż przed terminem.`); }
  let run = 0; for (const w of L.tygodnie) { if (w.odciazenie || w.typ_fazy === "taper" || w.typ_fazy === "przejsciowa") run = 0; else if (++run === 5) out.push(`Od tygodnia ${w.nr - 4} do ${w.nr} brak odciążenia (5 tygodni z rzędu).`); }
  for (const p of L.fazy) { if (p.typ === "taper" && p.tygodni > 3) out.push(`Taper '${p.nazwa}' trwa ${p.tygodni} tyg. - zwykle wystarczą 1-2.`); if (p.typ === "szczyt" && p.tygodni > 3) out.push(`Faza szczytu '${p.nazwa}' trwa ${p.tygodni} tyg. - zwykle maks. 3.`); }
  return out;
}

export function position(L, todayIso) {
  const m = mondayOf(todayIso), w = L.tygodnie.find((x) => x.poniedzialek === m);
  if (!w) return m < L.tygodnie[0].poniedzialek ? { status: "przed startem planu", start: L.start } : { status: "po zakończeniu planu", koniec: L.koniec };
  const pos = { tydzien_planu: w.nr, z: L.liczba_tygodni, faza: w.faza, typ_fazy: w.typ_fazy, tydzien_w_fazie: w.tydzien_w_fazie, tygodni_w_fazie: w.tygodni_w_fazie, tydzien_odciazeniowy: w.odciazenie, test_w_tym_tygodniu: w.test || null };
  const nx = L.fazy.find((p) => p.tydzien_od > w.nr); if (nx) pos.nastepna_faza = { nazwa: nx.nazwa, od: nx.data_od };
  pos.najblizsze_cele = L.cele.filter((c) => /^\d{4}-/.test(c.termin || "") && c.termin >= todayIso).map((c) => ({ nazwa: c.nazwa, priorytet: c.priorytet, termin: c.termin, dni: xp.dn(c.termin) - xp.dn(todayIso) })).sort((a, b) => a.dni - b.dni).slice(0, 3);
  return pos;
}

// wersja do promptu: bez listy tygodni (oszczednosc tokenow)
export function forPrompt(L) {
  const keys = ["nazwa", "typ", "tydzien_od", "tydzien_do", "data_od", "data_do", "cel_fazy", "akcent_wytrzymalosc", "akcent_sila", "intensywnosc", "odciazenia_nr"];
  return { nazwa: L.nazwa, filozofia: L.filozofia, start: L.start, koniec: L.koniec, cele: L.cele, fazy: L.fazy.map((p) => Object.fromEntries(keys.map((k) => [k, p[k]]))), testy: L.testy, zasady_adaptacji: L.zasady_adaptacji };
}

export function genSystem(ctx, startIso) { return RULES.replace("START_DATE", startIso) + "\n\nKONTEKST UŻYTKOWNIKA (JSON):\n" + JSON.stringify(ctx); }
export function reviseSystem(ctx, base) {
  return RULES.replace("START_DATE", base.start) + `\n\nTO JEST KOREKTA ISTNIEJĄCEGO PLANU, NIE NOWY PLAN. Plan zaczyna się w poniedziałek ${base.start} (nie zmieniaj startu). Fazy i tygodnie już minione (przed "pozycja_dzis" w kontekście) zachowaj bez zmian; zmieniaj tylko przyszłość. Najpierw oceń z "podsumowania_tygodni_8" i "ten_tydzien", ile z dotychczasowego planu zostało zrealizowane, potem uwzględnij komentarz użytkownika (może urealnić cel, przyspieszyć go albo zmienić kierunek). W "filozofia" dopisz 1-2 zdania: co skorygowano i dlaczego.\n\nDOTYCHCZASOWY PLAN (JSON):\n${JSON.stringify(forPrompt(base))}\n\nKONTEKST UŻYTKOWNIKA (JSON):\n${JSON.stringify(ctx)}`;
}
