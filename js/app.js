import * as api from "./api.js";
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as rj from "./rejestruj.js";
import * as friends from "./friends.js";
import * as start from "./start.js";
import * as aia from "./aiaccess.js";
import * as postepy from "./postepy.js";
import * as trener from "./trener.js";
import * as plany from "./plany.js";
import * as wyd from "./wydolnosc.js";
import * as zdr from "./zdrowie.js";
import * as importer from "./importer.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const I = {
  start: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  plany: '<path d="M4 5h16v16H4z M4 10h16 M9 3v4 M15 3v4"/>',
  rejestruj: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8 M8 12h8"/>',
  postepy: '<path d="M3 17l6-6 4 4 8-8 M15 7h6v6"/>',
  ja: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
};
const TABS = [["start", "Start"], ["plany", "Plany"], ["rejestruj", "Rejestruj"], ["postepy", "Postępy"], ["ja", "Ja"]];
let tab = TABS.some((t) => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : "start";
let swVersion = "?", swMissing = [];

// ---------------------------------------------------------------- service worker + aktualizacje
async function showBanner(worker) {
  if ($("#upd")) return;
  // brak trwajacego treningu -> aktualizuj od razu, bez klikania (dane sa w pamieci telefonu, nic nie ginie)
  try { if (!(await db.getMeta("active")) && !(await db.getMeta("cardio"))) { worker.postMessage({ type: "SKIP_WAITING" }); return; } } catch (e) {}
  const b = document.createElement("div"); b.className = "banner"; b.id = "upd";
  b.innerHTML = '<span>Dostępna nowa wersja</span><button>Odśwież</button>';
  b.querySelector("button").onclick = () => { worker.postMessage({ type: "SKIP_WAITING" }); b.querySelector("button").textContent = "…"; };
  document.body.appendChild(b);
}
let swReg = null;
async function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const hadController = !!navigator.serviceWorker.controller;
    swReg = await navigator.serviceWorker.register("./sw.js");
    if (swReg.waiting && navigator.serviceWorker.controller) showBanner(swReg.waiting);
    swReg.addEventListener("updatefound", () => {
      const w = swReg.installing; if (!w) return;
      w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) showBanner(w); });
    });
    let reloaded = false;                       // przeladuj tylko przy AKTUALIZACJI (nie przy pierwszej instalacji)
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloaded || !hadController) return; reloaded = true; location.reload(); });
    const check = () => swReg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    setInterval(check, 30 * 60 * 1000);
    getVersion().then((v) => { swVersion = v.v || v; swMissing = v.missing || []; diag(); });
  } catch (e) { /* bez SW aplikacja dziala tylko online */ }
}
function getVersion() {
  return new Promise(async (res) => {
    try {
      const reg = await navigator.serviceWorker.ready, w = reg.active; if (!w) return res({ v: "brak", missing: [] });
      const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); w.postMessage({ type: "GET_VERSION" }, [ch.port2]);
      setTimeout(() => res({ v: "?", missing: [] }), 2000);
    } catch (e) { res({ v: "?", missing: [] }); }
  });
}

// ---------------------------------------------------------------- pomocnicze UI
async function autoImport() {                         // raz dziennie dociaga ostatnie dni z Intervals (jesli wlaczone)
  setTimeout(async () => { try { const r = await importer.autoSync(); if (r && (r.new || r.merged)) { toast(`Intervals: ${r.new} nowych, ${r.merged} uzupełnionych`); if (typeof renderTab === "function") renderTab(); } } catch (e) {} }, 4000);
}
function toast(msg) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function chipInfo() {
  const s = sync.state;
  if (s.syncing) return ["sync", "Synchronizacja…"];
  const off = !navigator.onLine || s.online === false;
  if (off) return ["off", "Offline" + (s.pending ? ` · do wysłania: ${s.pending}` : "")];
  if (s.pending || s.failed) return [s.error ? "err" : "wait", `Do wysłania: ${s.pending + s.failed}`];
  if (s.error) return ["err", "Błąd synchronizacji"];
  if (s.lastOk) return ["ok", "Zsynchronizowano " + new Date(s.lastOk).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })];
  return ["ok", "Online"];
}
function paintChip() { const c = $("#chip"); if (!c) return; const [k, t] = chipInfo(); c.className = "chip " + k; c.innerHTML = `<i></i>${esc(t)}`; }
const num = (v) => { v = String(v ?? "").replace(",", ".").trim(); if (v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const int = (v) => { const n = num(v); return n === null ? null : Math.round(n); };

// ---------------------------------------------------------------- ekran logowania
function showAuth(mode = "in", note = "") {
  $("#app").innerHTML = `<div class="auth">
    <img class="logo" src="assets/logo.svg" alt=""><img class="napis" src="assets/napis.svg" alt="Fifty">
    <div class="tag">Balans w każdym ruchu</div>
    <div class="tabs"><button data-m="in" class="${mode === "in" ? "on" : ""}">Zaloguj</button><button data-m="up" class="${mode === "up" ? "on" : ""}">Załóż konto</button></div>
    <form class="card" id="af" style="width:100%" autocomplete="on">
      <label for="em">E-mail</label><input id="em" type="email" inputmode="email" autocomplete="username" required>
      <label for="pw">Hasło</label><input id="pw" type="password" autocomplete="${mode === "in" ? "current-password" : "new-password"}" required minlength="6">
      <button class="btn" id="ab">${mode === "in" ? "Zaloguj" : "Załóż konto"}</button>
      <div class="msg ${note && note.ok ? "ok" : ""}" id="am">${esc(note && note.t || "")}</div>
      ${mode === "in" ? '<button type="button" class="link" id="fp">Nie pamiętam hasła</button>' : ""}
    </form></div>`;
  const fp = document.querySelector("#fp");
  if (fp) fp.onclick = async () => { const email = $("#em").value.trim(), msg = $("#am"); msg.className = "msg";
    if (!email) { msg.textContent = "Wpisz swój e-mail, a wyślemy link do ustawienia nowego hasła."; return; }
    fp.disabled = true; try { await api.recover(email); msg.className = "msg ok"; msg.textContent = "Jeśli konto istnieje, wysłaliśmy e-mail z linkiem. Sprawdź też folder ze spamem."; } catch (e) { msg.textContent = e.message; } fp.disabled = false; };
  document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showAuth(b.dataset.m)));
  $("#af").onsubmit = async (ev) => {
    ev.preventDefault();
    const email = $("#em").value.trim(), pw = $("#pw").value, btn = $("#ab"), msg = $("#am");
    btn.disabled = true; msg.className = "msg"; msg.textContent = "";
    try {
      if (mode === "up") {
        const r = await api.signUp(email, pw);
        if (r.confirm) { showAuth("in", { ok: true, t: "Konto utworzone. Potwierdź adres e-mail, potem zaloguj się." }); return; }
      } else await api.signIn(email, pw);
      await afterLogin();
    } catch (e) { msg.textContent = e.message; btn.disabled = false; }
  };
}
function showReset(r) {
  $("#app").innerHTML = `<div class="auth"><img class="logo" src="assets/logo.svg" alt=""><img class="napis" src="assets/napis.svg" alt="Fifty"><div class="tag">Nowe hasło</div>
    <form class="card" id="rf" style="width:100%"><label for="np">Nowe hasło (min. 6 znaków)</label><input id="np" type="password" autocomplete="new-password" required minlength="6"><label for="np2">Powtórz hasło</label><input id="np2" type="password" autocomplete="new-password" required minlength="6">
    <button class="btn" id="rb">Ustaw hasło i zaloguj</button><div class="msg" id="rm"></div></form></div>`;
  $("#rf").onsubmit = async (ev) => { ev.preventDefault(); const msg = $("#rm"), b = $("#rb"); if ($("#np").value !== $("#np2").value) { msg.textContent = "Hasła nie są takie same."; return; }
    b.disabled = true; try { await api.finishRecovery(r, $("#np").value); await afterLogin(); } catch (e) { msg.textContent = e.message; b.disabled = false; } };
}
async function afterLogin() {
  const uid = api.userId();
  const prev = await db.getMeta("uid");
  if (prev && prev !== uid) await db.wipe();            // inny uzytkownik na tym telefonie: czyste dane
  await db.setMeta("uid", uid);
  await showMain(); sync.start(); autoImport();
}

// ---------------------------------------------------------------- ekran glowny
async function showMain() {
  $("#app").innerHTML = `<div class="top"><div class="brand"><img class="bl" src="assets/logo.svg" alt=""><div><img class="bn" src="assets/napis.svg" alt="Fifty"><div class="bt">Balans w każdym ruchu</div></div></div><div id="chip" class="chip"><i></i></div></div>
    <main id="view"></main>
    <div id="bar" class="bar" hidden></div>
    <nav><div class="in">${TABS.map(([k, n]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}"><svg viewBox="0 0 24 24">${I[k]}</svg>${n}</button>`).join("")}</div></nav>`;
  document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => go(b.dataset.t)));
  paintChip(); await rj.init(go); rj.mountBar(go); await renderTab(); friends.autoRedeem(toast);
}
async function go(t) {
  tab = t; history.replaceState(null, "", "#" + t);
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
  await renderTab(); scrollTo(0, 0);
}
async function renderTab() {
  const v = $("#view"); if (!v) return;
  if (tab === "ja") return renderJa(v);
  if (tab === "rejestruj") return rj.render(v);
  if (tab === "start") return start.render(v);
  if (tab === "postepy") return postepy.render(v);
  if (tab === "plany") return plany.render(v);
  const soon = { start: ["Start", "Tu pojawi się seria tygodni, ostatnie treningi i „Na dziś”. (etap 5)"],
    plany: ["Plany", "Plan tygodnia, strategia i Trener AI. (etap 8)"],
    rejestruj: ["Rejestruj", "Siłownia, bieg, rower, pływanie: także bez internetu. (etapy 3–4)"],
    postepy: ["Postępy", "Wykresy, rekordy i historia. (etap 6)"] }[tab];
  const p = await db.get("profiles", api.userId());
  const hello = tab === "start" && p && p.display_name ? `<h1>Cześć, ${esc(p.display_name)}</h1>` : `<h1>${soon[0]}</h1>`;
  v.innerHTML = `${hello}<div class="card soon">${esc(soon[1])}<br><br>Szkielet działa. Aplikacja uruchamia się też bez internetu.</div>`;
}

// ---------------------------------------------------------------- Ja
const LK_HTML = `<h2>Eksperyment</h2><div class="kv"><span>Przerwa na ekranie blokady i pasku powiadomień<br><small class="muted">odtwarza cichy dźwięk, żeby Android pokazał kontrolki; ▶▶ = zaznacz następną serię ✓</small></span><button class="btn sec sm" style="width:auto;margin:0;padding:0 16px" id="lkb">${(await db.getMeta("lockscreen")) ? "Wyłącz" : "Włącz"}</button></div>`;
let jaSub = "profil";
const JA_TABS = [["profil", "Profil"], ["rangi", "Rangi"], ["wyd", "Wydolność"], ["zdr", "Zdrowie"], ["tren", "Trener"], ["zn", "Znajomi"], ["konto", "Konto"]];
async function renderJa(v) {
  try { if (sessionStorage.getItem("fifty_ja") === "friends") { jaSub = "zn"; sessionStorage.removeItem("fifty_ja"); } } catch { /* ignoruj */ }
  const uid = api.userId(), p = (await db.get("profiles", uid)) || {}, bd = wyd.bodyOf(p);
  const val = (x) => esc(x ?? "");
  const pane = (k, html) => `<div id="j_${k}"${jaSub === k ? "" : " hidden"}>${html}</div>`;
  v.innerHTML = `<h1>Ja</h1><div class="seg scroll" id="jsub">${JA_TABS.map(([k, n]) => `<button data-k="${k}" class="${jaSub === k ? "on" : ""}">${n}</button>`).join("")}</div>
  ${pane("profil", `<form class="card" id="pf"><h2>Profil</h2>
    <label for="dn">Imię / nick</label><input id="dn" value="${val(p.display_name)}" autocomplete="nickname">
    <div class="row"><div><label for="hc">Wzrost (cm)</label><input id="hc" inputmode="decimal" value="${val(p.height_cm)}"></div>
    <div><label for="wk">Waga (kg)</label><input id="wk" inputmode="decimal" value="${val(p.weight_kg)}"></div></div>
    <div class="row"><div><label for="by">Rok urodzenia</label><input id="by" inputmode="numeric" value="${val(p.birth_year)}"></div>
    <div><label for="sx">Płeć (do wzoru BMR)</label><select id="sx"><option value="M"${bd.sex !== "K" ? " selected" : ""}>Mężczyzna</option><option value="K"${bd.sex === "K" ? " selected" : ""}>Kobieta</option></select></div></div>
    <label for="bf">Tkanka tłuszczowa (% BF, opcjonalnie)</label><input id="bf" inputmode="decimal" value="${val(bd.bf)}" placeholder="np. 15">
    <button class="btn">Zapisz</button></form>
  ${await wyd.bodyHtml()}
  ${await start.motivationHtml()}`)}
  ${pane("rangi", "")}
  ${pane("wyd", "")}${pane("zdr", "")}
  ${pane("tren", aia.html() + await trener.settingsHtml())}
  ${pane("zn", friends.jaShell())}
  ${pane("konto", `${await importer.cardHtml()}
  <div class="card"><h2>Konto</h2><div class="kv"><span>E-mail</span><b>${esc(api.getSession()?.user?.email)}</b></div>
    <button class="btn sec" id="lo">Wyloguj</button></div>
  <div class="card" id="lk">${LK_HTML}</div>
  <div class="card" id="diag"></div>`)}`;
  wyd.ensureUi();
  const show = async (k) => { jaSub = k; v.querySelectorAll("#jsub button").forEach((x) => x.classList.toggle("on", x.dataset.k === k)); JA_TABS.forEach(([t]) => { const e = v.querySelector("#j_" + t); if (e) e.hidden = t !== k; });
    if (k === "tren") aia.load(v, toast); if (k === "zn") friends.jaLoad(v, toast); if (k === "rangi") v.querySelector("#j_rangi").innerHTML = await start.ranksHtml(); if (k === "wyd") await wyd.render(v.querySelector("#j_wyd"), toast); if (k === "zdr") await zdr.render(v.querySelector("#j_zdr"), toast); };
  v.querySelectorAll("#jsub button").forEach((b) => (b.onclick = () => show(b.dataset.k))); if (["wyd", "zdr", "rangi", "tren", "zn"].includes(jaSub)) show(jaSub);
  start.bindMotivation(v, () => renderJa(v)); trener.bindSettings(v, () => renderJa(v), toast); importer.bindCard($("#imp"), toast);
  $("#lkb").onclick = async () => { const on = !(await db.getMeta("lockscreen")); await db.setMeta("lockscreen", on); rj.setLock(on); renderJa(v); };
  $("#pf").onsubmit = async (ev) => {
    ev.preventDefault();
    const fresh = (await db.get("profiles", uid)) || p, bf = num($("#bf").value);
    await sync.localSave("profiles", { ...fresh, user_id: uid, display_name: $("#dn").value.trim() || null, height_cm: num($("#hc").value),
      weight_kg: num($("#wk").value), birth_year: int($("#by").value), settings: { ...(fresh.settings || {}), body: { ...wyd.bodyOf(fresh), sex: $("#sx").value, bf: bf > 0 ? bf : null } } });
    renderJa(v);
    toast(navigator.onLine ? "Zapisano" : "Zapisano. Wyślę po powrocie internetu");
  };
  $("#lo").onclick = async () => {
    await sync.refreshCounts();
    const n = sync.state.pending + sync.state.failed;
    if (n && !confirm(`Masz ${n} niewysłanych zmian. Wylogowanie je usunie. Wylogować?`)) return;
    await api.signOut(); await db.wipe(); showAuth();
  };
  diag();
}
async function diag() {
  const d = $("#diag"); if (!d) return;
  await sync.refreshCounts();
  const s = sync.state, standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const persisted = (await navigator.storage?.persisted?.()) ? "tak" : "nie";
  const rows = [["Wersja aplikacji", swVersion], ["Zainstalowana jako aplikacja", standalone ? "tak" : "nie (otwarta w przeglądarce)"],
    ["Praca offline", navigator.serviceWorker?.controller ? "gotowa" : "niegotowa"], ["Trwały zapis danych", persisted],
    ["Ostatnia synchronizacja", s.lastOk ? new Date(s.lastOk).toLocaleString("pl-PL") : "jeszcze nie"],
    ["Do wysłania", s.pending], ["Odrzucone przez serwer", s.failed]];
  if (swMissing.length) rows.push(["Brakujące pliki w repozytorium", swMissing.join(", ")]);
  if (s.error) rows.push(["Ostatni błąd", s.error]);
  d.innerHTML = `<h2>Diagnostyka</h2>${rows.map(([k, x]) => `<div class="kv"><span>${k}</span><b>${esc(x)}</b></div>`).join("")}
    <button class="btn sec" id="sn">Synchronizuj teraz</button><button class="btn sec" id="up">Sprawdź aktualizację</button>`;
  $("#sn").onclick = () => { sync.syncNow(); toast("Synchronizuję…"); };
  $("#up").onclick = async () => { try { await swReg?.update(); toast("Sprawdzone"); } catch (e) { toast("Brak połączenia"); } };
}
sync.bus.addEventListener("change", () => { paintChip(); diag(); });
window.addEventListener("online", paintChip); window.addEventListener("offline", paintChip);
window.addEventListener("fifty:loggedout", async () => { await db.wipe(); showAuth("in", { t: "Sesja wygasła. Zaloguj się ponownie." }); });

// ---------------------------------------------------------------- start
(async function boot() {
  registerSW();
  try { await db.open(); } catch (e) { $("#app").innerHTML = '<div class="auth"><div class="msg">Nie można otworzyć pamięci aplikacji. Wyłącz tryb prywatny przeglądarki.</div></div>'; return; }
  try { navigator.storage?.persist?.(); } catch (e) {}
  friends.takeInviteParam();
  const rec = api.takeRecovery(); if (rec) { showReset(rec); return; }
  if (api.getSession()) { await showMain(); sync.start(); autoImport(); } else showAuth();
})();
