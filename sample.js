/* Viaggio di esempio generico (nessun dato personale): un giorno a Roma.
   I viaggi personali si importano da CSV o arrivano dalla sincronizzazione privata. */
(() => {
  const d = new Date(); d.setDate(d.getDate() + 14);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const W = (id, time, name, type, mode, lat, lon, address, desc, x = {}) => ({ id, date: iso, time, name, type, mode, lat, lon, address, desc, ...x });
  window.SAMPLE_TRIPS = [{
    id: 'esempio-roma', name: 'Esempio – Roma in un giorno', updatedAt: 1, nav: { idx: 0 },
    wps: [
      W('r1', '09:00', 'Roma Termini', 'treno', 'train', 41.9010, 12.5018, 'Piazza dei Cinquecento, Roma', 'Arrivo in treno.', { legDep: '06:30', legArr: '09:00', hard: true }),
      W('r2', '09:40', 'Colosseo', 'museo', 'metro', 41.8902, 12.4922, 'Piazza del Colosseo, Roma', 'Metro B fino a Colosseo. Biglietto con orario.', { end: '11:15', hard: true }),
      W('r3', '11:30', 'Foro Romano', 'visita', 'walk', 41.8925, 12.4853, 'Via della Salaria Vecchia, Roma', ''),
      W('r4', '12:45', 'Pranzo a Monti', 'pranzo', 'walk', 41.8953, 12.4930, 'Rione Monti, Roma', 'Trattoria a scelta.', { end: '14:00' }),
      W('r5', '14:30', 'Fontana di Trevi', 'panorama', 'walk', 41.9009, 12.4833, 'Piazza di Trevi, Roma', ''),
      W('r6', '15:15', 'Pantheon', 'visita', 'walk', 41.8986, 12.4769, 'Piazza della Rotonda, Roma', ''),
      W('r7', '16:00', 'Piazza Navona', 'visita', 'walk', 41.8992, 12.4731, 'Piazza Navona, Roma', ''),
      W('r8', '18:30', 'Roma Termini – rientro', 'treno', 'taxi', 41.9010, 12.5018, 'Piazza dei Cinquecento, Roma', 'Treno di rientro alle 19:00.', { hard: true })
    ]
  }];
})();
