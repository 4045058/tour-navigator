/* Tour Navigator – sincronizzazione cloud (gist privato GitHub), impostazioni, QR, avvio */
'use strict';
const GFILE = 'tour-navigator.json';
const Sync = {
  state: 'off', msg: '', timer: null, busy: false, again: false,
  paint() { const el = $('#syncDot'); if (!el) return; const L = { off: 'locale', sync: 'sync…', ok: 'sync ✓', err: 'sync ✕' }; el.textContent = L[this.state]; el.className = 'sync ' + (this.state === 'ok' ? 'ok' : this.state === 'err' ? 'err' : ''); el.title = this.msg; },
  set(s, m = '') { this.state = s; this.msg = m; this.paint(); const st = $('#syncStat'); if (st) st.textContent = { off: 'Non attiva', sync: 'Sincronizzazione…', ok: 'Sincronizzato alle ' + hhmm(new Date()), err: 'Errore: ' + m }[s]; },
  schedule() { if (!S.ghToken) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 1500); },
  async gh(path, opt = {}) {
    const r = await fetch('https://api.github.com' + path, { ...opt, headers: { Authorization: 'Bearer ' + S.ghToken, Accept: 'application/vnd.github+json', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 401) throw new Error('token GitHub non valido o scaduto');
    if (r.status === 404 && path.startsWith('/gists/')) { S.gistId = ''; saveSet(); throw new Error('gist non trovato: riprovo a crearlo'); }
    if (!r.ok) throw new Error('GitHub ' + r.status);
    return r.json();
  },
  async ensureGist() {
    if (S.gistId) return S.gistId;
    const list = await this.gh('/gists?per_page=100');
    const g = list.find(x => x.files && x.files[GFILE]);
    if (g) S.gistId = g.id;
    else { const n = await this.gh('/gists', { method: 'POST', body: JSON.stringify({ description: 'Tour Navigator – dati dei viaggi (sincronizzazione)', public: false, files: { [GFILE]: { content: JSON.stringify({ app: 'tour-navigator', v: 1, trips: [] }) } } }) }); S.gistId = n.id; }
    saveSet(); return S.gistId;
  },
  async run() {
    if (!S.ghToken || !navigator.onLine) { this.set(S.ghToken ? 'err' : 'off', 'offline'); return; }
    if (this.busy) { this.again = true; return; }
    this.busy = true; this.set('sync');
    try {
      const id = await this.ensureGist();
      const g = await this.gh('/gists/' + id);
      const f = g.files[GFILE]; let txt = f ? f.content : '{}';
      if (f && f.truncated) txt = await fetch(f.raw_url).then(r => r.text());
      let remote = {}; try { remote = JSON.parse(txt || '{}'); } catch (e) { }
      const before = JSON.stringify(DB.trips);
      const m = new Map();
      for (const t of [...(remote.trips || []), ...DB.trips]) { const o = m.get(t.id); if (!o || (t.updatedAt || 0) > (o.updatedAt || 0)) m.set(t.id, t); }
      DB.trips = [...m.values()];
      const after = JSON.stringify(DB.trips);
      if (after !== before) { persist(); if (curView === 'home' || curView === 'trip') route(); else if (curView === 'nav' && Nav.t) { const nt = getTrip(Nav.t.id); if (nt && nt !== Nav.t) { Nav.t = nt; Nav.onTarget(); } } }
      if (after !== JSON.stringify(remote.trips || [])) await this.gh('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ files: { [GFILE]: { content: JSON.stringify({ app: 'tour-navigator', v: 1, savedAt: Date.now(), trips: DB.trips }) } } }) });
      this.set('ok');
    } catch (e) { this.set('err', e.message); }
    this.busy = false; if (this.again) { this.again = false; this.run(); }
  },
  pairFromHash(s) {
    try { const j = JSON.parse(decodeURIComponent(escape(atob(s)))); if (j.t) { S.ghToken = j.t; S.gistId = j.g || ''; saveSet(); } toast('Telefono collegato alla sincronizzazione'); }
    catch (e) { toast('QR di collegamento non valido'); }
    history.replaceState(null, '', location.pathname + location.search); curView = ''; route(); this.run();
  },
  pairUrl() { return appUrl() + '#pair=' + btoa(unescape(encodeURIComponent(JSON.stringify({ t: S.ghToken, g: S.gistId })))); }
};
function appUrl() { return location.origin + location.pathname.replace(/index\.html$/, ''); }
function qrSvg(text) { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }

VIEWS.settings = () => {
  const local = !/^https:/.test(location.protocol) || /localhost|127\.0\.0\.1/.test(location.hostname);
  app.innerHTML = header('Impostazioni', 'home') + `<main class="wrap">
  <div class="card"><h3>Installa sul telefono</h3>
  ${local ? '<p class="c-amb small">Questa copia gira in locale: il QR funziona solo dopo aver pubblicato l\'app online (vedi LEGGIMI).</p>' : ''}
  <div class="qr">${qrSvg(appUrl())}</div><p class="mono small" style="text-align:center;word-break:break-all">${esc(appUrl())}</p>
  <p class="small"><b>iPhone</b>: inquadra il QR con la Fotocamera → si apre Safari → pulsante Condividi → <i>Aggiungi alla schermata Home</i>.<br><b>Android</b>: inquadra il QR → si apre Chrome → menu ⋮ → <i>Installa app</i> (o <i>Aggiungi a schermata Home</i>).</p>
  <div class="actions" id="instBox"></div></div>

  <div class="card" style="margin-top:12px"><h3>Sincronizzazione cloud</h3>
  <p class="muted small">I viaggi si salvano in un gist <b>privato</b> del tuo account GitHub e si aggiornano su PC, iPhone e Android. Crea il token su github.com → Settings → Developer settings → Personal access tokens → <i>Tokens (classic)</i> → Generate new token, spunta solo <b>gist</b>, scadenza a scelta.</p>
  <label for="sTok">Token GitHub</label><input id="sTok" type="password" autocomplete="off" value="${esc(S.ghToken)}" placeholder="ghp_…">
  <label for="sGist">ID del gist (lascia vuoto: lo trova o lo crea da solo)</label><input id="sGist" value="${esc(S.gistId)}">
  <div class="actions"><button class="pri" data-act="syncSave">Salva e sincronizza</button>${S.ghToken ? '<button data-act="syncPair">QR per collegare un telefono</button><button class="dng" data-act="syncOff">Scollega</button>' : ''}</div>
  <p class="small" id="syncStat"></p><div id="pairBox"></div></div>

  <div class="card" style="margin-top:12px"><h3>Gmail (biglietti e prenotazioni)</h3>
  <p class="muted small">Serve un <b>Client ID OAuth</b> gratuito: console.cloud.google.com → nuovo progetto → <i>API e servizi</i> → abilita <b>Gmail API</b> → <i>Schermata consenso OAuth</i> (Esterno, aggiungi i tuoi due indirizzi come utenti di test) → <i>Credenziali</i> → Crea ID client OAuth → Applicazione web → Origini JavaScript autorizzate: <span class="mono">${esc(location.origin)}</span>. L'app chiede solo la lettura della posta e non salva le email: tiene solo le prenotazioni trovate.</p>
  <label for="sGid">Client ID Google</label><input id="sGid" value="${esc(S.gClientId)}" placeholder="123…apps.googleusercontent.com">
  <div class="actions"><button data-act="gSave">Salva</button></div></div>

  <div class="card" style="margin-top:12px"><h3>Navigazione</h3>
  <label for="sRad">Raggio di arrivo al waypoint (metri, a piedi)</label><input id="sRad" type="number" min="15" max="500" value="${S.radius}">
  <label for="sTiles">Mappa</label><select id="sTiles"><option value="light" ${S.tiles === 'light' || S.tiles === 'osm' ? 'selected' : ''}>Stradale (OpenStreetMap)</option><option value="topo" ${S.tiles === 'topo' ? 'selected' : ''}>Topografica</option><option value="dark" ${S.tiles === 'dark' ? 'selected' : ''}>Notte</option></select>
  <label class="chk"><input type="checkbox" id="sSim" ${S.sim ? 'checked' : ''}> Modalità simulazione (posizione con un tocco sulla mappa, per provare dal PC)</label>
  <div class="actions"><button data-act="navSave">Salva</button></div></div>

  <div class="card" style="margin-top:12px"><h3>Dati</h3>
  <div class="actions"><button data-act="bkExp">Esporta backup (JSON)</button><button data-act="bkSample">Ricarica viaggio di esempio</button></div>
  <p class="muted small">Tour Navigator ${APPV} · mappe © OpenStreetMap e OpenTopoMap · percorsi OSRM (routing.openstreetmap.de) · ricerca indirizzi Nominatim.</p></div>
  </main>`;
  Sync.set(Sync.state, Sync.msg);
  if (deferredInstall) $('#instBox').innerHTML = '<button class="pri" data-act="install">Installa su questo dispositivo</button>';
};
ACT.syncSave = () => { S.ghToken = $('#sTok').value.trim(); S.gistId = $('#sGist').value.trim(); saveSet(); Sync.run().then(() => VIEWS.settings()); };
ACT.syncOff = async () => { if (!await confirmBox('Scollegare la sincronizzazione?', 'I viaggi restano su questo dispositivo e nel gist; il token viene cancellato da qui.', 'Scollega')) return; S.ghToken = ''; S.gistId = ''; saveSet(); Sync.set('off'); VIEWS.settings(); };
ACT.syncPair = async () => {
  if (!S.gistId) await Sync.run();
  $('#pairBox').innerHTML = `<div class="warnbox">Questo QR contiene il tuo token GitHub: mostralo solo ai tuoi telefoni e non fotografarlo né condividerlo. Inquadralo dal telefono <b>dopo</b> aver installato l'app.</div><div class="qr">${qrSvg(Sync.pairUrl())}</div><div class="actions"><button data-act="pairHide">Nascondi QR</button></div>`;
};
ACT.pairHide = () => { $('#pairBox').innerHTML = ''; };
ACT.gSave = () => { S.gClientId = $('#sGid').value.trim(); saveSet(); toast('Client ID salvato'); };
ACT.navSave = () => { S.radius = Math.max(15, +$('#sRad').value || 60); S.tiles = $('#sTiles').value; S.sim = $('#sSim').checked; saveSet(); toast('Impostazioni salvate'); };
ACT.bkExp = () => download('tour-navigator-backup_' + todayISO() + '.json', JSON.stringify({ app: 'tour-navigator', v: 1, trips: trips() }, null, 1), 'application/json');
ACT.bkSample = () => { for (const t of SAMPLE_TRIPS) { const i = DB.trips.findIndex(x => x.id === t.id); const c = { ...JSON.parse(JSON.stringify(t)), updatedAt: Date.now() }; if (i >= 0) DB.trips[i] = c; else DB.trips.push(c); } persist(); Sync.schedule(); toast('Viaggio di esempio ricaricato'); };
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
ACT.install = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; };

/* ---------- avvio ---------- */
if ('serviceWorker' in navigator && /^https:|localhost/.test(location.href)) navigator.serviceWorker.register('sw.js').catch(() => { });
window.addEventListener('online', () => Sync.schedule());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Sync.schedule(); });
setInterval(() => { if (S.ghToken && document.visibilityState === 'visible') Sync.run(); }, 60000);
route();
if (S.ghToken) Sync.run();
