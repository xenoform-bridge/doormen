// The Door Men: small browser helpers. Everything works without this file; it makes phones nicer.
(function () {
  "use strict";
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // menu on phones
  const mb = document.querySelector("[data-menu]");
  if (mb) mb.addEventListener("click", () => { const m = document.getElementById("menu"); const o = m.classList.toggle("open"); mb.setAttribute("aria-expanded", o); });

  // confirm before buttons that move money or can't be undone
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-confirm]");
    if (b && !window.confirm(b.getAttribute("data-confirm"))) e.preventDefault();
  });
  $$("select[data-autosubmit], input[type=radio][data-autosubmit]").forEach((el) => el.addEventListener("change", () => el.form && el.form.requestSubmit()));
  $$("[data-autoscroll]").forEach((el) => { el.scrollTop = el.scrollHeight; });

  // Photos: shrink on the phone before upload (max 1600 px, JPEG), keep the camera's orientation, show previews
  async function shrink(file) {
    if (!/^image\//.test(file.type) || file.size < 350000) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.75));
      return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
    } catch (e) { return file; }
  }
  $$("input[type=file][data-shrink]").forEach((inp) => {
    inp.addEventListener("change", async () => {
      if (!inp.files.length) return;
      const form = inp.form, btn = form && form.querySelector("button[type=submit]");
      if (window.DataTransfer) {
        if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = "Getting photos ready…"; }
        const dt = new DataTransfer();
        for (const f of inp.files) dt.items.add(await shrink(f));
        inp.files = dt.files;
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset.t; }
      }
      const box = inp.dataset.preview && document.getElementById(inp.dataset.preview);
      if (box) for (const f of inp.files) if (/^image\//.test(f.type)) { const i = document.createElement("img"); i.src = URL.createObjectURL(f); i.alt = ""; const d = document.createElement("div"); d.className = "thumb"; d.appendChild(i); box.appendChild(d); }
      if (inp.hasAttribute("data-autosubmit") && form) form.requestSubmit();
    });
  });
  // don't let a double tap send a form twice
  document.addEventListener("submit", (e) => { const b = e.submitter || e.target.querySelector("button[type=submit]"); if (b) setTimeout(() => { b.disabled = true; }, 0); });

  // Add another stage row: copy the last row, empty it, and number it (any number of stages)
  function addRow(box, sel) {
    const rows = $$(sel, box), last = rows[rows.length - 1]; if (!last) return;
    const n = rows.length, row = last.cloneNode(true);
    $$("input", row).forEach((i) => { i.value = ""; i.name = i.name.replace(/\d+$/, String(n)); const l = i.getAttribute("aria-label"); if (l) i.setAttribute("aria-label", l.replace(/\d+/, String(n + 1))); });
    const num = row.querySelector(".n"); if (num) num.textContent = String(n + 1);
    box.appendChild(row); const first = row.querySelector("input"); if (first) first.focus();
  }
  $$("[data-schedform]").forEach((f) => { const b = f.querySelector("[data-addrow]"); if (b) b.addEventListener("click", () => addRow(f.querySelector(".srows"), ".srow")); });

  // Bid form: running total, fee and take-home (same tiers as src/fees.js)
  const bf = document.querySelector("[data-bidform]");
  if (bf) {
    const fee = (t) => { let f = 0, from = 0; for (const [upTo, bps] of [[500000, 500], [5000000, 300], [Infinity, 150]]) { if (t <= from) break; f += ((Math.min(t, upTo) - from) * bps) / 10000; from = upTo; } return Math.round(f); };
    const fmt = (c) => "$" + (c / 100).toLocaleString("en-CA", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
    const calc = () => { const t = $$("[data-amt]", bf).reduce((s, i) => s + Math.round((parseFloat(i.value.replace(/[,$]/g, "")) || 0) * 100), 0); bf.querySelector("[data-total]").textContent = fmt(t); bf.querySelector("[data-fee]").textContent = fmt(fee(t)); bf.querySelector("[data-net]").textContent = fmt(t - fee(t)); };
    bf.addEventListener("input", calc); calc();
    const more = bf.querySelector("[data-morestages]");
    if (more) more.addEventListener("click", () => addRow(bf.querySelector(".stages"), ".stage"));
  }

  // Add to home screen: Android/Chrome shows its own prompt from our button; iPhone gets the Share-menu tip.
  // Dismissing hides it on this phone (remembered on the phone only).
  const bar = document.querySelector("[data-install]");
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  let dismissed = false; try { dismissed = localStorage.getItem("dm-install") === "no"; } catch (e) {}
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (bar && !standalone && !dismissed && ["/my", "/work", "/updates"].includes(location.pathname)) {
    const go = bar.querySelector("[data-install-go]"), tip = bar.querySelector("[data-install-tip]");
    let ev = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ev = e; bar.hidden = false; go.hidden = false; });
    if (/iphone|ipad/i.test(navigator.userAgent)) { bar.hidden = false; tip.hidden = false; go.hidden = true; }
    go.addEventListener("click", async () => { if (ev) { ev.prompt(); await ev.userChoice; bar.hidden = true; } });
    bar.querySelector("[data-install-no]").addEventListener("click", () => { bar.hidden = true; try { localStorage.setItem("dm-install", "no"); } catch (e) {} });
  }
})();
