// Znajomi: zaproszenie kodem/linkiem, akceptacja, przelaczniki "kto widzi mnie", karta znajomych na Starcie.
// Udostepniamy wylacznie: ranga, seria tygodni, odznaki, 1RM, rekordy biegowe i kilka ostatnich nowosci. Karta jest publikowana na serwer przez funkcje "friends".
import * as db from "./idb.js";
import * as api from "./api.js";
import * as xp from "./xp.js";
import * as badges from "./badges.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAX_MEDALS = 7;
const mmss = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(r).padStart(2, "0"); };
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* brak pamieci */ } } };
const todayIso = () => xp.iso(xp.todayDn());

// ---------------------------------------------------------------- moja karta
export async function buildCard(state) {
  const { res, bd, ws, p } = state;
  const lifts = bd.list.filter((o) => o.group === "Siła" && o.kg > 0).map((o) => ({ name: o.name, kg: o.kg }));
  const bl = bd.list.filter((o) => o.level > 0).sort((a, b) => b.level - a.level).map((o) => ({ id: o.id, name: o.name, level: o.level, glyph: o.glyph }));
  const pbs = xp.pbsOf(ws);
  const prev = await db.getMeta("fprev"), cur = { lv: Object.fromEntries(bl.map((b) => [b.id, b.level])), kg: Object.fromEntries(lifts.map((l) => [l.name, l.kg])), pb: Object.fromEntries(pbs.map((x) => [x.label, x.sec])) };
  let ev = ((await db.getMeta("fevents")) || []).filter((e) => e.at >= xp.iso(xp.todayDn() - 30));
  if (prev) { // nowosci = roznica wzgledem poprzedniego stanu
    const add = (text) => ev.unshift({ text, at: todayIso() });
    for (const b of bl) if ((prev.lv[b.id] || 0) < b.level) add(`Odznaka: ${b.name} (${badges.levelName(b.level)})`);
    for (const l of lifts) if ((prev.kg[l.name] || 0) > 0 && l.kg > prev.kg[l.name]) add(`Nowe 1RM: ${l.name.toLowerCase()} ${l.kg} kg`);
    for (const x of pbs) if (prev.pb[x.label] && x.sec < prev.pb[x.label]) add(`Nowy rekord: ${x.label} ${mmss(x.sec)}`);
    ev = ev.slice(0, 6);
  }
  if (!prev || JSON.stringify(prev) !== JSON.stringify(cur)) { await db.setMeta("fprev", cur); await db.setMeta("fevents", ev); }
  return { name: (p.display_name || "").trim() || "Znajomy", rank: res.idx, rank_name: res.rank, streak: res.streak, badges: bl, lifts, pbs, events: ev };
}
export async function publishIfNeeded(state, list) {
  if (!list || !list.friends || !list.friends.length || !navigator.onLine) return;
  const card = await buildCard(state), h = JSON.stringify(card), last = await db.getMeta("fpub");
  if (last && last.h === h && Date.now() - last.at < 12 * 3600e3) return;
  try { await api.fn("friends", { action: "publish", card }); await db.setMeta("fpub", { h, at: Date.now() }); } catch { /* sprobujemy przy nastepnym wejsciu */ }
}

// ---------------------------------------------------------------- lista z serwera (z pamiecia podreczna na offline)
async function fetchList() { const l = await api.fn("friends", { action: "list" }); await db.setMeta("flist", { at: Date.now(), l }); return l; }

// ---------------------------------------------------------------- widok karty znajomego
const medals = (b, n, size = 26) => b.slice(0, n).map((x) => `<span title="${esc(x.name)} (${esc(badges.levelName(x.level))})">${badges.medal(x.level, x.glyph, size)}</span>`).join("");
function detailHtml(c) {
  const bl = c.badges || [];
  return `<div class="fd">${bl.length ? `<div class="fdt">Odznaki</div><div class="fdm">${bl.map((x) => `<div class="fdb">${badges.medal(x.level, x.glyph, 30)}<small>${esc(x.name)}</small></div>`).join("")}</div>` : ""}
    ${(c.lifts || []).length ? `<div class="fdt">1RM (szacowane)</div>${c.lifts.map((l) => `<div class="kv"><span>${esc(l.name)}</span><b>${l.kg} kg</b></div>`).join("")}` : ""}
    ${(c.pbs || []).length ? `<div class="fdt">Rekordy biegowe</div>${c.pbs.map((x) => `<div class="kv"><span>${esc(x.label)}</span><b>${mmss(x.sec)}</b></div>`).join("")}` : ""}
    ${(c.events || []).length > 1 ? `<div class="fdt">Ostatnio</div>${c.events.map((e) => `<div class="fe" style="margin:2px 0">${esc(e.text)} <span>· ${esc(ago(e.at))}</span></div>`).join("")}` : ""}
    ${!bl.length && !(c.lifts || []).length && !(c.pbs || []).length ? '<div class="muted" style="font-size:13px">Jeszcze nic do pokazania.</div>' : ""}</div>`;
}
const ago = (iso) => { const d = xp.todayDn() - xp.dn(iso); return d <= 0 ? "dziś" : d === 1 ? "wczoraj" : d + " dni temu"; };
function friendRow(f, open) {
  const c = f.card;
  if (!f.they_share) return `<div class="fr"><div class="fh"><div class="fm"><b>${esc(f.name)}</b><small>nie udostępnia Ci swojej karty</small></div></div></div>`;
  if (!c) return `<div class="fr"><div class="fh"><div class="fm"><b>${esc(f.name)}</b><small>jeszcze nic nie opublikował(a)</small></div></div></div>`;
  const ev = (c.events || [])[0], bl = c.badges || [], more = Math.max(0, bl.length - MAX_MEDALS);
  return `<div class="fr" data-fid="${esc(f.id)}"><button class="fh fbtn" data-ft="${esc(f.id)}" aria-expanded="${open ? "true" : "false"}"><span class="fem">${badges.rankEmblem(c.rank, "on", 34)}</span><span class="fm"><b>${esc(f.name)}</b><small>${esc(c.rank_name)}</small></span><span class="fs">🔥 ${c.streak} tyg.</span><span class="chev">${open ? "▴" : "▾"}</span></button>
    ${ev ? `<div class="fe">${esc(ev.text)} <span>· ${esc(ago(ev.at))}</span></div>` : ""}
    <div class="fb">${medals(bl, MAX_MEDALS)}${more ? `<span class="plus">+${more}</span>` : ""}</div>
    ${open ? detailHtml(c) : ""}</div>`;
}
function newsOf(l) { // najswiezsza nowosc spoza mnie + liczba znajomych z nowosciami z ostatnich 3 dni
  let best = null, n = 0; const lim = xp.iso(xp.todayDn() - 3);
  for (const f of l.friends || []) { const e = f.card && (f.card.events || [])[0]; if (!e) continue; if (e.at >= lim) n++; if (!best || e.at > best.e.at) best = { f, e }; }
  return { best, n };
}

// ---------------------------------------------------------------- karta na Starcie (miedzy "Na dzis" a Trenerem AI)
export async function startHtml() {
  const cache = await db.getMeta("flist"), l = cache && cache.l;
  return `<div class="card" id="frs" data-open="${ls.get("fifty_frs") === "1" ? "1" : "0"}">${l ? startInner(l, ls.get("fifty_frs") === "1") : '<div class="muted" style="font-size:14px">Znajomi: ładuję…</div>'}</div>`;
}
function startInner(l, open, openId) {
  const n = (l.friends || []).length, req = (l.incoming || []).length, { best, n: news } = newsOf(l);
  if (!n && !req) return `<div class="fh fbtn"><div class="fm"><b style="font-size:17px">Znajomi</b><small>Zaproś znajomych i porównujcie postępy.</small></div></div><div style="margin-top:10px"><button class="btn sec sm" data-fgo="ja">Zaproś znajomego</button></div>`;
  const sub = `${n} ${n === 1 ? "znajomy" : "znajomych"}${news ? ` · ${news} ${news === 1 ? "nowość" : "nowości"}` : ""}${req ? ` · ${req} ${req === 1 ? "prośba" : "prośby"}` : ""}`;
  const line = best ? `<div class="fe" style="margin:8px 0 0"><b>${esc(best.f.name)}</b> · ${esc(best.e.text)} <span>· ${esc(ago(best.e.at))}</span></div>` : "";
  return `<button class="fh fbtn" data-ftoggle aria-expanded="${open ? "true" : "false"}"><span class="fm"><b style="font-size:17px">Znajomi</b><small>${esc(sub)}</small></span><span class="chev">${open ? "▴" : "▾"}</span></button>
    ${open ? (l.friends || []).map((f) => friendRow(f, f.id === openId)).join("") + `<div class="mutl"><button class="link" data-fgo="ja">Zarządzaj znajomymi w Ja → Znajomi</button></div>` : line}`;
}
export async function startBind(view, state, goJa) {
  const el = view.querySelector("#frs"); if (!el) return;
  let list = ((await db.getMeta("flist")) || {}).l || null, open = ls.get("fifty_frs") === "1", openId = null;
  const draw = () => { el.innerHTML = startInner(list, open, openId); };
  el.addEventListener("click", (ev) => {
    if (!list) return; const t = ev.target.closest("[data-ftoggle],[data-ft],[data-fgo]"); if (!t) return;
    if (t.dataset.fgo) return goJa && goJa();
    if (t.dataset.ft) { openId = openId === t.dataset.ft ? null : t.dataset.ft; return draw(); }
    open = !open; ls.set("fifty_frs", open ? "1" : "0"); if (!open) openId = null; draw();
  });
  if (!navigator.onLine) { if (!list) el.remove(); return; }
  try { list = await fetchList(); } catch { if (!list) el.remove(); return; }  // funkcja jeszcze niewdrozona: karta znika po cichu
  if (!document.body.contains(el)) return;
  draw(); publishIfNeeded(state, list);
}

// ---------------------------------------------------------------- Ja -> Znajomi
export const jaShell = () => `<div id="frj"><div class="card"><h2>Znajomi</h2><div class="muted">Ładuję…</div></div></div>`;
export async function jaLoad(root, toast) {
  const el = root.querySelector("#frj"); if (!el) return;
  const say = (m) => toast && toast(m);
  const act = async (body, ok) => { try { await api.fn("friends", body); if (ok) say(ok); } catch (e) { say(e.message || "Nie udało się."); } return jaLoad(root, toast); };
  let l; try { l = await fetchList(); } catch (e) { const c = await db.getMeta("flist"); if (!c) { el.innerHTML = `<div class="card"><h2>Znajomi</h2><div class="muted">${esc(navigator.onLine ? (e.message || "Funkcja znajomych jeszcze nie działa. Wdróż funkcję friends i uruchom 09_znajomi.sql (instrukcja w paczce).") : "Potrzebny internet.")}</div></div>`; return; } l = c.l; }
  const url = location.origin + location.pathname, shareTxt = (code) => `Dołącz do mnie w Fifty (balans siły i wytrzymałości). Kod znajomego: ${code}\n${url}?f=${code}`;
  el.innerHTML = `<div class="card"><h2>Zaproś znajomego</h2>
      ${(l.invites || []).map((i) => `<div class="code">${esc(i.code)}</div><div class="row2"><button class="btn sec sm" data-share="${esc(i.code)}">Udostępnij</button><button class="btn sec sm" data-rm="${esc(i.id)}">Usuń kod</button></div><small class="mut">Ważny 48 h. Po wpisaniu kodu przez znajomego zobaczysz tu prośbę do zaakceptowania.</small>`).join("")}
      <button class="btn sec" id="fnew">${(l.invites || []).length ? "Wygeneruj kolejny kod" : "Wygeneruj kod zaproszenia"}</button>
      <label for="fcode">Mam kod od znajomego</label><div class="row2"><input id="fcode" placeholder="FIFTY-XXXX" autocapitalize="characters" autocomplete="off"><button class="btn sm" id="fred" style="margin-top:0;width:auto;padding:0 18px">Dołącz</button></div></div>
    ${(l.incoming || []).length ? `<div class="card"><h2>Prośby</h2>${l.incoming.map((r) => `<div class="kv" style="align-items:center"><span><b>${esc(r.name)}</b> chce być Twoim znajomym</span></div><div class="row2"><button class="btn sm" data-acc="${esc(r.id)}" style="margin-top:6px">Akceptuj</button><button class="btn sec sm" data-rm="${esc(r.id)}" style="margin-top:6px">Odrzuć</button></div>`).join("")}</div>` : ""}
    ${(l.outgoing || []).length ? `<div class="card"><h2>Wysłane prośby</h2>${l.outgoing.map((r) => `<div class="kv" style="align-items:center"><span>${esc(r.name)} <small class="muted">· czeka na akceptację</small></span><button class="ghost" data-rm="${esc(r.id)}">Cofnij</button></div>`).join("")}</div>` : ""}
    <div class="card"><h2>Znajomi</h2>${(l.friends || []).length ? l.friends.map((f) => `<div class="tg"><div class="fm"><b>${esc(f.name)}</b><small class="mut">${f.i_share ? "widzi moją kartę" : "nie widzi mojej karty"} · ${f.they_share ? "widzę jego/jej kartę" : "nie widzę jego/jej karty"}</small></div><label class="sw" title="Czy ta osoba widzi Twoją kartę"><input type="checkbox" data-sh="${esc(f.id)}"${f.i_share ? " checked" : ""}><i></i></label><button class="ghost" data-rm="${esc(f.id)}" aria-label="Usuń znajomego">✕</button></div>`).join("") : '<div class="muted" style="font-size:14px">Na razie pusto. Wygeneruj kod i wyślij go znajomemu.</div>'}
      <small class="mut" style="display:block;margin-top:8px">Przełącznik decyduje, czy dana osoba widzi Twoją kartę: rangę, serię tygodni, odznaki, 1RM i rekordy biegowe. Treningów, wagi ani zdrowia nikt nie widzi.</small></div>`;
  el.querySelector("#fnew").onclick = () => act({ action: "create_invite" });
  el.querySelector("#fred").onclick = async () => { const v = el.querySelector("#fcode").value.trim(); if (!v) return say("Wpisz kod."); await act({ action: "redeem", code: v }, "Prośba wysłana. Znajomy musi ją zaakceptować."); };
  el.querySelectorAll("[data-share]").forEach((b) => (b.onclick = async () => { const t = shareTxt(b.dataset.share); try { if (navigator.share) { await navigator.share({ text: t }); return; } } catch { return; } try { await navigator.clipboard.writeText(t); say("Skopiowano zaproszenie"); } catch { prompt("Skopiuj zaproszenie:", t); } }));
  el.querySelectorAll("[data-acc]").forEach((b) => (b.onclick = () => act({ action: "accept", id: b.dataset.acc }, "Dodano znajomego")));
  el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { if (!confirm("Na pewno usunąć?")) return; act({ action: "remove", id: b.dataset.rm }); }));
  el.querySelectorAll("[data-sh]").forEach((b) => (b.onchange = () => act({ action: "set_share", id: b.dataset.sh, share: b.checked })));
}

// ---------------------------------------------------------------- zaproszenie z linku (?f=KOD)
export function takeInviteParam() {
  try { const u = new URL(location.href), c = u.searchParams.get("f"); if (!c) return; u.searchParams.delete("f"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); if (/^FIFTY-[A-Za-z0-9]{4}$/.test(c)) ls.set("fifty_invite", c.toUpperCase()); } catch { /* ignoruj */ }
}
export async function autoRedeem(toast) {
  const c = ls.get("fifty_invite"); if (!c || !api.getSession()) return; ls.set("fifty_invite", "");
  try { await api.fn("friends", { action: "redeem", code: c }); toast && toast("Prośba o znajomość wysłana. Poczekaj na akceptację."); } catch (e) { toast && toast(e.message || "Nie udało się użyć kodu zaproszenia."); }
}
