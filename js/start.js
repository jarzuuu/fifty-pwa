// Start: seria tygodni, XP i ranga, ostatnie treningi z rozwijanymi szczegolami. Wszystko liczone lokalnie.
import * as db from "./idb.js";
import * as sync from "./sync.js";
import * as api from "./api.js";
import * as xp from "./xp.js";
import * as cardio from "./cardio.js";
import * as edit from "./edit.js";
import * as trener from "./trener.js";
import * as ready from "./ready.js";
import * as detail from "./detail.js";
import * as badges from "./badges.js";
import * as other from "./other.js";
import * as friends from "./friends.js";
import * as gymcard from "./gymcard.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtN = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2))).replace(".", ",");
const plDate = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}.${m}.${y}`; };
const DAYS = ["p", "w", "ś", "c", "p", "s", "n"];
const ICON = Object.fromEntries([["gym", "assets/sport_gym.svg"], ...cardio.ORDER.map((k) => [k, `assets/sport_${k}.svg`])]);
let shown = 10;

async function profile() { return (await db.get("profiles", api.userId())) || { user_id: api.userId() }; }
// zapis ustawien XP w profilu (settings.xp): mutator dostaje kopie obiektu xp
export async function saveXp(mutator) {
  const p = await profile(); const settings = { ...(p.settings || {}) }; const x = { ...(settings.xp || {}) };
  mutator(x); settings.xp = x; return sync.localSave("profiles", { ...p, user_id: api.userId(), settings });
}

// XP + odznaki + warunki Legendy w jednym miejscu (Legenda odblokowuje sie dopiero po spelnieniu wszystkich warunkow)
async function xpState(ws, ss, p) {
  const base = { workouts: ws, sets: ss, settings: p.settings || {} }, r0 = xp.compute(base), dm = await sync.list("daily_metrics");
  const bd = badges.evaluate({ workouts: ws, sets: ss, daily: dm, profile: p, xpTotal: r0.xp, pbCount: (r0.byKind["życiówki"] || 0) > 0 ? 1 : 0 });
  return { res: bd.legend.ok ? xp.compute({ ...base, legend: true }) : r0, bd };
}
export async function render(view) {
  const [ws, ss, p] = await Promise.all([sync.list("workouts"), sync.list("workout_sets"), profile()]);
  if (!(p.settings && p.settings.xp && p.settings.xp.start_date)) { await saveXp((x) => { x.start_date = xp.iso(xp.todayDn()); }); return render(view); }
  const st = await xpState(ws, ss, p), { res } = st;
  const today = xp.todayDn(), mon = xp.monday(today);
  const byDay = new Map(); for (const w of ws) { const d = xp.dn(w.workout_date); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(w); }
  const days = DAYS.map((l, i) => { const d = mon + i, list = byDay.get(d) || [], dd = Number(xp.iso(d).slice(8));
    const cls = "day" + (list.length ? " has" : "") + (d === today ? " today" : "") + (d > today ? " fut" : "");
    return `<div class="dcol"><span>${l}</span><div class="${cls}">${list.length ? `<img src="${ICON[list[0].sport] || "assets/sport_other.svg"}" alt="">` : dd}</div></div>`; }).join("");
  const name = p.display_name ? `<h1>Cześć, ${esc(p.display_name)}</h1>` : "<h1>Start</h1>";
  view.innerHTML = `${name}
  <div class="card streak"><div class="ring"><b>${res.streak}</b><small>TYGODNI</small></div><div class="days">${days}</div></div>
  <div class="card"><div class="kv" style="align-items:center"><span style="display:flex;align-items:center;gap:10px"><span style="width:34px;height:34px;display:inline-flex">${badges.rankEmblem(res.idx, "on", 34)}</span><b style="font-size:18px">${esc(res.rank)}</b></span><b>${res.xp} XP</b></div>
    <div class="muted" style="font-size:13px;margin-top:6px">${res.next ? `Do ${esc(res.next[0])}: ${res.toNext} XP` : "Najwyższa ranga"}</div>
    <div class="kv" style="margin-top:8px"><span>Cel tygodnia</span><b>${res.weekDone}/${res.target} treningów</b></div>
    <div class="kv"><span>XP w tym tygodniu</span><b>${res.xpWeek >= 0 ? "+" : ""}${res.xpWeek}</b></div></div>
  ${ready.readyHtml(ready.metrics(await sync.list("daily_metrics"), ws), (((await db.getMeta("icu")) || {}).lastRes || {}).hrv)}
  ${ready.recHtml(await ready.todayRec(), true)}
  ${await friends.startHtml()}
  ${await trener.chatHtml()}
  <div class="card"><h2>Ostatnie treningi</h2><div id="rl"></div></div>
`;
  trener.bindChat(view); ready.bindRec(view, () => render(view)); ready.bindReady(view);
  friends.startBind(view, { ...st, ws, ss, p }, () => { try { sessionStorage.setItem("fifty_ja", "friends"); } catch { /* ignoruj */ } document.querySelector('nav button[data-t="ja"]')?.click(); });
  await drawList(view, ws, ss);
}

let zonesCache = null;
async function drawList(view, ws, ss) {
  zonesCache = await detail.zonesNow();
  const ints = await sync.list("workout_intervals");
  const sorted = ws.slice().sort((a, b) => ((b.started_at || b.workout_date + "T00") > (a.started_at || a.workout_date + "T00") ? 1 : -1)).sort((a, b) => (b.workout_date > a.workout_date ? 1 : b.workout_date < a.workout_date ? -1 : 0));
  const setsBy = new Map(); for (const s of ss) { if (!setsBy.has(s.workout_id)) setsBy.set(s.workout_id, []); setsBy.get(s.workout_id).push(s); }
  const intBy = new Map(); for (const i of ints) { if (!intBy.has(i.workout_id)) intBy.set(i.workout_id, []); intBy.get(i.workout_id).push(i); }
  const head = (w) => {
    if (w.sport === "gym") { const l = setsBy.get(w.id) || []; return `Siłownia · ${new Set(l.map((x) => x.exercise)).size} ćw. · ${l.length} serii${w.duration_min ? " · " + Math.round(w.duration_min) + " min" : ""}`; }
    const parts = [(other.nameOf(w) || cardio.sportName(w.sport)) + (w.sub_type === "interwaly" ? " (interwały)" : "") + (w.category === "zawody" ? " 🏁 " + (w.race_name || "zawody") : w.category === "rekreacja" ? " · rekreacja" : "")];
    if (w.distance_km) parts.push(fmtN(Number(w.distance_km)) + " km");
    if (w.duration_min) parts.push(w.duration_min < 1 && w.details && w.details.sec ? String(w.details.sec.toFixed(2)).replace(".", ",") + " s" : cardio.fmtDur(w.duration_min * 60));
    const mt = other.metricText(w); if (mt) parts.push(mt);
    return parts.join(" · ");
  };
  const allSets = [...setsBy.values()].flat();
  const body = (w) => {
    let h = "";
    if (w.sport === "gym") {
      const l = setsBy.get(w.id) || [];
      h += gymcard.html(gymcard.compute(w, l, ws, allSets), null, "Siłownia");
      const by = new Map(); for (const s of l.slice().sort((a, b) => a.ex_order - b.ex_order || a.set_no - b.set_no)) { if (!by.has(s.exercise)) by.set(s.exercise, []); by.get(s.exercise).push(s); }
      for (const [ex, l2] of by) h += `<div class="dx"><b>${esc(ex)}</b><span>${l2.map((s) => (gymcard.isTimed(ex) ? `${s.reps} s` : `${fmtN(Number(s.weight_kg) || 0)}×${s.reps}`)).join(" · ")}</span></div>`;
    } else {
      const p = cardio.paceText(w.sport, w.distance_km * 1000, w.duration_min * 60); if (p) h += `<div class="dx"><b>Tempo średnie</b><span>${esc(p)}</span></div>`;
      for (const i of (intBy.get(w.id) || []).slice().sort((a, b) => a.seq - b.seq)) {
        const lab = { warmup: "Rozgrzewka", work: "Odcinek", cooldown: "Schłodzenie", swim: "Pływanie", t1: "T1", bike: "Rower", t2: "T2", run: "Bieg" }[i.kind] || i.kind;
        const dist = i.distance_m ? (i.distance_m >= 1000 ? fmtN(i.distance_m / 1000) + " km" : fmtN(Number(i.distance_m)) + " m") : "", t = i.duration_s ? cardio.fmtDur(i.duration_s) : "", pc = i.pace_s_km ? cardio.fmtDur(i.pace_s_km) + "/km" : "";
        h += `<div class="dx"><b>${lab}</b><span>${[dist, t, pc, i.rest_s ? "przerwa " + i.rest_s + " s" : ""].filter(Boolean).join(" · ")}</span></div>`;
      }
    }
    if (w.category === "zawody" && w.race_dist) h += `<div class="dx"><b>Format</b><span>${esc(w.race_dist)}</span></div>`;
    if (w.avg_hr) h += `<div class="dx"><b>Tętno śr.</b><span>${w.avg_hr} bpm</span></div>`;
    if (w.rpe) h += `<div class="dx"><b>RPE</b><span>${w.rpe}</span></div>`;
    if (w.calories) h += `<div class="dx"><b>Kalorie</b><span>${w.calories} kcal</span></div>`;
    if (w.notes) h += `<div class="dx"><b>Notatka</b><span>${esc(w.notes)}</span></div>`;
    if (w.details && w.details.det && w.details.det.v >= 2) h += `<div class="det">${detail.html(w, zonesCache)}${w.details.det.v < 4 && detail.canFetch(w) ? `<button class="btn sec sm" data-det="${w.id}">Przelicz szczegóły (poprawione najlepsze odcinki)</button><div class="msg"></div>` : ""}</div>`;
    else if (detail.canFetch(w)) h += `<div class="det"><button class="btn sec sm" data-det="${w.id}">Pokaż szczegóły z Intervals</button><div class="msg"></div></div>`;
    return h + `<div class="row" style="gap:10px"><button class="btn sec sm" data-edit="${w.id}">Edytuj (data, charakter, serie)</button><button class="btn sec sm" data-del="${w.id}">Usuń trening</button></div>`;
  };
  const el = view.querySelector("#rl");
  el.innerHTML = sorted.length ? sorted.slice(0, shown).map((w) => `<details class="wk"><summary><img src="${ICON[w.sport] || "assets/sport_other.svg"}" alt=""><span><b>${plDate(w.workout_date)}</b><small>${esc(head(w))}</small></span></summary><div class="wb">${body(w)}</div></details>`).join("")
    + (sorted.length > shown ? `<button class="btn sec sm" data-more>Pokaż więcej (${sorted.length - shown})</button>` : "") : '<div class="muted">Jeszcze nic. Zacznij w zakładce Rejestruj.</div>';
  el.onclick = async (e) => {
    if (e.target.closest("[data-more]")) { shown += 10; return drawList(view, ws, ss); }
    const dt = e.target.closest("[data-det]"); if (dt) { const w = ws.find((x) => x.id === dt.dataset.det), box = dt.closest(".det"), msg = box.querySelector(".msg"); dt.disabled = true; msg.textContent = "Pobieram…";
      try { await detail.fetchDetail(w); box.innerHTML = detail.html(w, zonesCache); } catch (er) { msg.textContent = er.message || "Nie udało się."; dt.disabled = false; } return; }
    const ed = e.target.closest("[data-edit]"); if (ed) { const w = ws.find((x) => x.id === ed.dataset.edit); if (w) edit.openEdit(w, () => render(view), ss.filter((x) => x.workout_id === w.id && !x.deleted_at)); return; }
    const d = e.target.closest("[data-del]"); if (d && confirm("Usunąć ten trening?")) { await sync.deleteWorkout(d.dataset.del); render(view); }
  };
}

// ---- karta "Motywacja" w zakladce Ja
export async function motivationHtml() {
  const p = await profile(), { res } = await xpState(await sync.list("workouts"), await sync.list("workout_sets"), p);
  const mon = xp.iso(xp.monday(xp.todayDn())), ex = ((p.settings && p.settings.xp && p.settings.xp.excused) || []).includes(mon);
  return `<div class="card" id="mot"><h2>Motywacja</h2>
    <div class="kv"><span>Cel tygodniowy (treningi)</span><span class="num rs"><button data-t="-1">−</button><input value="${res.target}" readonly><button data-t="1">＋</button></span></div>
    <div class="kv"><span>Ten tydzień jako wolny<br><small class="muted">choroba, podróż: bez kary, seria zamrożona</small></span><button class="btn sec sm" style="width:auto;margin:0;padding:0 16px" data-ex>${ex ? "Cofnij" : "Oznacz"}</button></div>
    <div class="kv"><span>XP liczone od</span><b>${plDate(res.start)}</b></div></div>`;
}
// ---- karta "Rangi": drabina od Legendy (gora) w dol, bieżaca ranga, punkty do nastepnej, zasady XP
export async function ranksHtml() {
  const p = await profile(), { res, bd } = await xpState(await sync.list("workouts"), await sync.list("workout_sets"), p);
  const lad = xp.RANKS.map(([n, th], i) => ({ n, th, i })).reverse(), last = xp.RANKS.length - 1;
  const rows = lad.map((r) => { const cur = r.i === res.idx, done = r.i < res.idx, st = cur || done ? "on" : "locked", legend = r.i === last;
    const req = legend && res.idx < last ? `<div style="margin:2px 0 6px 52px">${bd.legend.reqs.map((q) => `<div style="font-size:12.5px;color:${q.ok ? "#4ade80" : "var(--mut,#9aa5b1)"}">${q.ok ? "✓" : "○"} ${esc(q.label)}${!q.ok && q.hint ? ` <small>(${esc(q.hint)})</small>` : ""}</div>`).join("")}</div>` : "";
    return `<div class="rk-row${cur ? " cur" : ""}"><span class="rk-e">${badges.rankEmblem(r.i, st)}</span><span style="flex:1;${st === "locked" ? "opacity:.6" : ""}"><b>${esc(r.n)}</b>${cur ? ' <small class="muted">· Twoja ranga</small>' : ""}</span><b style="${st === "locked" ? "opacity:.6" : ""}">${r.th.toLocaleString("pl-PL")} XP</b></div>${req}`; }).join("");
  const P = xp.P, ev = res.events.slice(0, 8).map((e) => `<div class="dx"><b>${plDate(e.date)}</b><span>${esc(e.label)} · ${e.pts > 0 ? "+" : ""}${e.pts} XP</span></div>`).join("");
  return `<div class="card" id="rk"><h2>Rangi</h2>
    <div class="kv"><span>Twoja ranga</span><b>${esc(res.rank)} · ${res.xp} XP</b></div>
    <div class="xpbar" style="margin:6px 0"><i style="width:${Math.round(res.frac * 100)}%"></i></div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">${res.next ? `Do rangi ${esc(res.next[0])}: ${res.toNext} XP${res.next[0] === "Legenda" && !bd.legend.ok ? " i spełnienie warunków poniżej" : ""}` : "Najwyższa ranga"}</div>
    ${rows}
    <details style="margin-top:12px"><summary><b>Jak zdobywać punkty</b></summary><div class="muted" style="font-size:13px;line-height:1.5;margin-top:6px">
      • ${P.workout} XP za trening (maks. ${P.perDay} dziennie), rekreacja nie liczy się.<br>• Do ${P.weekGoal} XP za cel tygodnia, +${P.streakStep} XP za każdy tydzień serii (maks. +${P.streakStep * P.streakMax}).<br>• Życiówka na 5K, 10K, półmaratonie, maratonie i nowe 1RM: +${P.pb} XP (1RM raz na ${P.pbCool} dni na ćwiczenie).<br>• Tydzień bez treningu: −${P.penalties.join(", −")} XP (kolejne z rzędu); kara nie zrzuca poniżej zdobytej rangi. Tydzień oznaczony jako wolny nie karze.<br>• Treningi sprzed założenia konta (wczytana historia) dają łącznie maksymalnie ${P.histCap} XP, czyli dokładnie rangę Weteran.<br>• Odznaki nie dają XP; liczą się też z historii i są potrzebne do Legendy.</div></details>
    ${ev ? `<h3 style="margin:14px 0 4px">Ostatnie punkty</h3>${ev}` : ""}</div>
  ${badgesHtml(bd)}`;
}
function badgesHtml(bd) {
  const groups = []; for (const b of bd.list) { let g = groups.find((x) => x.n === b.group); if (!g) groups.push((g = { n: b.group, items: [] })); g.items.push(b); }
  const row = (b) => { const nxt = b.level < 3 ? (b.tiers ? b.tiers[b.level] : null) : null, frac = b.tiers ? (nxt ? Math.min(1, b.value / nxt) : 1) : b.level / 3;
    const goal = b.level >= 3 ? "złoto zdobyte" : b.tiers ? `do ${badges.levelTo(b.level + 1)}: ${b.fmtT ? b.fmtT(nxt) : nxt}` : `do ${badges.levelTo(b.level + 1)}: ${b.steps[b.level]}`;
    return `<div class="bd-row"><span class="bd-m">${badges.medal(b.level, b.glyph)}</span><div style="flex:1;min-width:0"><div class="kv" style="padding:0"><b>${esc(b.name)}</b><span class="muted" style="font-size:12px">${b.level ? esc(badges.levelName(b.level)) : "–"}</span></div>
      <div class="muted" style="font-size:12.5px">${esc(b.fmt(b.value))}${b.need ? ` · ${esc(b.need)}` : ""}</div><div class="xpbar" style="height:6px;margin:4px 0"><i style="width:${Math.round(frac * 100)}%"></i></div><div class="muted" style="font-size:12px">${esc(goal)}</div></div></div>`; };
  const once = `<div class="bd-once">${bd.once.map((o) => `<span class="${o.done ? "on" : ""}">${badges.medal(o.done ? 3 : 0, "star", 26)}${esc(o.name)}</span>`).join("")}</div>`;
  return `<div class="card" id="bd"><h2>Odznaki</h2>${bd.sexKnown ? "" : '<div class="muted" style="font-size:12.5px;margin-bottom:8px">Progi siły zależą od płci: ustaw ją w Ja → Profil (do tego czasu użyte progi męskie).</div>'}
    ${groups.map((g) => `<h3 style="margin:14px 0 6px">${esc(g.n)}</h3>${g.items.map(row).join("")}`).join("")}<h3 style="margin:14px 0 6px">Pierwsze kroki</h3>${once}</div>`;
}
export function bindMotivation(root, redraw) {
  const el = root.querySelector("#mot"); if (!el) return;
  el.onclick = async (e) => {
    const t = e.target.closest("[data-t]"), x = e.target.closest("[data-ex]"); if (!t && !x) return;
    const mon = xp.iso(xp.monday(xp.todayDn()));
    if (t) await saveXp((s) => { const cur = xp.targetFor({ xp: s }, xp.monday(xp.todayDn())); const v = Math.max(1, Math.min(14, cur + Number(t.dataset.t)));
      s.targets = (s.targets || []).filter((a) => a.from !== mon); s.targets.push({ from: mon, value: v }); });
    else await saveXp((s) => { const l = new Set(s.excused || []); l.has(mon) ? l.delete(mon) : l.add(mon); s.excused = [...l]; });
    redraw();
  };
}
