// Edycja wpisu z historii: data, godzina, charakter (rekreacja / trening / zawody), nazwa startu, RPE, notatka.
import * as sync from "./sync.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const timeOf = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const combine = (date, time, fallbackIso) => {                  // lokalna data + godzina -> ISO (instant)
  const t = time || timeOf(fallbackIso) || "12:00"; const d = new Date(`${date}T${t}:00`); return isNaN(d) ? fallbackIso || null : d.toISOString();
};

export function openEdit(w, done, sets = []) {
  const gym = w.sport === "gym"; let rows = sets.slice().sort((a, b) => a.ex_order - b.ex_order || a.set_no - b.set_no).map((s) => ({ ...s }));
  const sh = document.createElement("div"); sh.className = "sheet"; let cat = w.category || "trening", rpe = w.rpe ? +w.rpe : null;
  const draw = () => {
    sh.innerHTML = `<div class="sin"><div class="sbar"><b style="font-size:18px">Edytuj wpis</b><button class="ghost" id="ex">Anuluj</button></div><div style="padding:6px 16px 30px">
      <div class="card"><div class="row"><div><label>Data</label><input id="ed" type="date" value="${esc(w.workout_date)}"></div><div><label>Godzina</label><input id="et" type="time" value="${esc(timeOf(w.started_at))}"></div></div>
      <label>Charakter</label><div class="seg full">${[["rekreacja", "Rekreacja"], ["trening", "Trening"], ["zawody", "Zawody"]].map(([k, n]) => `<button data-cat="${k}" class="${cat === k ? "on" : ""}">${n}</button>`).join("")}</div>
      ${cat === "zawody" ? `<label>Nazwa zawodów</label><input id="en" value="${esc(w.race_name || "")}" placeholder="np. Bieg Jesieni"><label>Format / dystans</label><input id="ef" value="${esc(w.race_dist || "")}" placeholder="np. 5 km, 1/8 IM">` : ""}
      <label>RPE (opcjonalnie)</label><div class="rpe">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button data-rpe="${n}" class="${rpe === n ? "on" : ""}">${n}</button>`).join("")}</div>
      <label>Notatka</label><input id="eo" value="${esc(w.notes || "")}"></div>${gym && rows.length ? `<div class="card"><b>Serie</b><div class="muted" style="font-size:12.5px;margin-bottom:6px">Popraw ciężar (kg) i powtórzenia albo usuń serię.</div>${[...new Set(rows.map((s) => s.exercise))].map((ex) => `<div style="margin:8px 0 2px;font-weight:600">${esc(ex)}</div>${rows.map((s, i) => s.exercise === ex && !s._del ? `<div class="row" style="align-items:center;gap:8px;margin:3px 0"><span class="muted" style="width:22px">${s.set_no}</span><input data-sw="${i}" inputmode="decimal" value="${esc(s.weight_kg ?? "")}" style="flex:1"><span class="muted">kg ×</span><input data-sr="${i}" inputmode="numeric" value="${esc(s.reps ?? "")}" style="width:64px"><button class="ghost" data-sd="${i}" aria-label="Usuń serię">✕</button></div>` : "").join("")}`).join("")}</div>` : ""}
      <button class="btn" id="es">Zapisz zmiany</button><div class="msg" id="em"></div></div></div>`;
  };
  const keepSets = () => { sh.querySelectorAll("[data-sw]").forEach((x) => { rows[+x.dataset.sw].weight_kg = x.value.replace(",", "."); }); sh.querySelectorAll("[data-sr]").forEach((x) => { rows[+x.dataset.sr].reps = x.value; }); };
  const keep = () => { keepSets(); w = { ...w, workout_date: sh.querySelector("#ed").value || w.workout_date, notes: sh.querySelector("#eo").value };
    const t = sh.querySelector("#et").value; w._time = t; const n = sh.querySelector("#en"), f = sh.querySelector("#ef"); if (n) { w.race_name = n.value; w.race_dist = f.value; } };
  draw(); document.body.appendChild(sh);
  sh.addEventListener("click", async (ev) => {
    if (ev.target.closest("#ex")) return sh.remove();
    const sd = ev.target.closest("[data-sd]"); if (sd) { keep(); rows[+sd.dataset.sd]._del = true; return draw(); }
    const c = ev.target.closest("[data-cat]"); if (c) { keep(); cat = c.dataset.cat; return draw(); }
    const r = ev.target.closest("[data-rpe]"); if (r) { rpe = rpe === +r.dataset.rpe ? null : +r.dataset.rpe; sh.querySelectorAll("[data-rpe]").forEach((x) => x.classList.toggle("on", +x.dataset.rpe === rpe)); return; }
    if (ev.target.closest("#es")) {
      keep(); const date = w.workout_date; if (!date) { sh.querySelector("#em").textContent = "Wpisz datę."; return; }
      if (cat === "zawody" && !String(w.race_name || "").trim()) { sh.querySelector("#em").textContent = "Wpisz nazwę zawodów."; return; }
      for (const s of rows) { const kg = parseFloat(s.weight_kg), rp = parseInt(s.reps, 10); if (!s._del && (!(kg >= 0) || !(rp >= 1))) { sh.querySelector("#em").textContent = `Seria „${s.exercise}” ${s.set_no}: wpisz ciężar i powtórzenia (min. 1).`; return; } }
      for (const s of rows) { const { _del, ...o } = s, orig = sets.find((x) => x.id === s.id); if (_del) await sync.localDelete("workout_sets", s.id); else if (orig && (+orig.weight_kg !== parseFloat(s.weight_kg) || +orig.reps !== parseInt(s.reps, 10))) await sync.localSave("workout_sets", { ...o, weight_kg: parseFloat(s.weight_kg), reps: parseInt(s.reps, 10) }); }
      const { _time, ...row } = w;
      await sync.localSave("workouts", { ...row, workout_date: date, started_at: combine(date, _time, row.started_at), category: cat, rpe, notes: String(row.notes || "").trim() || null,
        race_name: cat === "zawody" ? String(row.race_name || "").trim() : null, race_dist: cat === "zawody" ? String(row.race_dist || "").trim() || null : null });
      sh.remove(); if (done) await done();
    }
  });
}
