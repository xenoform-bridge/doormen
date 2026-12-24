/* The Door Men bids: the screens, for both sides.
     #jobs  #new-job  #job-ID  #edit-ID  #trades   his side (signed in)
     #bid-CODE                                     the trade's side
   Every read and save goes through STORE (store.js), which asks the server. The server decides who may see and do what. */
const S = STORE;
const ME = { name: '', first: '', company: 'The Door Men', email: 'Hello@thedoormen.ca' };   // name and first come from the signed-in account
const from = () => ME.first === ME.company ? ME.company : `${ME.first} at ${ME.company}`;
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const money = n => '$' + Number(n).toLocaleString('en-CA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const num = s => { const n = parseFloat(String(s ?? '').replace(/[^0-9.]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const date = s => { const [a, b, c] = String(s).split('-').map(Number); return new Date(a, b - 1, c); };
const day = s => date(s).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const stamp = t => new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const days = (a, b) => Math.round((date(b) - date(a)) / 864e5) + 1;
const first = n => String(n || '').trim().split(/\s+/)[0] || 'there';
const call = b => b.sample ? b.name : first(b.name);
const many = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const matTotal = m => Math.round((m || []).reduce((t, x) => t + x.q * x.p, 0) * 100) / 100;
const street = a => String(a || '').split(',')[0];
const pic = p => p ? S.pic(p) : '';
let sayT; const say = t => { const e = $('#say'); e.textContent = t; clearTimeout(sayT); sayT = setTimeout(() => { e.textContent = ''; }, 2200 + t.length * 55); };
const keep = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private browsing */ } } };

/* A door tells you where a trade is: shut, ajar once opened, wide open with a bid in, ticked when approved. */
const door = k => {
  const frame = f => `<path d="M4 34V2.5h22V34" fill="${f}" stroke="currentColor" stroke-width="2.4"/><path d="M1 34.5h28" stroke="currentColor" stroke-width="2.4"/>`;
  const leaf = { shut: frame('none') + '<circle cx="21.5" cy="19" r="1.7" fill="currentColor"/>', ajar: frame('#C99A3E') + '<path d="M4 2.5 19 6v28H4z" fill="#EEE6D8" stroke="#1F2D25" stroke-width="2"/><circle cx="15.6" cy="20" r="1.6" fill="#1F2D25"/>', open: frame('#C99A3E') + '<path d="M4 2.5 9.5 7.5V34H4z" fill="#EEE6D8" stroke="#1F2D25" stroke-width="2"/>', yes: frame('#C99A3E') + '<path d="m9.5 18.5 4 4.5 8-10" fill="none" stroke="#1F2D25" stroke-width="3.2"/>', no: frame('none') + '<path d="m10.5 13.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="2.4"/>' }[k];
  return `<svg class="door" viewBox="0 0 30 36" aria-hidden="true">${leaf}</svg>`;
};
const X = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="m3 3 12 12M15 3 3 15" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

/* ---------- where things are kept ---------- */
const D = { jobs: {}, trades: {}, bids: {}, notes: {} };
const bidsOf = j => Object.entries(D.bids).filter(([, b]) => b.job === j).map(([code, b]) => ({ code, ...b }));
/* The only things the trade's screen is given. The server sends a trade exactly this and nothing else (src/invites.js). */
const tradeView = (j, b) => ({ name: b.name, address: j.address, place: j.place, items: j.items.map(({ t, d, photo }) => ({ t, d, photo })), buy: j.buy || 'us', mats: j.mats.map(({ q, n, p, about }) => ({ q, n, p, about })), rev: j.rev || 1, ask: b.ask, price: b.price, start: b.start, finish: b.finish, signer: b.signer, sig: b.sig, signedAt: b.signedAt, ok: b.ok, passAt: b.passAt, sample: b.sample });
const state = b => b.ok ? 'yes' : b.passAt ? 'no' : b.signedAt ? 'open' : b.openedAt ? 'ajar' : 'shut';
const asked = b => b.ask && (!b.signedAt || b.ask.at > b.signedAt);
const status = b => b.ok ? 'Approved. ' + (b.toldAt ? call(b) + ' was told ' + stamp(b.toldAt) : call(b) + ' hasn\'t been told yet') : b.passAt ? 'You said no thanks' : asked(b) && b.signedAt ? 'You answered ' + stamp(b.ask.at) : b.signedAt ? 'Bid in ' + stamp(b.signedAt) : b.openedAt ? 'Opened ' + stamp(b.openedAt) + ', no bid yet' : b.sentAt ? 'Link copied ' + stamp(b.sentAt) + ', not opened yet' : 'Link not sent yet';

async function run(fn, ok) { try { await fn(); if (ok) say(ok); return true; } catch (e) { console.error(e); say(e && e.plain ? e.message : 'That did not save. Check your internet and try again.'); return false; } }

/* ---------- his side ---------- */
const shell = (tab, body) => `<header class="top"><div class="w"><a href="#jobs" aria-label="All jobs"><img src="${S.files}logo.jpg" alt="The Door Men" width="62" height="58"></a><nav aria-label="Main"><a href="#jobs"${tab === 'jobs' ? ' aria-current="page"' : ''}>Jobs</a><a href="#trades"${tab === 'trades' ? ' aria-current="page"' : ''}>Trades</a></nav>${tab === 'form' ? '' : '<a class="b" href="#new-job">New job</a>'}</div></header>
${S.test ? '<div class="test"><p class="w">Test mode. Trades can\'t open their links yet.</p></div>' : ''}<main class="mine"><div class="w">${body}</div></main>`;
const html = (el, h) => { if (el && el._h !== h) { el._h = h; el.innerHTML = h; } };

function drawJobs() {
  const J = Object.entries(D.jobs).sort((a, b) => b[1].at - a[1].at);
  html($('#list'), J.length ? '<ul class="jobs">' + J.map(([k, j]) => {
    const B = bidsOf(k), inn = B.filter(b => b.signedAt).length, yes = B.find(b => b.ok), low = Math.min(...B.filter(b => b.signedAt && !b.passAt).map(b => b.price)) % Infinity || 0, p = pic((j.items.find(i => i.photo) || {}).photo);
    return `<li><a href="#job-${esc(k)}">${p ? `<img src="${p}" alt="">` : '<span class="no"></span>'}<div><h2>${esc(street(j.address))}</h2><p><b>${yes ? esc(yes.name) + ' has it' : !B.length ? 'No trades picked yet' : inn && inn === B.length ? 'All bids in, ready to pick' : inn + ' of ' + many(B.length, 'bid') + ' in'}</b>${low && !yes ? '. Lowest ' + money(low) : ''}</p><ul class="doors">${B.map(b => `<li>${door(state(b))}${esc(call(b))}</li>`).join('')}</ul></div></a></li>`;
  }).join('') + '</ul>' : '<div class="empty"><h2>No jobs yet</h2><p>Add the address, one line per repair and a photo of each. Then pick who gets to bid.</p><a class="b" href="#new-job">Make the first job</a></div>');
}

function bidRow(b, j, lo, hi, T) {
  const s = state(b), tot = matTotal(j.mats), span = Math.max(1, days(lo, hi)), c = esc(b.code);
  const old = b.signedAt && b.rev !== (j.rev || 1) && !b.ok;
  const main = b.ok ? `<button class="${b.toldAt ? 'b2' : 'b'}" data-do="send" data-c="${c}">Tell ${esc(call(b))} ${b.toldAt ? 'again' : 'the good news'}</button><button class="lk" data-do="pdf" data-c="${c}">Save the signed PDF</button>`
    : b.passAt ? `<button class="lk" data-do="unpass" data-c="${c}">Put back in</button>`
    : b.signedAt ? `<button class="${T.low === b.code || T.n === 1 ? 'b' : 'b2'}" data-do="approve" data-c="${c}">Approve</button><button class="lk" data-do="answer" data-c="${c}">Reply</button>`
    : `<button class="${b.openedAt || b.sentAt ? 'b2' : 'b'}" data-do="send" data-c="${c}">${b.sentAt ? 'Get the link again' : 'Get ' + esc(call(b)) + '\'s link'}</button><button class="lk" data-do="as" data-c="${c}">See it as ${esc(call(b))}</button>`;
  const more = [b.ok && ['unok', 'Pick someone else'], b.signedAt && !b.ok && ['pdf', 'Save the PDF'], b.signedAt && !b.passAt && !b.ok && ['pass', 'Say no thanks'], b.signedAt && ['as', 'See it as ' + call(b)], b.signedAt && !b.ok && ['send', 'Get the link again'], (b.signedAt || b.openedAt || b.sentAt) && !b.ok && ['clear', 'Start this bid over'], !b.ok && ['remove', 'Take off this job']].filter(Boolean);
  return `<li class="${b.ok ? 'done-bid' : ''}"><div class="who">${door(s)}<div><h3>${esc(b.name)}${b.sample ? ' <span class="tag">Sample</span>' : ''}</h3><p>${esc(status(b))}</p></div>${b.signedAt ? `<div class="amt"><b>${money(b.price)}</b><span>labour</span></div>` : ''}</div>
${b.signedAt ? `<div class="when"><p>${day(b.start)} to ${day(b.finish)}, ${many(days(b.start, b.finish), 'day')}${T.low === b.code ? ' <span class="tag gold">Lowest</span>' : ''}${T.soon === b.code ? ' <span class="tag gold">Done first</span>' : ''}</p>${tot && b.ok ? `<p>${money(b.price + tot)} with materials, before GST</p>` : ''}${T.n > 1 && !b.ok ? `<div class="cal" aria-hidden="true"><span>${day(lo)}</span><div class="track"><i style="left:${(days(lo, b.start) - 1) / span * 100}%;width:${days(b.start, b.finish) / span * 100}%"></i></div><span>${day(hi)}</span></div>` : ''}</div>` : ''}
${old ? '<p class="er">You changed the job after this bid. Ask for a new one before you approve.</p>' : ''}${b.ask && !b.ok && !b.passAt ? `<p class="quote"><b>You asked:</b> ${esc(b.ask.t)}</p>` : ''}
<div class="acts">${main}<details${openMore.has(b.code) ? ' open' : ''} data-more="${c}"><summary>More</summary><div class="acts">${more.map(m => `<button class="lk" data-do="${m[0]}" data-c="${c}">${esc(m[1])}</button>`).join('')}</div></details></div></li>`;
}
const lostRow = b => `<li class="lost"><b>${esc(b.name)}${b.sample ? ' <span class="tag">Sample</span>' : ''}</b><span>${b.signedAt ? money(b.price) : 'No bid'}</span></li>`;
const openMore = new Set();
function verdict(B, j) {
  const S = B.filter(b => b.signedAt && !b.passAt), yes = B.find(b => b.ok);
  if (yes) return `${yes.name} has the job, ${day(yes.start)} to ${day(yes.finish)}.`;
  if (!B.length) return 'Pick who gets to bid.';
  if (!S.length) return `${many(B.length, 'trade')} picked, no bids yet.`;
  if (S.length === 1) return `One bid is in, from ${S[0].name}.`;
  const a = [...S].sort((x, y) => x.price - y.price), f = [...S].sort((x, y) => x.finish < y.finish ? -1 : 1);
  const tie = a[0].price === a[1].price;
  return a[0].code === f[0].code && !tie ? `${a[0].name} has the lowest price and finishes first.` : `${tie ? 'The two lowest prices are the same.' : `${a[0].name} is lowest by ${money(a[1].price - a[0].price)}.`} ${f[0].name} can finish first, ${day(f[0].finish)}.`;
}
function drawJob(k) {
  const j = D.jobs[k], m = $('#jobpage'); if (!m) return;
  if (!j) { html(m, '<div class="empty"><h2>This job is gone</h2><p>It may have been deleted.</p><a class="b" href="#jobs">All jobs</a></div>'); return; }
  html($('#jhead'), `<div><h1>${esc(street(j.address))}</h1><p>${[j.place, many(j.items.length, 'repair'), matTotal(j.mats) ? money(matTotal(j.mats)) + ' in materials' + (j.buy === 'them' ? ' the trade buys' : ' we buy') : ''].filter(Boolean).map(esc).join(', ')}</p></div><div class="acts"><a class="b2" href="#edit-${esc(k)}">Change the job</a></div>`);
  const B = bidsOf(k).sort((a, b) => !!b.ok - !!a.ok || !!a.passAt - !!b.passAt || !!b.signedAt - !!a.signedAt || (a.price || 0) - (b.price || 0) || a.at - b.at), S = B.filter(b => b.signedAt);
  const lo = S.map(b => b.start).sort()[0], hi = S.map(b => b.finish).sort().pop(), won = B.find(b => b.ok), L = S.filter(b => !b.passAt), T = { n: L.length };
  if (L.length > 1 && !won) { const p = [...L].sort((a, b) => a.price - b.price), f = [...L].sort((a, b) => a.finish < b.finish ? -1 : 1); if (p[0].price < p[1].price) T.low = p[0].code; if (f[0].finish < f[1].finish) T.soon = f[0].code; }
  html($('#jbids'), `<h2>Bids</h2><p class="why">${esc(verdict(B, j))}</p><ul class="bids">${(won ? [won] : B).map(b => bidRow(b, j, lo, hi, T)).join('')}</ul>${won && B.length > 1 ? `<h3>Not picked</h3><ul class="losts">${B.filter(b => b !== won).map(lostRow).join('')}</ul>` : ''}<div class="acts" style="margin-top:16px"><button class="b2" data-do="addtrade" data-j="${esc(k)}">Add a trade</button>${B.some(b => b.sample) ? `<button class="lk" data-do="nosample" data-j="${esc(k)}">Remove the samples</button>` : ''}</div>`);
  html($('#jfix'), `<h2>What needs doing</h2><ol class="fix">${j.items.map((i, n) => `<li><b class="n">${n + 1}</b><div><h3>${esc(i.t)}</h3>${i.d ? `<p>${esc(i.d)}</p>` : ''}</div>${pic(i.photo) ? `<img src="${pic(i.photo)}" alt="" loading="lazy">` : ''}</li>`).join('')}</ol>`);
  html($('#jmat'), j.mats.length ? `<h2>Materials, ${money(matTotal(j.mats))}</h2>${matList(j.mats)}` : '');
}
const matList = M => `<ul class="mats">${M.map(m => `<li><b>${esc(m.q)}</b><span>${esc(m.n)}</span><span>${m.about ? 'about ' : ''}$${(m.q * m.p).toFixed(2)}</span></li>`).join('')}</ul>`;

function showJob(k) {
  $('#app').innerHTML = shell('job', `<div id="jobpage"><div class="head" id="jhead"></div><div class="job"><div id="jbids"></div><div><section class="sec" id="jfix"></section><section class="sec" id="jmat"></section><section class="sec"><h2>Your private note</h2><textarea id="note" rows="4" aria-describedby="nh"></textarea><p class="soft" id="nh" style="margin-top:7px;font-size:15.5px">Your budget, rates, anything. Trades never see this.</p></section></div></div></div>`);
  const n = $('#note'); n.value = (D.notes[k] || {}).t || ''; let T;
  n.addEventListener('input', () => { clearTimeout(T); T = setTimeout(() => run(() => S.note(k, n.value.slice(0, 4000)), 'Note saved.'), 900); });
  drawJob(k);
}
function drawTrades() {
  const T = Object.entries(D.trades).filter(([, t]) => !t.sample).sort((a, b) => a[1].name < b[1].name ? -1 : 1);
  html($('#tlist'), T.length ? `<ul class="fix">${T.map(([k, t]) => `<li><div><h2>${esc(t.name)}</h2><p>${t.contact ? esc(t.contact) : 'No phone or email yet'}</p></div><div class="acts" style="margin-left:auto;flex:none"><button class="lk" data-do="edittrade" data-t="${esc(k)}">Change</button></div></li>`).join('')}</ul>` : '<p class="why">Nobody here yet. Add the people you send work to.</p>');
}

/* ---------- making or changing a job ---------- */
let F = null;
const blank = () => ({ address: '', place: '', buy: 'us', items: [{ t: '' }], mats: [], who: [] });
function showForm(k) {
  const key = 'doormen-draft-' + (k || 'new'), j = k && D.jobs[k];
  if (k && !j) { location.hash = '#jobs'; return; }
  F = keep.get(key) || (j ? { address: j.address, place: j.place || '', buy: j.buy || 'us', items: j.items.map(i => ({ ...i })), mats: j.mats.map(m => ({ ...m })), who: [] } : blank()); F.key = key; F.k = k;
  if (!F.items.length) F.items.push({ t: '' });
  const signed = k && bidsOf(k).some(b => b.signedAt && !b.passAt);
  $('#app').innerHTML = shell('form', `<form class="form" id="jf" novalidate><h1 style="margin-bottom:20px">${k ? 'Change the job' : 'New job'}</h1>${signed ? '<p class="quote" style="margin-bottom:20px">Bids are already in. They stay on the job as it was, so ask those trades for a new bid if you change the work.</p>' : ''}
<section><h2>Where is it?</h2><div class="f"><label for="ja">Address</label><input id="ja" data-f="address" autocomplete="off" value="${esc(F.address)}" placeholder="Street and city"></div><div class="f"><label for="jp">Which unit, and which door</label><input id="jp" data-f="place" autocomplete="off" value="${esc(F.place)}" placeholder="Basement suite, side door"></div><p class="soft" style="margin-top:9px;font-size:15.5px">Leave door codes out. Trades see this.</p></section>
<section><h2>What needs doing?</h2><p>One line for each repair. Got a list already? Paste it in the first box and it splits itself.</p><div id="items" style="margin-top:10px"></div><div class="acts" style="margin-top:12px"><button type="button" class="b2" data-do="additem">Add a repair</button>${S.photo ? '<label class="b2" style="margin:0;position:relative">Add lots of photos<input type="file" id="bulk" accept="image/*" multiple style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' : ''}</div></section>
<section><h2>Materials</h2><p>Skip this if the trade puts materials in the price.</p><div id="mats" style="margin-top:10px"></div><div id="buy" role="radiogroup" aria-label="Who buys the materials"><label class="pick"><input type="radio" name="buy" value="us"${F.buy !== 'them' ? ' checked' : ''}>We buy them</label><label class="pick"><input type="radio" name="buy" value="them"${F.buy === 'them' ? ' checked' : ''}>The trade buys them and we pay it back</label></div><div class="acts" style="margin-top:12px"><button type="button" class="b2" data-do="addmat">Add a material</button><b id="mt"></b></div></section>
${k ? '' : '<section><h2>Who are you sending it to?</h2><div id="who"></div></section>'}
<p class="er" id="je" role="alert"></p><div class="acts" style="margin-top:16px"><button class="b wide" id="jsave">${k ? 'Save the job' : 'Save and get the links'}</button><button type="button" class="lk" data-do="forget">${k ? 'Leave it as it was' : 'Delete this draft'}</button>${k ? `<button type="button" class="lk" data-do="deljob" data-j="${esc(k)}">Delete the job</button>` : ''}</div></form>`);
  drawItems(); drawMats(); drawWho();
}
const draft = () => { const { key, k, ...v } = F; keep.set(key, { ...v, items: v.items.map(({ busy, ...i }) => i) }); };
function drawItems(at) {
  $('#items').innerHTML = F.items.map((i, n) => `<div class="row"><label class="pic${pic(i.photo) ? ' has' : ''}"${S.photo ? '' : ' hidden'}>${i.busy ? 'Adding' : pic(i.photo) ? `<img src="${pic(i.photo)}" alt="Photo for repair ${n + 1}">` : 'Photo'}<input type="file" accept="image/*" data-pic="${n}" aria-label="Photo for repair ${n + 1}"></label><div class="grow"><textarea rows="1" data-i="${n}" id="i${n}" aria-label="Repair ${n + 1}" placeholder="${n ? 'Next repair' : 'New caulk around the tub'}">${esc(i.t)}</textarea>${i.d != null ? `<textarea rows="2" data-d="${n}" id="d${n}" aria-label="Detail for repair ${n + 1}" placeholder="Any detail that helps" style="margin-top:7px;font-size:16px">${esc(i.d)}</textarea>` : `<button type="button" class="lk" data-do="detail" data-n="${n}">Add detail</button>`}</div><button type="button" class="x" data-do="delitem" data-n="${n}" aria-label="Remove repair ${n + 1}"${F.items.length < 2 ? ' style="visibility:hidden"' : ''}>${X}</button></div>`).join('');
  if (at != null) { const e = $('#' + at); if (e) e.focus(); }
}
function drawMats(at) {
  $('#mats').innerHTML = F.mats.map((m, n) => `<div class="mr"><input data-m="q" data-n="${n}" id="q${n}" inputmode="decimal" aria-label="How many" value="${esc(m.q)}"><input data-m="n" data-n="${n}" id="n${n}" aria-label="Material" placeholder="What" value="${esc(m.n)}"><input data-m="p" data-n="${n}" id="p${n}" inputmode="decimal" aria-label="Price each" placeholder="$ each" value="${esc(m.p)}"><button type="button" class="x" data-do="delmat" data-n="${n}" aria-label="Remove material">${X}</button></div>`).join(''); sumMats();
  if (at != null) { const e = $('#' + at); if (e) e.focus(); }
}
const sumMats = () => { const t = matTotal(F.mats.map(m => ({ q: num(m.q), p: num(m.p) }))); $('#mt').textContent = t ? money(t) + ' before GST' : ''; $('#buy').hidden = !F.mats.length; };
function drawWho() {
  const el = $('#who'); if (!el) return; const T = Object.entries(D.trades).filter(([, t]) => !t.sample);
  const held = $$('.add input', el).map(i => i.value), opened = !!$('details[open]', el);
  el.innerHTML = T.map(([k, t]) => `<label class="pick"><input type="checkbox" data-w="${esc(k)}"${F.who.includes(k) ? ' checked' : ''}>${esc(t.name)}</label>`).join('') + `<details${!T.length || opened ? ' open' : ''}><summary>Add someone new</summary>${tradeFields()}</details>`;
  $$('.add input', el).forEach((i, n) => { i.value = held[n] || ''; });
}
const tradeFields = () => '<div class="add"><input id="tn" aria-label="Name" placeholder="New trade\'s name" autocomplete="off"><input id="tc" aria-label="Phone or email" placeholder="Phone or email" autocomplete="off"><button type="button" class="b2" data-do="newtrade">Add</button></div><p class="er" id="te" role="alert"></p>';
/* phone photos are huge: shrink them before they are kept */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((r, x) => { const i = new Image(); i.onload = () => r(i); i.onerror = x; i.src = url; }), k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return await new Promise((r, x) => c.toBlob(b => b ? r(b) : x(Error('photo')), 'image/jpeg', .82));
  } finally { URL.revokeObjectURL(url); }
}
async function addPhoto(item, file) {
  const f = F; item.busy = true; drawItems();
  try { item.photo = await S.photo(await shrink(file)); } catch (e) { console.error(e); say('That photo did not go in. Try it again.'); }
  delete item.busy; if (F === f && $('#items')) { draft(); const a = document.activeElement, at = a && a.id; drawItems(/^[id]\d+$/.test(at) ? at : null); }
}
/* The door code goes to a trade by hand once they have the job, so ask before one goes out with the photos. */
const DOORCODE = /(?<!\b(?:paint|colou?r|stain|product|model|item|part) )\b(?:code|pin|combo|combination)\b[^.\n\d]{0,20}\d{3,8}\b|\b(?:door|lock ?box|key ?pad|gate|entry|buzzer|alarm)\b[^.,\n\d]{0,8}\d{4,6}\b(?! ?(?:x|by|mm|cm|in|ft|sq|v|w)\b)/i;
async function saveJob(sure) {
  const items = F.items.filter(i => i.t.trim() || i.photo).map(i => ({ t: i.t.trim(), ...(i.d && i.d.trim() ? { d: i.d.trim() } : {}), ...(i.photo ? { photo: i.photo } : {}) }));
  const mats = F.mats.filter(m => String(m.n).trim()).map(m => ({ q: num(m.q) || 1, n: String(m.n).trim(), p: num(m.p), ...(m.about ? { about: true } : {}) }));
  const e = F.items.some(i => i.busy) ? 'A photo is still going in. Give it a second.' : !F.address.trim() ? 'Put the address in.' : !items.length ? 'Add at least one repair.' : items.some(i => !i.t) ? 'Write a line beside every photo.' : '';
  $('#je').textContent = e; if (e) { $('#je').scrollIntoView({ block: 'center' }); return; }
  if (sure !== true && [F.address, F.place, ...items.flatMap(i => [i.t, i.d]), ...mats.map(m => m.n)].some(t => DOORCODE.test(t || ''))) { popSure('Is that a door code?', 'It looks like there\'s a code in this job, and every trade you send it to will see it. Your private note is the place for it.', 'surejob', '', 'No, save it'); return; }
  const btn = $('#jsave'); btn.disabled = true;
  let k = F.k;
  const ok = await run(async () => { k = await S.saveJob(F.k, { address: F.address.trim(), place: F.place.trim(), buy: F.buy, items, mats }, F.who.filter(t => D.trades[t])); }, F.k ? 'Job saved.' : 'Job made.');
  btn.disabled = false; if (ok) { keep.set(F.key, null); location.hash = '#job-' + k; }
}

/* ---------- small windows ---------- */
const dlg = $('#dlg');
const pop = h => { dlg.innerHTML = `<button class="x shut" data-do="close" aria-label="Close">${X}</button>` + h; if (!dlg.open) dlg.showModal(); };
const words = (b, j, l) => { const n = call(b);
  return b.ok ? `Hey ${n} 👋 you got the job at ${street(j.address)} 🎉\nYou start ${day(b.start)} and you're done by ${day(b.finish)}. Your signed copy is in here.\n${ME.first}\n${l}`
    : asked(b) && b.signedAt ? `Hey ${n} 👋 thanks for the bid on ${street(j.address)}. I left you a note in here, have a look 🔨\n${ME.first}\n${l}`
    : `Hey ${n} 👋 got ${many(j.items.length, 'repair')} for you at ${street(j.address)}${j.place ? ', ' + j.place.toLowerCase() : ''}. The photos are all in here.\nJust give me one price, your dates and sign with your finger 🔨\n${ME.first}\n${l}`; };
async function popSend(b, j) {
  let l; if (!await run(async () => { l = await S.link(b.code); })) return;
  const t = words(b, j, l), c = (D.trades[b.trade] || {}).contact || '', mail = c.includes('@'), tel = !mail && c.replace(/[^\d+]/g, '');
  pop(`<h2 id="dt">${b.ok ? 'Tell' : 'Send it to'} ${esc(b.name)}</h2><p>Copy this into a text or an email.</p><div class="f"><textarea id="msg" rows="7" aria-label="Message">${esc(t)}</textarea></div><p class="quote">${S.test ? `This is a test, so ${esc(call(b))} can't open the link yet. Only you can.` : `Only send it to ${esc(call(b))}. Whoever has the link can see this job and bid on it.`}</p><div class="acts"><button class="b" data-do="copy" data-c="${esc(b.code)}">Copy the message</button>${mail ? `<a class="b2" data-do="viaapp" data-c="${esc(b.code)}" href="mailto:${encodeURIComponent(c).replace('%40', '@')}?subject=${encodeURIComponent('Job to bid on, ' + street(j.address))}&body=${encodeURIComponent(t)}">Open my email</a>` : tel ? `<a class="b2" data-do="viaapp" data-c="${esc(b.code)}" href="sms:${tel}?&body=${encodeURIComponent(t)}">Open my texts</a>` : ''}</div>`);
}
let hisPad = null;
function popApprove(b, j) {
  const s = b.snap || j, t = matTotal(s.mats);
  pop(`<h2 id="dt">Approve ${esc(b.name)}?</h2><p>${money(b.price)}${t ? ` labour, ${money(b.price + t)} with materials` : ''}, before GST. ${day(b.start)} to ${day(b.finish)}.</p>${b.sample ? '<p class="quote">This one is a sample, so nothing real is agreed.</p>' : ''}<div class="f"><label for="an">Your name</label><input id="an" autocomplete="name" value="${esc(ME.name)}"></div><div class="f"><div class="sg"><span class="l">Your signature</span><button class="lk" data-do="hisclear" type="button">Clear</button></div>${Signature.html}</div><p class="er" id="ae" role="alert"></p> <p class="soft" style="margin-top:14px">Next you get a message to send ${esc(call(b))}.</p><div class="acts" style="margin-top:12px"><button class="b wide" data-do="doapprove" data-c="${esc(b.code)}" data-s="${esc(b.signedAt)}">Approve and sign</button></div>`);
  hisPad = Signature.mount($('.pad', dlg), () => { $('#ae').textContent = ''; });
}
function popAnswer(b) {
  const q = ['Can you sharpen the price?', 'Can you start sooner?', 'Can we talk it over on the phone?'];
  pop(`<h2 id="dt">Answer ${esc(b.name)}</h2><p>${esc(call(b))} sees this on the same link and can change the bid and sign again.</p><div class="f"><label for="ab">Your note</label><textarea id="ab" rows="3">${esc(asked(b) ? b.ask.t : '')}</textarea></div><div class="acts" style="margin-top:8px;gap:0 16px">${q.map(x => `<button class="lk" type="button" data-do="say" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div><p class="er" id="ae" role="alert"></p><div class="acts"><button class="b" data-do="doanswer" data-c="${esc(b.code)}">Send the answer</button></div>`);
}
const popSure = (h, p, act, extra, yes) => pop(`<h2 id="dt">${esc(h)}</h2><p>${esc(p)}</p><div class="acts"><button class="b" data-do="${act}" ${extra}>${esc(yes)}</button><button class="b2" data-do="close">Keep it</button></div>`);

/* ---------- PDF, both sides ---------- */
const lib = src => new Promise((r, x) => { const s = document.createElement('script'); s.src = S.files + src; s.onload = r; s.onerror = x; document.head.append(s); });
let libs; const tools = () => libs = libs || Promise.all([lib('pdf-lib.min.js'), lib('fontkit.umd.min.js')]).catch(e => { libs = null; throw e; });
const papers = {};
const paper = b => { const k = b.code + '|' + b.signedAt + '|' + (b.ok ? b.ok.at : ''); return papers[k] = papers[k] || tools().then(() => makePaper(b.snap ? b : { ...b, snap: D.jobs[b.job] }, ME, pic)).catch(e => { delete papers[k]; throw e; }); };
async function savePaper(b) {
  say('Making the PDF');
  try {
    const file = await paper(b);
    if (S.save) await S.save(file);
    else { const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4); }
    say('Saved to your downloads.');
  } catch (e) { console.error(e); say('The PDF was not saved. Press it again and allow the download.'); }
}

/* ---------- the trade's side ---------- */
let bidPad = null, fromMine = false, seen = '';
function showBid(code) {
  const b = D.bids[code], j = b && D.jobs[b.job];
  if (!j) { $('#app').innerHTML = `<main class="sent"><div class="trade"><h2>This link isn't working.</h2><p>Text ${ME.company} and ask for a new one.</p></div></main>`; seen = ''; return; }
  const v = tradeView(j, b), step = v.ok ? 'yes' : v.passAt ? 'no' : v.signedAt && !asked(v) && editing !== code ? 'sent' : 'form', key = [code, step, v.signedAt, v.ask && v.ask.at, step === 'form' ? v.rev : ''].join('|');
  if (key === seen) return; const again = seen.startsWith(code + '|form') && step !== 'form'; seen = key;
  const bar = fromMine ? `<div class="look"><div class="trade"><span>This is what ${esc(call(v))} sees.</span><a href="#job-${esc(b.job)}">Back to your side</a></div></div>` : '';
  document.title = step === 'form' ? 'Your bid, ' + call(v) : 'Your bid is in';
  if (step === 'form') formView(code, v, bar); else doneView(code, { ...v, code, snap: b.snap }, step, bar, again);
  scrollTo(0, 0);
  if (!b.openedAt && !b.sample && S.opened) S.opened(code).catch(() => { /* only a marker */ });
}
let editing = '';
function formView(code, v, bar) {
  const t = matTotal(v.mats), n = v.items.length, all = n === 1 ? 'this repair' : 'all ' + n + ' repairs', me = esc(call(v)), kept = keep.get('doormen-bid-' + code) || {}, val = f => esc(kept[f] ?? v[f === 'name' ? 'signer' : f] ?? '');
  $('#app').innerHTML = `${bar}<main><header class="hi"><div class="trade"><img src="${S.files}logo.jpg" alt="The Door Men" width="98" height="92"><h1>${n === 1 ? 'One repair.' : n + ' repairs.'}<br>One price.<br>What's yours, ${me}?</h1><p><b>${esc(v.address)}</b>${v.place ? '<br>' + esc(v.place) : ''}</p><p>From ${esc(from())}. Five quick boxes at the end.</p>${v.ask ? `<div class="ask"><b>${esc(ME.first)} says</b><p>${esc(v.ask.t)}</p></div>` : ''}<a class="b wide" href="#bid" data-do="tobid">Go to my bid</a></div></header>
<div class="trade"><div class="todo">${v.items.map((i, x) => `<article>${pic(i.photo) ? `<div class="ph"><img src="${pic(i.photo)}" alt="Photo of repair ${x + 1}" loading="lazy"><b>${x + 1}</b></div>` : `<div class="ph none"><b>${x + 1}</b>No photo, have a look on site.</div>`}<h2>${esc(i.t)}</h2>${i.d ? `<p>${esc(i.d)}</p>` : ''}</article>`).join('')}</div>
${v.mats.length ? `<details class="costs"><summary>See the materials, ${money(t)}</summary>${matList(v.mats)}<p>Before GST. Measure first, the lengths are our guess.</p></details>` : ''}</div>
<section class="bidform" id="bidform"><form class="trade" id="bf" novalidate><h2>Your bid, ${me}</h2><p style="margin-top:12px">Want to see it first? Text ${esc(ME.first)} for a time.</p>
<div class="f"><label for="price">My ${t ? 'labour ' : ''}price for ${all}</label><p class="sum">${esc(t ? (v.buy === 'them' ? `Labour only, before GST. You buy the materials, ${money(t)}, and we pay it back.` : `Labour only, before GST. We buy the materials, ${money(t)}.`) : 'With your materials in it, before GST.')}</p><div class="money"><i>$</i><input id="price" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${val('price')}"></div><p class="er" role="alert"></p></div>
<div class="f"><div class="two"><div><label for="start">I can start</label><span class="day"><input id="start" type="date" min="${today()}" value="${val('start')}"><span>Pick a day</span></span></div><div><label for="finish">I'll finish by</label><span class="day"><input id="finish" type="date" min="${today()}" value="${val('finish')}"><span>Pick a day</span></span></div></div><p class="er" role="alert"></p></div>
<div class="f"><label for="signer">My name</label><input id="signer" autocomplete="name" autocapitalize="words" enterkeyhint="done" value="${val('name')}"><p class="er" role="alert"></p></div>
<div class="f" id="sf"><div class="sg"><span class="l">My signature</span><button type="button" class="lk" data-do="clearsig">Clear</button></div>${Signature.html}<p class="er" role="alert"></p></div>
<p style="margin-top:22px;font-weight:700">Don't start until we say yes. If it's going to cost more, call us first.</p>${S.sign ? '<button class="b wide" id="sendbid" style="margin-top:20px">Sign and send my bid</button>' : `<p class="quote">You're only looking. ${me} signs this on their own link.</p>`}<p class="er" id="se" role="alert"></p></form></section></main>
<div class="bar" id="bar"><div class="trade"><p>${n === 1 ? 'One repair' : n + ' repairs'}, one price</p><a class="b" href="#bid" data-do="tobid">My bid</a></div></div>`;
  bidPad = Signature.mount($('#sf .pad'), () => { $('#sf .er').textContent = ''; });
  const D4 = ['price', 'start', 'finish', 'signer'], dayMark = () => ['start', 'finish'].forEach(x => $('#' + x).parentNode.classList.toggle('has', !!$('#' + x).value)); dayMark();
  $('#bf').addEventListener('input', e => {
    keep.set('doormen-bid-' + code, { price: $('#price').value, start: $('#start').value, finish: $('#finish').value, name: $('#signer').value }); dayMark();   // never the signature
    if (e.target.id === 'start' && e.target.value) $('#finish').min = e.target.value;
    const f = e.target.closest('.f'); if (f) $('.er', f).textContent = '';
  });
  $('#price').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#start').focus(); } });
  $('#signer').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#signer').blur(); $('#sf').scrollIntoView({ block: 'center' }); } });
  $('#bf').addEventListener('submit', e => { e.preventDefault(); sendBid(code, v); });
  if (watchBar) watchBar.disconnect();
  watchBar = new IntersectionObserver(E => { const b = $('#bar'); if (b) b.hidden = E.some(x => x.isIntersecting); }); [$('.hi .b'), $('#bidform')].forEach(x => watchBar.observe(x));
}
let watchBar = null;
async function sendBid(code, v) {
  if (!S.sign) return;
  const er = (q, t) => { const f = $(q).closest('.f'); $('.er', f).textContent = t; return t ? f : null; };
  const p = num($('#price').value), a = $('#start').value, z = $('#finish').value, n = $('#signer').value.trim();
  const bad = [er('#price', p > 0 && ($('#price').value.replace(/,/g, '').match(/\d+(\.\d+)?/g) || []).length === 1 ? '' : 'Put your price in, just one number.'), er('#start', !a || !z ? 'Pick both days.' : z < a ? 'Your finish day is before your start day.' : a < today() ? 'Your start day has passed.' : ''), er('#signer', n ? '' : 'Put your name in.'), er('#sf .pad', bidPad.ok ? '' : 'Sign in the box with your finger.')].filter(Boolean);
  if (bad.length) { bad[0].scrollIntoView({ block: 'center' }); return; }
  const B = $('#sendbid'); B.disabled = true; B.textContent = 'Sending';
  const was = editing; editing = '';
  try {
    await S.sign(code, { price: p, start: a, finish: z, signer: n, sig: bidPad.strokes, rev: v.rev });
    keep.set('doormen-bid-' + code, null);
  } catch (e) { console.error(e); editing = was; if (was && !B.isConnected) showBid(code); if (!B.isConnected && e && e.plain) say(e.message); B.disabled = false; B.textContent = 'Sign and send my bid'; const se = $('#se') || $('#say'); se.textContent = e && e.plain ? e.message : 'It did not send. Check your internet and press it again.'; }
}
function doneView(code, v, step, bar, again) {
  const P = v.snap || v, t = matTotal(P.mats);
  if (watchBar) { watchBar.disconnect(); watchBar = null; }
  const n = esc(call(v)), head = { sent: `It's in, ${n}.`, yes: `You got it, ${n}.`, no: `Not this time, ${n}.` }[step];
  const line = { sent: `${esc(ME.first)} has your signed bid. Don't start yet. The answer shows up on this same link.`, yes: `${esc((v.ok || {}).name)} approved your bid. ${esc(ME.first)} will send you the door code.`, no: 'This job went another way. Thanks for bidding on it.' }[step];
  $('#app').innerHTML = `${bar}<main class="sent"><div class="trade">${step === 'no' ? '' : `<div class="swing ${step === 'yes' ? 'wide-open' : 'ajar'}${again || step === 'yes' ? ' go' : ''}" aria-hidden="true"><svg viewBox="0 0 90 133" preserveAspectRatio="none"><path d="M0 0h90v133H0z" fill="#B5552B"/><path d="M14 14h26v42H14zM50 14h26v42H50zM14 70h26v49H14zM50 70h26v49H50z" fill="none" stroke="#94421E" stroke-width="4"/><circle cx="82" cy="66" r="4" fill="#FBF8F2"/></svg></div>`}<h2 tabindex="-1"${step === 'yes' ? ' class="won"' : ''}>${head}</h2><p>${line}</p><dl>${[['Where', street(P.address) + (P.place ? ', ' + P.place.toLowerCase() : '')], [t ? 'Labour' : 'Price', money(v.price) + ' before GST'], t && ['Materials', money(t) + (P.buy === 'them' ? ', we pay it back' : ', we buy them')], ['Start', day(v.start)], ['Finish', day(v.finish)], ['Signed by', v.signer || v.name]].filter(Boolean).map(r => `<div><dt>${r[0]}</dt><dd>${esc(r[1])}</dd></div>`).join('')}</dl><div class="acts"><button class="b wide" data-do="mypdf" data-c="${esc(code)}">Save my signed PDF</button>${step === 'sent' && !v.sample && S.sign ? `<button class="lk" data-do="rebid" data-c="${esc(code)}">Change my bid</button>` : ''}</div></div></main>`;
  $('.sent h2').focus({ preventScroll: true });
  const b = { code, ...D.bids[code] }; if (!b.sample) paper(b).catch(() => { /* made again on the button */ });
}

/* ---------- moving around ---------- */
let page = '', ready = false;
function route(force) {
  const h = S.only ? 'bid-' + S.only : location.hash.slice(1) || 'jobs', [, kind, k] = h.match(/^(bid|job|edit)-([a-z0-9]+)$/) || [];
  if (!ready || h === 'bid') return;
  if (h === page && !force) return; if (kind === 'bid') { fromMine = /^job-/.test(page); }
  if (dlg.open) dlg.close(); page = h; seen = ''; editing = ''; if (watchBar) { watchBar.disconnect(); watchBar = null; }
  if (kind === 'bid') { $('#app').innerHTML = '<p class="wait">Opening your job</p>'; showBid(k); return; }
  document.title = 'The Door Men bids';
  if (kind === 'job') showJob(k); else if (kind === 'edit') showForm(k); else if (h === 'new-job') showForm();
  else if (h === 'trades') { $('#app').innerHTML = shell('trades', `<div class="form"><h1 style="margin-bottom:18px">Your trades</h1><div id="tlist"></div><h2 style="margin-top:34px">Add someone</h2>${tradeFields()}</div>`); drawTrades(); }
  else { $('#app').innerHTML = shell('jobs', `<div class="head"><h1>Jobs</h1></div><div id="list"></div>${S.desk ? `<p style="margin-top:26px"><a class="desk" href="${S.desk}">Go to the main desk</a></p>` : ''}`); drawJobs(); }
  scrollTo(0, 0);
}
/* something changed, here or on another phone or computer: update only what shows it */
function fresh(c) {
  if (page.startsWith('bid-')) showBid(page.slice(4)); else if (page.startsWith('job-')) drawJob(page.slice(4)); else if (page === 'jobs') drawJobs(); else if (page === 'trades') drawTrades(); else if (page === 'new-job' && F && c === 'trades') drawWho();
}

/* ---------- every press ---------- */
const acts = {
  close: () => dlg.close(),
  tobid: (e) => { e.preventDefault(); $('#bidform').scrollIntoView(); },
  send: (e, b, j) => popSend(b, j),
  copy: async (e, b) => {
    const m = $('#msg'); let ok = true; try { await navigator.clipboard.writeText(m.value); } catch (x) { ok = false; m.focus(); m.select(); }
    if (ok) { dlg.close(); say('Copied. Paste it in a text or an email.'); if (b.ok) run(() => S.mark(b.code, 'told')); else if (!b.sentAt) run(() => S.mark(b.code, 'sent')); } else say('It is selected. Copy it from here.');
  },
  as: (e, b) => { location.hash = '#bid-' + b.code; },
  approve: (e, b, j) => popApprove(b, j), answer: (e, b) => popAnswer(b), pdf: (e, b) => savePaper(b), mypdf: (e, b) => savePaper(b),
  hisclear: () => hisPad.clear(), clearsig: () => bidPad.clear(), say: (e, b, j, el) => { $('#ab').value = el.dataset.v; $('#ab').focus(); },
  doapprove: async (e, b, j, el) => {
    const n = $('#an').value.trim(), t = !n ? 'Put your name in.' : !hisPad.ok ? 'Sign in the box to approve.' : String(b.signedAt) !== el.dataset.s ? 'This bid just changed. Close this and look again.' : ''; $('#ae').textContent = t; if (t) return;
    el.disabled = true; const ok = await run(() => S.approve(b.code, { name: n, sig: hisPad.strokes, signedAt: Number(el.dataset.s) }), 'Approved and signed.'); el.disabled = false; if (ok) popSend({ ...b, ok: { name: n, at: Date.now() } }, j);
  },
  doanswer: async (e, b, j, el) => {
    const t = $('#ab').value.trim(); $('#ae').textContent = t ? '' : 'Write your note first.'; if (!t) return;
    el.disabled = true; const ok = await run(() => S.ask(b.code, t.slice(0, 1000))); el.disabled = false;
    if (ok) popSend({ code: b.code, ...b, ask: { t, at: Date.now() } }, j);
  },
  unok: (e, b) => popSure('Pick someone else?', `This takes back your approval of ${call(b)}'s bid. The bid stays.`, 'dounok', `data-c="${esc(b.code)}"`, 'Take it back'),
  dounok: async (e, b) => { if (await run(() => S.unapprove(b.code))) dlg.close(); },
  pass: (e, b) => run(() => S.pass(b.code, true)), unpass: (e, b) => run(() => S.pass(b.code, false)),
  clear: (e, b) => popSure('Start this bid over?', `${b.name}'s price, dates and signature go away. The link stays the same.`, 'doclear', `data-c="${esc(b.code)}"`, 'Start over'),
  doclear: async (e, b) => { if (await run(() => S.clear(b.code), 'Ready for a new bid.')) { keep.set('doormen-bid-' + b.code, null); dlg.close(); } },
  remove: (e, b) => popSure(`Take ${b.name} off this job?`, 'The link stops working and any bid on it goes away.', 'doremove', `data-c="${esc(b.code)}"`, 'Take off'),
  doremove: async (e, b) => { if (await run(() => S.remove(b.code))) dlg.close(); },
  nosample: async (e, b, j, el) => { const X = bidsOf(el.dataset.j).filter(x => x.sample); await run(async () => { for (const s of X) { await S.remove(s.code); if (D.trades[s.trade]) await S.dropTrade(s.trade); } }, 'Samples removed.'); },
  rebid: (e, b) => { editing = b.code; seen = ''; showBid(b.code); $('#bidform').scrollIntoView(); },
  addtrade: (e, b, j, el) => {
    const k = el.dataset.j, on = new Set(bidsOf(k).map(x => x.trade)), T = Object.entries(D.trades).filter(([t, x]) => !x.sample && !on.has(t));
    pop(`<h2 id="dt">Add a trade</h2>${T.map(([t, x]) => `<div class="acts" style="margin-top:10px"><button class="b2" data-do="doinvite" data-j="${esc(k)}" data-t="${esc(t)}">${esc(x.name)}</button></div>`).join('')}<p style="margin-top:14px">${T.length ? 'Or add someone new.' : 'Add someone new.'}</p>${tradeFields().replace('data-do="newtrade"', `data-do="newtrade" data-j="${esc(k)}"`)}`);
  },
  doinvite: async (e, b, j, el) => { if (await run(() => S.invite(el.dataset.j, el.dataset.t), 'Added.')) dlg.close(); },
  newtrade: async (e, b, j, el) => {
    const box = el.closest('.add').parentNode, n = $('#tn', box), c = $('#tc', box), er = $('#te', box); if (!n.value.trim()) { er.textContent = 'Put a name in.'; n.focus(); return; } er.textContent = '';
    let t; const T = { name: n.value.trim().slice(0, 80), contact: c.value.trim().slice(0, 120) };
    if (!await run(async () => { t = await S.saveTrade(null, T); if (el.dataset.j) await S.invite(el.dataset.j, t); }, T.name + ' added.')) return;
    n.value = c.value = ''; if (el.dataset.j) dlg.close(); else if ($('#who') && F) { F.who.push(t); draft(); drawWho(); }
  },
  edittrade: (e, b, j, el) => { const t = el.dataset.t, T = D.trades[t]; pop(`<h2 id="dt">${esc(T.name)}</h2><div class="f"><label for="en">Name</label><input id="en" value="${esc(T.name)}"></div><div class="f"><label for="ec">Phone or email</label><input id="ec" value="${esc(T.contact || '')}"></div><div class="acts"><button class="b" data-do="dotrade" data-t="${esc(t)}">Save</button><button class="lk" data-do="droptrade" data-t="${esc(t)}">Remove from your trades</button></div>`); },
  dotrade: async (e, b, j, el) => { const n = $('#en').value.trim(); if (!n) return; if (await run(() => S.saveTrade(el.dataset.t, { name: n.slice(0, 80), contact: $('#ec').value.trim().slice(0, 120) }), 'Saved.')) dlg.close(); },
  droptrade: async (e, b, j, el) => { if (await run(() => S.dropTrade(el.dataset.t), 'Removed. Their bids stay.')) dlg.close(); },
  surejob: () => { dlg.close(); saveJob(true); },
  viaapp: (e, b) => { if (b.ok) run(() => S.mark(b.code, 'told')); else if (!b.sentAt) run(() => S.mark(b.code, 'sent')); },   // his texts or mail open with it
  additem: () => { F.items.push({ t: '' }); draft(); drawItems('i' + (F.items.length - 1)); },
  delitem: (e, b, j, el) => { F.items.splice(+el.dataset.n, 1); if (!F.items.length) F.items.push({ t: '' }); draft(); drawItems(); },
  detail: (e, b, j, el) => { F.items[+el.dataset.n].d = ''; drawItems('d' + el.dataset.n); },
  addmat: () => { F.mats.push({ q: 1, n: '', p: '' }); draft(); drawMats('n' + (F.mats.length - 1)); },
  delmat: (e, b, j, el) => { F.mats.splice(+el.dataset.n, 1); draft(); drawMats(); },
  forget: () => { keep.set(F.key, null); location.hash = F.k ? '#job-' + F.k : '#jobs'; },
  deljob: (e, b, j, el) => popSure('Delete this job?', 'The job leaves your list and its links stop working. You can\'t bring it back.', 'dodeljob', `data-j="${esc(el.dataset.j)}"`, 'Delete it'),
  dodeljob: async (e, b, j, el) => { const k = el.dataset.j; if (await run(() => S.deleteJob(k), 'Deleted.')) { keep.set('doormen-draft-' + k, null); dlg.close(); location.hash = '#jobs'; } }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-do]'); if (!el) return; const c = el.dataset.c, b = c && D.bids[c] ? { code: c, ...D.bids[c] } : null;
  if (c && !b) { say('That bid is gone.'); return; }
  acts[el.dataset.do](e, b, b && D.jobs[b.job], el);
});
document.addEventListener('toggle', e => { const c = e.target.dataset && e.target.dataset.more; if (c) openMore[e.target.open ? 'add' : 'delete'](c); }, true);
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset; if (!F || !t.closest('#jf')) return;
  if (d.f) F[d.f] = t.value; else if (t.name === 'buy') F.buy = t.value; else if (d.i) { F.items[+d.i].t = t.value; } else if (d.d) F.items[+d.d].d = t.value;
  else if (d.m) { F.mats[+d.n][d.m] = t.value; if (d.m === 'p') delete F.mats[+d.n].about; sumMats(); }
  else if (d.w) F.who = $$('#who [data-w]').filter(x => x.checked).map(x => x.dataset.w); else return;
  $('#je').textContent = ''; draft();
});
document.addEventListener('change', e => {
  const t = e.target; if (!F || !t.files || !t.files.length) return;
  if (t.id === 'bulk') { const fs = [...t.files].slice(0, 40); F.items = F.items.filter(i => i.t.trim() || i.photo); fs.forEach(f => { const i = { t: '' }; F.items.push(i); addPhoto(i, f); }); }
  else if (t.dataset.pic) addPhoto(F.items[+t.dataset.pic], t.files[0]);
});
document.addEventListener('keydown', e => { const n = e.target.dataset && e.target.dataset.i; if (n != null && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); F.items.splice(+n + 1, 0, { t: '' }); draft(); drawItems('i' + (+n + 1)); } });
document.addEventListener('paste', e => {
  const n = e.target.dataset && e.target.dataset.i; if (n == null) return; const L = e.clipboardData.getData('text').split(/\r?\n/).map(s => s.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean); if (L.length < 2) return;
  e.preventDefault(); const i = F.items[+n]; i.t = (i.t + ' ' + L[0]).trim(); F.items.splice(+n + 1, 0, ...L.slice(1).map(t => ({ t }))); draft(); drawItems('i' + (+n + L.length - 1)); say(L.length + ' repairs added.');
});
document.addEventListener('submit', e => { if (e.target.id === 'jf') { e.preventDefault(); saveJob(); } });
/* keep the box being typed in above the keyboard */
const lift = () => {
  const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA)$/.test(a.tagName) || /checkbox|file/.test(a.type) || a.closest('dialog')) return;
  const v = window.visualViewport, h = v ? v.height : innerHeight, top = v ? v.offsetTop : 0, r = a.getBoundingClientRect();
  if (r.top - top < 70 || r.bottom - top > h * .6) scrollBy({ top: r.top - top - h * .3, behavior: 'smooth' });
};
if (matchMedia('(pointer:coarse)').matches) { document.addEventListener('focusin', () => { setTimeout(lift, 120); setTimeout(lift, 450); }); if (window.visualViewport) visualViewport.addEventListener('resize', lift); }
addEventListener('hashchange', () => route());

/* ---------- start ---------- */
{
  const wait = t => { const w = $('.wait'); if (w) w.textContent = t; else say(t); };
  const slow = setTimeout(() => { if ($('.wait')) wait('Still opening. Check your internet.'); }, 1e4);
  /* the store fills D, says 'ready' once, then says what changed */
  S.start(D, ME, c => { clearTimeout(slow); if (!ready) { ready = true; route(true); } else fresh(c); }, t => { clearTimeout(slow); wait(t); });
}
