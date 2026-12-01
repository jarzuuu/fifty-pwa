// Ja -> Trener: dostęp do wspólnego trenera AI per konto (dla właściciela) i własny klucz Gemini (dla każdego). Klucz nigdy nie wraca do telefonu.
import * as api from "./api.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const html = () => `<div class="card" id="aia"><h2>Dostęp do trenera AI</h2><div id="aib" class="muted">Otwieram…</div></div>`;

export async function load(root, toast) {
  const el = root.querySelector("#aib"); if (!el) return;
  if (!navigator.onLine) { el.textContent = "Brak internetu. Ustawienia dostępu są dostępne online."; return; }
  let st, users = null;
  try { st = await api.fn("ai-admin", { action: "status" }); if (st.admin) users = (await api.fn("ai-admin", { action: "list" })).users; }
  catch (e) { el.innerHTML = `<span style="color:var(--err)">${esc(e.message || "Nie udało się pobrać ustawień.")}</span><div class="muted" style="font-size:12.5px;margin-top:6px">Jeśli to pierwszy raz: wdróż funkcję ai-admin i uruchom 08_ai_dostep.sql (instrukcja w paczce).</div>`; return; }
  const own = st.own_key ? `zapisany (…${esc(st.last4 || "")})` : "brak";
  el.className = ""; el.innerHTML = `
    <div class="kv"><span>Wspólny trener</span><b>${st.admin ? "właściciel" : st.shared ? "dostęp włączony" : "dostęp wyłączony"}</b></div>
    <div class="kv"><span>Własny klucz Gemini</span><b>${own}</b></div>
    <p class="muted" style="font-size:12.5px;margin:8px 0">${st.own_key ? "Używasz własnego klucza: bez dziennego limitu aplikacji (obowiązują limity Google)." : st.shared ? "Korzystasz ze wspólnego klucza właściciela (limit dzienny na osobę)." : "Nie masz dostępu do wspólnego klucza. Poproś właściciela o włączenie albo wpisz własny klucz."}</p>
    <label for="aik">Własny klucz Gemini (Google AI Studio)</label><input id="aik" type="password" autocomplete="off" placeholder="${st.own_key ? "wpisz nowy, aby podmienić" : "wklej klucz API"}">
    <div class="row" style="gap:10px"><button class="btn" id="ais">Zapisz klucz</button>${st.own_key ? '<button class="btn sec" id="aid">Usuń klucz</button>' : ""}</div>
    <div class="msg" id="aim"></div>
    <div class="muted" style="font-size:12px;margin-top:6px">Darmowy klucz: aistudio.google.com → Get API key (konto Google, bez karty). Zapisujemy go zaszyfrowanego na serwerze; w aplikacji nie da się go odczytać.</div>
    ${users ? `<h3 style="margin:16px 0 6px">Konta w Fifty (właściciel)</h3>${users.map((u) => `<div class="kv" style="align-items:center"><span><b>${esc(u.name || u.email || "konto")}</b><br><small class="muted">${esc(u.email || "")} · dziś ${u.calls} zapytań${u.own_key ? " · własny klucz" : ""}</small></span>${u.admin ? '<b class="muted">właściciel</b>' : `<label class="sw"><input type="checkbox" data-acc="${esc(u.id)}"${u.enabled ? " checked" : ""}><i></i></label>`}</div>`).join("")}<div class="muted" style="font-size:12px;margin-top:4px">Włącznik daje koncie dostęp do wspólnego klucza. Nowe konta mają dostęp wyłączony.</div>` : ""}`;
  const msg = el.querySelector("#aim"), say = (t, bad) => { msg.style.color = bad ? "var(--err)" : ""; msg.textContent = t; };
  el.querySelector("#ais").onclick = async (ev) => { const v = el.querySelector("#aik").value.trim(); if (!v) return say("Wklej klucz.", true); ev.target.disabled = true; say("Sprawdzam klucz…");
    try { await api.fn("ai-admin", { action: "set_key", key: v }); toast && toast("Klucz zapisany"); load(root, toast); } catch (e) { say(e.message || "Nie udało się.", true); ev.target.disabled = false; } };
  const d = el.querySelector("#aid"); if (d) d.onclick = async () => { if (!confirm("Usunąć własny klucz? Wrócisz do wspólnego trenera (jeśli masz dostęp).")) return; try { await api.fn("ai-admin", { action: "clear_key" }); load(root, toast); } catch (e) { say(e.message || "Nie udało się.", true); } };
  el.querySelectorAll("[data-acc]").forEach((cb) => { cb.onchange = async () => { cb.disabled = true; try { await api.fn("ai-admin", { action: "set_access", user_id: cb.dataset.acc, enabled: cb.checked }); } catch (e) { cb.checked = !cb.checked; say(e.message || "Nie udało się.", true); } cb.disabled = false; }; });
}
