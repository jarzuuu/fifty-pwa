// Trener AI: kontekst liczony lokalnie z danych w telefonie, zasady, schemat odpowiedzi, pamiec. Port z wersji Streamlit.
// Do modelu idzie tylko to, co potrzebne do pytania (oszczednosc tokenow); liczby wylicza kod, nie model.
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as xp from "./xp.js";
import * as macro from "./macro.js";
import * as week from "./week.js";

const DNI = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];
const SPORT = { run: "Bieganie", treadmill: "Bieżnia", bike: "Rower", bike_ind: "Rower stacjonarny", swim: "Pływanie", tri: "Triathlon", row: "Ergometr wioślarski", walk: "Spacer", gym: "Siłownia", other: "Inny" };
const round1 = (x) => Math.round(x * 10) / 10;

export const RULES = {
  head: "Jesteś osobistym trenerem hybrydowym (siła + wytrzymałość: bieganie, rower, pływanie, triathlon).\nPracujesz jak doświadczony trener, nie jak chatbot: decyzje opierasz na danych z kontekstu.\nPiszesz po polsku.\n\nZASADY PRACY",
  items: [
    "1. Korzystaj z \"dzis\" w kontekście - to jest prawdziwa data. Nie zgaduj dnia tygodnia.",
    "2. Nie wymyślaj danych. Jeśli brakuje informacji potrzebnej do decyzji (np. aktualne 1RM, tempo z ostatniego testu, termin zawodów), zadaj JEDNO konkretne pytanie zamiast zgadywać.",
    "3. Cele mają priorytety (A = najważniejszy, B, C). Gdy cele ze sobą konkurują, powiedz to wprost i zaproponuj kolejność oraz co jest poświęcane, a co utrzymywane.",
    "4. Planu tygodnia i strategii (makrocyklu) nie zapisujesz w czacie. Możesz doradzić słownie (choroba, zmęczenie, brak czasu to zmiana tygodnia, nigdy makrocyklu). Gdy ktoś prosi o pełny plan, powiedz, że generowanie planów jest w zakładce Plany.",
    "5. Zasady planowania: ok. 80% objętości wytrzymałościowej w łatwej intensywności; wzrost objętości tygodniowej maks. ok. 10%; tydzień odciążeniowy co 3-4 tygodnie lub przy sygnałach przemęczenia; twarde dni rozdzielaj co najmniej dobą łatwego dnia; ciężkie nogi i jakościowy bieg nie w sąsiednie dni; przed testem lub startem taper. Przy kilku celach sprawdzaj interferencję siła-wytrzymałość.",
    "6. Pamięć długoterminowa: do \"poprawki_pamieci\" wpisuj tylko informacje trwałe i pewne (waga_pewnosci >= 8). Żartów, jednorazowych incydentów i nastroju nie zapamiętuj.",
    "7. Odpowiedź (\"odpowiedz\") ma być konkretna: najpierw wniosek lub decyzja, potem uzasadnienie oparte na liczbach z kontekstu (km, sesje, realizacja). Bez lania wody. Markdown tylko: **pogrubienie** i listy z \"- \".",
    "8. Przy objawach choroby, bólu lub urazu zaleć odpoczynek lub konsultację i zmniejsz obciążenie; nie diagnozuj.",
  ],
};
export const MEM_KEYS = { stale_biologiczne_i_cele: "Stałe i cele", preferencje_i_nawyki: "Preferencje i nawyki", biezace_ograniczenia: "Bieżące ograniczenia" };
export const SCHEMA = {
  type: "object",
  properties: {
    odpowiedz: { type: "string", description: "Tekst dla użytkownika (markdown)." },
    poprawki_pamieci: { type: "array", description: "Puste, jeśli brak pewnych, trwałych informacji.", items: { type: "object", properties: {
      klucz: { type: "string", enum: Object.keys(MEM_KEYS) }, wartosc: { type: "string" }, waga_pewnosci: { type: "integer" } }, required: ["klucz", "wartosc", "waga_pewnosci"] } },
  },
  required: ["odpowiedz", "poprawki_pamieci"],
};

const KW = {
  profil: /wiek|\blat\b|tkank|\bfat|\bbf\b|t[eę]tn|\bhr|stref|vo2|wzrost|bmi|tempo progow|lthr|puls/i,
  waga: /\bwag|schud|przytyć|przytyc|redukc|\bmas[aęy]\b|dieta|kalori/i,
  rm: /1rm|rekord|ci[eę]żar|ławk|lawk|wyciskan|przysiad|martw|siłown|silown|sztang/i,
  tyg: /tydzie[nń]|tygodni|obj[eę]to|trend|post[eę]p|por[oó]wn|kilometr|\bkm\b|forma/i,
  zdrowie: /sen|spa[łl]|hrv|zm[eę]cz|regenerac|odpoczyn|gotow|samopoczuc/i,
};
export const detectNeeds = (msg) => new Set(Object.keys(KW).filter((k) => KW[k].test(msg || "")));

export function styleText(c) {
  const rigor = Math.max(1, Math.min(5, +c.rigor || 3)), humor = Math.max(1, Math.min(5, +c.humor || 2));
  const r = { 1: "partnerski, zachęcający, bez presji", 2: "wspierający, z delikatnym naciskiem", 3: "rzeczowy i konkretny", 4: "wymagający, rozlicza z planu", 5: "bardzo rygorystyczny, bez taryfy ulgowej" }[rigor];
  const h = { 1: "sam konkret, zero żartów", 2: "minimum żartów", 3: "lekki humor", 4: "dużo humoru", 5: "żartobliwy ton" }[humor];
  return `Ton: ${r}; ${h}.`;
}

export async function loadCoach() { const p = (await db.get("profiles", api.userId())) || {}; return { p, c: (p.settings && p.settings.coach) || {} }; }
export async function saveCoach(mut) {
  const { p, c } = await loadCoach(); const nc = JSON.parse(JSON.stringify(c)); mut(nc);
  return sync.localSave("profiles", { ...p, user_id: api.userId(), settings: { ...(p.settings || {}), coach: nc } });
}

// ---- kontekst z lokalnych danych
function weekly(ws, todayDn, n) {
  const mon0 = xp.monday(todayDn) - 7 * (n - 1), out = [];
  for (let i = 0; i < n; i++) out.push({ tydzien_od: xp.iso(mon0 + 7 * i), sporty: {} });
  for (const w of ws) { const idx = Math.floor((xp.monday(xp.dn(w.workout_date)) - mon0) / 7); if (idx < 0 || idx >= n) continue;
    const k = SPORT[w.sport] || w.sport, s = (out[idx].sporty[k] ||= { sesje: 0, km: 0, min: 0 }); s.sesje++; s.km = round1(s.km + (+w.distance_km || 0)); s.min += Math.round(+w.duration_min || 0); }
  return out;
}
function recent(ws, setsBy, todayDn, days, limit, noteLen) {
  return ws.filter((w) => xp.dn(w.workout_date) >= todayDn - days).sort((a, b) => (a.workout_date < b.workout_date ? 1 : -1)).slice(0, limit).map((w) => {
    const o = { data: w.workout_date, sport: SPORT[w.sport] || w.sport };
    if (w.sub_type) o.rodzaj = w.sub_type; if (w.category && w.category !== "trening") o.kategoria = w.category + (w.race_name ? ": " + w.race_name : "");
    if (w.duration_min) o.min = Math.round(w.duration_min); if (w.distance_km) o.km = round1(+w.distance_km);
    if (w.avg_hr) o.tetno = w.avg_hr; if (w.rpe) o.rpe = w.rpe;
    if (w.notes) o.notatka = w.notes.length > noteLen ? w.notes.slice(0, noteLen) + "…" : w.notes;
    if (w.sport === "gym") { const by = {}; for (const s of setsBy.get(w.id) || []) { const b = (by[s.exercise] ||= { serie: 0, top: 0, powt: 0 }); b.serie++; if ((+s.weight_kg || 0) >= b.top) { b.top = +s.weight_kg || 0; b.powt = s.reps; } }
      o.cwiczenia = Object.entries(by).map(([n, b]) => `${n}: ${b.serie}x, najcięższa ${b.top} kg x${b.powt}`); }
    return o; });
}
function rms(ws, ss) {
  const date = new Map(ws.map((w) => [w.id, w.workout_date])), LIFT = [["Wyciskanie leżąc", /wyciskanie (sztangi )?leżąc|ławka|bench/i], ["Przysiad", /przysiad|squat/i], ["Martwy ciąg", /martwy|deadlift/i]], best = {};
  for (const s of ss) { const d = date.get(s.workout_id), w = +s.weight_kg, r = +s.reps; if (!d || !(w > 0) || !(r > 0) || r > 12) continue;
    const L = LIFT.find(([, rx]) => rx.test(s.exercise || "")); if (!L) continue; const e = w * (1 + r / 30), by = (best[L[0]] ||= {});
    if (!by[d] || e > by[d].e) by[d] = { e, seria: `${w} kg x ${r}` }; }
  const out = { wzor: "Epley: ciężar * (1 + powt/30)" };
  for (const [k, by] of Object.entries(best)) { const ds = Object.keys(by).sort(), top = ds.reduce((a, d) => (by[d].e > by[a].e ? d : a), ds[0]);
    out[k] = { rekord_1rm_kg: round1(by[top].e), rekord_seria: by[top].seria, rekord_data: top, ostatnie_sesje: ds.slice(-5).map((d) => ({ data: d, "1rm_kg": round1(by[d].e), seria: by[d].seria })) }; }
  return out;
}
export async function buildContext(msg, opt = {}) {
  const needs = opt.all ? new Set(["profil", "waga", "rm", "tyg", "zdrowie"]) : detectNeeds(msg), [ws, ss, goals, dm] = await Promise.all([sync.list("workouts"), sync.list("workout_sets"), sync.list("goals"), sync.list("daily_metrics")]);
  const { p, c } = await loadCoach(), t = xp.todayDn(), setsBy = new Map();
  for (const s of ss) { if (!setsBy.has(s.workout_id)) setsBy.set(s.workout_id, []); setsBy.get(s.workout_id).push(s); }
  const ctx = { dzis: { data: xp.iso(t), dzien_tygodnia: DNI[(t + 3) % 7], poczatek_tygodnia: xp.iso(xp.monday(t)) } };
  ctx.cele = goals.filter((g) => g.status !== "done").sort((a, b) => String(a.priority || "B").localeCompare(String(b.priority || "B"))).map((g) => {
    const o = { cel: g.title, priorytet: g.priority || "B" }; if (g.sport) o.sport = g.sport; if (g.current_state) o.stan_obecny = g.current_state;
    if (g.deadline) { o.termin = g.deadline; o.dni_do_terminu = xp.dn(g.deadline) - t; } return o; });
  const wkNow = ws.filter((w) => xp.dn(w.workout_date) >= xp.monday(t));
  ctx.ten_tydzien = wkNow.map((w) => `${w.workout_date} ${SPORT[w.sport] || w.sport}`);
  const mac = await activeMacro();
  if (mac) { ctx.plan = { strategia: mac.nazwa, start: mac.start, koniec: mac.koniec, pozycja_dzis: macro.position(mac, xp.iso(t)) }; if (opt.all && !opt.lite) ctx.plan.struktura = macro.forPrompt(mac); }
  ctx.pamiec_dlugoterminowa = c.memory || {};
  if (c.notes) ctx.o_mnie_wg_uzytkownika = c.notes;
  ctx.ostatnie_treningi_14_dni = recent(ws, setsBy, t, 14, needs.has("tyg") ? 14 : 8, 250);
  if (needs.has("tyg")) { ctx.podsumowania_tygodni_8 = weekly(ws, t, 8); }
  else ctx.podsumowania_tygodni_4 = weekly(ws, t, 4);
  if (needs.has("profil")) { const pr = {}; if (p.birth_year) pr.wiek = new Date().getFullYear() - p.birth_year; if (p.height_cm) pr.wzrost_cm = +p.height_cm; if (p.hr_max) pr.hr_max = +p.hr_max; const bd = (p.settings && p.settings.body) || {}; if (bd.bf) pr.tkanka_tluszczowa_pct = +bd.bf; if (bd.lthr) pr.lthr = +bd.lthr; if (bd.thr_pace) pr.tempo_progowe = bd.thr_pace; if (bd.vo2max) pr.vo2max = +bd.vo2max; if (bd.sex) pr.plec = bd.sex === "K" ? "kobieta" : "mężczyzna"; ctx.profil = pr; }
  if (needs.has("waga") && p.weight_kg) ctx.waga_kg = +p.weight_kg;
  if (needs.has("rm")) ctx.rekordy_silowe_1rm = rms(ws, ss);
  if (needs.has("zdrowie")) ctx.ostatnie_wskazniki = dm.filter((d) => xp.dn(d.day) >= t - 7).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 7).map((d) => ({ dzien: d.day, tetno_spoczynkowe: d.resting_hr, hrv: d.hrv, sen_min: d.sleep_min }));
  return { ctx, style: styleText(c), needs: [...needs] };
}

export function systemText(ctx, style) {
  return `${RULES.head}\n${RULES.items.join("\n")}\n\n${style}\n\nKONTEKST UŻYTKOWNIKA (JSON, stan na teraz):\n${JSON.stringify(ctx)}`;
}

// ---- pamiec: scalanie w kodzie, prog pewnosci 8
export function applyMemory(mem, patches) {
  const out = JSON.parse(JSON.stringify(mem || {})), applied = [];
  for (const p of patches || []) if (MEM_KEYS[p.klucz] && p.waga_pewnosci >= 8 && String(p.wartosc || "").trim()) { out[p.klucz] = { wartosc: String(p.wartosc).trim(), zaktualizowano: xp.iso(xp.todayDn()) }; applied.push(p.klucz); }
  return { out, applied };
}

// ---- rozmowa
// aktywna strategia: wiersz plans z data.kind === "macro" i active
export async function activeMacro() {
  const rows = (await sync.list("plans")).filter((r) => r.active && r.data && r.data.kind === "macro").sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  return rows[0] ? rows[0].data.laid : null;
}
export async function callModel(system, userText, schema, temperature = 0.3) {
  const r = await api.fn("gemini-proxy", { system, contents: [{ role: "user", parts: [{ text: userText }] }], schema, temperature });
  let j; try { j = JSON.parse(r.text); } catch (e) { throw new Error("Trener zwrócił nieczytelną odpowiedź. Spróbuj jeszcze raz."); }
  return { j, used: r.used, cap: r.cap };
}
export async function genMacro(wishes, startIso) {
  const { ctx } = await buildContext("", { all: true }), start = macro.mondayOf(startIso);
  const { j, used, cap } = await callModel(macro.genSystem(ctx, start), "Zaproponuj makrocykl. Życzenia i ograniczenia użytkownika: " + (wishes.trim() || "brak dodatkowych, oprzyj się na celach i pamięci."), macro.SCHEMA);
  return { laid: macro.layout(j, start), used, cap };
}
export async function reviseMacro(base, comment) {
  const { ctx } = await buildContext("", { all: true });
  const { j, used, cap } = await callModel(macro.reviseSystem(ctx, base), "Skoryguj plan. Komentarz użytkownika: " + (comment.trim() || "brak, oceń realizację i dostosuj plan do niej."), macro.SCHEMA);
  return { laid: macro.layout(j, base.start), used, cap };
}
export async function saveMacro(laid) {
  for (const r of await sync.list("plans")) if (r.active && r.data && r.data.kind === "macro") await sync.localSave("plans", { ...r, active: false });
  return sync.localSave("plans", { name: laid.nazwa, active: true, data: { kind: "macro", laid } });
}
export async function getChat() { return (await db.getMeta("coachchat")) || []; }
export async function clearChat() { await db.setMeta("coachchat", []); }
export async function ask(userMsg) {
  const hist = await getChat(), { ctx, style, needs } = await buildContext(userMsg), system = systemText(ctx, style);
  let h = hist.filter((m) => m.content).slice(-8); while (h.length && h[0].role !== "user") h = h.slice(1);
  const contents = [...h.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }] })), { role: "user", parts: [{ text: userMsg }] }];
  const r = await api.fn("gemini-proxy", { system, contents, schema: SCHEMA, temperature: 0.4 });
  let j; try { j = JSON.parse(r.text); } catch (e) { throw new Error("Trener zwrócił nieczytelną odpowiedź. Spróbuj jeszcze raz."); }
  const text = String(j.odpowiedz || "").trim() || "(pusta odpowiedź)";
  const { c } = await loadCoach(), { out, applied } = applyMemory(c.memory, j.poprawki_pamieci);
  if (applied.length) await saveCoach((x) => { x.memory = out; });
  await db.setMeta("coachchat", [...hist, { role: "user", content: userMsg }, { role: "model", content: text }].slice(-40));
  return { text, applied, used: r.used, cap: r.cap, chars: system.length, needs };
}

// ---- plan tygodnia: zapis w plans (data.kind === "week", data.monday)
export async function activeWeek(monday) {
  const rows = (await sync.list("plans")).filter((r) => r.active && r.data && r.data.kind === "week" && r.data.monday === monday).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  return rows[0] ? rows[0].data : null;
}
export async function saveWeek(monday, nr, plan) {
  for (const r of await sync.list("plans")) if (r.active && r.data && r.data.kind === "week" && r.data.monday === monday) await sync.localSave("plans", { ...r, active: false });
  return sync.localSave("plans", { name: "Tydzień " + monday, active: true, data: { kind: "week", monday, nr: nr || null, plan } });
}
async function weekCtx(monday) {
  const { ctx, style } = await buildContext("", { all: true, lite: true }), mac = await activeMacro(), t = xp.iso(xp.todayDn());
  ctx.tydzien_docelowy = { poniedzialek: monday, jest_to: monday === xp.iso(xp.monday(xp.todayDn())) ? "bieżący tydzień" : "następny tydzień" };
  if (mac) { const w = mac.tygodnie.find((x) => x.poniedzialek === monday);
    if (w) { const ph = mac.fazy.find((p) => w.nr >= p.tydzien_od && w.nr <= p.tydzien_do); ctx.tydzien_docelowy = { ...ctx.tydzien_docelowy, nr_w_strategii: w.nr, z: mac.liczba_tygodni, faza: w.faza, typ_fazy: w.typ_fazy, tydzien_w_fazie: w.tydzien_w_fazie, tygodni_w_fazie: w.tygodni_w_fazie, odciazenie: w.odciazenie, test: w.test || null,
      cel_fazy: ph && ph.cel_fazy, akcent_wytrzymalosc: ph && ph.akcent_wytrzymalosc, akcent_sila: ph && ph.akcent_sila, intensywnosc: ph && ph.intensywnosc };
      ctx.plan = { ...(ctx.plan || {}), filozofia: mac.filozofia, zasady_adaptacji: mac.zasady_adaptacji }; } }
  const prevW = await activeWeek(xp.iso(xp.dn(monday) - 7)); if (prevW) ctx.poprzedni_tydzien_plan = (prevW.plan.sessions || []).map((s) => s.nazwa);
  return { ctx, style };
}
export async function genWeek(monday, comment, base) {
  const { ctx, style } = await weekCtx(monday);
  let task = `Ułóż plan tygodnia od poniedziałku ${monday} (nr w strategii: ${ctx.tydzien_docelowy.nr_w_strategii || "brak strategii"}).`;
  if (base) task = `Popraw plan tygodnia od ${monday} według komentarza użytkownika: ${comment.trim() || "brak, dostosuj do realizacji"}. Zachowaj z obecnego planu wszystko, czego komentarz nie dotyczy. Nie zmieniaj faz ani odciążeń strategii. Zwróć pełny plan (7 dni, pełna lista sesji). W "uzasadnienie" napisz krótko, co zmieniłeś.\n\nOBECNY PLAN (JSON):\n` + JSON.stringify(base);
  else if (comment.trim()) task += " Życzenia i okoliczności użytkownika: " + comment.trim();
  const { j, used, cap } = await callModel(week.system(ctx, style), task, week.SCHEMA, 0.3);
  if (!Array.isArray(j.dni) || j.dni.length !== 7) throw new Error("Trener zwrócił niepełny tydzień (" + (j.dni || []).length + " dni). Spróbuj jeszcze raz.");
  return { plan: j, used, cap, loss: base ? week.sessionsLoss(base.sessions, j.sessions) : [] };
}
