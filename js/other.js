// Własny sport: dowolna dyscyplina (boks, joga, skok w dal...) z wyborem, co mierzysz. Wpis idzie do XP/serii jak inne treningi.
import * as sync from "./sync.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { v = String(v ?? "").replace(",", ".").trim(); const n = Number(v); return v === "" || !Number.isFinite(n) ? 0 : n; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const PRESETS = ["Boks", "Sztuki walki", "Joga", "Pilates", "Rozciąganie", "Wspinaczka", "Crossfit", "Taniec", "Tenis", "Piłka nożna", "Siatkówka", "Koszykówka", "Narty", "Łyżwy", "Skok w dal", "Skok wzwyż", "Rzut oszczepem", "Pchnięcie kulą", "Sprint (lekkoatletyka)"];
const METRICS = [["none", "Nic"], ["dist", "Dystans"], ["reps", "Powtórzenia"], ["score", "Wynik"]];
export const nameOf = (w) => (w && w.sport === "other" && w.details && w.details.name) || null;
export const metricText = (w) => { const m = w && w.details && w.details.metric; if (!m || !(m.val > 0)) return ""; const v = (+m.val.toFixed(2)).toString().replace(".", ","); return m.kind === "reps" ? `${v} powt.` : m.kind === "score" ? `${v}${m.unit ? " " + m.unit : ""}` : ""; };

export async function start(rootEl, exit) {
  const used = [...new Set((await sync.list("workouts")).map(nameOf).filter(Boolean))];
  const names = [...new Set([...used, ...PRESETS])]; let cat = "trening", metric = "none", rpe = null;
  const draw = (keep = {}) => {
    rootEl.innerHTML = `<div class="sbar" style="margin-bottom:8px"><b style="font-size:20px">Własny sport</b><button class="ghost" id="ox">Wróć</button></div>
    <div class="card"><label for="on">Nazwa sportu</label><input id="on" list="onl" value="${esc(keep.on ?? "")}" placeholder="np. Boks, Joga, Skok w dal" autocomplete="off"><datalist id="onl">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      <div class="row"><div><label for="od">Data</label><input id="od" type="date" value="${esc(keep.od || today())}"></div><div><label for="ot">Czas (min)</label><input id="ot" inputmode="decimal" value="${esc(keep.ot ?? "")}" placeholder="np. 60"></div></div>
      <label>Charakter</label><div class="seg full">${[["rekreacja", "Rekreacja"], ["trening", "Trening"], ["zawody", "Zawody"]].map(([k, n]) => `<button data-cat="${k}" class="${cat === k ? "on" : ""}">${n}</button>`).join("")}</div>
      ${cat === "zawody" ? `<label for="orn">Nazwa zawodów</label><input id="orn" value="${esc(keep.orn ?? "")}" placeholder="np. Turniej klubowy"><label for="orf">Konkurencja / wynik opisowo</label><input id="orf" value="${esc(keep.orf ?? "")}" placeholder="np. 2. miejsce">` : ""}
      <label>Co mierzysz?</label><div class="seg full">${METRICS.map(([k, n]) => `<button data-m="${k}" class="${metric === k ? "on" : ""}">${n}</button>`).join("")}</div>
      ${metric === "dist" ? `<label for="ov">Dystans (km)</label><input id="ov" inputmode="decimal" value="${esc(keep.ov ?? "")}">` : ""}
      ${metric === "reps" ? `<label for="ov">Liczba powtórzeń</label><input id="ov" inputmode="numeric" value="${esc(keep.ov ?? "")}">` : ""}
      ${metric === "score" ? `<div class="row"><div><label for="ov">Wynik</label><input id="ov" inputmode="decimal" value="${esc(keep.ov ?? "")}" placeholder="np. 5,40"></div><div><label for="ou">Jednostka</label><input id="ou" value="${esc(keep.ou ?? "")}" placeholder="m, s, pkt"></div></div>` : ""}
      <label>RPE (opcjonalnie)</label><div class="rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-rpe="${n}" class="${rpe === n ? "on" : ""}">${n}</button>`).join("")}</div>
      <div class="row"><div><label for="oh">Tętno śr. (opcj.)</label><input id="oh" inputmode="numeric" value="${esc(keep.oh ?? "")}"></div><div><label for="ok">Kalorie (opcj.)</label><input id="ok" inputmode="numeric" value="${esc(keep.ok ?? "")}"></div></div>
      <label for="oo">Notatka</label><input id="oo" value="${esc(keep.oo ?? "")}"></div>
    <button class="btn" id="os">Zapisz trening</button><div class="msg" id="om"></div>`;
  };
  const grab = () => Object.fromEntries([["on", "#on"], ["od", "#od"], ["ot", "#ot"], ["orn", "#orn"], ["orf", "#orf"], ["ov", "#ov"], ["ou", "#ou"], ["oh", "#oh"], ["ok", "#ok"], ["oo", "#oo"]].map(([k, s]) => [k, ($(s, rootEl) || {}).value ?? ""]));
  draw();
  rootEl.onclick = async (ev) => {
    if (ev.target.closest("#ox")) return exit();
    const c = ev.target.closest("[data-cat]"); if (c) { const k = grab(); cat = c.dataset.cat; return draw(k); }
    const m = ev.target.closest("[data-m]"); if (m) { const k = grab(); metric = m.dataset.m; k.ov = ""; return draw(k); }
    const r = ev.target.closest("[data-rpe]"); if (r) { rpe = rpe === +r.dataset.rpe ? null : +r.dataset.rpe; rootEl.querySelectorAll("[data-rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.rpe === rpe)); return; }
    if (!ev.target.closest("#os")) return;
    const k = grab(), msg = $("#om", rootEl), name = k.on.trim().replace(/\s+/g, " "), min = num(k.ot), val = num(k.ov);
    if (!name) { msg.textContent = "Wpisz nazwę sportu."; return; } if (!(min > 0)) { msg.textContent = "Podaj czas w minutach."; return; } if (!k.od) { msg.textContent = "Wpisz datę."; return; }
    if (cat === "zawody" && !k.orn.trim()) { msg.textContent = "Wpisz nazwę zawodów."; return; } if (metric !== "none" && !(val > 0)) { msg.textContent = "Wpisz wartość miary albo wybierz „Nic”."; return; }
    ev.target.disabled = true;
    await sync.localSave("workouts", { workout_date: k.od, sport: "other", sub_type: "inny", category: cat, race_name: cat === "zawody" ? k.orn.trim() : null, race_dist: cat === "zawody" ? k.orf.trim() || null : null,
      duration_min: +min.toFixed(2), distance_km: metric === "dist" ? +val.toFixed(3) : null, avg_hr: Math.round(num(k.oh)) || null, rpe, calories: Math.round(num(k.ok)) || null, notes: k.oo.trim() || null, source: "app",
      details: { name, metric: metric === "none" ? null : { kind: metric, val, unit: metric === "score" ? k.ou.trim() : metric === "dist" ? "km" : "" } } });
    exit("Trening zapisany");
  };
}
