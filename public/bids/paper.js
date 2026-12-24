/* The signed PDF. Page 1 is the deal and both signatures, then every repair with its photo, then the materials. */
async function makePaper(b, me, pic) {
  const { PDFDocument, rgb, LineCapStyle } = PDFLib, s = b.snap, d = await PDFDocument.create(); d.registerFontkit(fontkit);
  const file = async u => { const r = await fetch(STORE.files + u); if (!r.ok) throw Error(u); return r.arrayBuffer(); };
  const raw = await Promise.all(['archivo-500.ttf', 'archivo-700.ttf', 'archivo-900.ttf'].map(file)), [f5, f7, f9] = await Promise.all(raw.map(x => d.embedFont(x, { subset: false, features: { kern: false } })));
  const has = fontkit.create(new Uint8Array(raw[1]));
  const hex = h => rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  const green = hex('#1F2D25'), cream = hex('#FBF8F2'), sand = hex('#EEE6D8'), line = hex('#D9CEBA'), gold = hex('#C99A3E'), bad = hex('#8F2F14'), W = 612, H = 792, M = 44;
  const cash = n => '$' + n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = t => { const [y, m, n] = t.split('-').map(Number); return new Date(y, m - 1, n).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' }); };
  const when = t => new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const total = Math.round(s.mats.reduce((t, m) => t + m.q * m.p, 0) * 100) / 100;
  let p, y;
  const known = t => [...t].every(c => has.hasGlyphForCodePoint(c.codePointAt(0)));
  // y runs down from the top of the page, to the text's baseline. Letters the font lacks go in as a picture.
  const put = async (t, x, yy, size, font = f5, color = green, max = 0) => {
    t = String(t); if (!t) return;
    if (known(t)) { if (max) while (font.widthOfTextAtSize(t, size) > max && size > 6) size -= .25; p.drawText(t, { x, y: H - yy, size, font, color }); return; }
    const c = document.createElement('canvas'), g = c.getContext('2d'), css = `700 ${size * 4}px Arial,sans-serif`; g.font = css; c.width = Math.ceil(g.measureText(t).width) + 8; c.height = Math.ceil(size * 6);
    const h = color === cream ? '#FBF8F2' : '#1F2D25'; g.font = css; g.fillStyle = h; g.textBaseline = 'alphabetic'; g.fillText(t, 4, size * 4.4);
    const im = await d.embedPng(c.toDataURL('image/png')), k = Math.min(.25, max ? max / c.width : .25); p.drawImage(im, { x: x - 1, y: H - yy - (c.height - size * 4.4) * k, width: c.width * k, height: c.height * k });
  };
  const wide = (t, size, font) => known(t) ? font.widthOfTextAtSize(t, size) : t.length * size * .56;
  const wrap = (t, size, font, max, rows = 9) => {
    const out = []; let cur = '';
    for (let w of String(t).split(/\s+/)) {
      while (wide(w, size, font) > max) { let n = w.length - 1; while (n > 1 && wide(w.slice(0, n), size, font) > max) n--; if (cur) { out.push(cur); cur = ''; } out.push(w.slice(0, n)); w = w.slice(n); }
      const nx = cur ? cur + ' ' + w : w; if (wide(nx, size, font) > max) { out.push(cur); cur = w; } else cur = nx;
    }
    if (cur) out.push(cur); if (out.length > rows) { out.length = rows; out[rows - 1] = out[rows - 1].replace(/.{0,3}$/, '...'); } return out;
  };
  const rule = (yy, c = line, w = 1, x = M, x2 = W - M) => p.drawLine({ start: { x, y: H - yy }, end: { x: x2, y: H - yy }, thickness: w, color: c });
  const sign = (S, x, yy, w, h) => { const q = Signature.box(S), k = Math.min(w / q.w, h / q.h, .5); p.drawSvgPath(Signature.path(S, q.x, q.y), { x, y: H - yy + q.h * k, scale: k, borderColor: green, borderWidth: 3.2, borderLineCap: LineCapStyle.Round }); };
  // a photo, shrunk so the PDF stays small enough to text
  const shot = async src => { try { const im = await new Promise((r, x) => { const i = new Image(); i.onload = () => r(i); i.onerror = x; i.src = src; }), c = document.createElement('canvas'), k = Math.max(540 / im.naturalWidth, 360 / im.naturalHeight); c.width = 540; c.height = 360; c.getContext('2d').drawImage(im, (540 - im.naturalWidth * k) / 2, (360 - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k); return await d.embedJpg(c.toDataURL('image/jpeg', .72)); } catch (e) { return null; } };
  const pages = []; const page = async (title) => { p = d.addPage([W, H]); pages.push(p); p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: cream }); if (title) { p.drawRectangle({ x: 0, y: H - 46, width: W, height: 46, color: green }); await put(title, M, 30, 15, f9, cream, W - M * 2); y = 74; } };

  /* page 1 */
  await page(); p.drawRectangle({ x: 0, y: H - 124, width: W, height: 124, color: green });
  const logo = await d.embedJpg(await file('logo.jpg')); p.drawImage(logo, { x: M - 6, y: H - 112, width: 107, height: 100 });
  await put(b.ok ? 'Approved bid' : 'Signed bid', M + 122, 54, 30, f9, cream); await put(s.address, M + 122, 78, 13, f7, cream, W - M * 2 - 122); await put(s.place || '', M + 122, 95, 12, f5, cream, W - M * 2 - 122);
  await put(b.signer, M, 158, 13, f7, green, 250); await put(cash(b.price), M, 200, 42, f9, green, 300);
  await put(total ? (s.buy === 'them' ? 'Labour. The trade buys the materials, ' + cash(total) + ', and we pay it back.' : 'Labour. We buy the materials, ' + cash(total) + '.') : 'Labour and materials.', M, 219, 12, f5, green, 316);
  await put(total ? cash(b.price + total) + ' with materials, before GST.' : 'Before GST.', M, 235, 12, f7);
  await put('Start', 372, 158, 12); await put(day(b.start), 372, 177, 16, f9, green, 196); await put('Finish', 372, 204, 12); await put(day(b.finish), 372, 223, 16, f9, green, 196);
  const half = (W - M * 2 - 18) / 2;
  for (const [i, who, t, S, at] of [[0, b.signer, 'The trade', b.sig, b.signedAt], [1, b.ok ? b.ok.name : '', me.company, b.ok && b.ok.sig, b.ok && b.ok.at]]) {
    const x = M + i * (half + 18); p.drawRectangle({ x, y: H - 380, width: half, height: 118, color: rgb(1, 1, 1), borderColor: i && !b.ok ? line : green, borderWidth: 1.5 });
    if (S && S.length) sign(S, x + 16, 334, half - 32, 50); else await put(b.sample ? 'Sample, not signed' : i ? 'Not approved yet' : '', x + 16, 322, 13, f7);
    rule(340, green, 1, x + 14, x + half - 14); await put([t, who].filter(Boolean).join(', '), x + 14, 356, 10.5, f7, green, half - 28); if (at) await put((i ? 'Approved ' : 'Signed ') + when(at), x + 14, 370, 9.5);
  }
  await put('Don\'t start until we say yes. If it\'s going to cost more, call us first.', M, 404, 11, f7);
  if (b.sample) await put('SAMPLE. These numbers are made up.', M, 420, 11, f9, bad);
  await put(s.items.length === 1 ? 'The repair' : 'The ' + s.items.length + ' repairs', M, 452, 19, f9); rule(462, green, 1.5);
  const two = s.items.length > 8, cw = two ? half : W - M * 2, per = Math.ceil(s.items.length / (two ? 2 : 1)), step = Math.min(24, 290 / per), fs = Math.min(11.5, step * .6);
  for (let i = 0; i < Math.min(s.items.length, 60); i++) { const c = Math.floor(i / per), x = M + c * (half + 18), yy = 482 + (i % per) * step; await put(i + 1, x, yy, fs, f9); await put(s.items[i].t, x + 21, yy, fs, f5, green, cw - 22); }

  /* the repairs with photos */
  const short = s.address.split(',')[0], cardH = 220; await page('What needs doing at ' + short); let col = 0;
  for (let i = 0; i < s.items.length; i++) {
    const it = s.items[i], src = pic(it.photo), im = src && await shot(src); if (y + cardH > H - 34) { await page('What needs doing at ' + short); col = 0; }
    const x = M + col * (half + 18), h = im ? 118 : 0;
    if (im) p.drawImage(im, { x, y: H - y - 118, width: 177, height: 118 });
    let yy = y + h + 18; const T = wrap(i + 1 + '. ' + it.t, 12.5, f9, half, 2); for (const t of T) { await put(t, x, yy, 12.5, f9); yy += 15; }
    for (const t of wrap(it.d || '', 10, f5, half, im ? 4 : 8)) { if (t) await put(t, x, yy, 10); yy += 13; }
    if (col) { y += cardH; col = 0; } else col = 1;
  }

  /* the materials */
  if (s.mats.length) {
    if (col) y += cardH; if (y + 70 + s.mats.length * 19 > H - 40) { await page('Materials for ' + short); } else { await put('Materials', M, y + 18, 19, f9); y += 28; rule(y, green, 1.5); y += 6; }
    for (const m of s.mats) { if (y > H - 80) await page('Materials for ' + short); y += 14; await put(m.q, M, y, 10.5, f7); await put(m.n, M + 28, y, 10.5, f5, green, 370); const v = (m.about ? 'about ' : '') + cash(m.q * m.p); await put(v, W - M - f7.widthOfTextAtSize(v, 10.5), y, 10.5, f7); y += 5; rule(y); }
    y += 18; const v = cash(total) + ' before GST'; await put('Total', M + 28, y, 12, f9); await put(v, W - M - f9.widthOfTextAtSize(v, 12), y, 12, f9);
  }
  for (let i = 0; i < pages.length; i++) { p = pages[i]; await put(`${me.company}, ${me.email}. Page ${i + 1} of ${pages.length}`, M, H - 18, 9); }
  d.setTitle((b.ok ? 'Approved bid from ' : 'Bid from ') + b.signer + ', ' + s.address); d.setAuthor(me.company);
  const clean = t => t.replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  return new File([await d.save()], `${b.ok ? 'Approved bid' : 'Bid'} from ${clean(b.signer) || 'trade'} ${clean(short)}.pdf`, { type: 'application/pdf' });
}
