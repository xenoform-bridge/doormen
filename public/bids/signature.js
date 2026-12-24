// A signature is kept as lines, not a picture, so it stays sharp on screen and in the PDF.
// strokes = [[x,y,x,y,...], ...] in the box's own pixels.
const Signature = {
  // one stroke as an SVG path, moved so the signature starts at 0,0
  path(strokes, ox = 0, oy = 0) {
    const r = n => Math.round(n * 10) / 10;
    return strokes.map(s => {
      const P = []; for (let i = 0; i < s.length; i += 2) P.push([r(s[i] - ox), r(s[i + 1] - oy)]);
      if (P.length < 3) { const [a, b = [a[0] + .6, a[1]]] = P; return `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`; }
      let d = `M${P[0][0]} ${P[0][1]}`;
      for (let i = 1; i < P.length - 1; i++) d += `Q${P[i][0]} ${P[i][1]} ${r((P[i][0] + P[i + 1][0]) / 2)} ${r((P[i][1] + P[i + 1][1]) / 2)}`;
      const e = P[P.length - 1]; return d + `L${e[0]} ${e[1]}`;
    }).join(' ');
  },
  box(strokes) {
    const xs = [], ys = []; strokes.forEach(s => s.forEach((n, i) => (i % 2 ? ys : xs).push(n)));
    const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x || 1, h: Math.max(...ys) - y || 1 };
  },
  svg(strokes, name) {
    if (!strokes || !strokes.length) return '';
    const b = Signature.box(strokes);
    return `<svg class="sig" role="img" aria-label="Signature of ${name}" viewBox="-3 -3 ${Math.ceil(b.w + 6)} ${Math.ceil(b.h + 6)}" preserveAspectRatio="xMinYMid meet"><path d="${Signature.path(strokes, b.x, b.y)}" fill="none" stroke="#1F2D25" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  },
  html: '<div class="pad"><i class="rule"></i><span class="hint">Sign here with your finger</span><canvas role="img" aria-label="Signature box. Sign with your finger or a mouse."></canvas></div>',
  mount(pad, changed = () => {}) {
    const cv = pad.querySelector('canvas'), c = cv.getContext('2d'); let S = [], cur = null;
    const paint = () => {
      const k = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * k), h = Math.round(cv.clientHeight * k);
      if (!w) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(k, 0, 0, k, 0, 0);
      c.lineWidth = 3.2; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#1F2D25';
      if (S.length) c.stroke(new Path2D(Signature.path(S)));
      pad.classList.toggle('on', S.length > 0);
    };
    const add = e => {
      const r = cv.getBoundingClientRect(), x = Math.round((e.clientX - r.left) * 10) / 10, y = Math.round((e.clientY - r.top) * 10) / 10, n = cur.length;
      if (!n || Math.hypot(x - cur[n - 2], y - cur[n - 1]) > 1.6) cur.push(x, y);
    };
    cv.addEventListener('pointerdown', e => {
      e.preventDefault(); const a = document.activeElement; if (a && a.blur && a !== document.body) a.blur();
      try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older phones */ }
      cur = []; add(e); S.push(cur); paint(); changed();
    });
    cv.addEventListener('pointermove', e => {
      if (!cur) return; const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      (all.length ? all : [e]).forEach(add); paint();
    });
    ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, () => { cur = null; }));
    cv.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
    const wide = new ResizeObserver(paint); wide.observe(pad);
    return {
      get strokes() { return S; },
      clear() { S = []; paint(); changed(); },
      // a tap or a tiny mark is not a signature
      get ok() { return S.reduce((t, s) => { for (let i = 2; i < s.length; i += 2) t += Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]); return t; }, 0) > 40; }
    };
  }
};
