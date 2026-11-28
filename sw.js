// Service worker: aplikacja dziala bez internetu (pliki z pamieci podrecznej).
// WAZNE: przy kazdej zmianie ktoregokolwiek pliku zmien VERSION - wtedy telefony pobiora nowa wersje.
const VERSION = "0.5.0";
const CACHE = "fifty-" + VERSION;
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./css/app.css",
  "./js/config.js", "./js/idb.js", "./js/api.js", "./js/sync.js", "./js/app.js", "./js/rejestruj.js", "./js/cardio.js", "./js/xp.js", "./js/start.js", "./assets/sport_run.svg", "./assets/sport_bike.svg", "./assets/sport_swim.svg", "./assets/sport_gym.svg", "./assets/sport_other.svg", "./js/exercises.js",
  "./assets/logo.svg", "./assets/napis.svg", "./assets/seesaw.svg",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("fifty-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
  if (e.data && e.data.type === "GET_VERSION" && e.ports[0]) e.ports[0].postMessage(VERSION);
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
