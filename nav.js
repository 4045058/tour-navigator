/* Tour Navigator – navigazione in tempo reale (sola lettura: i dati si cambiano solo in Modifica)
   Ogni fix GPS: proiezione sul percorso, distanza residua lungo la strada, prossima svolta,
   controllo fuori rotta con ricalcolo, aggiornamento ETA/margine sul piano, guida vocale. */
'use strict';
const Nav = {
  t: null, map: null, pos: null, shown: null, watch: null, route: null, routeFrom: null, routeKey: '', routeAt: 0, routing: false,
  useAlt: false, mode: 'follow', timer: null, wake: null, gpsFail: false, simBase: null, simDrive: 0, mk: {}, lastArrive: '',
  proj: null, off: 0, spoken: new Set(), lastFix: 0,

  now() { return this.simBase ? new Date(this.simBase.t + (Date.now() - this.simBase.real)) : new Date(); },
  target() { return this.t?.wps[this.t.nav?.idx ?? 0]; },
  prevWp() { const i = this.t.nav.idx; for (let j = i - 1; j >= 0; j--) if (hasPos(this.t.wps[j])) return this.t.wps[j]; return null; },
  nextAfter() { return this.t.wps[this.t.nav.idx + 1] || null; },
  active() { return Array.isArray(this.route) ? this.route[this.useAlt && this.route[1] ? 1 : 0] : null; },

  start(tid) {
    const t = getTrip(tid); if (!t) return go('home');
    this.t = t; t.nav ||= { idx: 0 };
    if (t.nav.idx >= t.wps.length || t.nav.idx < 0) t.nav.idx = 0;
    if (t.wps[t.nav.idx]?.done) { const k = t.wps.findIndex(w => !w.done); if (k >= 0) t.nav.idx = k; }
    Object.assign(this, { route: null, routeKey: '', useAlt: false, mode: 'follow', proj: null, off: 0, shown: null, pos: null, simDrive: 0 });
    app.innerHTML = `<div class="nav">
      <div class="hud-top"><div class="prev"><span class="badge">FROM</span><b id="nPrev">—</b></div>
        <div class="to"><span class="lbl">TO</span><b id="nNext">—</b><span class="badge" id="nBadge"></span><span class="seq" id="nSeq"></span></div>
        <div class="turn" id="nTurn" hidden><span id="tIco"></span><div><b id="tDist"></b><span id="tTxt"></span></div></div></div>
      <div class="nmapw"><div id="nMap" class="nmap"></div>
        <div class="mapbtns"><button id="bFollow" class="on" data-act="navFollow" aria-label="Segui la mia posizione">SEGUI</button><button id="bOri" data-act="navOrient" aria-label="Orientamento mappa"></button><button id="bView" data-act="navView" aria-label="Panoramica fino al waypoint">VISTA</button><button data-act="navAlt" id="bAlt" aria-label="Rotta alternativa">ALT</button><button id="bVoice" data-act="navVoice" class="${S.voice ? 'on' : ''}" aria-label="Guida vocale">VOCE</button></div>
        <div class="simtag" id="simTag" hidden></div><div class="gpsq" id="gpsQ">GPS…</div></div>
      <div class="hud-bot">
        <div class="fields">
          <div><i>DIS</i><b id="fDis">—</b></div><div><i>ETE</i><b id="fEte">—</b></div>
          <div><i>ETA</i><b id="fEta">—</b></div><div><i>PIANO</i><b id="fPln">—</b></div>
          <div class="st"><span><i>STATO</i><br><b id="fSt">—</b></span><span style="text-align:right"><i>PARTI ENTRO</i><br><b id="fDep">—</b></span></div>
        </div>
        <div class="task" id="nTask"></div>
        <div class="ctrls"><button data-act="navPrev" aria-label="Waypoint precedente">◀ WPT</button><a class="gm" id="gmaps" target="_blank" rel="noopener">G MAPS</a><button data-act="navDirect">DIRECT→</button><button data-act="navNext" aria-label="Waypoint successivo">WPT ▶</button><button data-act="navMenu">MENU</button></div>
      </div></div>`;
    setTimeout(() => this.initMap(), 0);
    this.startGPS(); this.keepAwake();
    clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 1000);
    this.render();
  },
  stop() {
    clearInterval(this.timer); this.timer = null; this.simDrive = 0;
    if (this.watch != null) navigator.geolocation.clearWatch(this.watch); this.watch = null;
    try { this.wake && this.wake.release(); } catch (e) { } this.wake = null;
    try { speechSynthesis.cancel(); } catch (e) { }
    if (this.map) { this.map.remove(); this.map = null; } this.mk = {};
  },
  async keepAwake() { try { if ('wakeLock' in navigator) this.wake = await navigator.wakeLock.request('screen'); } catch (e) { } },
  tick() {
    if (this.simDrive) this.simStep();
    this.maybeRoute(); this.render();
    const q = $('#gpsQ'); if (q) { const age = (Date.now() - this.lastFix) / 1000; q.textContent = this.simDrive || S.sim ? 'SIM' : !this.pos ? 'GPS…' : age > 15 ? `GPS perso ${Math.round(age)} s` : `GPS ±${Math.round(this.pos.acc || 0)} m`; q.className = 'gpsq ' + (age > 15 && !S.sim && !this.simDrive ? 'c-red' : ''); }
  },

  /* ---- mappa ---- */
  initMap() {
    if (!$('#nMap')) return;
    this.map = L.map('nMap', { zoomControl: false, rotate: true, bearing: 0, touchRotate: false, shiftKeyRotate: false, rotateControl: false, compassBearing: false }); tileLayer().addTo(this.map);
    this.oriBtn();
    const pts = this.t.wps.filter(hasPos);
    this.mk.plan = L.polyline([], { color: '#7a8996', weight: 2, opacity: .55, dashArray: '3 7', interactive: false }).addTo(this.map);
    this.mk.alt = L.polyline([], { color: '#0a6fc2', weight: 6, opacity: .55, dashArray: '10 9' }).addTo(this.map).on('click', () => ACT.navAlt());
    this.mk.case = L.polyline([], { color: '#ffffff', weight: 12, opacity: 1 }).addTo(this.map);
    this.mk.leg = L.polyline([], { color: '#d81b8c', weight: 7, opacity: 1 }).addTo(this.map);
    this.mk.ghost = L.polyline([], { color: '#d81b8c', weight: 4, opacity: .8, dashArray: '8 8' }).addTo(this.map);
    this.mk.dots = L.layerGroup().addTo(this.map);
    this.map.on('dragstart', () => this.setMode('free'));
    this.map.on('click', e => { if (S.sim && !this.simDrive) this.fix({ lat: e.latlng.lat, lon: e.latlng.lng, acc: 5, sim: true }); });
    const tw = this.target(), pw = this.prevWp();
    if (tw && hasPos(tw)) this.map.setView([tw.lat, tw.lon], 16); else if (pts[0]) this.map.setView([pts[0].lat, pts[0].lon], 13); else this.map.setView([45.46, 9.19], 4);
    if (S.sim && !this.pos) { const s = pw || (tw && hasPos(tw) ? { lat: tw.lat + .004, lon: tw.lon - .004 } : null); if (s) this.fix({ lat: s.lat, lon: s.lon, acc: 5, sim: true }); }
    this.drawMarkers(); this.drawRoute(); this.view();
  },
  drawMarkers() {
    if (!this.map) return;
    this.mk.dots.clearLayers();
    const i0 = this.t.nav.idx, tw = this.target(), pw = this.prevWp();
    const day = tw?.date; // solo le tappe del giorno del waypoint attivo, per una mappa pulita
    this.mk.plan.setLatLngs(this.t.wps.filter(w => hasPos(w) && w.date === day && this.t.wps.indexOf(w) >= i0).map(w => [w.lat, w.lon]));
    this.t.wps.forEach((w, i) => {
      if (!hasPos(w) || (w.date !== day && w !== pw)) return;
      const st = w === tw ? 'next' : w === pw ? 'prev' : (w.done || i < i0) ? 'done' : 'todo';
      const m = L.marker([w.lat, w.lon], { icon: mkIcon(i + 1, st, w.optional), zIndexOffset: st === 'next' ? 800 : st === 'prev' ? 600 : 0, interactive: st === 'next' || st === 'prev' });
      if (st === 'next') m.bindTooltip(esc(w.name), { className: 'lbl', permanent: true, direction: 'right', offset: [18, 0] });
      if (st === 'prev') m.bindTooltip(esc(w.name), { className: 'lbl', direction: 'left', offset: [-14, 0] });
      m.addTo(this.mk.dots);
    });
  },
  drawOwn() {
    if (!this.map || !this.shown) return;
    const b = this.map.getBearing ? this.map.getBearing() : 0;
    const h = this.shown.hdg == null ? null : (this.shown.hdg + b + 360) % 360, ll = [this.shown.lat, this.shown.lon];
    const html = h == null
      ? `<div class="own"><svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="9" fill="#0a6fc2" stroke="#fff" stroke-width="4"/></svg></div>`
      : `<div class="own" style="transform:rotate(${h}deg)"><svg width="38" height="38" viewBox="0 0 38 38"><path d="M19 3 L32 33 L19 26 L6 33 Z" fill="#0a6fc2" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg></div>`;
    const z = h == null ? 26 : 38, ic = L.divIcon({ className: '', html, iconSize: [z, z], iconAnchor: [z / 2, z / 2] });
    if (!this.mk.own) this.mk.own = L.marker(ll, { interactive: false, zIndexOffset: 2000, icon: ic }).addTo(this.map); else { this.mk.own.setLatLng(ll); this.mk.own.setIcon(ic); }
    const acc = Math.min(this.pos?.acc || 0, 300);
    if (!this.mk.acc) this.mk.acc = L.circle(ll, { radius: acc, color: '#0a6fc2', weight: 1, fillOpacity: .1, interactive: false }).addTo(this.map); else { this.mk.acc.setLatLng(ll); this.mk.acc.setRadius(acc); }
  },
  drawRoute() {
    if (!this.map) return;
    const tw = this.target(), r = Array.isArray(this.route) ? this.route : null;
    const main = this.active(), alt = r && r[1] ? r[this.useAlt ? 0 : 1] : null;
    // il tratto già percorso sparisce: si disegna solo dalla posizione in avanti
    let g = main ? main.geo : [];
    if (main && this.proj) g = [this.proj.pt, ...main.geo.slice(this.proj.seg + 1)];
    this.mk.leg.setLatLngs(g); this.mk.case.setLatLngs(g);
    this.mk.alt.setLatLngs(alt ? alt.geo : []);
    this.mk.ghost.setLatLngs(!main && this.shown && tw && hasPos(tw) ? [[this.shown.lat, this.shown.lon], [tw.lat, tw.lon]] : []);
  },
  setMode(m) { this.mode = m; $('#bFollow')?.classList.toggle('on', m === 'follow'); $('#bView')?.classList.toggle('on', m === 'view'); if (m !== 'free') this.view(true); },
  bearingTo(deg) {
    if (!this.map?.setBearing) return;
    const cur = this.map.getBearing(), d = ((deg - cur + 540) % 360) - 180;
    if (Math.abs(d) < 2) return;
    this.map.setBearing((deg + 360) % 360);
    this.drawOwn(); this.oriBtn();
  },
  oriBtn() {
    const b = $('#bOri'); if (!b) return; const tu = S.orient !== 'north';
    const nb = this.map?.getBearing ? this.map.getBearing() : 0;
    b.innerHTML = `<svg width="18" height="18" viewBox="0 0 18 18" style="transform:rotate(${nb}deg);display:block;margin:0 auto 1px"><path d="M9 1 L13 13 L9 10.5 L5 13 Z" fill="#d0262b"/></svg>${tu ? 'TRK' : 'NORD'}`;
    b.classList.toggle('on', tu);
  },
  view(force) {
    if (!this.map) return;
    const tw = this.target();
    const trk = S.orient !== 'north' && this.mode === 'follow' && this.shown && this.shown.hdg != null;
    this.bearingTo(trk ? -this.shown.hdg : 0);
    if (this.mode === 'follow' && this.shown) {
      const sp = this.pos?.spd || 0, m = MODES[tw?.mode] || MODES.walk;
      const z = m.p === 'car' ? (sp > 22 ? 15 : sp > 10 ? 16 : 17) : 17;
      const d = tw && hasPos(tw) ? hav(this.shown, tw) : 1e9;
      if (d < 250 && tw) this.map.fitBounds([[this.shown.lat, this.shown.lon], [tw.lat, tw.lon]], { padding: [60, 60], maxZoom: 18, animate: true });
      else {
        this.map.setView([this.shown.lat, this.shown.lon], force ? z : Math.max(this.map.getZoom(), z - 1), { animate: false });
        if (trk) this.map.panBy([0, -this.map.getSize().y * 0.17], { animate: false });
      }
    } else if (this.mode === 'view') {
      const pts = []; if (this.shown) pts.push([this.shown.lat, this.shown.lon]); if (tw && hasPos(tw)) pts.push([tw.lat, tw.lon]);
      const r = this.active(); if (r) pts.push(...r.geo.filter((_, i) => i % 5 === 0));
      if (pts.length > 1) this.map.fitBounds(pts, { padding: [50, 50], maxZoom: 17 }); else if (pts[0]) this.map.setView(pts[0], 16);
    }
  },

  /* ---- posizione in tempo reale ---- */
  startGPS() {
    if (S.sim) return;
    if (!navigator.geolocation) { this.gpsFail = true; return; }
    this.watch = navigator.geolocation.watchPosition(p => {
      if (this.simDrive) return;
      this.gpsFail = false;
      const c = p.coords;
      this.fix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, spd: c.speed, hdg: c.heading != null && !isNaN(c.heading) && (c.speed || 0) > .7 ? c.heading : null });
    }, e => {
      if (e.code === 1) { this.gpsFail = true; this.render(); toast('Posizione non consentita: abilitala per questa app nelle impostazioni del telefono (Privacy → Localizzazione)'); }
    }, { enableHighAccuracy: true, maximumAge: 0 });
  },
  fix(p) {
    const prev = this.pos;
    if (prev && p.hdg == null) { const d = hav(prev, p); p.hdg = d > 3 ? bearing(prev, p) : prev.hdg ?? null; }
    if (prev && p.spd == null) { const dt = (Date.now() - this.lastFix) / 1000; if (dt > 0 && dt < 30) p.spd = hav(prev, p) / dt; }
    this.pos = p; this.lastFix = Date.now();
    this.project();
    this.drawOwn(); this.drawRoute();
    this.checkArrival(); this.checkOffRoute(); this.maybeRoute();
    if (this.mode !== 'free') this.view();
    this.render(); this.speak();
  },
  project() {
    const r = this.active(); this.proj = null; this.shown = this.pos ? { ...this.pos } : null;
    if (!r || !this.pos) return;
    const pr = projectOn(r, this.pos); this.proj = pr;
    const car = (MODES[this.target()?.mode] || {}).p === 'car';
    if (pr.xt < (car ? 30 : 12)) { this.shown.lat = pr.pt[0]; this.shown.lon = pr.pt[1]; if (car || this.shown.hdg == null) this.shown.hdg = pr.brg; }
  },
  checkOffRoute() {
    const r = this.active(); if (!r || !this.proj) return;
    const lim = Math.max(35, (this.pos.acc || 0) * 1.3);
    if (this.proj.xt > lim) { if (++this.off >= 2 && Date.now() - this.routeAt > 6000) { this.off = 0; toast('Fuori percorso: ricalcolo'); this.say('Ricalcolo del percorso'); this.maybeRoute(true); } }
    else this.off = 0;
  },
  checkArrival() {
    const tw = this.target(); if (!tw || !hasPos(tw) || !this.pos) return;
    const m = MODES[tw.mode] || MODES.walk;
    const rad = Math.max(S.radius || 60, m.p === 'car' ? 120 : 0, m.t ? 250 : 0, Math.min(this.pos.acc || 0, 150) * .8);
    if (hav(this.pos, tw) <= rad && this.lastArrive !== tw.id) {
      this.lastArrive = tw.id;
      const i = this.t.nav.idx; tw.done = true; tw.arrivedAt = this.now().toISOString();
      if (i < this.t.wps.length - 1) this.t.nav.idx = i + 1;
      touch(this.t); this.onTarget();
      const nx = this.target();
      this.say(`Arrivato a ${tw.name}.` + (nx && nx !== tw ? ` Prossimo waypoint: ${nx.name}.` : ' Fine del programma.'));
      toast(`Arrivato: ${tw.name}` + (nx && nx !== tw ? ` · prossimo: ${nx.name}` : ' · fine programma'), { label: 'Annulla', fn: () => { tw.done = false; this.t.nav.idx = i; this.lastArrive = ''; touch(this.t); this.onTarget(); } });
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    }
  },

  /* ---- percorso ---- */
  async maybeRoute(force) {
    const tw = this.target(); if (!tw || !hasPos(tw) || !this.pos || this.routing) return;
    const m = MODES[tw.mode] || MODES.walk, key = tw.id + '|' + tw.mode;
    if (m.t) { if (this.routeKey !== key) { this.route = null; this.proj = null; this.routeKey = key; this.drawRoute(); } return; }
    const age = Date.now() - this.routeAt;
    if (!force && key === this.routeKey && (this.route !== 'fail' || age < 30000)) return;
    if (!force && key === this.routeKey && age < 15000) return;
    this.routing = true; const from = { lat: this.pos.lat, lon: this.pos.lon };
    const r = await fetchRoute(from, tw, tw.mode);
    this.routing = false;
    if (this.target() !== tw) return;
    if (key !== this.routeKey) this.useAlt = false;
    if (Array.isArray(r)) r.forEach(prepRoute);
    this.route = r; this.routeFrom = from; this.routeKey = key; this.routeAt = Date.now(); this.spoken = new Set([...this.spoken].filter(k => !k.startsWith('s|')));
    this.project(); this.drawOwn(); this.drawRoute(); if (this.mode !== 'free') this.view(); this.render();
  },

  /* ---- calcoli ---- */
  legEstimate(from, w, depart) {
    const m = MODES[w.mode] || MODES.walk;
    const dist = from && hasPos(w) ? hav(from, w) : null;
    if (m.t) {
      const dep = timeOn(w.date, w.legDep), arr = timeOn(w.date, w.legArr);
      if (arr && arr >= depart) return { dist, ete: (arr - depart) / 1000, eta: arr, src: 'orario ' + m.l.toLowerCase() };
      if (dep && dist != null && dep >= depart) { const e = dep.getTime() + dist * 1.3 / (m.v / 3.6) * 1000; return { dist, ete: (e - depart) / 1000, eta: new Date(e), src: 'partenza ' + w.legDep + ' + stima' }; }
      if (dist == null) return {};
      const ete = dist * 1.3 / (m.v / 3.6) + (m === MODES.plane ? 3600 : 300);
      return { dist, ete, eta: new Date(depart.getTime() + ete * 1000), src: 'stima ' + m.l.toLowerCase() };
    }
    if (dist == null) return {};
    const ete = dist * (m.p === 'car' ? 1.4 : 1.3) / (m.v / 3.6);
    return { dist: dist * 1.3, ete, eta: new Date(depart.getTime() + ete * 1000), src: 'linea d\'aria' };
  },
  compute() {
    const tw = this.target(), now = this.now(); if (!tw) return null;
    let c; const r = this.active();
    if (r && this.proj) {
      const rem = Math.max(0, r.dist - this.proj.along), pace = r.dur / Math.max(1, r.dist);
      c = { dist: rem, ete: rem * pace, src: 'percorso ' + (MODES[tw.mode] || MODES.walk).l.toLowerCase() + ' in tempo reale' };
      c.eta = new Date(now.getTime() + c.ete * 1000);
      const st = r.steps.find(s => s.at > this.proj.along + 4);
      if (st) c.turn = { ...st, d: st.at - this.proj.along };
    } else c = this.pos ? this.legEstimate(this.pos, tw, now) : {};
    c.pln = planned(tw);
    c.margin = c.pln && c.eta ? (c.pln - c.eta) / 60000 : null;
    c.far = c.pln ? Math.abs(c.pln - now) > 12 * 3600e3 : false;
    c.depBy = c.pln && c.ete != null ? new Date(c.pln.getTime() - c.ete * 1000) : null;
    const nx = this.nextAfter();
    if (nx && c.eta) {
      const endT = timeOn(tw.date, tw.end);
      const leave = new Date(Math.max(c.eta.getTime(), endT ? endT.getTime() : 0));
      const e2 = this.legEstimate(hasPos(tw) ? tw : null, nx, leave), p2 = planned(nx);
      c.next = { w: nx, eta: e2.eta, margin: p2 && e2.eta ? (p2 - e2.eta) / 60000 : null };
    }
    return c;
  },
  status(c, w) {
    if (c.margin == null || c.far) return { txt: w.time ? (c.far ? 'PIANO: ' + fmtShort(w.date) + ' ' + w.time : 'IN ATTESA DI POSIZIONE') : (w.timeText ? w.timeText.toUpperCase() : 'SENZA ORARIO'), cls: 'c-mute' };
    const m = Math.round(c.margin);
    if (m >= 5) return { txt: `IN ANTICIPO +${m} min`, cls: 'c-grn' };
    if (m >= 0) return { txt: `IN ORARIO (+${m} min)`, cls: 'c-grn' };
    if (m > -5 && !w.hard) return { txt: `AL LIMITE ${m} min`, cls: 'c-amb' };
    return { txt: (w.hard ? 'RISCHIO ' : 'IN RITARDO ') + Math.abs(m) + ' min', cls: 'c-red' };
  },
  render() {
    if (!$('#fDis') || !this.t) return;
    const tw = this.target(), pw = this.prevWp(), n = this.t.wps.length, i = this.t.nav.idx;
    if (!tw) { $('#nNext').textContent = 'Programma vuoto'; return; }
    const ty = TYPE[tw.type] || TYPE.altro;
    $('#nPrev').textContent = pw ? `${pw.name}${pw.time ? ' · ' + pw.time : ''}` : 'Posizione attuale';
    $('#nNext').textContent = tw.name; $('#nBadge').textContent = ty.c; $('#nBadge').className = 'badge' + (tw.hard ? ' hard' : '');
    $('#nSeq').textContent = `${i + 1}/${n}`;
    const c = this.compute(), st = this.status(c, tw);
    this._c = c;
    $('#fDis').textContent = fmtDist(c.dist); $('#fEte').textContent = fmtDur(c.ete);
    $('#fEta').textContent = c.eta ? hhmm(c.eta) : '—';
    $('#fPln').textContent = tw.time || (tw.timeText ? '~' : '—');
    const s = $('#fSt'); s.textContent = st.txt; s.className = st.cls;
    $('#fDep').textContent = c.depBy && !c.far ? hhmm(c.depBy) : '—';
    $('#fDep').className = c.depBy && !c.far && c.depBy < this.now() ? 'c-red' : '';
    // prossima svolta
    const tb = $('#nTurn');
    if (c.turn) { tb.hidden = false; $('#tIco').innerHTML = turnIcon(c.turn); $('#tDist').textContent = fmtDist(c.turn.d); $('#tTxt').textContent = c.turn.type === 'arrive' ? 'Arrivo: ' + tw.name : c.turn.text; }
    else if (c.dist != null && c.dist < 40 && this.active()) { tb.hidden = false; $('#tIco').innerHTML = turnIcon({ type: 'arrive' }); $('#tDist').textContent = fmtDist(c.dist); $('#tTxt').textContent = 'Destinazione: ' + tw.name; }
    else tb.hidden = true;
    const m = MODES[tw.mode] || MODES.walk, r = Array.isArray(this.route) ? this.route : null;
    let alt;
    if (m.t) alt = `<span class="k">ALT</span>${esc(m.l)}: orari reali e alternative con G MAPS`;
    else if (this.route === 'fail') alt = `<span class="k">ALT</span><span class="c-amb">percorso non calcolabile ora: stima in linea d'aria, riprovo</span>`;
    else if (r && r[1]) { const a = r[this.useAlt ? 0 : 1], b = r[this.useAlt ? 1 : 0]; const d = Math.round((a.dur - b.dur) / 60); alt = `<span class="k">ALT</span>rotta alternativa ${d >= 0 ? '+' : ''}${d} min · ${fmtDist(a.dist)}: tocca ALT o la linea blu tratteggiata`; }
    else if (r) alt = `<span class="k">ALT</span>nessuna rotta alternativa`;
    else alt = `<span class="k">ALT</span>${this.pos ? (this.routing ? 'calcolo percorso…' : '—') : 'in attesa di posizione'}`;
    const nx = c.next;
    const nxs = nx ? `<div><span class="k">POI</span>${esc(nx.w.name)}${nx.w.time ? ' · piano ' + esc(nx.w.time) : ''}${nx.eta ? ' · stima ' + hhmm(nx.eta) : ''} ${nx.margin == null ? '' : nx.margin >= 0 ? `<b class="c-grn">+${Math.round(nx.margin)} min</b>` : `<b class="${nx.w.hard ? 'c-red' : 'c-amb'}">${Math.round(nx.margin)} min</b>`}</div>` : '<div><span class="k">POI</span>ultima tappa</div>';
    $('#nTask').innerHTML = `<div><span class="k">${ty.c}</span>${esc(ty.l.replace('…', ''))}${tw.with ? ' <b>' + esc(tw.with) + '</b>' : ''}${tw.time ? ' · ' + esc(tw.time) + (tw.end ? '–' + esc(tw.end) : '') : ''}${tw.optional ? ' · facoltativo' : ''}${tw.ref ? ' · ' + esc(tw.ref) : ''}</div>
      ${tw.desc ? `<div class="muted">${esc(tw.desc)}</div>` : ''}
      <div><span class="k">VIA</span>${esc(m.l)}${tw.legDep ? ' ' + esc(tw.legDep) + (tw.legArr ? '→' + esc(tw.legArr) : '') : ''} · ${esc(c.src || '')}</div>
      <div>${alt}</div>${nxs}`;
    const g = $('#gmaps'); if (hasPos(tw)) g.href = gmapsUrl(this.pos, tw, tw.mode); else g.removeAttribute('href');
    const tag = $('#simTag');
    if (S.sim || this.simDrive || this.simBase || this.gpsFail) { tag.hidden = false; tag.textContent = this.simDrive ? `Simulazione percorso ×${this.simDrive}` : S.sim ? 'Simulazione: tocca la mappa per spostarti' : this.gpsFail ? 'GPS assente' : 'Ora simulata'; if (this.simBase) tag.textContent += ' · ora ' + hhmm(this.now()); }
    else tag.hidden = true;
    $('#bAlt').disabled = !(r && r[1]);
  },

  /* ---- voce ---- */
  say(txt) { if (!S.voice || !('speechSynthesis' in window)) return; try { const u = new SpeechSynthesisUtterance(txt); u.lang = 'it-IT'; u.rate = 1; speechSynthesis.speak(u); } catch (e) { } },
  speak() {
    const c = this._c; if (!c || !c.turn || !S.voice) return;
    const car = (MODES[this.target()?.mode] || {}).p === 'car', th = car ? [600, 150, 25] : [70, 15];
    const d = c.turn.d, k = th.findIndex((x, j) => d <= x && (j === th.length - 1 || d > th[j + 1]));
    if (k < 0) return;
    const key = 's|' + this.routeKey + '|' + c.turn.i + '|' + k; if (this.spoken.has(key)) return; this.spoken.add(key);
    if (c.turn.type === 'arrive') { if (k === th.length - 1) this.say('Stai arrivando a ' + this.target().name); return; }
    this.say(k === th.length - 1 ? c.turn.text : `Tra ${fmtDist(d).replace(',', ' virgola ')}, ${c.turn.text.charAt(0).toLowerCase() + c.turn.text.slice(1)}`);
  },

  /* ---- simulazione di percorso (per provare dal PC) ---- */
  simStep() {
    const tw = this.target(); if (!tw || !hasPos(tw)) return;
    if (!this.pos) { const pw = this.prevWp() || { lat: tw.lat + .004, lon: tw.lon - .004 }; this.fix({ lat: pw.lat, lon: pw.lon, acc: 5, sim: true }); return; }
    const m = MODES[tw.mode] || MODES.walk, step = (m.t ? Math.min(m.v, 40) : m.v) / 3.6 * this.simDrive;
    const r = this.active(); let p;
    if (r && this.proj) p = pointAt(r, this.proj.along + step);
    else { const d = hav(this.pos, tw), f = Math.min(1, step / Math.max(d, 1)); p = [this.pos.lat + (tw.lat - this.pos.lat) * f, this.pos.lon + (tw.lon - this.pos.lon) * f]; }
    if (this.simBase) this.simBase.t += (this.simDrive - 1) * 1000; // il tempo simulato scorre alla stessa velocità
    this.fix({ lat: p[0], lon: p[1], acc: 5, spd: step / this.simDrive, sim: true });
  },
  onTarget() { this.route = null; this.proj = null; this.routeKey = ''; this.useAlt = false; this.off = 0; this.drawMarkers(); this.drawRoute(); this.maybeRoute(true); if (this.mode !== 'free') this.view(true); this.render(); }
};

/* ---- geometria percorso ---- */
function prepRoute(r) {
  const g = r.geo, cum = [0];
  for (let i = 1; i < g.length; i++) cum.push(cum[i - 1] + hav({ lat: g[i - 1][0], lon: g[i - 1][1] }, { lat: g[i][0], lon: g[i][1] }));
  r.cum = cum; r.len = cum[cum.length - 1] || 1;
  let j = 0;
  r.steps = (r.rawSteps || []).map((s, i) => {
    const [lo, la] = s.maneuver.location; let best = j, bd = 1e12;
    for (let k = j; k < g.length; k++) { const d = (g[k][0] - la) ** 2 + (g[k][1] - lo) ** 2; if (d < bd) { bd = d; best = k; } if (d > bd * 50 && k > best + 30) break; }
    j = best;
    return { i, at: cum[best] * (r.dist / r.len), type: s.maneuver.type, mod: s.maneuver.modifier || '', exit: s.maneuver.exit, name: s.name || s.ref || '', text: stepText(s) };
  }).filter(s => s.type !== 'depart');
}
function projectOn(r, p) {
  const g = r.geo, k = Math.cos(p.lat * Math.PI / 180) * 111320, ky = 110540;
  let best = { xt: 1e12 };
  for (let i = 0; i < g.length - 1; i++) {
    const ax = (g[i][1] - p.lon) * k, ay = (g[i][0] - p.lat) * ky, bx = (g[i + 1][1] - p.lon) * k, by = (g[i + 1][0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x, y);
    if (d < best.xt) best = { xt: d, seg: i, t, pt: [g[i][0] + (g[i + 1][0] - g[i][0]) * t, g[i][1] + (g[i + 1][1] - g[i][1]) * t] };
  }
  if (best.seg == null) return { xt: 0, seg: 0, along: 0, pt: g[0], brg: null };
  const segLen = r.cum[best.seg + 1] - r.cum[best.seg];
  best.along = (r.cum[best.seg] + segLen * best.t) * (r.dist / r.len);
  const a = g[best.seg], b = g[best.seg + 1]; best.brg = bearing({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] });
  return best;
}
function pointAt(r, along) {
  const s = along * (r.len / r.dist), g = r.geo;
  if (s >= r.len) return g[g.length - 1];
  let i = 1; while (i < r.cum.length && r.cum[i] < s) i++;
  const f = (s - r.cum[i - 1]) / Math.max(1e-6, r.cum[i] - r.cum[i - 1]);
  return [g[i - 1][0] + (g[i][0] - g[i - 1][0]) * f, g[i - 1][1] + (g[i][1] - g[i - 1][1]) * f];
}
const DIRS = { left: 'a sinistra', 'slight left': 'leggermente a sinistra', 'sharp left': 'decisamente a sinistra', right: 'a destra', 'slight right': 'leggermente a destra', 'sharp right': 'decisamente a destra', straight: 'dritto', uturn: 'con un\'inversione a U' };
function stepText(s) {
  const m = s.maneuver, mod = m.modifier || '', name = s.name ? ` su ${s.name}` : '', dir = DIRS[mod] || '';
  switch (m.type) {
    case 'arrive': return 'Sei arrivato a destinazione';
    case 'roundabout': case 'rotary': case 'roundabout turn': return `Alla rotonda prendi la ${m.exit ? m.exit + 'ª ' : ''}uscita${name}`;
    case 'exit roundabout': case 'exit rotary': return 'Esci dalla rotonda' + name;
    case 'merge': return 'Immettiti' + name;
    case 'on ramp': return 'Prendi la rampa' + (dir ? ' ' + dir : '') + name;
    case 'off ramp': return 'Prendi l\'uscita' + (dir ? ' ' + dir : '') + name;
    case 'fork': return 'Al bivio tieni ' + (dir || 'la direzione') + name;
    case 'continue': case 'new name': return mod && mod !== 'straight' ? 'Prosegui ' + dir + name : 'Prosegui dritto' + name;
    case 'end of road': return 'In fondo alla strada gira ' + dir + name;
    default: return mod === 'straight' ? 'Prosegui dritto' + name : mod === 'uturn' ? 'Fai inversione a U' + name : 'Gira ' + dir + name;
  }
}
function turnIcon(s) {
  const A = (d, extra = '') => `<svg viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
  if (s.type === 'arrive') return A('<path d="M24 44 V30"/><path d="M14 18 L24 4 L34 18 L24 30 Z" fill="#d81b8c" stroke="#fff"/>');
  if (/roundabout|rotary/.test(s.type)) return A('<circle cx="24" cy="22" r="9"/><path d="M24 44 V31"/><path d="M31 15 L40 6 M33 6 H40 V13"/>');
  const mod = s.mod || 'straight';
  if (mod === 'uturn') return A('<path d="M32 44 V18 a8 8 0 0 0 -16 0 V30"/><path d="M10 24 L16 30 L22 24"/>');
  const ang = { straight: 0, 'slight right': 35, right: 90, 'sharp right': 135, 'slight left': -35, left: -90, 'sharp left': -135 }[mod] ?? 0;
  const rad = ang * Math.PI / 180, ex = 24 + Math.sin(rad) * 15, ey = 22 - Math.cos(rad) * 15;
  const hx = (a) => [ex - Math.sin(rad + a) * 8, ey + Math.cos(rad + a) * 8];
  const [h1x, h1y] = hx(.7), [h2x, h2y] = hx(-.7);
  return A(`<path d="M24 44 V24 L${ex.toFixed(1)} ${ey.toFixed(1)}"/><path d="M${h1x.toFixed(1)} ${h1y.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${h2x.toFixed(1)} ${h2y.toFixed(1)}"/>`);
}

async function fetchRoute(from, to, mode) {
  const m = MODES[mode] || MODES.walk; if (m.t) return null;
  const prof = { foot: 'routed-foot', car: 'routed-car', bike: 'routed-bike' }[m.p];
  const c = `${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}`;
  const q = '?overview=full&geometries=geojson&alternatives=true&steps=true';
  const urls = [`https://routing.openstreetmap.de/${prof}/route/v1/driving/${c}${q}`];
  if (m.p === 'car') urls.push(`https://router.project-osrm.org/route/v1/driving/${c}${q}`);
  for (const u of urls) {
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(u, { signal: ctl.signal }); clearTimeout(tm);
      if (!r.ok) continue; const j = await r.json();
      if (j.code === 'Ok' && j.routes?.length) return j.routes.slice(0, 2).map(x => ({ dist: x.distance, dur: x.duration, geo: x.geometry.coordinates.map(p => [p[1], p[0]]), rawSteps: (x.legs || []).flatMap(l => l.steps || []) }));
    } catch (e) { }
  }
  return 'fail';
}

VIEWS.nav = tid => Nav.start(tid);
ACT.navFollow = () => Nav.setMode('follow');
ACT.navOrient = () => { S.orient = S.orient === 'north' ? 'trk' : 'north'; saveSet(); if (S.orient === 'trk' && Nav.mode !== 'follow') Nav.setMode('follow'); else Nav.view(true); Nav.oriBtn(); toast(S.orient === 'north' ? 'Nord in alto' : 'Direzione di marcia in alto (TRK UP)'); };
ACT.navView = () => Nav.setMode(Nav.mode === 'view' ? 'follow' : 'view');
ACT.navVoice = () => { S.voice = !S.voice; saveSet(); $('#bVoice')?.classList.toggle('on', S.voice); if (S.voice) Nav.say('Guida vocale attiva'); else try { speechSynthesis.cancel(); } catch (e) { } };
ACT.navAlt = () => { if (Array.isArray(Nav.route) && Nav.route[1]) { Nav.useAlt = !Nav.useAlt; Nav.project(); Nav.drawRoute(); Nav.render(); toast(Nav.useAlt ? 'Rotta alternativa attiva' : 'Rotta principale attiva'); } };
ACT.navPrev = () => { if (Nav.t.nav.idx > 0) { Nav.t.nav.idx--; Nav.lastArrive = ''; touch(Nav.t); Nav.onTarget(); } };
ACT.navNext = () => { if (Nav.t.nav.idx < Nav.t.wps.length - 1) { Nav.t.nav.idx++; Nav.lastArrive = ''; touch(Nav.t); Nav.onTarget(); } };
ACT.navDirect = () => modal('DIRECT → scegli il waypoint', `<p class="muted small">Cambia solo la destinazione della navigazione: le tappe non vengono modificate.</p><div class="georesults">${Nav.t.wps.map((w, i) => `<button data-i="${i}" class="dt ${i === Nav.t.nav.idx ? 'pri' : ''}">${i + 1}. ${esc(w.time || w.timeText || '')} ${esc(w.name)}${w.done ? ' ✓' : ''}</button>`).join('')}</div>`, [{ label: 'Chiudi', value: null }]);
document.addEventListener('click', e => {
  const b = e.target.closest('#modal button.dt'); if (!b) return;
  Nav.t.nav.idx = +b.dataset.i; Nav.lastArrive = ''; touch(Nav.t); $('#modal').hidden = true; Nav.onTarget();
});
ACT.navMenu = async () => {
  const v = await modal('Menu navigazione', `
    <div class="actions"><button data-k="simGo" class="${Nav.simDrive ? '' : 'pri'}">${Nav.simDrive ? 'Ferma la simulazione' : 'Simula il percorso (×4)'}</button><button data-k="clkPlan">Ora = 15 min prima del piano</button></div>
    <p class="muted small">La simulazione percorre la strada calcolata come se fossi in movimento: serve a vedere dal PC come funziona la guida in tempo reale. Sul telefono, senza simulazione, la posizione è quella del GPS.</p>
    <label class="chk"><input type="checkbox" id="mSim" ${S.sim ? 'checked' : ''}> Posizione manuale: tocca la mappa per spostarti</label>
    <label for="mClk">Ora simulata (vuoto = ora reale)</label><input id="mClk" type="datetime-local" value="${Nav.simBase ? isoOf(Nav.now()) + 'T' + hhmm(Nav.now()) : ''}">
    <label for="mTiles">Mappa</label><select id="mTiles"><option value="light" ${S.tiles === 'light' || S.tiles === 'osm' ? 'selected' : ''}>Stradale (OpenStreetMap)</option><option value="topo" ${S.tiles === 'topo' ? 'selected' : ''}>Topografica</option><option value="dark" ${S.tiles === 'dark' ? 'selected' : ''}>Notte</option></select>
    <p class="muted small">Per cambiare una tappa esci dalla navigazione e apri la pagina Modifica: qui i dati sono protetti.</p>`,
    [{ label: 'Esci dalla navigazione', value: 'exit' }, { label: 'Applica', pri: true, value: m => ({ sim: $('#mSim', m).checked, clk: $('#mClk', m).value, tiles: $('#mTiles', m).value }) }]);
  if (v === 'exit') return go('trip/' + Nav.t.id);
  if (!v) return;
  const changed = v.sim !== S.sim || v.tiles !== S.tiles;
  S.sim = v.sim; S.tiles = v.tiles; saveSet();
  Nav.simBase = v.clk ? { t: new Date(v.clk).getTime(), real: Date.now() } : null;
  if (changed) { const sb = Nav.simBase; Nav.stop(); Nav.start(Nav.t.id); Nav.simBase = sb; } else Nav.render();
};
document.addEventListener('click', e => {
  const b = e.target.closest('#modal [data-k]'); if (!b) return;
  if (b.dataset.k === 'clkPlan') { const p = planned(Nav.target()); if (!p) return toast('La tappa non ha un orario'); const d = new Date(p.getTime() - 15 * 60000); $('#mClk').value = isoOf(d) + 'T' + hhmm(d); }
  if (b.dataset.k === 'simGo') {
    $('#modal').hidden = true;
    if (Nav.simDrive) { Nav.simDrive = 0; toast('Simulazione fermata'); }
    else {
      Nav.simDrive = 4;
      if (!Nav.simBase) { const p = planned(Nav.target()); Nav.simBase = { t: p ? p.getTime() - 20 * 60000 : Date.now(), real: Date.now() }; }
      Nav.say('Simulazione del percorso avviata'); Nav.setMode('follow');
    }
    Nav.render();
  }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && curView === 'nav') Nav.keepAwake(); });
