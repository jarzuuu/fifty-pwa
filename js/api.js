// Minimalny klient Supabase (logowanie + REST) bez zewnetrznych bibliotek: dziala offline z cache.
import { SUPABASE_URL as U, SUPABASE_KEY as K } from "./config.js";

const SKEY = "fifty.session";
let session = null;
try { session = JSON.parse(localStorage.getItem(SKEY) || "null"); } catch (e) { session = null; }
const save = (s) => { session = s; try { s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY); } catch (e) {} };
export const getSession = () => session;
export const userId = () => session?.user?.id || null;

const PL = [
  [/invalid login credentials/i, "Nieprawidłowy e-mail lub hasło."],
  [/already registered|already been registered/i, "Konto z tym adresem już istnieje. Zaloguj się."],
  [/at least \d+ characters|weak password/i, "Hasło jest za słabe (min. 6 znaków)."],
  [/valid email|invalid.*email|unable to validate email/i, "Wpisz poprawny adres e-mail."],
  [/email not confirmed/i, "Adres e-mail nie został jeszcze potwierdzony."],
  [/rate limit|too many|only request this after/i, "Zbyt wiele prób. Odczekaj chwilę (limit wysyłki e-maili)."],
  [/same password|different from the old/i, "Nowe hasło musi się różnić od starego."],
  [/signups? not allowed|signup is disabled/i, "Zakładanie kont jest wyłączone."],
];
function plMsg(m) { for (const [rx, t] of PL) if (rx.test(m || "")) return t; return m || "Coś poszło nie tak."; }

async function call(url, opts) {
  let r;
  try { r = await fetch(url, opts); }
  catch (e) { const err = new Error("Brak połączenia z internetem."); err.network = true; throw err; }
  let body = null; const txt = await r.text();
  try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = txt; }
  if (!r.ok) {
    const raw = (body && (body.error_description || body.msg || body.message || body.error)) || ("HTTP " + r.status);
    const err = new Error(plMsg(String(raw))); err.status = r.status; err.raw = String(raw); err.body = body; throw err;
  }
  return body;
}
const authHeaders = { "Content-Type": "application/json", apikey: K };
function toSession(b) {
  const exp = b.expires_at || (Math.floor(Date.now() / 1000) + (b.expires_in || 3600));
  return { access_token: b.access_token, refresh_token: b.refresh_token, expires_at: exp, user: { id: b.user.id, email: b.user.email } };
}

export async function signIn(email, password) {
  const b = await call(`${U}/auth/v1/token?grant_type=password`, { method: "POST", headers: authHeaders, body: JSON.stringify({ email, password }) });
  save(toSession(b)); return session;
}
export async function signUp(email, password) {
  const b = await call(`${U}/auth/v1/signup`, { method: "POST", headers: authHeaders, body: JSON.stringify({ email, password }) });
  if (b && b.access_token) { save(toSession(b)); return { session }; }
  return { confirm: true };
}
// Przypomnienie hasla: Supabase wysyla e-mail z linkiem wracajacym do aplikacji (adres musi byc na liscie Redirect URLs).
export async function recover(email) {
  const back = location.origin + location.pathname;
  await call(`${U}/auth/v1/recover?redirect_to=${encodeURIComponent(back)}`, { method: "POST", headers: authHeaders, body: JSON.stringify({ email }) });
}
export function takeRecovery() {
  const h = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  if (h.get("type") !== "recovery" || !h.get("access_token")) return null;
  const r = { access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: +h.get("expires_in") || 3600 };
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  return r;
}
export async function finishRecovery(r, password) {
  const hd = { "Content-Type": "application/json", apikey: K, Authorization: "Bearer " + r.access_token };
  const user = await call(`${U}/auth/v1/user`, { method: "PUT", headers: hd, body: JSON.stringify({ password }) });
  save(toSession({ access_token: r.access_token, refresh_token: r.refresh_token, expires_in: r.expires_in, user: { id: user.id, email: user.email } })); return session;
}
export async function signOut() {
  const tok = session?.access_token; save(null);
  if (tok) { try { await fetch(`${U}/auth/v1/logout`, { method: "POST", headers: { apikey: K, Authorization: "Bearer " + tok } }); } catch (e) {} }
}

let refreshing = null;
async function refresh() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const b = await call(`${U}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: authHeaders, body: JSON.stringify({ refresh_token: session.refresh_token }) });
      save(toSession(b));
    } catch (e) {
      if (!e.network && e.status >= 400 && e.status < 500) { save(null); window.dispatchEvent(new Event("fifty:loggedout")); }
      throw e;
    } finally { refreshing = null; }
  })();
  return refreshing;
}
async function token(force) {
  if (!session) return null;
  if (force || session.expires_at - Date.now() / 1000 < 60) { try { await refresh(); } catch (e) { if (!session) return null; if (force) throw e; } }
  return session?.access_token || null;
}

// Funkcje Supabase (Edge Functions), np. proxy do Intervals. Wymaga zalogowania.
export async function fn(name, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tok = await token(attempt > 0); if (!tok) { const e = new Error("Nie jesteś zalogowany."); e.status = 401; throw e; }
    try { return await call(`${U}/functions/v1/${name}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: K, Authorization: "Bearer " + tok }, body: JSON.stringify(body) }); }
    catch (e) { if (e.status === 401 && attempt === 0) continue; throw e; }
  }
}

// REST (PostgREST). path np. "workouts?select=*&limit=10"
export async function rest(method, path, body, extra) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tok = await token(attempt > 0);
    if (!tok) { const e = new Error("Nie jesteś zalogowany."); e.status = 401; throw e; }
    try {
      return await call(`${U}/rest/v1/${path}`, {
        method, headers: { "Content-Type": "application/json", apikey: K, Authorization: "Bearer " + tok, ...(extra || {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) { if (e.status === 401 && attempt === 0) continue; throw e; }
  }
}
