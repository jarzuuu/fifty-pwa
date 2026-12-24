// Szczegoly treningu ze strumieni Intervals: podzialy na km, trasa, profil tempo/tetno/wysokosc, rozklad tetna, najlepsze odcinki.
// Wynik jest maly (kilka KB), liczy sie raz po stuknieciu "Pokaż szczegóły" i zapisuje w workouts.details.det.
const TARGETS = [400, 800, 1000, 1609, 3000, 5000, 10000, 15000, 21098, 42195];
const S1 = new Set(["run", "treadmill", "walk"]);
const arr = (st, t) => { const s = (st || []).find((x) => x.type === t || x.name === t); return s && Array.isArray(s.data) ? s : null; };
const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
const r1 = (x) => Math.round(x * 10) / 10;

export function compactStreams(streams, sport) {
  const T = arr(streams, "time"), D = arr(streams, "distance"), H = arr(streams, "heartrate"), V = arr(streams, "velocity_smooth"), A = arr(streams, "altitude"), L = arr(streams, "latlng");
  const n = Math.max((D && D.data.length) || 0, (T && T.data.length) || 0); if (n < 30) return null;
  const t = Array.from({ length: n }, (_, i) => (T ? num(T.data[i]) : i)), hr = H ? H.data : [], alt = A ? A.data : [];
  let d = D ? D.data.map(num) : null;
  if (!d && V) { d = [0]; for (let i = 1; i < n; i++) d.push(d[i - 1] + Math.max(0, num(V.data[i]) || 0) * ((t[i] ?? i) - (t[i - 1] ?? i - 1))); }
  if (!d) return null;
  // zegar "w ruchu": przerwy (dt>10 s przy praktycznie stalym dystansie) nie liczą sie do czasu - inaczej podzialy i najlepsze odcinki sie rozjezdzaja
  { let acc = t[0] ?? 0; const tm = [acc]; for (let i = 1; i < n; i++) { const dt = (t[i] ?? i) - (t[i - 1] ?? i - 1), dd = (d[i] ?? 0) - (d[i - 1] ?? 0); acc += dt > 10 && dd / dt < 1 ? 0 : Math.max(0, dt); tm.push(acc); } for (let i = 0; i < n; i++) t[i] = tm[i]; }
  const jc = [0]; for (let i = 1; i < n; i++) { const dt = t[i] - t[i - 1]; jc.push(jc[i - 1] + ((d[i] - d[i - 1]) > 12 && (dt <= 0 || (d[i] - d[i - 1]) / dt > 9) ? 1 : 0)); } // skoki GPS
  const total = d[d.length - 1]; if (!(total > 200)) return null;
  const out = { v: 4, dist: Math.round(total) };
  // ---- podzialy
  const unit = S1.has(sport) ? 1000 : sport === "bike" ? 5000 : null;
  if (unit) {
    const sp = []; let i0 = 0, k = 1, g = 0, hs = 0, hn = 0;
    const tAt = (x) => { let lo = 0, hi = d.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] < x) lo = m + 1; else hi = m; } const j = Math.max(1, lo); const span = d[j] - d[j - 1]; return span > 0 ? t[j - 1] + ((x - d[j - 1]) / span) * (t[j] - t[j - 1]) : t[j]; };
    let tPrev = t[0];
    for (let i = 1; i < d.length; i++) {
      const h = num(hr[i]); if (h > 40) { hs += h; hn++; } const da = num(alt[i]), db = num(alt[i - 1]); if (da != null && db != null && da > db) g += da - db;
      while (d[i] >= k * unit && k * unit <= total) { const te = tAt(k * unit); sp.push([Math.round(te - tPrev), hn ? Math.round(hs / hn) : null, Math.round(g), unit]); tPrev = te; hs = 0; hn = 0; g = 0; k++; }
    }
    const rest = total - (k - 1) * unit; if (rest >= unit * 0.3) { const te = t[t.length - 1]; sp.push([Math.round((te - tPrev) * (unit / rest)), hn ? Math.round(hs / hn) : null, Math.round(g), Math.round(rest)]); out.last = true; }
    if (sp.length) { out.sp = sp; out.unit = unit; }
  }
  // ---- trasa (<= 80 punktow, 4 miejsca po przecinku)
  if (L) { const ll = Array.isArray(L.data[0]) ? L.data : L.data.map((la, i) => [la, L.data2 && L.data2[i]]); const ok = ll.filter((p) => num(p[0]) != null && num(p[1]) != null && (p[0] !== 0 || p[1] !== 0));
    if (ok.length >= 10) { const step = Math.max(1, Math.ceil(ok.length / 80)), rt = []; for (let i = 0; i < ok.length; i += step) rt.push([Math.round(ok[i][0] * 1e4) / 1e4, Math.round(ok[i][1] * 1e4) / 1e4]); const e = ok[ok.length - 1]; rt.push([Math.round(e[0] * 1e4) / 1e4, Math.round(e[1] * 1e4) / 1e4]); out.rt = rt; } }
  // ---- profil po dystansie (60 koszykow): tempo s/km, tetno, wysokosc
  const NB = 60, pace = [], hrp = [], altp = []; let gain = 0;
  for (let b = 0; b < NB; b++) { const a = (total * b) / NB, z = (total * (b + 1)) / NB; let i = 0, i1 = 0; const idx = []; for (let j = 0; j < d.length; j++) if (d[j] >= a && d[j] < z) idx.push(j); if (!idx.length) { pace.push(null); hrp.push(null); altp.push(null); continue; }
    i = idx[0]; i1 = idx[idx.length - 1]; const dd = d[i1] - d[i], dt = t[i1] - t[i]; pace.push(dd > 5 && dt > 0 ? Math.round((dt / dd) * 1000) : null);
    const hs = idx.map((j) => num(hr[j])).filter((x) => x > 40), as = idx.map((j) => num(alt[j])).filter((x) => x != null); hrp.push(hs.length ? Math.round(hs.reduce((x, y) => x + y, 0) / hs.length) : null); altp.push(as.length ? r1(as.reduce((x, y) => x + y, 0) / as.length) : null); }
  for (let i = 1; i < altp.length; i++) if (altp[i] != null && altp[i - 1] != null && altp[i] > altp[i - 1] + 0.5) gain += altp[i] - altp[i - 1];
  if (pace.some((x) => x) || hrp.some((x) => x)) out.pf = { pace, hr: hrp, alt: altp };
  if (A) { let gg = 0; for (let i = 1; i < alt.length; i++) { const x = num(alt[i]), y = num(alt[i - 1]); if (x != null && y != null && x > y) gg += x - y; } out.gain = Math.round(gg); }
  // ---- rozklad tetna (koszyki po 5 bpm, sekundy)
  if (H) { const hh = {}; for (let i = 1; i < n; i++) { const h = num(hr[i]); if (!(h > 40)) continue; const dt = Math.min(10, Math.max(0, (t[i] ?? i) - (t[i - 1] ?? i - 1))), k = Math.floor(h / 5) * 5; hh[k] = (hh[k] || 0) + dt; } for (const k of Object.keys(hh)) hh[k] = Math.round(hh[k]); if (Object.keys(hh).length) out.hh = hh; }
  // ---- najlepsze odcinki (tylko bieg): najkrotszy czas na dystansie, okno przesuwne
  // dystans z GPS (niezalezny od strumienia "distance") - do wyrzucania okien z bledami dystansu/skokami
  let gps = null;
  if (L) { const ll = Array.isArray(L.data[0]) ? L.data : L.data.map((la, i) => [la, L.data2 && L.data2[i]]); const g = [0]; let okn = 0, pv = null;
    for (let i = 1; i < n; i++) { const p = ll[i]; let add = 0; if (p && num(p[0]) != null && num(p[1]) != null && (p[0] !== 0 || p[1] !== 0)) { okn++; if (pv) { const R = 6371000, r = Math.PI / 180, dl = (p[0] - pv[0]) * r, dn = (p[1] - pv[1]) * r, a = Math.sin(dl / 2) ** 2 + Math.cos(pv[0] * r) * Math.cos(p[0] * r) * Math.sin(dn / 2) ** 2; add = 2 * R * Math.asin(Math.sqrt(a)); } pv = p; } g.push(g[i - 1] + add); }
    if (okn > n * 0.8) gps = g; }
  if (sport === "run" || sport === "treadmill") { const be = {};
    for (const D0 of TARGETS) { if (D0 > total) break; let best = Infinity, i = 0;
      for (let j = 1; j < d.length; j++) { while (i + 1 < j && d[j] - d[i + 1] >= D0) i++; const span = d[j] - d[i]; if (span >= D0 && jc[j] === jc[i] && (t[j] - t[i]) > 0 && span / (t[j] - t[i]) < 7.5 && (!gps || Math.abs((gps[j] - gps[i]) / span - 1) < 0.05)) { const tt = ((t[j] - t[i]) * D0) / span; if (tt > 0 && tt < best) best = tt; } }
      if (isFinite(best)) be[D0] = Math.round(best); }
    if (Object.keys(be).length) out.be = be; }
  // najwyzsze srednie tetno z 20 min ciaglego biegu (czas w ruchu) - do szacowania LTHR
  if ((sport === "run" || sport === "treadmill") && H) { const S = [0], Tt = [0]; for (let i = 1; i < n; i++) { const dt = Math.min(10, Math.max(0, t[i] - t[i - 1])), h = num(hr[i]); S.push(S[i - 1] + (h > 40 ? h * dt : 0)); Tt.push(Tt[i - 1] + (h > 40 ? dt : 0)); }
    let best = 0, i = 0; for (let j = 1; j < n; j++) { while (t[j] - t[i + 1] >= 1200 && i + 1 < j) i++; if (t[j] - t[i] >= 1190 && Tt[j] - Tt[i] >= 1100) best = Math.max(best, (S[j] - S[i]) / (Tt[j] - Tt[i])); }
    if (best > 0) out.h20 = Math.round(best); }
  return out;
}
// minuty w strefach z histogramu (zones = [[lo,hi],...] z body.hrZones)
export function zoneSeconds(hh, zones) { const out = zones.map(() => 0); for (const [k, s] of Object.entries(hh || {})) { const h = +k + 2.5; let z = zones.findIndex((r, i) => h >= r[0] && (i === zones.length - 1 || h < zones[i + 1][0])); if (h < zones[0][0]) z = 0; if (z >= 0) out[z] += s; } return out; }
