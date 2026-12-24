/* Where the screens get and save things: the server (src/invites.js).
   The desk side has everything; the trade's side has one bid and can only open it and sign it. */
const STORE = (() => {
  const trade = document.documentElement.dataset.side === 'trade', base = trade ? location.pathname.replace(/\/$/, '') : '/desk/bids';
  let D, ME, changed, last = '', busy = 0, turn = 0;   // turn: a look that started before a save must not put the old picture back
  const ask = async (path, opt) => {
    const r = await fetch(base + path, { credentials: 'same-origin', cache: 'no-store', ...opt }), d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    if (r.status === 401 && !trade) location.href = '/signin?next=/desk/bids';
    throw Object.assign(Error(d.error || 'That did not work.'), { plain: !!d.error, status: r.status });
  };
  const send = (path, data) => ask(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const fill = s => {
    const t = JSON.stringify(s); if (t === last) return false; last = t; Object.assign(ME, s.me);
    if (trade) { D.jobs = { mine: s.job }; D.bids = { [key]: { job: 'mine', ...s.bid } }; } else for (const c of ['jobs', 'trades', 'bids', 'notes']) D[c] = s[c];
    return true;
  };
  const look = async () => { if (busy) return; const t = turn, s = await ask(trade ? '/view' : '/state'); if (!busy && t === turn && fill(s)) changed('trades'); };
  const key = trade ? base.slice(3, 15) : '';   // names this link's half-typed bid on this phone
  const start = async (d, me, on, stuck) => {
    D = d; ME = me; changed = on;
    try { fill(await ask(trade ? '/view' : '/state')); on('trades'); }
    catch (e) { if (trade && e.status === 404) { D.bids = {}; on('trades'); } else stuck(trade ? 'The job would not open. Check your internet and load it again.' : 'Your jobs would not open. Load the page again.'); return; }
    const again = () => { if (document.visibilityState === 'visible') look().catch(e => { if (trade && e.status === 404) { D.bids = {}; changed('trades'); } }); };
    document.addEventListener('visibilitychange', again); setInterval(again, trade ? 60000 : 20000);
  };
  if (trade) return {
    start, files: '/bids/', only: key, pic: p => /^\d+$/.test(p) ? base + '/photo/' + p : '',
    opened: () => ask('/opened', { method: 'POST' }),
    async sign(code, v) {
      busy++; turn++;
      try { fill(await send('/sign', v)); }
      catch (e) { busy--; if (e.status === 409) await look().catch(() => {}); throw e; }
      busy--; changed('trades');
    }
  };
  const act = async (name, d) => { busy++; turn++; try { const r = await send('/do', { act: name, ...d }); fill(r.state); changed('trades'); return r; } finally { busy--; } };
  const links = {};
  return {
    start, files: '/bids/', desk: '/desk', pic: p => /^\d+$/.test(p) ? '/files/' + p : '',
    photo: async blob => (await ask('/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob })).id,
    saveJob: async (id, job, who) => (await act('saveJob', { id, ...job, who })).id,
    deleteJob: id => act('deleteJob', { id }), note: (id, text) => act('note', { id, text }),
    saveTrade: async (id, t) => (await act('saveTrade', { id, ...t })).id, dropTrade: id => act('dropTrade', { id }),
    invite: (job, trade) => act('invite', { job, trade }), link: async id => links[id] = links[id] || (await act('link', { id })).link,
    mark: (id, what) => act('mark', { id, what }), ask: (id, text) => act('ask', { id, text }), pass: (id, on) => act('pass', { id, on }),
    approve: (id, v) => act('approve', { id, ...v }), unapprove: id => act('unapprove', { id }), clear: id => act('clear', { id }), remove: id => act('remove', { id })
  };
})();
