// Service worker: aplikacja dziala bez internetu (pliki z pamieci podrecznej).
// WAZNE: przy kazdej zmianie ktoregokolwiek pliku zmien VERSION - wtedy telefony pobiora nowa wersje.
const VERSION = "0.21.0";
const CACHE = "fifty-" + VERSION;
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./css/app.css",
  "./js/config.js", "./js/idb.js", "./js/api.js", "./js/sync.js", "./js/app.js", "./js/rejestruj.js", "./js/cardio.js", "./js/xp.js", "./js/start.js", "./js/streams.js", "./js/badges.js", "./js/other.js", "./js/aiaccess.js", "./js/detail.js", "./js/postepy.js", "./js/importcore.js", "./js/importer.js", "./js/edit.js", "./js/coach.js", "./js/macro.js", "./js/week.js", "./js/ready.js", "./js/body.js", "./js/wydolnosc.js", "./js/zdrowie.js", "./js/plany.js", "./js/trener.js", "./js/friends.js", "./js/aiquick.js", "./js/gymcard.js", "./js/athcsv.js", "./assets/sport_treadmill.svg", "./assets/sport_walk.svg", "./assets/sport_bike_ind.svg", "./assets/sport_row.svg", "./assets/sport_tri.svg", "./assets/sport_run.svg", "./assets/sport_bike.svg", "./assets/sport_swim.svg", "./assets/sport_gym.svg", "./assets/sport_other.svg", "./js/exercises.js",
  "./assets/logo.svg", "./assets/napis.svg", "./assets/seesaw.svg",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  // kazdy plik osobno: brak jednego pliku w repozytorium nie blokuje aktualizacji, a lista brakow trafia do Diagnostyki
  e.waitUntil((async () => {
    const c = await caches.open(CACHE); const missing = [];
    await Promise.all(ASSETS.map(async (u) => { try { const r = await fetch(new Request(u, { cache: "reload" })); if (!r.ok) throw new Error(r.status); await c.put(u, r); } catch (err) { missing.push(u); } }));
    await c.put("./__missing", new Response(JSON.stringify(missing)));
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("fifty-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
  if (e.data && e.data.type === "GET_VERSION" && e.ports[0]) {
    e.waitUntil((async () => { let missing = []; try { const r = await (await caches.open(CACHE)).match("./__missing"); if (r) missing = await r.json(); } catch (err) {} e.ports[0].postMessage({ v: VERSION, missing }); })());
  }
});
self.addEventListener("fetch", (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;   // Supabase idzie prosto do sieci
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (req.mode === "navigate") return (await c.match("./index.html")) || fetch(req);
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; }
    catch (err) { return new Response("Offline", { status: 503 }); }
  })());
});
