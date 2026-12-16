/* Tour Navigator – importazione file/link e lettura prenotazioni dalle email */
'use strict';
const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/* ---------- euristiche tipo e mezzo ---------- */
function inferTypeNN(name, notes) { const a = inferType(name); if (a !== 'visita') return a; const b = inferType(notes || ''); return ['pranzo', 'cena', 'colazione', 'medico', 'incontro', 'evento'].includes(b) ? b : 'visita'; }
function inferType(text) {
  const s = strip(text);
  const R = [[/pranzo|lunch|almuerzo/, 'pranzo'], [/cena|dinner/, 'cena'], [/colazione|breakfast|desayuno/, 'colazione'], [/medic|dottor|ospedal|clinic|dentist/, 'medico'],
  [/incontro|meeting|riunione|reunion/, 'incontro'], [/hotel|albergo|check-?in|check-?out|alloggio|b&b/, 'hotel'], [/aeroport|airport|volo |flight|aeropuerto/, 'aereo'],
  [/stazion|station|binario|treno|train|estacion/, 'treno'], [/pier|battello|boat|traghett|ferry/, 'battello'], [/\bmetro\b|tube|underground/, 'metro'],
  [/\bbus\b|autobus|coach|pullman/, 'autobus'], [/parcheggio|parking/, 'parcheggio'], [/museo|museum|tate|gallery|galleria|studio tour/, 'museo'],
  [/taxi|transfer/, 'taxi'], [/teatro|concerto|show|cambio della guardia|evento/, 'evento']];
  for (const [r, t] of R) if (r.test(s)) return t;
  return 'visita';
}
function inferMode(notes, prevType, prevNotes = '') {
  const s = strip(notes);
  if (/thameslink|treno|train|frecciarossa|italo|trenitalia|national rail|renfe/.test(s)) return 'train';
  if (/\bline\b|metro|circle|district|jubilee|victoria line|tube|underground/.test(s)) return 'metro';
  if (/uber boat|battello|boat|clipper|traghett|ferry/.test(s)) return 'boat';
  if (/taxi|uber|cab\b|transfer/.test(s)) return 'taxi';
  if (/volo|flight|easyjet|ryanair|aereo|vuelo/.test(s)) return 'plane';
  if (/autobus|\bbus\b|coach|pullman/.test(s)) return 'bus';
  if (/\bauto\b|in macchina|\bcar\b|parcheggio/.test(s)) return 'car';
  if (/a piedi|walk|caminando/.test(s)) return 'walk';
  if (/partenza|\bper\b|verso|departure|\bto\b|salida/.test(strip(prevNotes))) return { treno: 'train', aereo: 'plane', autobus: 'bus', battello: 'boat' }[prevType] || 'walk';
  return 'walk';
}

/* ---------- CSV ---------- */
function parseCSV(txt) {
  txt = txt.replace(/^﻿/, '');
  const first = txt.split(/\r?\n/)[0];
  const delim = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
const COLS = {
  day: ['giorno', 'day', 'dia', 'jour'], date: ['data', 'date', 'fecha'], order: ['ordine', 'order', 'n', '#', 'orden', 'nr'], time: ['ora', 'orario', 'time', 'hora', 'arrivo', 'arrival', 'heure'],
  name: ['tappa', 'nome', 'name', 'titolo', 'title', 'luogo', 'place', 'destinazione', 'waypoint', 'lugar', 'destino', 'evento'], address: ['indirizzo', 'address', 'direccion', 'location', 'ubicacion', 'adresse'],
  notes: ['note', 'notes', 'descrizione', 'description', 'desc', 'nota', 'notas', 'dettagli'], lat: ['lat', 'latitude', 'latitudine', 'latitud', 'y'], lon: ['lon', 'lng', 'long', 'longitude', 'longitudine', 'longitud', 'x'],
  type: ['tipo', 'type', 'categoria', 'category'], mode: ['mezzo', 'mode', 'modo', 'trasporto', 'transport'], with: ['con', 'with', 'persona', 'contatto'], end: ['fine', 'end', 'fin']
};
const MODEKEYS = { walk: ['walk', 'piedi', 'a piedi'], car: ['car', 'auto'], taxi: ['taxi'], bike: ['bike', 'bici'], metro: ['metro'], bus: ['bus', 'autobus'], train: ['train', 'treno'], boat: ['boat', 'battello'], plane: ['plane', 'aereo', 'volo'] };
function csvToWps(txt) {
  const rows = parseCSV(txt); if (rows.length < 2) throw new Error('Il CSV non contiene righe di dati');
  const H = rows[0].map(strip); const col = {};
  for (const [k, names] of Object.entries(COLS)) { const i = H.findIndex(h => names.includes(h)); if (i >= 0) col[k] = i; }
  if (col.name == null) col.name = col.address ?? 0;
  if (col.day != null && col.date == null) { const v = rows[1][col.day] || ''; if (/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(v)) { col.date = col.day; delete col.day; } }
  const out = []; let prevType = '', prevNotes = '';
  for (const r of rows.slice(1)) {
    const g = k => col[k] != null ? (r[col[k]] || '').trim() : '';
    const name = g('name'); if (!name) continue;
    const notes = g('notes'), tRaw = g('time');
    const t = normTime(tRaw);
    const tyIn = strip(g('type')); const type = TYPE[tyIn] ? tyIn : (TYPES.find(x => strip(x[2]).startsWith(tyIn) && tyIn)?.[0] || inferTypeNN(name, notes));
    const mIn = strip(g('mode')); const mode = Object.keys(MODEKEYS).find(k => MODEKEYS[k].includes(mIn)) || inferMode(notes, prevType, prevNotes);
    const w = newWp({ name, address: g('address'), desc: notes, time: t, timeText: t ? '' : tRaw, type, mode, with: g('with'), end: normTime(g('end')) });
    const dv = g('date'); if (dv) w.date = parseDateLoose(dv) || '';
    const dayv = g('day'); if (dayv) { const n = parseInt(dayv.replace(/\D+/g, ''), 10); if (n) w._day = n; }
    const la = parseFloat(g('lat').replace(',', '.')), lo = parseFloat(g('lon').replace(',', '.'));
    if (isFinite(la) && isFinite(lo)) { w.lat = la; w.lon = lo; }
    const tt = notes.match(/(\d{1,2}[:.]\d{2})\s*(?:-|–|→|->)\s*(\d{1,2}[:.]\d{2})/);
    if (tt && MODES[mode]?.t) { w.legDep = normTime(tt[1]); w.legArr = normTime(tt[2]); }
    out.push(w); prevType = type; prevNotes = notes;
  }
  return out;
}
function parseDateLoose(s) {
  s = String(s).trim();
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${pad(+m[2])}-${pad(+m[1])}`; }
  const d = findDates(s)[0]; return d ? d.iso : '';
}

/* ---------- KML / GPX / ICS / JSON / link Google Maps ---------- */
function kmlToWps(txt) {
  const x = new DOMParser().parseFromString(txt, 'text/xml');
  return [...x.getElementsByTagName('Placemark')].map(p => {
    const c = p.getElementsByTagName('Point')[0]?.getElementsByTagName('coordinates')[0]?.textContent.trim().split(',');
    const name = p.getElementsByTagName('name')[0]?.textContent.trim() || 'Punto';
    const desc = htmlToText(p.getElementsByTagName('description')[0]?.textContent || '');
    const when = p.getElementsByTagName('when')[0]?.textContent || '';
    const addr = p.getElementsByTagName('address')[0]?.textContent || '';
    if (!c && !addr) return null;
    const w = newWp({ name, desc, address: addr, type: inferType(name + ' ' + desc), mode: inferMode(desc, '') });
    if (c) { w.lon = +c[0]; w.lat = +c[1]; }
    if (when) { w.date = when.slice(0, 10); w.time = when.slice(11, 16); }
    return w;
  }).filter(Boolean);
}
function gpxToWps(txt) {
  const x = new DOMParser().parseFromString(txt, 'text/xml');
  const pts = [...x.getElementsByTagName('wpt'), ...x.getElementsByTagName('rtept')];
  return pts.map((p, i) => {
    const g = n => p.getElementsByTagName(n)[0]?.textContent.trim() || '';
    const name = g('name') || 'Punto ' + (i + 1), tm = g('time');
    const w = newWp({ name, desc: g('desc') || g('cmt'), lat: +p.getAttribute('lat'), lon: +p.getAttribute('lon'), type: inferType(name) });
    if (tm) { const d = new Date(tm); w.date = isoOf(d); w.time = hhmm(d); }
    return w;
  });
}
function icsToWps(txt) {
  const un = txt.replace(/\r?\n[ \t]/g, '');
  return un.split('BEGIN:VEVENT').slice(1).map(b => {
    const g = k => { const m = b.match(new RegExp('^' + k + '(?:;[^:\\n]*)?:(.*)$', 'm')); return m ? m[1].trim().replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';') : ''; };
    const dt = g('DTSTART'), de = g('DTEND');
    const p = s => { const m = s.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?(Z?)/); if (!m) return null; if (m[6] && m[4]) return new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); return new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)); };
    const s = p(dt), e = p(de); const name = g('SUMMARY') || 'Evento';
    const w = newWp({ name, address: g('LOCATION'), desc: g('DESCRIPTION'), type: inferType(name), date: s ? isoOf(s) : '', time: s && dt.includes('T') ? hhmm(s) : '', end: e && de.includes('T') ? hhmm(e) : '' });
    const geo = g('GEO').split(';'); if (geo.length === 2 && isFinite(+geo[0])) { w.lat = +geo[0]; w.lon = +geo[1]; }
    return w;
  });
}
function gmapsLinkToWps(txt) {
  const links = txt.match(/https?:\/\/\S+/g) || [];
  if (!links.length) throw new Error('Nessun link trovato');
  const out = [];
  for (const u of links) {
    if (/goo\.gl|maps\.app/.test(u)) throw new Error('Link breve (maps.app.goo.gl): aprilo nel browser, poi copia l\'indirizzo completo dalla barra e incollalo qui');
    const url = new URL(u); let pts = [], mode = '';
    if (url.searchParams.get('api') === '1') {
      pts = [url.searchParams.get('origin'), ...(url.searchParams.get('waypoints') || '').split('|'), url.searchParams.get('destination')].filter(Boolean);
      mode = { walking: 'walk', driving: 'car', transit: 'metro', bicycling: 'bike' }[url.searchParams.get('travelmode')] || '';
    } else {
      const m = url.pathname.match(/\/maps\/dir\/(.+?)(?:\/@|\/data=|$)/);
      if (m) pts = m[1].split('/').filter(Boolean).map(s => decodeURIComponent(s.replace(/\+/g, ' ')));
      const pm = url.pathname.match(/\/maps\/(?:place|search)\/([^/]+)/); if (!pts.length && pm) pts = [decodeURIComponent(pm[1].replace(/\+/g, ' '))];
      const at = url.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/); if (!pts.length && at) pts = [at[1] + ',' + at[2]];
      const dm = u.match(/!3e(\d)/); if (dm) mode = ['car', 'bike', 'walk', 'metro'][+dm[1]] || '';
    }
    const named = pts.filter(p => !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(p));
    const coords = [...u.matchAll(/!1d(-?\d+\.\d+)!2d(-?\d+\.\d+)/g)].map(m => ({ lon: +m[1], lat: +m[2] }));
    let k = 0;
    pts.forEach((p, i) => {
      const c = p.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/);
      const w = newWp({ mode: mode || 'walk' });
      if (c) { w.name = 'Punto ' + (out.length + 1); w.lat = +c[1]; w.lon = +c[2]; }
      else { w.name = p.split(',')[0].trim(); w.address = p; w.type = inferType(p); if (coords.length === named.length) { w.lat = coords[k].lat; w.lon = coords[k].lon; } k++; }
      if (i === 0 && out.length === 0) w.mode = 'walk';
      out.push(w);
    });
  }
  return out;
}
function jsonToWps(txt) {
  const j = JSON.parse(txt);
  if (j.trips) return { trips: j.trips };
  if (j.wps) return { trips: [j] };
  if (Array.isArray(j)) return { wps: j.map(x => newWp(x)) };
  throw new Error('JSON non riconosciuto');
}

/* ---------- vista IMPORTA ---------- */
let IMP = null;
VIEWS.import = tid => {
  const t = tid ? getTrip(tid) : null;
  IMP = { tid: t?.id || '' };
  app.innerHTML = header(t ? 'Importa in ' + t.name : 'Importa', t ? 'trip/' + t.id : 'home') + `<main class="wrap">
  <div class="card"><h3>Da file</h3><p class="muted small">CSV (anche quello esportato da Google My Maps o dai tuoi programmi), KML/KMZ di My Maps convertito, GPX, calendario ICS, backup JSON, email salvata (.eml).</p>
  <input type="file" id="impFile" accept=".csv,.txt,.kml,.gpx,.ics,.json,.eml,text/*,application/json"></div>
  <div class="card" style="margin-top:12px"><h3>Link di Google Maps</h3><p class="muted small">Su Google Maps imposta il percorso con le tappe, poi Condividi → Copia link. Se il link è breve (maps.app.goo.gl) aprilo nel browser e copia l'indirizzo completo.</p>
  <textarea id="impLink" placeholder="https://www.google.com/maps/dir/…"></textarea><div class="actions"><button data-act="impLink">Leggi link</button></div></div>
  <div class="card" style="margin-top:12px"><h3>A mano</h3><p class="muted small">Un'unica riga per tappa: <span class="mono">ora; nome; indirizzo; note</span></p>
  <textarea id="impText" placeholder="09:30; Ministero della Difesa; Av. de la Peruanidad, Lima; incontro con il Gen. X&#10;13:00; Pranzo con Y; Miraflores, Lima"></textarea><div class="actions"><button data-act="impText">Leggi righe</button></div></div>
  <div id="impOut"></div></main>`;
  $('#impFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const txt = await f.text(); const n = f.name.toLowerCase();
    try {
      if (n.endsWith('.eml')) { go('mail'); setTimeout(() => Mail.fromRawText(txt, f.name), 50); return; }
      let res;
      if (n.endsWith('.csv') || n.endsWith('.txt') && txt.split('\n')[0].includes(',')) res = { wps: csvToWps(txt) };
      else if (n.endsWith('.kml')) res = { wps: kmlToWps(txt) };
      else if (n.endsWith('.gpx')) res = { wps: gpxToWps(txt) };
      else if (n.endsWith('.ics')) res = { wps: icsToWps(txt) };
      else if (n.endsWith('.json')) res = jsonToWps(txt);
      else res = { wps: csvToWps(txt) };
      impPreview(res, f.name.replace(/\.[^.]+$/, ''));
    } catch (err) { $('#impOut').innerHTML = `<p class="c-red">Non riesco a leggere il file: ${esc(err.message)}</p>`; }
  };
};
ACT.impLink = () => { try { impPreview({ wps: gmapsLinkToWps($('#impLink').value) }, 'Percorso Google Maps'); } catch (e) { $('#impOut').innerHTML = `<p class="c-red">${esc(e.message)}</p>`; } };
ACT.impText = () => {
  const wps = $('#impText').value.split('\n').map(l => l.split(/;|\t/).map(s => s.trim())).filter(p => p.join('')).map(p => {
    const t = normTime(p[0]); const [name, address, desc] = t ? p.slice(1) : p;
    return newWp({ time: t, name: name || address || 'Tappa', address: address || '', desc: desc || '', type: inferType((name || '') + ' ' + (desc || '')), mode: inferMode(desc || '', '') });
  });
  impPreview({ wps }, 'Nuovo viaggio');
};
function impPreview(res, defName) {
  const out = $('#impOut');
  if (res.trips) {
    out.innerHTML = `<div class="card" style="margin-top:12px"><h3>${res.trips.length} viaggi nel file</h3><p class="muted small">${res.trips.map(t => esc(t.name)).join(', ')}</p><div class="actions"><button class="pri" data-act="impTrips">Importa</button></div></div>`;
    IMP.trips = res.trips; return;
  }
  const wps = res.wps; IMP.wps = wps;
  const needDay = wps.some(w => w._day && !w.date), maxDay = Math.max(0, ...wps.map(w => w._day || 0));
  const noDate = wps.some(w => !w.date && !w._day);
  const ts = trips();
  out.innerHTML = `<div class="card" style="margin-top:12px"><h3>${wps.length} tappe trovate</h3>
   <ul class="small" style="max-height:220px;overflow:auto;padding-left:18px">${wps.map(w => `<li>${w._day ? 'G' + w._day + ' ' : ''}${esc(w.date || '')} ${esc(w.time || w.timeText || '')} <b>${esc(w.name)}</b> <span class="badge">${(TYPE[w.type] || TYPE.altro).c}</span> <span class="muted">${esc((MODES[w.mode] || MODES.walk).l)}${hasPos(w) ? '' : ' · da localizzare'}</span></li>`).join('')}</ul>
   ${needDay ? `<label for="impD1">Data del Giorno 1 (il file usa “Giorno 1…${maxDay}”)</label><input id="impD1" type="date" required>` : ''}
   ${noDate ? `<label for="impD0">Data per le tappe senza data</label><input id="impD0" type="date" value="${todayISO()}">` : ''}
   <label for="impDest">Destinazione</label><select id="impDest"><option value="">Nuovo viaggio</option>${ts.map(t => `<option value="${esc(t.id)}" ${t.id === IMP.tid ? 'selected' : ''}>Aggiungi a: ${esc(t.name)}</option>`).join('')}</select>
   <label for="impName">Nome del nuovo viaggio</label><input id="impName" value="${esc(defName)}">
   <label class="chk"><input type="checkbox" id="impGeo" checked> Trova sulla mappa le tappe senza coordinate (OpenStreetMap, circa 1 secondo a tappa)</label>
   <div class="actions"><button class="pri" data-act="impDo">Importa</button></div><div id="impProg"></div></div>`;
}
ACT.impTrips = () => {
  for (const t of IMP.trips) { const ex = DB.trips.find(x => x.id === t.id); if (ex) Object.assign(ex, t, { updatedAt: Date.now() }); else DB.trips.push({ ...t, updatedAt: Date.now() }); }
  persist(); Sync.schedule(); toast('Viaggi importati'); go('home');
};
ACT.impDo = async () => {
  const wps = IMP.wps; const d1 = $('#impD1')?.value, d0 = $('#impD0')?.value;
  if ($('#impD1') && !d1) return toast('Indica la data del Giorno 1');
  wps.forEach(w => { if (w._day && !w.date) w.date = addDays(d1, w._day - 1); if (!w.date && d0) w.date = d0; delete w._day; });
  const dest = $('#impDest').value; let t = dest ? getTrip(dest) : null;
  if (!t) { t = { id: uid(), name: $('#impName').value.trim() || 'Viaggio importato', wps: [], nav: { idx: 0 } }; DB.trips.push(t); }
  t.wps.push(...wps); sortWps(t); touch(t);
  if ($('#impGeo').checked && wps.some(w => !hasPos(w))) {
    $('#impProg').innerHTML = '<p class="small muted" id="gpT"></p><div class="progress"><i id="gpB"></i></div>';
    const r = await geocodeMissing(wps, (i, n, name) => { $('#gpT') && ($('#gpT').textContent = i < n ? `Localizzo ${i + 1}/${n}: ${name}` : 'Fatto'); $('#gpB') && ($('#gpB').style.width = (n ? i / n * 100 : 100) + '%'); });
    touch(t); toast(`Localizzate ${r.ok} tappe su ${r.total}. Controlla quelle con ≈.`);
  }
  go('trip/' + t.id);
};

/* =================== EMAIL: prenotazioni e biglietti =================== */
const MONTHS = { gen: 1, gennaio: 1, jan: 1, january: 1, ene: 1, enero: 1, feb: 2, febbraio: 2, february: 2, febrero: 2, mar: 3, marzo: 3, march: 3, apr: 4, aprile: 4, april: 4, abr: 4, abril: 4, mag: 5, maggio: 5, may: 5, mayo: 5, giu: 6, giugno: 6, jun: 6, june: 6, junio: 6, lug: 7, luglio: 7, jul: 7, july: 7, julio: 7, ago: 8, agosto: 8, aug: 8, august: 8, set: 9, sett: 9, settembre: 9, sep: 9, sept: 9, september: 9, septiembre: 9, ott: 10, ottobre: 10, oct: 10, october: 10, octubre: 10, nov: 11, novembre: 11, november: 11, noviembre: 11, dic: 12, dicembre: 12, dec: 12, december: 12, diciembre: 12 };
function findDates(s) {
  const out = []; const add = (i, y, m, d) => { if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100) out.push({ i, iso: `${y}-${pad(m)}-${pad(d)}` }); };
  for (const m of s.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})/g)) add(m.index, +m[1], +m[2], +m[3]);
  for (const m of s.matchAll(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2}|\d{2})\b/g)) add(m.index, m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th|°|º)?\s+(?:de\s+)?([A-Za-zÀ-ú]{3,10})\.?,?\s+(?:de\s+)?(20\d{2})\b/g)) { const mo = MONTHS[strip(m[2])]; if (mo) add(m.index, +m[3], mo, +m[1]); }
  for (const m of s.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(20\d{2})\b/g)) { const mo = MONTHS[strip(m[1])]; if (mo) add(m.index, +m[3], mo, +m[2]); }
  return out.sort((a, b) => a.i - b.i);
}
function htmlToText(h) {
  if (!h) return '';
  try { const d = new DOMParser().parseFromString(String(h).replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '$&\n'), 'text/html'); d.querySelectorAll('script,style').forEach(x => x.remove()); return (d.body?.textContent || '').replace(/[ \t ]+/g, ' ').replace(/\n\s*\n+/g, '\n'); } catch (e) { return String(h).replace(/<[^>]+>/g, ' '); }
}
const ldTime = v => { const s = typeof v === 'string' ? v : v?.['@value'] || ''; const m = s.match(/(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/); return m ? m[1] + 'T' + (m[2] || '') : ''; };
const placeOf = p => p ? { name: p.name || '', code: p.iataCode || '', address: typeof p.address === 'string' ? p.address : [p.address?.streetAddress, p.address?.postalCode, p.address?.addressLocality, p.address?.addressCountry?.name || p.address?.addressCountry].filter(x => typeof x === 'string' && x).join(', ') } : {};
function fromLD(o) {
  const ty = [].concat(o['@type'] || []).join(' ');
  const f = o.reservationFor || {}; const ref = o.reservationNumber || o.reservationId || '';
  if (/FlightReservation/.test(ty)) {
    const fn = (f.airline?.iataCode || '') + ' ' + (f.flightNumber || '');
    return { kind: 'flight', title: 'Volo ' + fn.trim(), start: ldTime(f.departureTime), end: ldTime(f.arrivalTime), from: placeOf(f.departureAirport), to: placeOf(f.arrivalAirport), ref };
  }
  if (/LodgingReservation/.test(ty)) return { kind: 'hotel', title: f.name || 'Hotel', start: ldTime(o.checkinTime || o.checkinDate), end: ldTime(o.checkoutTime || o.checkoutDate), from: placeOf(f), ref };
  if (/TrainReservation|BusReservation|BoatReservation/.test(ty)) {
    const k = /Train/.test(ty) ? 'train' : /Bus/.test(ty) ? 'bus' : 'boat';
    return { kind: k, title: ({ train: 'Treno ', bus: 'Bus ', boat: 'Battello ' }[k]) + (f.trainNumber || f.busNumber || f.name || ''), start: ldTime(f.departureTime), end: ldTime(f.arrivalTime), from: placeOf(f.departureStation || f.departureBusStop || f.departureBoatTerminal), to: placeOf(f.arrivalStation || f.arrivalBusStop || f.arrivalBoatTerminal), ref };
  }
  if (/FoodEstablishmentReservation/.test(ty)) return { kind: 'food', title: f.name || 'Ristorante', start: ldTime(o.startTime), from: placeOf(f), ref };
  if (/EventReservation/.test(ty)) return { kind: 'event', title: f.name || 'Evento', start: ldTime(f.startDate), end: ldTime(f.endDate), from: placeOf(f.location), ref };
  if (/RentalCarReservation/.test(ty)) return { kind: 'car', title: 'Auto a noleggio ' + (f.brand?.name || ''), start: ldTime(o.pickupTime), end: ldTime(o.dropoffTime), from: placeOf(o.pickupLocation), to: placeOf(o.dropoffLocation), ref };
  return null;
}
const AIRL = 'U2|EJU|EZY|FR|RYR|AZ|ITY|BA|LH|AF|KL|IB|VY|UX|LA|LP|AV|CM|H2|JA|AA|UA|DL|TK|EK|QR|LX|OS|SN|TP|W6|W4|DY|SK|AY|EW|4M|XL|P9|JJ|G3|AD|AR|AM|Y4|VB|2Z|VS|EI|A3|LO|AT|SV|ET|MS|QF|NH|JL|SQ|CX|AC|WS|B6|NK|F9|AS|HA';
function heuristics(msg) {
  const text = (msg.text || htmlToText(msg.html)).slice(0, 60000); const out = [];
  const subj = msg.subject || '';
  const seen = new Set();
  for (const m of text.matchAll(new RegExp(`\\b(${AIRL})\\s?(\\d{2,4})\\b`, 'g'))) {
    const win = text.slice(Math.max(0, m.index - 250), m.index + 350);
    const d = findDates(win)[0]; if (!d) continue;
    const key = m[1] + m[2] + d.iso; if (seen.has(key)) continue; seen.add(key);
    const times = [...win.slice(Math.max(0, d.i - 40)).matchAll(/\b([01]?\d|2[0-3])[:.h]([0-5]\d)\b/g)].map(x => pad(+x[1]) + ':' + x[2]);
    const iata = [...win.matchAll(/\(([A-Z]{3})\)/g)].map(x => x[1]);
    const pair = win.match(/\b([A-Z]{3})\s*(?:→|->|–|-|to|a)\s*([A-Z]{3})\b/);
    const from = pair ? pair[1] : iata[0] || '', to = pair ? pair[2] : iata[1] || '';
    out.push({ kind: 'flight', title: 'Volo ' + m[1] + ' ' + m[2], start: d.iso + 'T' + (times[0] || ''), end: times[1] ? d.iso + 'T' + times[1] : '', from: { code: from, name: from }, to: { code: to, name: to }, low: true });
  }
  if (!out.length && /(prenotazion|conferma|booking|confirmation|reserva|biglietto|ticket|itinerar|check-?in|e-ticket)/i.test(subj + ' ' + text.slice(0, 600))) {
    const d = findDates(text)[0];
    if (d) {
      const after = text.slice(d.i, d.i + 80).match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
      const kind = /hotel|check-?in|alloggio|booking\.com|hilton|marriott|airbnb/i.test(subj + text.slice(0, 1500)) ? 'hotel' : /treno|train|trenitalia|italo|rail|renfe/i.test(subj) ? 'train' : 'other';
      out.push({ kind, title: subj.replace(/^(re|fwd?|i|r):\s*/i, '').slice(0, 80) || 'Prenotazione', start: d.iso + 'T' + (after ? pad(+after[1]) + ':' + after[2] : ''), from: {}, to: {}, low: true });
    }
  }
  return out;
}
function extractReservations(msg) {
  const res = [];
  for (const m of (msg.html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch (e) { continue; }
    const flat = x => Array.isArray(x) ? x.flatMap(flat) : x && x['@graph'] ? flat(x['@graph']) : [x];
    for (const o of flat(j)) { const r = fromLD(o || {}); if (r && r.start) res.push(r); }
  }
  const out = res.length ? res : heuristics(msg);
  return out.map(r => ({ ...r, id: (r.kind + r.title + r.start).replace(/\W+/g, ''), src: msg.subject || '', acct: msg.acct || '', mail: msg.link || '' }));
}
/* MIME (.eml) */
function qpDecode(s) { const b = []; for (let i = 0; i < s.length; i++) { if (s[i] === '=' && /[0-9A-F]{2}/i.test(s.substr(i + 1, 2))) { b.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; } else b.push(s.charCodeAt(i) & 255); } return new Uint8Array(b); }
const dec = (bytes, cs) => { try { return new TextDecoder(cs || 'utf-8').decode(bytes); } catch (e) { return new TextDecoder().decode(bytes); } };
function decodeWords(s) { return String(s || '').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, e, t) => e.toUpperCase() === 'B' ? dec(Uint8Array.from(atob(t), c => c.charCodeAt(0)), cs) : dec(qpDecode(t.replace(/_/g, ' ')), cs)); }
function parseMime(raw) {
  const i = raw.search(/\r?\n\r?\n/); const hdr = i < 0 ? raw : raw.slice(0, i); const body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
  const H = {}; hdr.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach(l => { const k = l.indexOf(':'); if (k > 0) H[l.slice(0, k).toLowerCase()] = l.slice(k + 1).trim(); });
  const ct = H['content-type'] || 'text/plain'; const bm = ct.match(/boundary="?([^";]+)"?/i); const out = { H, parts: [] };
  if (/multipart/i.test(ct) && bm) body.split('--' + bm[1]).slice(1).forEach(p => { if (p.startsWith('--')) return; const sub = parseMime(p.replace(/^\r?\n/, '')); out.parts.push(...(sub.parts.length ? sub.parts : [sub])); });
  else {
    const te = (H['content-transfer-encoding'] || '').toLowerCase(), cs = (ct.match(/charset="?([^";\s]+)/i) || [])[1];
    let bytes = null; try { if (te === 'base64') bytes = Uint8Array.from(atob(body.replace(/\s+/g, '')), c => c.charCodeAt(0)); else if (te === 'quoted-printable') bytes = qpDecode(body.replace(/=\r?\n/g, '')); } catch (e) { }
    out.ct = ct.split(';')[0].trim().toLowerCase(); out.body = bytes ? dec(bytes, cs) : body;
  }
  return out;
}

const Mail = {
  found: (() => { try { return JSON.parse(localStorage.getItem('tn_mail')) || []; } catch (e) { return []; } })(),
  dismissed: (() => { try { return JSON.parse(localStorage.getItem('tn_mail_x')) || []; } catch (e) { return []; } })(),
  save() { try { localStorage.setItem('tn_mail', JSON.stringify(this.found)); localStorage.setItem('tn_mail_x', JSON.stringify(this.dismissed)); } catch (e) { } },
  add(list) { let n = 0; for (const r of list) { if (!this.found.some(x => x.id === r.id)) { this.found.push(r); n++; } } this.found.sort((a, b) => a.start.localeCompare(b.start)); this.save(); return n; },
  upcoming() { const t = addDays(todayISO(), -1); return this.found.filter(r => r.start && r.start.slice(0, 10) >= t && !this.dismissed.includes(r.id)); },
  covered(r) { const d = r.start.slice(0, 10); return trips().find(t => { const [a, b] = tripRange(t); return a && a <= d && d <= b; }); },
  clusters() {
    const list = this.upcoming(); const cl = [];
    for (const r of list) { const d = r.start.slice(0, 10), e = (r.end || r.start).slice(0, 10); const c = cl[cl.length - 1]; if (c && Math.round((parseISO(d) - parseISO(c.to)) / 864e5) <= 2) { c.items.push(r); if (e > c.to) c.to = e; } else cl.push({ from: d, to: e > d ? e : d, items: [r] }); }
    cl.forEach(c => { c.trip = c.items.map(r => this.covered(r)).find(Boolean) || null; c.missing = c.items.filter(r => !this.covered(r)); });
    return cl;
  },
  banner() {
    const el = $('#mailBanner'); if (!el) return;
    const cl = this.clusters().filter(c => !c.trip);
    el.innerHTML = cl.map(c => `<div class="banner"><span>Biglietti ${fmtShort(c.from)}${c.to !== c.from ? '–' + fmtShort(c.to) : ''}: ${c.items.length} prenotazioni senza itinerario. Vuoi crearlo?</span><span class="actions" style="margin:0"><button data-go="mail">Vedi</button></span></div>`).join('');
  },
  async fromRawText(raw, name) {
    let msg;
    if (/^(received|from|subject|mime-version|return-path|delivered-to):/im.test(raw.slice(0, 3000)) && /content-type/i.test(raw)) {
      const m = parseMime(raw); const parts = m.parts.length ? m.parts : [m];
      msg = { subject: decodeWords(m.H.subject), html: parts.filter(p => p.ct === 'text/html').map(p => p.body).join('\n'), text: parts.filter(p => p.ct === 'text/plain').map(p => p.body).join('\n'), acct: name || 'file' };
    } else msg = /<html|<div|<table/i.test(raw) ? { html: raw, subject: name || 'Testo incollato' } : { text: raw, subject: name || 'Testo incollato' };
    const r = extractReservations(msg); const n = this.add(r);
    toast(r.length ? `Trovate ${r.length} prenotazioni (${n} nuove)` : 'Nessuna prenotazione riconosciuta in questo testo');
    if (curView === 'mail') VIEWS.mail();
  },
  async gmail() {
    if (!S.gClientId) return toast('Inserisci prima il Client ID Google in Impostazioni');
    await loadScript('https://accounts.google.com/gsi/client');
    const token = await new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({ client_id: S.gClientId, scope: 'https://www.googleapis.com/auth/gmail.readonly', prompt: 'select_account', callback: r => r.error ? rej(new Error(r.error)) : res(r.access_token), error_callback: e => rej(new Error(e.type || 'accesso annullato')) });
      tc.requestAccessToken();
    });
    const api = async p => { const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + p, { headers: { Authorization: 'Bearer ' + token } }); if (!r.ok) throw new Error('Gmail ' + r.status); return r.json(); };
    const prof = await api('profile'); const acct = prof.emailAddress;
    if (!S.mailAccounts.includes(acct)) { S.mailAccounts.push(acct); saveSet(); }
    const q = 'newer_than:1y -in:sent (subject:(prenotazione OR conferma OR booking OR confirmation OR biglietto OR ticket OR itinerary OR itinerario OR reservation OR reserva OR "carta d\'imbarco" OR "boarding pass" OR "e-ticket") OR category:reservations OR category:travel)';
    const L1 = await api('messages?maxResults=60&q=' + encodeURIComponent(q));
    const ids = (L1.messages || []).map(m => m.id); let all = [];
    const st = $('#mailStat');
    for (let i = 0; i < ids.length; i++) {
      st && (st.textContent = `${acct}: leggo ${i + 1}/${ids.length}…`);
      const m = await api('messages/' + ids[i] + '?format=full');
      const H = Object.fromEntries((m.payload.headers || []).map(h => [h.name.toLowerCase(), h.value]));
      const parts = []; const walk = p => { if (p.parts) p.parts.forEach(walk); else if (p.body?.data) parts.push({ ct: p.mimeType, body: dec(Uint8Array.from(atob(p.body.data.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))) }); }; walk(m.payload);
      all.push(...extractReservations({ subject: H.subject, html: parts.filter(p => p.ct === 'text/html').map(p => p.body).join('\n'), text: parts.filter(p => p.ct === 'text/plain').map(p => p.body).join('\n'), acct, link: `https://mail.google.com/mail/?authuser=${encodeURIComponent(acct)}#all/${m.id}` }));
    }
    const n = this.add(all);
    st && (st.textContent = `${acct}: ${ids.length} email esaminate, ${all.length} prenotazioni (${n} nuove).`);
    VIEWS.mail();
  },
  toWps(r) {
    const W = []; const d = r.start.slice(0, 10), t = r.start.slice(11, 16), ed = (r.end || '').slice(0, 10) || d, et = (r.end || '').slice(11, 16);
    const shift = (date, time, min) => { const x = timeOn(date, time); if (!x) return [date, '']; x.setMinutes(x.getMinutes() + min); return [isoOf(x), hhmm(x)]; };
    const q = p => [p.name, p.code && p.code !== p.name ? p.code : '', p.address].filter(Boolean).join(', ');
    const desc = `${r.title}${r.ref ? ' · rif. ' + r.ref : ''}${r.src ? ' · da email: ' + r.src : ''}`;
    if (r.kind === 'flight') {
      const [d0, t0] = shift(d, t, -120);
      W.push(newWp({ date: d0, time: t0, name: (r.from.name || r.from.code || 'Aeroporto') + ' – partenza', type: 'aereo', hard: true, desc: `${r.title} parte alle ${t || '?'}. In aeroporto 2 ore prima. ${desc}`, address: q(r.from) + (r.from.code ? ' airport' : ''), ref: r.ref || r.title, mode: 'car' }));
      W.push(newWp({ date: ed, time: et, name: (r.to.name || r.to.code || 'Arrivo') + ' – arrivo', type: 'aereo', mode: 'plane', legDep: t, legArr: et, desc, address: q(r.to) + (r.to.code ? ' airport' : ''), ref: r.ref || r.title }));
    } else if (r.kind === 'train' || r.kind === 'bus' || r.kind === 'boat') {
      const [d0, t0] = shift(d, t, -15); const ty = { train: 'treno', bus: 'autobus', boat: 'battello' }[r.kind];
      W.push(newWp({ date: d0, time: t0, name: (r.from.name || 'Stazione') + ' – partenza', type: ty, hard: true, desc: `${r.title} parte alle ${t || '?'}. ${desc}`, address: q(r.from), ref: r.ref }));
      W.push(newWp({ date: ed, time: et, name: (r.to.name || 'Arrivo'), type: ty, mode: r.kind === 'boat' ? 'boat' : r.kind, legDep: t, legArr: et, desc, address: q(r.to), ref: r.ref }));
    } else if (r.kind === 'hotel') {
      W.push(newWp({ date: d, time: t || '15:00', name: r.title + ' – check-in', type: 'hotel', desc, address: q(r.from), ref: r.ref }));
      if (r.end) W.push(newWp({ date: ed, time: et || '11:00', name: r.title + ' – check-out', type: 'hotel', desc, address: q(r.from), ref: r.ref }));
    } else {
      const ty = r.kind === 'food' ? ((+t.slice(0, 2) || 20) < 17 ? 'pranzo' : 'cena') : r.kind === 'event' ? 'evento' : r.kind === 'car' ? 'parcheggio' : 'altro';
      W.push(newWp({ date: d, time: t, name: r.title, type: ty, hard: r.kind === 'event', desc, address: q(r.from || {}), ref: r.ref }));
    }
    return W;
  },
  async create(ci, tid) {
    const c = this.clusters()[ci]; if (!c) return;
    const items = tid ? c.missing : c.items;
    let t = tid ? getTrip(tid) : null;
    if (!t) { t = { id: uid(), name: `Viaggio ${fmtShort(c.from)}${c.to !== c.from ? '–' + fmtShort(c.to) : ''} ${c.from.slice(0, 4)}`, wps: [], nav: { idx: 0 } }; DB.trips.push(t); }
    const wps = items.flatMap(r => this.toWps(r));
    t.wps.push(...wps);
    t.wps.sort((a, b) => ((a.date || '') + (a.time || '99')).localeCompare((b.date || '') + (b.time || '99')));
    touch(t); go('trip/' + t.id); toast('Itinerario creato: cerco le tappe sulla mappa…');
    const r = await geocodeMissing(wps); touch(t);
    if (curView === 'trip' && location.hash.includes(t.id)) VIEWS.trip(t.id);
    toast(`Localizzate ${r.ok} tappe su ${r.total}: controlla le posizioni con ≈`);
  }
};
function loadScript(src) { return new Promise((res, rej) => { if ([...document.scripts].some(s => s.src === src)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('impossibile caricare ' + src)); document.head.appendChild(s); }); }

VIEWS.mail = () => {
  const cl = Mail.clusters(); const ts = trips();
  const kindL = { flight: 'Volo', hotel: 'Hotel', train: 'Treno', bus: 'Bus', boat: 'Battello', food: 'Ristorante', event: 'Evento', car: 'Auto', other: 'Prenotazione' };
  app.innerHTML = header('Biglietti da email', 'home') + `<main class="wrap">
  <div class="card"><h3>Gmail</h3>
  <p class="muted small">Legge in sola lettura le email di prenotazione dell'ultimo anno (voli, treni, hotel, eventi) e propone l'itinerario. Ripeti il pulsante per ogni account (es. carlobassani@gmail.com e 4045058@gmail.com): a ogni giro scegli l'account.${S.mailAccounts.length ? '<br>Account già letti: ' + S.mailAccounts.map(esc).join(', ') : ''}</p>
  ${S.gClientId ? '<div class="actions"><button class="pri" data-act="mailGmail">Cerca nella posta Gmail</button></div>' : '<p class="c-amb small">Per leggere Gmail serve un Client ID Google (gratuito, 5 minuti): vedi Impostazioni → Gmail. Intanto puoi incollare il testo dell\'email qui sotto.</p>'}
  <p class="small" id="mailStat"></p></div>
  <div class="card" style="margin-top:12px"><h3>Incolla un'email o carica un file .eml</h3>
  <textarea id="mailTxt" placeholder="Incolla qui la conferma di prenotazione (testo o HTML)"></textarea>
  <div class="actions"><button data-act="mailPaste">Analizza testo</button><input type="file" id="mailFile" accept=".eml,.txt,.html,message/rfc822" style="max-width:260px"></div></div>
  <h2>Prenotazioni future trovate</h2>
  ${cl.length ? cl.map((c, i) => `<div class="card" style="margin-bottom:10px"><h3>${fmtDay(c.from)}${c.to !== c.from ? ' → ' + fmtDay(c.to) : ''}</h3>
    <ul class="small" style="padding-left:18px">${c.items.map(r => `<li><b>${esc(r.title.startsWith(kindL[r.kind] || '~') ? r.title : (kindL[r.kind] || 'Prenotazione') + ' ' + r.title)}</b> · ${esc(r.start.replace('T', ' '))}${r.from?.name || r.from?.code ? ' · ' + esc(r.from.name || r.from.code) : ''}${r.to?.name || r.to?.code ? ' → ' + esc(r.to.name || r.to.code) : ''}${r.low ? ' <span class="c-amb">(da verificare)</span>' : ''}<br><span class="muted">${esc(r.acct)} · ${esc(r.src)}</span> ${r.mail && r.mail.startsWith('https://') ? `<a href="${esc(r.mail)}" target="_blank" rel="noopener">apri email</a>` : ''} <button class="ghost" style="min-height:32px" data-act="mailDismiss" data-id="${esc(r.id)}">ignora</button></li>`).join('')}</ul>
    ${c.trip ? `<p class="small">Già nel viaggio <b>${esc(c.trip.name)}</b>${c.missing.length ? ` · ${c.missing.length} prenotazioni non ancora inserite` : ' · tutto inserito'}.</p>${c.missing.length ? `<div class="actions"><button data-act="mailCreate" data-c="${i}" data-t="${esc(c.trip.id)}">Aggiungi le mancanti a ${esc(c.trip.name)}</button></div>` : ''}`
      : `<p class="c-amb small">Nessun itinerario per queste date. Vuoi crearlo?</p><div class="actions"><button class="pri" data-act="mailCreate" data-c="${i}">Crea itinerario</button>${ts.length ? `<select id="mailT${i}" style="max-width:260px">${ts.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select><button data-act="mailAddTo" data-c="${i}">Aggiungi a questo viaggio</button>` : ''}</div>`}
  </div>`).join('') : '<p class="muted">Nessuna prenotazione futura trovata finora.</p>'}
  </main>`;
  $('#mailFile').onchange = async e => { const f = e.target.files[0]; if (f) Mail.fromRawText(await f.text(), f.name); };
};
ACT.mailGmail = async () => { try { await Mail.gmail(); } catch (e) { const s = $('#mailStat'); if (s) s.textContent = 'Gmail: ' + e.message; } };
ACT.mailPaste = () => { const v = $('#mailTxt').value.trim(); if (v) Mail.fromRawText(v, 'Testo incollato'); };
ACT.mailDismiss = d => { Mail.dismissed.push(d.id); Mail.save(); VIEWS.mail(); };
ACT.mailCreate = d => Mail.create(+d.c, d.t || '');
ACT.mailAddTo = d => Mail.create(+d.c, $('#mailT' + d.c).value);
