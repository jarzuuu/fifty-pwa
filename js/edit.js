// Edycja wpisu z historii: data, godzina, charakter (rekreacja / trening / zawody), nazwa startu, RPE, notatka.
import * as sync from "./sync.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const timeOf = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const combine = (date, time, fallbackIso) => {                  // lokalna data + godzina -> ISO (instant)
  const t = time || timeOf(fallbackIso) || "12:00"; const d = new Date(`${date}T${t}:00`); return isNaN(d) ? fallbackIso || null : d.toISOString();
};

export function openEdit(w, done) {
  const sh = document.createElement("div"); sh.className = "sheet"; let cat = w.category || "trening", rpe = w.rpe ? +w.rpe : null;
  const draw = () => {
    sh.innerHTML = `<div class="sin"><div class="sbar"><b style="font-size:18px">Edytuj wpis</b><button class="ghost" id="ex">Anuluj</button></div><div style="padding:6px 16px 30px">
      <div class="card"><div class="row"><div><label>Data</label><input id="ed" type="date" value="${esc(w.workout_date)}"></div><div><label>Godzina</label><input id="et" type="time" value="${esc(timeOf(w.started_at))}"></div></div>
      <label>Charakter</label><div class="seg full">${[["rekreacja", "Rekreacja"], ["trening", "Trening"], ["zawody", "Zawody"]].map(([k, n]) => `<button data-cat="${k}" class="${cat === k ? "on" : ""}">${n}</button>`).join("")}</div>
      ${cat === "zawody" ? `<label>Nazwa zawodów</label><input id="en" value="${esc(w.race_name || "")}" placeholder="np. Bieg Jesieni"><label>Format / dystans</label><input id="ef" value="${esc(w.race_dist || "")}" placeholder="np. 5 km, 1/8 IM">` : ""}
      <label>RPE (opcjonalnie)</label><div class="rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-rpe="${n}" class="${rpe === n ? "on" : ""}">${n}</button>`).join("")}</div>
      <label>Notatka</label><input id="eo" value="${esc(w.notes || "")}"></div>
      <button class="btn" id="es">Zapisz zmiany</button><div class="msg" id="em"></div></div></div>`;
  };
  const keep = () => { w = { ...w, workout_date: sh.querySelector("#ed").value || w.workout_date, notes: sh.querySelector("#eo").value };
    const t = sh.querySelector("#et").value; w._time = t; const n = sh.querySelector("#en"), f = sh.querySelector("#ef"); if (n) { w.race_name = n.value; w.race_dist = f.value; } };
  draw(); document.body.appendChild(sh);
  sh.addEventListener("click", async (ev) => {
    if (ev.target.closest("#ex")) return sh.remove();
    const c = ev.target.closest("[data-cat]"); if (c) { keep(); cat = c.dataset.cat; return draw(); }
    const r = ev.target.closest("[data-rpe]"); if (r) { rpe = rpe === +r.dataset.rpe ? null : +r.dataset.rpe; sh.querySelectorAll("[data-rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.rpe === rpe)); return; }
    if (ev.target.closest("#es")) {
      keep(); const date = w.workout_date; if (!date) { sh.querySelector("#em").textContent = "Wpisz datę."; return; }
      if (cat === "zawody" && !String(w.race_name || "").trim()) { sh.querySelector("#em").textContent = "Wpisz nazwę zawodów."; return; }
      const { _time, ...row } = w;
      await sync.localSave("workouts", { ...row, workout_date: date, started_at: combine(date, _time, row.started_at), category: cat, rpe, notes: String(row.notes || "").trim() || null,
        race_name: cat === "zawody" ? String(row.race_name || "").trim() : null, race_dist: cat === "zawody" ? String(row.race_dist || "").trim() || null : null });
      sh.remove(); if (done) await done();
    }
  });
}
