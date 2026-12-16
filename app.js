/* Tour Navigator – nucleo: dati, utilità, viste Home / Viaggio / Modifica tappa */
'use strict';
const APPV = '1.2.1';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const hhmm = d => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '—';
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const parseISO = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = iso => { if (!iso) return 'Senza data'; const d = parseISO(iso); return `${GG[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; };
const fmtShort = iso => { if (!iso) return '—'; const d = parseISO(iso); return `${d.getDate()} ${MESI[d.getMonth()]}`; };
const addDays = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const isTime = s => /^\d{1,2}:\d{2}$/.test(s || '');
const normTime = s => { const m = String(s || '').match(/^(\d{1,2})[:.](\d{2})$/); return m ? pad(+m[1]) + ':' + m[2] : ''; };
const timeOn = (date, t) => { if (!date || !isTime(t)) return null; const d = parseISO(date); const [h, mi] = t.split(':').map(Number); d.setHours(h, mi, 0, 0); return d; };
const planned = w => timeOn(w.date, w.time);
const hasPos = w => !!w && typeof w.lat === 'number' && typeof w.lon === 'number' && isFinite(w.lat) && isFinite(w.lon);
function hav(a, b) { const R = 6371000, r = x => x * Math.PI / 180; const dLa = r(b.lat - a.lat), dLo = r(b.lon - a.lon); const s = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(s)); }
function bearing(a, b) { const r = x => x * Math.PI / 180; const y = Math.sin(r(b.lon - a.lon)) * Math.cos(r(b.lat)); const x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(r(b.lon - a.lon)); return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; }
const fmtDist = m => m == null ? '—' : m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km';
const fmtDur = s => { if (s == null || !isFinite(s)) return '—'; const m = Math.max(0, Math.round(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + pad(m % 60); };

const TYPES = [
  ['visita', 'VIS', 'Visita / luogo'], ['museo', 'MUS', 'Visita museo / mostra'], ['incontro', 'MTG', 'Incontro con…'],
  ['pranzo', 'LUN', 'Pranzo con…'], ['cena', 'DIN', 'Cena con…'], ['colazione', 'BRK', 'Colazione'],
  ['medico', 'MED', 'Visita medica'], ['appuntamento', 'APT', 'Appuntamento'], ['hotel', 'HTL', 'Hotel / alloggio'],
  ['treno', 'TRN', 'Treno per…'], ['aereo', 'AIR', 'Aereo per…'], ['autobus', 'BUS', 'Autobus per…'],
  ['metro', 'MET', 'Metro'], ['battello', 'BOA', 'Battello / traghetto per…'], ['taxi', 'TAX', 'Taxi / transfer'],
  ['parcheggio', 'PRK', 'Parcheggio / auto'], ['evento', 'EVT', 'Evento / spettacolo'], ['shopping', 'SHP', 'Shopping'],
  ['panorama', 'PAN', 'Foto / panorama'], ['altro', 'OTH', 'Altro']
];
const TYPE = Object.fromEntries(TYPES.map(([k, c, l]) => [k, { c, l }]));
// v = velocità media km/h per stime; p = profilo di calcolo percorso (OSRM); t = mezzo con orario
const MODES = {
  walk: { l: 'A piedi', p: 'foot', v: 4.5, g: 'walking' }, car: { l: 'Auto', p: 'car', v: 35, g: 'driving' },
  taxi: { l: 'Taxi', p: 'car', v: 25, g: 'driving' }, bike: { l: 'Bici', p: 'bike', v: 14, g: 'bicycling' },
  metro: { l: 'Metro', t: 1, v: 28, g: 'transit' }, bus: { l: 'Autobus', t: 1, v: 20, g: 'transit' },
  train: { l: 'Treno', t: 1, v: 70, g: 'transit' }, boat: { l: 'Battello', t: 1, v: 18, g: 'transit' },
  plane: { l: 'Aereo', t: 1, v: 650, g: 'driving' }
};

/* ---------------- dati ---------------- */
let DB = { trips: [] };
let S = { radius: 60, tiles: 'light', voice: true, orient: 'trk', sim: false, ghToken: '', gistId: '', gClientId: '', mailAccounts: [] };
try { const d = JSON.parse(localStorage.getItem('tn_db')); if (d && Array.isArray(d.trips)) DB = d; } catch (e) { }
try { Object.assign(S, JSON.parse(localStorage.getItem('tn_set')) || {}); } catch (e) { }
if ((S.v || 0) < 3) { if (S.tiles !== 'dark' && S.tiles !== 'topo') S.tiles = 'light'; S.v = 3; try { localStorage.setItem('tn_set', JSON.stringify(S)); } catch (e) { } }
function persist() { try { localStorage.setItem('tn_db', JSON.stringify(DB)); } catch (e) { toast('Memoria del telefono piena: ' + e.message); } }
function saveSet() { try { localStorage.setItem('tn_set', JSON.stringify(S)); } catch (e) { } }
function touch(t) { t.updatedAt = Date.now(); persist(); if (window.Sync) Sync.schedule(); }
const trips = () => DB.trips.filter(t => !t.deleted);
const getTrip = id => DB.trips.find(t => t.id === id && !t.deleted);
function tripRange(t) { const d = t.wps.map(w => w.date).filter(Boolean).sort(); return [d[0] || '', d[d.length - 1] || '']; }
function sortWps(t) { t.wps = t.wps.map((w, i) => [w, i]).sort((a, b) => (a[0].date || '9999').localeCompare(b[0].date || '9999') || a[1] - b[1]).map(x => x[0]); }
function newWp(o = {}) { return Object.assign({ id: uid(), date: '', time: '', timeText: '', end: '', name: '', type: 'visita', mode: 'walk', with: '', desc: '', address: '', lat: null, lon: null, hard: false, optional: false, legDep: '', legArr: '', ref: '', done: false }, o); }
if (!localStorage.getItem('tn_seeded') && window.SAMPLE_TRIPS) {
  for (const t of SAMPLE_TRIPS) if (!DB.trips.some(x => x.id === t.id)) DB.trips.push(JSON.parse(JSON.stringify(t)));
  localStorage.setItem('tn_seeded', '1'); persist();
}

/* ---------------- UI di servizio ---------------- */
const app = $('#app');
let toastT;
function toast(msg, action) {
  const el = $('#toast'); el.hidden = false; el.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button class="ghost" id="toastAct">${esc(action.label)}</button>` : '');
  if (action) $('#toastAct').onclick = () => { el.hidden = true; action.fn(); };
  clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, action ? 8000 : 3500);
}
function modal(title, html, buttons = [{ label: 'OK', value: true, pri: true }]) {
  return new Promise(res => {
    const m = $('#modal'); m.hidden = false;
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><div class="mb">${html}</div><div class="btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b.pri ? 'pri' : ''} ${b.dng ? 'dng' : ''}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const close = v => { m.hidden = true; m.innerHTML = ''; res(v); };
    $$('.btns button', m).forEach(b => b.onclick = () => { const bt = buttons[+b.dataset.i]; close(typeof bt.value === 'function' ? bt.value(m) : bt.value); });
    m.onclick = e => { if (e.target === m) close(null); };
  });
}
const confirmBox = (title, text, ok = 'Conferma', dng = false) => modal(title, `<p>${esc(text)}</p>`, [{ label: 'Annulla', value: false }, { label: ok, value: true, pri: !dng, dng }]);
function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function header(title, back, right = '') { return `<header class="bar">${back ? `<button class="back ghost" data-go="${esc(back)}" aria-label="Indietro">◀</button>` : ''}<h1>${esc(title)}</h1>${right}<span class="sync" id="syncDot"></span></header>`; }
const typeOpts = sel => TYPES.map(([k, , l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
const modeOpts = sel => Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(m.l)}</option>`).join('');
function tileLayer() {
  // mappe gratuite senza chiave: OpenStreetMap (chiara e notte) e OpenTopoMap
  const T = {
    light: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap', 19, ''],
    osm: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap', 19, ''],
    topo: ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', '© OpenStreetMap © OpenTopoMap', 17, ''],
    dark: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap', 19, 'tiles-dark']
  }[S.tiles] || null;
  if (!T) { S.tiles = 'light'; return tileLayer(); }
  return L.tileLayer(T[0], { maxZoom: 19, maxNativeZoom: T[2], subdomains: 'abc', attribution: T[1], className: T[3] });
}
/* marker unico: stesso cerchio numerato su tutte le mappe; stato = todo | done | prev | next */
function mkIcon(n, state = 'todo', opt = false) {
  const z = state === 'next' ? 34 : 28;
  return L.divIcon({ className: '', html: `<div class="mk ${state}${opt ? ' opt' : ''}" style="width:${z}px;height:${z}px">${esc(n)}</div>`, iconSize: [z, z], iconAnchor: [z / 2, z / 2] });
}
function gmapsUrl(from, to, mode) {
  const p = new URLSearchParams({ api: '1', destination: `${to.lat},${to.lon}`, travelmode: (MODES[mode] || MODES.walk).g });
  if (from) p.set('origin', `${from.lat},${from.lon}`);
  return 'https://www.google.com/maps/dir/?' + p;
}

/* ---------------- router ---------------- */
const VIEWS = {};
let curView = '';
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('pair=')) { if (window.Sync) Sync.pairFromHash(h.slice(5)); return; }
  const [v, ...a] = h.split('/');
  if (curView === 'nav' && v !== 'nav' && window.Nav) Nav.stop();
  curView = VIEWS[v] ? v : 'home';
  (VIEWS[v] || VIEWS.home)(...a);
  if (curView !== 'nav') window.scrollTo(0, 0);
  if (window.Sync) Sync.paint();
}
window.addEventListener('hashchange', route);
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
  const a = e.target.closest('[data-act]'); if (a && ACT[a.dataset.act]) { e.preventDefault(); ACT[a.dataset.act](a.dataset, a); }
});
const ACT = {};

/* ---------------- HOME ---------------- */
VIEWS.home = () => {
  const list = trips().sort((a, b) => (tripRange(a)[0] || '9').localeCompare(tripRange(b)[0] || '9'));
  const today = todayISO();
  app.innerHTML = header('Tour Navigator') + `<main class="wrap">
  <section class="hero"><b>Programmi di viaggio,<br>guidati waypoint per waypoint</b>
  <span>Imposta le tappe con orari e impegni, poi naviga: distanza, tempo, arrivo previsto e margine sul piano per il prossimo waypoint.</span>
  <svg viewBox="0 0 300 160" aria-hidden="true"><path d="M20 140 L95 72 L170 98 L262 30" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 140 L95 72 L170 98 L262 30" fill="none" stroke="#d81b8c" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M95 72 L150 38 L262 30" fill="none" stroke="#0a6fc2" stroke-width="3" stroke-dasharray="8 7" opacity=".7"/><g font-family="B612,sans-serif" font-weight="700" font-size="13" text-anchor="middle"><circle cx="20" cy="140" r="13" fill="#3d5266"/><text x="20" y="145" fill="#fff">1</text><circle cx="95" cy="72" r="13" fill="#e6ebf0" stroke="#a7b4c1" stroke-width="3"/><text x="95" y="77" fill="#7a8996">2</text><circle cx="170" cy="98" r="13" fill="#fff" stroke="#3d5266" stroke-width="3"/><text x="170" y="103" fill="#0e1a26">3</text><circle cx="262" cy="30" r="17" fill="#d81b8c" stroke="#fff" stroke-width="3"/><text x="262" y="35" fill="#fff">4</text></g></svg></section>
  <div class="actions"><button class="pri" data-act="newTrip">Nuovo viaggio</button><button data-go="import">Importa</button><button data-go="mail">Biglietti da email</button><button data-go="settings">Impostazioni</button></div>
  <div id="mailBanner"></div>
  <h2>I tuoi viaggi</h2>
  <ul class="trips">${list.map(t => {
    const [a, b] = tripRange(t); const active = a && b && a <= today && today <= b;
    return `<li class="card trip"><div><h3>${esc(t.name)}</h3><div class="meta">${a ? fmtShort(a) + (b !== a ? ' → ' + fmtShort(b) : '') + ' ' + a.slice(0, 4) : 'senza date'} · ${t.wps.length} tappe${active ? ' · <span class="c-grn">IN CORSO</span>' : ''}</div></div>
    <div class="tb"><button data-go="trip/${esc(t.id)}">Apri</button><button class="pri" data-go="nav/${esc(t.id)}">Naviga</button></div></li>`;
  }).join('') || '<p class="muted">Nessun viaggio. Creane uno o importa un file.</p>'}</ul></main>`;
  if (window.Mail) Mail.banner();
};
ACT.newTrip = async () => {
  const v = await modal('Nuovo viaggio', `<label for="ntN">Nome</label><input id="ntN" placeholder="es. Bogotá – incontri FAC"><label for="ntD">Primo giorno</label><input id="ntD" type="date" value="${todayISO()}">`,
    [{ label: 'Annulla', value: null }, { label: 'Crea', pri: true, value: m => ({ n: $('#ntN', m).value.trim(), d: $('#ntD', m).value }) }]);
  if (!v) return;
  const t = { id: uid(), name: v.n || 'Nuovo viaggio', wps: [], nav: { idx: 0 }, startDate: v.d, updatedAt: Date.now() };
  DB.trips.push(t); touch(t); go('trip/' + t.id);
};

/* ---------------- VIAGGIO ---------------- */
let tmap;
VIEWS.trip = id => {
  const t = getTrip(id); if (!t) return go('home');
  const days = {}; t.wps.forEach((w, i) => (days[w.date || ''] ||= []).push([w, i]));
  const cur = t.nav?.idx ?? 0;
  app.innerHTML = header(t.name, 'home', `<button class="ghost" data-act="tripMenu" data-t="${esc(t.id)}" aria-label="Opzioni viaggio">⋯</button>`) + `<main class="wrap">
  <div id="tmap" class="tmap"></div>
  ${Object.keys(days).sort((a, b) => (a || '9').localeCompare(b || '9')).map((d, di) => `<div class="day"><h3>${d ? 'Giorno ' + (di + 1) + ' · ' + fmtDay(d) : 'Senza data'}</h3><span class="muted small">${days[d].length} tappe</span></div>
  <ul class="wl">${days[d].map(([w, i]) => {
    const ty = TYPE[w.type] || TYPE.altro;
    return `<li class="${w.done ? 'done' : ''} ${i === cur ? 'cur' : ''}"><button class="wrow" data-go="wpt/${esc(t.id)}/${esc(w.id)}">
      <span class="mk ${w.done ? 'done' : i === cur ? 'next' : ''}${w.optional ? ' opt' : ''}" style="${i === cur ? 'width:28px;height:28px;font-size:12px' : ''}">${i + 1}</span><span class="t">${esc(w.time || '—')}<small>${esc(w.time ? (w.end ? '→ ' + w.end : '') : (w.timeText || ''))}</small></span>
      <span><span class="n"><span class="badge ${w.hard ? 'hard' : ''}">${ty.c}</span><b>${esc(w.name)}</b>${w.optional ? '<span class="muted small">facoltativo</span>' : ''}${hasPos(w) ? '' : '<span class="c-red small">senza posizione</span>'}</span>
      <span class="a">${w.approx ? '<span class="approx" title="Posizione approssimata da verificare">≈ </span>' : ''}${esc((MODES[w.mode] || MODES.walk).l)}${w.legDep ? ' ' + esc(w.legDep) + (w.legArr ? '→' + esc(w.legArr) : '') : ''} · ${esc(w.with ? 'con ' + w.with + ' · ' : '')}${esc(w.address || w.desc || '')}</span></span></button>
      <span class="mv"><button data-act="mvUp" data-t="${esc(t.id)}" data-i="${i}" aria-label="Sposta su">▲</button><button data-act="mvDn" data-t="${esc(t.id)}" data-i="${i}" aria-label="Sposta giù">▼</button></span></li>`;
  }).join('')}</ul>`).join('') || '<p class="muted">Nessuna tappa. Aggiungine una o importa un file.</p>'}
  <div class="sticky-act"><button data-go="wpt/${esc(t.id)}/new">+ Tappa</button><button data-go="import/${esc(t.id)}">Importa qui</button><button class="pri" data-go="nav/${esc(t.id)}">Avvia navigazione</button></div>
  </main>`;
  setTimeout(() => drawTripMap(t), 0);
};
function drawTripMap(t) {
  const el = $('#tmap'); if (!el || !window.L) return;
  if (tmap) { tmap.remove(); tmap = null; }
  tmap = L.map(el, { zoomControl: false, attributionControl: true, rotateControl: false }); tileLayer().addTo(tmap);
  const pts = t.wps.filter(hasPos);
  if (!pts.length) { tmap.setView([45.46, 9.19], 4); return; }
  const ll = pts.map(w => [w.lat, w.lon]);
  L.polyline(ll, { color: '#d81b8c', weight: 3, opacity: .55, dashArray: '6 7' }).addTo(tmap);
  const cur = t.nav?.idx ?? 0;
  pts.forEach(w => {
    const n = t.wps.indexOf(w) + 1;
    L.marker([w.lat, w.lon], { icon: mkIcon(n, w.done ? 'done' : n - 1 === cur ? 'next' : 'todo', w.optional), zIndexOffset: n - 1 === cur ? 500 : 0 })
      .bindTooltip(`${n}. ${esc(w.name)}`, { className: 'lbl' }).on('click', () => go(`wpt/${t.id}/${w.id}`)).addTo(tmap);
  });
  // inquadra la zona principale del viaggio (esclude aeroporti/città lontane)
  const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const c = { lat: med(pts.map(w => w.lat)), lon: med(pts.map(w => w.lon)) };
  const near = pts.filter(w => hav(c, w) < 60000);
  tmap.fitBounds(L.latLngBounds((near.length >= pts.length / 2 ? near : pts).map(w => [w.lat, w.lon])), { padding: [24, 24], maxZoom: 15 });
}
ACT.mvUp = d => moveWp(d.t, +d.i, -1);
ACT.mvDn = d => moveWp(d.t, +d.i, 1);
function moveWp(tid, i, dir) {
  const t = getTrip(tid); const j = i + dir; if (!t || j < 0 || j >= t.wps.length) return;
  const a = t.wps[i], b = t.wps[j];
  if (a.date !== b.date) { a.date = b.date; } else { t.wps[i] = b; t.wps[j] = a; }
  touch(t); VIEWS.trip(tid);
}
ACT.tripMenu = async d => {
  const t = getTrip(d.t);
  const v = await modal('Opzioni viaggio', `<label for="tnN">Nome del viaggio</label><input id="tnN" value="${esc(t.name)}">
   <label for="tnS">Sposta tutte le date: nuovo primo giorno</label><input id="tnS" type="date" value="${esc(tripRange(t)[0])}">
   <div class="actions"><button data-x="json">Esporta JSON</button><button data-x="csv">Esporta CSV</button><button data-x="reset">Azzera tappe fatte</button><button data-x="del" class="dng">Elimina viaggio</button></div>`,
    [{ label: 'Chiudi', value: null }, { label: 'Salva', pri: true, value: m => ({ n: $('#tnN', m).value.trim(), s: $('#tnS', m).value }) }]);
  if (!v) return;
  if (v.n) t.name = v.n;
  const old = tripRange(t)[0];
  if (v.s && old && v.s !== old) { const diff = Math.round((parseISO(v.s) - parseISO(old)) / 864e5); t.wps.forEach(w => { if (w.date) w.date = addDays(w.date, diff); }); toast(`Date spostate di ${diff} giorni`); }
  touch(t); VIEWS.trip(t.id);
};
document.addEventListener('click', async e => {
  const b = e.target.closest('#modal [data-x]'); if (!b) return;
  const tid = location.hash.split('/')[1]; const t = getTrip(tid); if (!t) return;
  const x = b.dataset.x;
  if (x === 'json') download(safeName(t.name) + '.json', JSON.stringify({ app: 'tour-navigator', v: 1, trips: [t] }, null, 1), 'application/json');
  if (x === 'csv') download(safeName(t.name) + '.csv', toCSV(t), 'text/csv');
  if (x === 'reset') { t.wps.forEach(w => w.done = false); t.nav = { idx: 0 }; touch(t); toast('Tappe azzerate'); }
  if (x === 'del') {
    $('#modal').hidden = true;
    if (await confirmBox('Eliminare il viaggio?', `“${t.name}” sarà cancellato da tutti i dispositivi sincronizzati.`, 'Elimina', true)) {
      Object.keys(t).forEach(k => { if (!['id'].includes(k)) delete t[k]; }); t.deleted = true; t.wps = []; touch(t); go('home');
    }
  }
});
const safeName = s => String(s).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/ /g, '_') || 'viaggio';
function toCSV(t) {
  const q = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const [a] = tripRange(t);
  const rows = [['Giorno', 'Ordine', 'Ora', 'Tappa', 'Indirizzo', 'Note', 'Data', 'Tipo', 'Mezzo', 'Fine', 'Con', 'Lat', 'Lon']];
  const cnt = {};
  t.wps.forEach(w => {
    const gi = w.date && a ? Math.round((parseISO(w.date) - parseISO(a)) / 864e5) + 1 : ''; cnt[gi] = (cnt[gi] || 0) + 1;
    rows.push([gi ? 'Giorno ' + gi : '', cnt[gi], w.time || w.timeText, w.name, w.address, w.desc, w.date, w.type, w.mode, w.end, w.with, w.lat ?? '', w.lon ?? '']);
  });
  return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
}

/* ---------------- MODIFICA TAPPA (unico punto in cui si cambiano i dati) ---------------- */
let emap, emk;
VIEWS.wpt = (tid, wid) => {
  const t = getTrip(tid); if (!t) return go('home');
  const isNew = wid === 'new';
  const last = t.wps[t.wps.length - 1];
  const w = isNew ? newWp({ date: last?.date || t.startDate || todayISO() }) : t.wps.find(x => x.id === wid);
  if (!w) return go('trip/' + tid);
  const days = [...new Set(t.wps.map(x => x.date).filter(Boolean))].sort();
  app.innerHTML = header(isNew ? 'Nuova tappa' : 'Modifica tappa', 'trip/' + tid) + `<main class="wrap"><form id="wf" autocomplete="off">
  <label for="fName">Nome della destinazione *</label><input id="fName" required value="${esc(w.name)}" placeholder="es. Ministero della Difesa">
  <div class="row2"><div><label for="fType">Tipo di impegno</label><select id="fType">${typeOpts(w.type)}</select></div>
  <div><label for="fWith">Con chi / riferimento</label><input id="fWith" value="${esc(w.with)}" placeholder="es. Gen. Rossi, famiglia"></div></div>
  <label for="fDesc">Descrizione e note</label><textarea id="fDesc" placeholder="Cosa fare, documenti, contatti…">${esc(w.desc)}</textarea>
  <div class="row3"><div><label for="fDate">Data</label><input id="fDate" type="date" value="${esc(w.date)}" list="dayl"><datalist id="dayl">${days.map(d => `<option value="${d}">`).join('')}</datalist></div>
  <div><label for="fTime">Arrivo desiderato</label><input id="fTime" type="time" value="${esc(w.time)}"></div>
  <div><label for="fEnd">Fine impegno</label><input id="fEnd" type="time" value="${esc(w.end)}"></div></div>
  <label for="fTT">Orario indicativo (se manca l'ora esatta)</label><input id="fTT" value="${esc(w.timeText)}" placeholder="es. pomeriggio, sera">
  <label class="chk"><input type="checkbox" id="fHard" ${w.hard ? 'checked' : ''}> Orario vincolante (treno, volo, appuntamento: avvisa se rischio ritardo)</label>
  <label class="chk"><input type="checkbox" id="fOpt" ${w.optional ? 'checked' : ''}> Tappa facoltativa</label>
  <h2>Come ci arrivo</h2>
  <div class="row3"><div><label for="fMode">Mezzo</label><select id="fMode">${modeOpts(w.mode)}</select></div>
  <div><label for="fDep">Partenza mezzo</label><input id="fDep" type="time" value="${esc(w.legDep)}"></div>
  <div><label for="fArr">Arrivo mezzo</label><input id="fArr" type="time" value="${esc(w.legArr)}"></div></div>
  <p class="muted small">Per treno, metro, autobus, battello e aereo il tempo di viaggio si prende dagli orari che inserisci qui. A piedi, in auto, taxi e bici il percorso si calcola sulla mappa.</p>
  <label for="fRef">Biglietto / codice prenotazione</label><input id="fRef" value="${esc(w.ref)}" placeholder="es. AZ 1234, PNR ABC123">
  <h2>Posizione</h2>
  <label for="fAddr">Indirizzo</label><div style="display:flex;gap:8px"><input id="fAddr" value="${esc(w.address)}" placeholder="Via, città"><button type="button" data-act="geoSearch">Cerca</button></div>
  <div id="geoRes" class="georesults"></div>
  ${w.approx ? '<div class="warnbox">Posizione approssimata: controlla il punto sulla mappa e spostalo se serve.</div>' : ''}
  <div id="emap" class="emap"></div>
  <p class="muted small">Tocca la mappa o trascina il segnaposto per fissare il punto esatto.</p>
  <div class="row2"><div><label for="fLat">Latitudine</label><input id="fLat" inputmode="decimal" value="${w.lat ?? ''}"></div><div><label for="fLon">Longitudine</label><input id="fLon" inputmode="decimal" value="${w.lon ?? ''}"></div></div>
  <label class="chk"><input type="checkbox" id="fDone" ${w.done ? 'checked' : ''}> Tappa già fatta</label>
  <div class="sticky-act"><button type="submit" class="pri">Salva</button><button type="button" data-go="trip/${esc(tid)}">Annulla</button>${isNew ? '' : `<button type="button" data-act="dupWp" data-t="${esc(tid)}" data-w="${esc(w.id)}">Duplica</button><button type="button" class="dng" data-act="delWp" data-t="${esc(tid)}" data-w="${esc(w.id)}">Elimina</button>`}</div>
  </form></main>`;
  const setMk = (lat, lon, zoom) => {
    $('#fLat').value = lat.toFixed(6); $('#fLon').value = lon.toFixed(6);
    if (emk) emk.setLatLng([lat, lon]); else { emk = L.marker([lat, lon], { draggable: true, icon: mkIcon(isNew ? '+' : t.wps.indexOf(w) + 1, 'next') }).addTo(emap); emk.on('dragend', e => { const p = e.target.getLatLng(); setMk(p.lat, p.lng); }); }
    if (zoom) emap.setView([lat, lon], zoom);
    w._moved = true;
  };
  setTimeout(() => {
    if (emap) { emap.remove(); emap = null; emk = null; }
    emap = L.map('emap', { rotateControl: false }); tileLayer().addTo(emap);
    const ref = hasPos(w) ? w : t.wps.find(hasPos);
    if (hasPos(w)) { emap.setView([w.lat, w.lon], 16); setMk(w.lat, w.lon); w._moved = false; } else emap.setView(ref ? [ref.lat, ref.lon] : [45.46, 9.19], ref ? 13 : 4);
    emap.on('click', e => setMk(e.latlng.lat, e.latlng.lng));
  }, 0);
  ACT.geoSearch = async () => {
    const q = $('#fAddr').value.trim() || $('#fName').value.trim(); if (!q) return toast('Scrivi un indirizzo o un nome');
    $('#geoRes').innerHTML = '<span class="muted small">Ricerca…</span>';
    try {
      const r = await geocode(q, 5);
      $('#geoRes').innerHTML = r.length ? '' : '<span class="muted small">Nessun risultato. Prova con città e paese, oppure tocca la mappa.</span>';
      r.forEach(x => { const b = document.createElement('button'); b.type = 'button'; b.textContent = x.label; b.onclick = () => { $('#fAddr').value = x.label; setMk(x.lat, x.lon, 17); $('#geoRes').innerHTML = ''; w.approx = false; }; $('#geoRes').appendChild(b); });
    } catch (e) { $('#geoRes').innerHTML = `<span class="c-red small">Ricerca non riuscita (${esc(e.message)}). Senza rete puoi toccare la mappa.</span>`; }
  };
  $('#wf').onsubmit = e => {
    e.preventDefault();
    const name = $('#fName').value.trim(); if (!name) return toast('Il nome è obbligatorio');
    const lat = parseFloat($('#fLat').value.replace(',', '.')), lon = parseFloat($('#fLon').value.replace(',', '.'));
    Object.assign(w, {
      name, type: $('#fType').value, with: $('#fWith').value.trim(), desc: $('#fDesc').value.trim(), date: $('#fDate').value,
      time: $('#fTime').value, end: $('#fEnd').value, timeText: $('#fTT').value.trim(), hard: $('#fHard').checked, optional: $('#fOpt').checked,
      mode: $('#fMode').value, legDep: $('#fDep').value, legArr: $('#fArr').value, ref: $('#fRef').value.trim(), address: $('#fAddr').value.trim(),
      lat: isFinite(lat) ? lat : null, lon: isFinite(lon) ? lon : null, done: $('#fDone').checked
    });
    if (w._moved) w.approx = false; delete w._moved;
    if (isNew) t.wps.push(w);
    sortWps(t); touch(t); toast('Tappa salvata'); go('trip/' + tid);
  };
};
ACT.delWp = async d => {
  const t = getTrip(d.t); const w = t.wps.find(x => x.id === d.w);
  if (!await confirmBox('Eliminare la tappa?', `“${w.name}” sarà rimossa dal programma.`, 'Elimina', true)) return;
  const i = t.wps.indexOf(w); t.wps.splice(i, 1); if ((t.nav?.idx || 0) > i) t.nav.idx--; touch(t); go('trip/' + t.id);
};
ACT.dupWp = d => {
  const t = getTrip(d.t); const i = t.wps.findIndex(x => x.id === d.w); const c = { ...t.wps[i], id: uid(), name: t.wps[i].name + ' (copia)', done: false };
  t.wps.splice(i + 1, 0, c); touch(t); go(`wpt/${t.id}/${c.id}`);
};

/* ---------------- geocodifica (OpenStreetMap Nominatim, max 1 richiesta/s) ---------------- */
let geoLast = 0; const geoCache = (() => { try { return JSON.parse(localStorage.getItem('tn_geo')) || {}; } catch (e) { return {}; } })();
async function geocode(q, limit = 1) {
  const key = limit + '|' + q.toLowerCase();
  if (geoCache[key]) return geoCache[key];
  const wait = 1100 - (Date.now() - geoLast); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  geoLast = Date.now();
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&accept-language=it&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const out = j.map(x => ({ lat: +x.lat, lon: +x.lon, label: x.display_name }));
  geoCache[key] = out; try { localStorage.setItem('tn_geo', JSON.stringify(geoCache)); } catch (e) { }
  return out;
}
async function geocodeMissing(wps, onProg) {
  const todo = wps.filter(w => !hasPos(w) && (w.address || w.name));
  let ok = 0;
  for (let i = 0; i < todo.length; i++) {
    const w = todo[i]; onProg && onProg(i, todo.length, w.name);
    for (const q of [w.address, w.address && w.name ? w.name + ', ' + w.address.split(',').slice(-1)[0] : '', w.name].filter(Boolean)) {
      try { const r = await geocode(q, 1); if (r[0]) { w.lat = r[0].lat; w.lon = r[0].lon; w.approx = true; ok++; break; } } catch (e) { break; }
    }
  }
  onProg && onProg(todo.length, todo.length, '');
  return { ok, total: todo.length };
}
