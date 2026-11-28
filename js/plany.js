// Zakladka Plany: Strategia (makrocykl) z zatwierdzaniem przed zapisem. Plan tygodnia dojdzie w nastepnym etapie.
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as coach from "./coach.js";
import * as macro from "./macro.js";
import * as xp from "./xp.js";
import { md } from "./trener.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plDate = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; };
const today = () => xp.iso(xp.todayDn());
let busy = false, note = "";

function css() {
  if (document.getElementById("pl-style")) return;
  const s = document.createElement("style"); s.id = "pl-style";
  s.textContent = `.strip{display:flex;gap:2px;height:22px;margin:10px 0 4px}.strip i{display:block;border-radius:4px;position:relative;min-width:4px}.strip i.del{opacity:.55}
.mark{position:relative;height:12px}.mark b{position:absolute;top:0;width:0;height:0;border:6px solid transparent;border-bottom-color:var(--text);border-top:0;transform:translateX(-6px)}
.leg{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin:4px 0 8px}.leg span:before{content:"";display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;background:var(--c)}
.ph{border-top:1px solid var(--line)}.ph summary{padding:12px 0;list-style:none;display:flex;gap:8px;align-items:center}.ph summary::-webkit-details-marker{display:none}
.ph summary span{flex:1}.ph summary small{display:block;color:var(--mut)}.ph.cur summary b:after{content:" · teraz";color:var(--blue);font-weight:600}
.ph .pb{padding:0 0 12px;font-size:14px;line-height:1.45}.ph .pb p{margin:0 0 6px}
.warn{background:#3A3022;border-radius:12px;padding:10px 12px;font-size:14px;margin:10px 0}.warn b{color:var(--warn)}
.pbtn{display:flex;gap:10px}.pbtn .btn{margin-top:12px}textarea{margin-top:6px}`;
  document.head.appendChild(s);
}

function stripHtml(L, t) {
  const cur = L.tygodnie.find((w) => w.poniedzialek === macro.mondayOf(t)), tot = L.liczba_tygodni;
  const seg = L.fazy.map((p) => `<i style="flex:${p.tygodni};background:${macro.TYPE_COLOR[p.typ]}" title="${esc(p.nazwa)}"></i>`).join("");
  const mark = cur ? `<div class="mark"><b style="left:${((cur.nr - 0.5) / tot) * 100}%"></b></div>` : '<div class="mark"></div>';
  const leg = [...new Set(L.fazy.map((p) => p.typ))].map((k) => `<span style="--c:${macro.TYPE_COLOR[k]}">${macro.TYPE_NAME[k]}</span>`).join("");
  return `<div class="strip">${seg}</div>${mark}<div class="leg">${leg}</div>`;
}
function macroHtml(L, t) {
  const pos = macro.position(L, t), warn = macro.validate(L, t);
  const where = pos.tydzien_planu ? `Tydzień ${pos.tydzien_planu} z ${pos.z} · ${esc(pos.faza)}${pos.tydzien_odciazeniowy ? " · odciążenie" : ""}${pos.test_w_tym_tygodniu ? " · test" : ""}` : esc(pos.status || "");
  const cur = pos.tydzien_planu;
  return `<div class="kv"><span>${plDate(L.start)} → ${plDate(L.koniec)}</span><b>${L.liczba_tygodni} tyg.</b></div>
    <div style="font-weight:600;margin-top:6px">${where}</div>${stripHtml(L, t)}
    ${warn.length ? `<div class="warn"><b>Uwagi do sprawdzenia</b>${warn.map((w) => `<div>• ${esc(w)}</div>`).join("")}</div>` : ""}
    <div style="font-size:14px;line-height:1.45">${md(L.filozofia)}</div>
    <div style="font-weight:600;margin:14px 0 4px">Cele</div>${L.cele.slice().sort((a, b) => String(a.priorytet).localeCompare(b.priorytet)).map((c) => { const d = /^\d{4}-/.test(c.termin || "") ? xp.dn(c.termin) - xp.dn(t) : null; return `<div class="ph" style="padding:8px 0;font-size:14px"><b>${esc(c.priorytet)} · ${esc(c.metryka || c.nazwa)}</b><br><span class="muted">do ${esc(c.termin)}${d != null ? ` (${d} dni)` : ""} · teraz: ${esc(c.stan_obecny)}</span><br>${esc(c.strategia)}</div>`; }).join("")}
    <div style="font-weight:600;margin:14px 0 0">Fazy</div>${L.fazy.map((p) => `<details class="ph${cur && cur >= p.tydzien_od && cur <= p.tydzien_do ? " cur" : ""}"><summary><span><b>${esc(p.nazwa)}</b><small>${macro.TYPE_NAME[p.typ]} · T${p.tydzien_od}–T${p.tydzien_do} · ${plDate(p.data_od)} → ${plDate(p.data_do)}</small></span><i style="width:12px;height:12px;border-radius:3px;background:${macro.TYPE_COLOR[p.typ]}"></i></summary>
      <div class="pb"><p><b>Cel fazy:</b> ${esc(p.cel_fazy)}</p><p><b>Wytrzymałość:</b> ${esc(p.akcent_wytrzymalosc)}</p><p><b>Siła:</b> ${esc(p.akcent_sila)}</p><p><b>Intensywność:</b> ${esc(p.intensywnosc)}</p><p><b>Odciążenia:</b> ${p.odciazenia_nr.length ? p.odciazenia_nr.map((n) => "T" + n).join(", ") : "brak"}</p></div></details>`).join("")}
    ${L.testy.length ? `<div style="font-weight:600;margin:14px 0 4px">Testy kontrolne</div>${L.testy.map((x) => `<div style="font-size:14px;padding:3px 0">T${x.tydzien_planu} (${plDate(x.poniedzialek)}): ${esc(x.opis)}</div>`).join("")}` : ""}
    ${L.zasady_adaptacji.length ? `<div style="font-weight:600;margin:14px 0 4px">Zasady adaptacji</div>${L.zasady_adaptacji.map((x) => `<div style="font-size:14px;padding:3px 0">• ${esc(x)}</div>`).join("")}` : ""}`;
}

export async function render(view) {
  css(); const t = today(), act = await coach.activeMacro(), prop = await db.getMeta("macroprop");
  const goals = (await sync.list("goals")).filter((g) => g.status !== "done").length;
  view.innerHTML = `<h1>Plany</h1>
  ${prop ? `<div class="card" id="prop"><h2>Propozycja strategii</h2><div class="muted" style="font-size:13px;margin-bottom:8px">Nic nie jest zapisane, dopóki nie zatwierdzisz.</div>${macroHtml(prop.laid, t)}
     <label for="pc">Chcesz coś poprawić?</label><textarea id="pc" placeholder="np. mniej biegania w tygodniu, start w maju zamiast czerwca"></textarea>
     <div class="pbtn"><button class="btn" id="pok">Zatwierdź</button><button class="btn sec" id="prev">Popraw</button><button class="btn sec" id="pno" style="width:90px">Odrzuć</button></div></div>` : ""}
  <div class="card" id="strat"><h2>Strategia${act ? ": " + esc(act.nazwa) : ""}</h2>
    ${act ? macroHtml(act, t) : `<div class="muted" style="font-size:14px">Nie masz jeszcze strategii. Trener ułoży fazy, odciążenia i testy wstecz od Twoich celów${goals ? "" : ". Najpierw dodaj cele w zakładce Ja, karta Trener AI"}.</div>`}
    <div id="gform" hidden><label for="pw">Życzenia i ograniczenia (opcjonalnie)</label><textarea id="pw" placeholder="np. 4 treningi w tygodniu, w sierpniu urlop, nie lubię basenu"></textarea>
      <label for="ps">Start planu (poniedziałek)</label><input id="ps" type="date" value="${macro.mondayOf(t)}"><button class="btn" id="pgo">Wygeneruj propozycję</button></div>
    <div id="rform" hidden><label for="rc">Co zmienić w strategii?</label><textarea id="rc" placeholder="np. cel 5 km przesuń na wrzesień, choroba w zeszłym tygodniu"></textarea><button class="btn" id="rgo">Skoryguj propozycję</button></div>
    <div class="pbtn"><button class="btn sec sm" id="gnew">${act ? "Nowa strategia" : "Zaproponuj strategię"}</button>${act ? '<button class="btn sec sm" id="grev">Popraw</button>' : ""}</div>
    <div class="tinfo" id="pinfo">${esc(note)}</div></div>
  <div class="card soon" style="padding:14px">Plan tygodnia (rozpisane dni, start treningu z planu) dojdzie w następnym etapie.</div>`;
  bind(view, act, prop);
}

function bind(view, act, prop) {
  const $ = (s) => view.querySelector(s), info = $("#pinfo");
  const run = async (label, fn) => {
    if (busy) return; if (!navigator.onLine) { info.textContent = "Trener potrzebuje internetu."; return; }
    busy = true; info.textContent = label + " (to potrwa do minuty)…"; view.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try { const r = await fn(); await db.setMeta("macroprop", { laid: r.laid, at: Date.now() }); note = `Zapytań dziś: ${r.used}/${r.cap}`; }
    catch (e) { note = e.message || "Błąd"; }
    busy = false; render(view);
  };
  const tog = (id) => { const f = $(id); f.hidden = !f.hidden; };
  $("#gnew").onclick = () => { $("#rform") && ($("#rform").hidden = true); tog("#gform"); };
  if ($("#grev")) $("#grev").onclick = () => { $("#gform").hidden = true; tog("#rform"); };
  $("#pgo").onclick = () => run("Trener układa strategię", () => coach.genMacro($("#pw").value, $("#ps").value || today()));
  $("#rgo").onclick = () => run("Trener poprawia strategię", () => coach.reviseMacro(act, $("#rc").value));
  if (prop) {
    $("#pok").onclick = async () => { if (act && !confirm("Zastąpić obecną strategię tą propozycją?")) return; await coach.saveMacro(prop.laid); await db.setMeta("macroprop", null); note = "Strategia zapisana."; render(view); };
    $("#pno").onclick = async () => { await db.setMeta("macroprop", null); note = ""; render(view); };
    $("#prev").onclick = () => run("Trener poprawia propozycję", () => coach.reviseMacro(prop.laid, $("#pc").value));
  }
}
