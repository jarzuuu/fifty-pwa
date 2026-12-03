// Trener AI: czat na stronie Start oraz karta "Trener AI" w zakladce Ja (cele, ton, pamiec).
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as coach from "./coach.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SPORTS = [["", "dowolny"], ["run", "Bieg"], ["bike", "Rower"], ["swim", "Pływanie"], ["tri", "Triathlon"], ["gym", "Siłownia"]];
const plDate = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; };
let busy = false, lastInfo = "";
// gotowe cele (jak w Streamlit): [etykieta, sport, tytul lub specyfikacja, tygodni do terminu]
const PRESETS = [["Pierwszy 5 km (bez zatrzymywania)", "run", "Ukończyć 5 km bez marszu", 8], ["Pierwsze 10 km", "run", "Ukończyć 10 km", 12], ["Pierwszy półmaraton", "run", "Ukończyć półmaraton w komfortowym tempie", 18], ["Pierwszy maraton", "run", "Ukończyć maraton", 24],
  ["Pierwszy triathlon (sprint / 1/8 IM)", "tri", "Ukończyć triathlon bez kryzysu", 16], ["Wyciskanie = 1,0 × masa ciała", "gym", ["Wyciskanie leżąc", 1.0], 24], ["Przysiad = 1,5 × masa ciała", "gym", ["Przysiad", 1.5], 32], ["Martwy ciąg = 2,0 × masa ciała", "gym", ["Martwy ciąg", 2.0], 40], ["Redukcja o 5% masy ciała", "", ["cut", 0.05], 12]];
const goalText = (spec, kg) => { if (typeof spec === "string") return spec; const [k, v] = spec; if (k === "cut") return kg ? `Zejść do ${(Math.round(kg * (1 - v) * 10) / 10).toString().replace(".", ",")} kg (−${Math.round(v * 100)}% masy ciała)` : `Redukcja o ${Math.round(v * 100)}% masy ciała`; return kg ? `${k} ${String(Math.round((v * kg) / 2.5) * 2.5).replace(".", ",")} kg` : `${k} ${String(v).replace(".", ",")} × masa ciała`; };
const latestKg = async () => { const dm = (await sync.list("daily_metrics")).filter((r) => r.weight_kg != null).sort((a, b) => (a.day < b.day ? 1 : -1)); if (dm[0]) return +dm[0].weight_kg; const p = await db.get("profiles", api.userId()); return p && +p.weight_kg || null; };
const addWeeks = (w) => { const d = new Date(Date.now() + w * 7 * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function md(t) {
  const lines = esc(t).split("\n"); let out = "", ul = false;
  for (const ln of lines) {
    const li = ln.match(/^\s*[-*•]\s+(.*)$/), f = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    if (li) { if (!ul) { out += "<ul>"; ul = true; } out += `<li>${f(li[1])}</li>`; } else { if (ul) { out += "</ul>"; ul = false; } out += ln.trim() ? `<p>${f(ln)}</p>` : ""; }
  }
  return out + (ul ? "</ul>" : "");
}
function css() {
  if (document.getElementById("tstyle")) return;
  const s = document.createElement("style"); s.id = "tstyle";
  s.textContent = `.chat{max-height:52vh;overflow:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:10px}
.msg1{padding:10px 12px;border-radius:14px;font-size:15px;line-height:1.4;max-width:92%}.msg1 p{margin:0 0 6px}.msg1 p:last-child{margin:0}.msg1 ul{margin:4px 0 4px 18px;padding:0}
.msg1.u{align-self:flex-end;background:#2C4A63}.msg1.m{align-self:flex-start;background:#2C3037}
.sendrow{display:flex;gap:8px}.sendrow input{flex:1}.sendrow button{width:84px;margin:0;height:52px}
.tinfo{font-size:12px;color:var(--mut);margin-top:8px}.tsug{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.tsug button{border:1px solid var(--line);background:none;color:var(--text);border-radius:14px;padding:6px 10px;font-size:13px}
.gl{border-top:1px solid var(--line);padding:10px 0}.gl b{display:block}.gl small{color:var(--mut)}.pri{display:inline-block;min-width:20px;text-align:center;border-radius:6px;background:var(--blue);color:#0B1620;font-weight:700;font-size:12px;margin-right:6px}
select,textarea{width:100%;border-radius:12px;border:1px solid var(--line);background:#1D2025;color:var(--text);font-size:16px;padding:10px 12px}select{height:48px}textarea{min-height:70px}`;
  document.head.appendChild(s);
}

const infoHtml = (has) => esc(lastInfo) + (has ? `${lastInfo ? " · " : ""}<a href="#" id="cx" style="color:var(--blue)">wyczyść rozmowę</a>` : "");
// ---------------- czat (Start)
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } }, lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* brak pamieci */ } };
export async function chatHtml() {
  css(); const h = await coach.getChat();
  const msgs = h.slice(-8).map((m) => `<div class="msg1 ${m.role === "user" ? "u" : "m"}">${m.role === "user" ? esc(m.content) : md(m.content)}</div>`).join("");
  const sug = h.length ? "" : `<div class="tsug">${["Jak wyglądał mój ostatni tydzień?", "Co zrobić dziś?", "Czy zdążę z celami?"].map((q) => `<button data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
  const open = lsGet("fifty_coach") === "1" || !h.length;
  return `<div class="card" id="coach"><div class="fh"><h2 style="margin:0;flex:1">Trener AI</h2>${h.length ? `<button class="link" id="chtg" aria-expanded="${open}">${open ? "Ukryj rozmowę ▴" : `Rozmowa (${h.length}) ▾`}</button>` : ""}</div><div class="chat" id="cc"${open ? "" : " hidden"} style="margin-top:10px">${msgs}</div>${sug}
    <div class="sendrow"><input id="cq" placeholder="Zapytaj trenera…" enterkeyhint="send" autocomplete="off"><button class="btn" id="cs">Wyślij</button></div>
    <div class="tinfo" id="ci">${infoHtml(h.length > 0)}</div></div>`;
}
export function bindChat(root) {
  const el = root.querySelector("#coach"); if (!el) return; const cc = el.querySelector("#cc"), inp = el.querySelector("#cq"), btn = el.querySelector("#cs"), info = el.querySelector("#ci");
  const tg = el.querySelector("#chtg"), setOpen = (o) => { cc.hidden = !o; lsSet("fifty_coach", o ? "1" : "0"); if (tg) { tg.setAttribute("aria-expanded", o); tg.textContent = o ? "Ukryj rozmowę ▴" : `Rozmowa (${cc.querySelectorAll(".msg1").length}) ▾`; } if (o) cc.scrollTop = cc.scrollHeight; };
  if (tg) tg.onclick = () => setOpen(cc.hidden);
  cc.scrollTop = cc.scrollHeight;
  const send = async (txt) => {
    txt = String(txt || "").trim(); if (!txt || busy) return;
    if (!navigator.onLine) { info.innerHTML = "Trener potrzebuje internetu."; return; }
    busy = true; btn.disabled = true; inp.value = ""; el.querySelector(".tsug")?.remove(); if (cc.hidden) setOpen(true);
    cc.insertAdjacentHTML("beforeend", `<div class="msg1 u">${esc(txt)}</div><div class="msg1 m" id="cw">Trener analizuje dane…</div>`); cc.scrollTop = cc.scrollHeight;
    try {
      const r = await coach.ask(txt); el.querySelector("#cw").outerHTML = `<div class="msg1 m">${md(r.text)}</div>`;
      lastInfo = `${r.cap ? `Zapytań dziś: ${r.used}/${r.cap}` : "Własny klucz Gemini"} · kontekst ok. ${Math.round(r.chars / 3.5 / 50) * 50} tokenów${r.applied.length ? " · 🧠 zapamiętano" : ""}`;
    } catch (e) { el.querySelector("#cw").outerHTML = `<div class="msg1 m" style="color:var(--err)">${esc(e.message || "Błąd")}</div>`; lastInfo = ""; }
    busy = false; btn.disabled = false; info.innerHTML = infoHtml(true); cc.scrollTop = cc.scrollHeight;
  };
  btn.onclick = () => send(inp.value); inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); send(inp.value); } };
  el.onclick = async (e) => { const q = e.target.closest("[data-q]"); if (q) return send(q.dataset.q);
    if (e.target.id === "cx") { e.preventDefault(); await coach.clearChat(); lastInfo = ""; const n = await chatHtml(); el.outerHTML = n; bindChat(root); } };
}

// ---------------- karta w Ja: cele, ton, pamiec
export async function settingsHtml() {
  css(); const goals = (await sync.list("goals")).filter((g) => g.status !== "done").sort((a, b) => String(a.priority || "B").localeCompare(String(b.priority || "B")) || String(a.deadline || "9").localeCompare(String(b.deadline || "9")));
  const { c } = await coach.loadCoach(), mem = c.memory || {};
  const sel = (id, v) => `<select id="${id}">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${(+v || (id === "tr" ? 3 : 2)) === n ? " selected" : ""}>${n}</option>`).join("")}</select>`;
  return `<div class="card" id="tset"><h2>Trener AI</h2>
    <div style="font-weight:600;margin-bottom:4px">Cele</div>
    ${goals.length ? goals.map((g) => `<div class="gl"><div class="row" style="align-items:center;gap:8px"><div style="flex:1"><b><span class="pri">${esc(g.priority || "B")}</span>${esc(g.title)}</b><small>${[g.sport ? (SPORTS.find((s) => s[0] === g.sport) || [0, g.sport])[1] : "", g.deadline ? "do " + plDate(g.deadline) : "", g.current_state ? "teraz: " + g.current_state : ""].filter(Boolean).map(esc).join(" · ")}</small></div>
      <button class="btn sec sm" style="width:auto;margin:0;padding:0 14px" data-gdone="${g.id}">Zrobione</button><button class="btn sec sm" style="width:auto;margin:0;padding:0 14px" data-gdel="${g.id}">✕</button></div></div>`).join("") : '<div class="muted" style="font-size:14px">Brak celów. Dodaj pierwszy, trener będzie się do nich odnosił.</div>'}
    <details class="ph" id="gpre"><summary><span style="color:var(--blue)">⚡ Gotowe cele (jedno kliknięcie)</span></summary><div class="pb"><label for="gps">Wybierz cel</label><select id="gps">${PRESETS.map((x, i) => `<option value="${i}">${esc(x[0])}</option>`).join("")}</select>
      <label for="gpd">Termin</label><input id="gpd" type="date" value="${addWeeks(PRESETS[0][3])}"><div class="muted" id="gpt" style="font-size:14px;margin:8px 0"></div><button class="btn sec sm" id="gpa">Dodaj do moich celów</button></div></details>
    <div id="gform" hidden style="margin-top:10px"><label for="gt">Cel (np. 5 km poniżej 22:00)</label><input id="gt">
      <div class="row"><div><label for="gs">Sport</label><select id="gs">${SPORTS.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></div><div><label for="gp">Priorytet</label><select id="gp"><option>A</option><option selected>B</option><option>C</option></select></div></div>
      <label for="gd">Termin</label><input id="gd" type="date"><label for="gc">Stan obecny (np. PB 22:45)</label><input id="gc">
      <button class="btn" id="gsave">Zapisz cel</button></div>
    <button class="btn sec sm" id="gadd">＋ Dodaj cel</button>
    <div style="font-weight:600;margin:16px 0 4px">Styl trenera</div>
    <div class="row"><div><label for="tr">Rygor (1-5)</label>${sel("tr", c.rigor)}</div><div><label for="th">Humor (1-5)</label>${sel("th", c.humor)}</div></div>
    <label for="tn">Co trener powinien o Tobie wiedzieć</label><textarea id="tn" placeholder="np. trenuję 5 dni w tygodniu, mam siłownię i basen, kontuzja kolana w 2024">${esc(c.notes || "")}</textarea>
    <button class="btn sec sm" id="tsv">Zapisz styl</button>
    <div style="font-weight:600;margin:16px 0 4px">Pamięć trenera</div>
    ${Object.keys(mem).length ? Object.entries(mem).map(([k, v]) => `<div class="gl"><div class="row" style="align-items:center;gap:8px"><div style="flex:1"><small>${esc(coach.MEM_KEYS[k] || k)}</small><b style="font-weight:500">${esc(v.wartosc)}</b></div><button class="btn sec sm" style="width:auto;margin:0;padding:0 14px" data-mdel="${esc(k)}">✕</button></div></div>`).join("") : '<div class="muted" style="font-size:14px">Pusto. Trener zapisuje tu tylko trwałe, pewne informacje z rozmów.</div>'}</div>`;
}
export function bindSettings(root, redraw, toast) {
  const el = root.querySelector("#tset"); if (!el) return;
  const gps = el.querySelector("#gps"), gpt = el.querySelector("#gpt"); let kg = null;
  const prev = () => { const x = PRESETS[+gps.value]; gpt.textContent = `Zapiszę: ${goalText(x[2], kg)} (priorytet B). Po dodaniu możesz zmienić priorytet i stan obecny.`; };
  latestKg().then((v) => { kg = v; prev(); }); gps.onchange = () => { el.querySelector("#gpd").value = addWeeks(PRESETS[+gps.value][3]); prev(); };
  el.querySelector("#gpa").onclick = async () => { const x = PRESETS[+gps.value], title = goalText(x[2], kg);
    if ((await sync.list("goals")).some((g) => g.status !== "done" && g.title === title)) { toast("Taki cel już masz"); return; }
    await sync.localSave("goals", { title, sport: x[1] || null, priority: "B", deadline: el.querySelector("#gpd").value || null, current_state: null, status: "active" }); toast("Cel dodany"); redraw(); };
  el.querySelector("#gadd").onclick = () => { el.querySelector("#gform").hidden = false; el.querySelector("#gadd").hidden = true; el.querySelector("#gt").focus(); };
  el.querySelector("#gsave").onclick = async () => {
    const t = el.querySelector("#gt").value.trim(); if (!t) { toast("Wpisz cel"); return; }
    await sync.localSave("goals", { title: t, sport: el.querySelector("#gs").value || null, priority: el.querySelector("#gp").value, deadline: el.querySelector("#gd").value || null, current_state: el.querySelector("#gc").value.trim() || null, status: "active" });
    toast("Cel zapisany"); redraw();
  };
  el.querySelector("#tsv").onclick = async () => { await coach.saveCoach((x) => { x.rigor = +el.querySelector("#tr").value; x.humor = +el.querySelector("#th").value; x.notes = el.querySelector("#tn").value.trim().slice(0, 1500); }); toast("Zapisano"); };
  el.onclick = async (e) => {
    const d = e.target.closest("[data-gdel]"), k = e.target.closest("[data-gdone]"), m = e.target.closest("[data-mdel]");
    if (d) { if (!confirm("Usunąć cel?")) return; await sync.localDelete("goals", d.dataset.gdel); redraw(); }
    else if (k) { const g = await db.get("goals", k.dataset.gdone); if (g) await sync.localSave("goals", { ...g, status: "done" }); redraw(); }
    else if (m) { await coach.saveCoach((x) => { delete (x.memory || {})[m.dataset.mdel]; }); redraw(); }
  };
}
