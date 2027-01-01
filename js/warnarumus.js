// warnarumus.js : pewarnaan rumus di kotak edit
(function(global) {
  'use strict';
  const { Grid } = global.Stokku;
  const KURUNG = ['#f59e0b', '#ec4899', '#06b6d4', '#84cc16'];
  const ALAMAT = ['#3b82f6', '#ef4444', '#a855f7', '#10b981', '#f97316', '#14b8a6'];
  const POLA = /("[^"]*"?)|(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?![\w(])|([A-Za-z_]\w*(?=\s*\())|(\d+(?:\.\d+)?)|([()])|([\s\S])/g;

  const css = document.createElement('style');
  css.textContent =
    '.cell-edit.wr{color:transparent!important;-webkit-text-fill-color:transparent;background:transparent!important;' +
    'caret-color:var(--fg);position:relative;z-index:1}' +
    '.cell-edit.wr::selection{background:rgba(59,130,246,.3)}' +
    '.cell-edit,.wr-lapis{font-kerning:none;font-variant-ligatures:none}' +
    '.wr-lapis{position:absolute;overflow:hidden;pointer-events:none;z-index:0;white-space:pre-wrap;' +
    'word-break:break-word;overflow-wrap:break-word;background:var(--bg);color:var(--fg);border-style:solid;border-color:transparent}' +
    '#fbEdit{position:relative}';
  document.head.appendChild(css);

  const lapis = document.createElement('div');
  lapis.className = 'wr-lapis';
  let ditandai = [], tanda = '', jalan = false;

  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const span = (teks, gaya) => `<span style="${gaya}">${esc(teks)}</span>`;

  function warnai(rumus) {
    const bagian = [...rumus.matchAll(POLA)];
    const tumpuk = [], pasangan = new Map();
    bagian.forEach((m, i) => {                     // cari pasangan kurung
      if (m[5] === '(') tumpuk.push(i);
      else if (m[5] === ')' && tumpuk.length) {
        const buka = tumpuk.pop();
        pasangan.set(buka, tumpuk.length);
        pasangan.set(i, tumpuk.length);
      }
    });
    const alamat = new Map();
    const html = bagian.map((m, i) => {
      const t = m[0];
      if (m[1]) return span(t, 'color:#22c55e');
      if (m[2]) {
        const kunci = t.replace(/\$/g, '').toUpperCase();
        if (!alamat.has(kunci)) alamat.set(kunci, ALAMAT[alamat.size % ALAMAT.length]);
        return span(t, 'color:' + alamat.get(kunci));
      }
      if (m[3]) return span(t, 'color:#8b5cf6');
      if (m[4]) return span(t, 'color:#38bdf8');
      if (m[5]) {
        return pasangan.has(i)
          ? span(t, 'color:' + KURUNG[pasangan.get(i) % KURUNG.length])
          : span(t, 'color:#fff;background:#dc2626');
      }
      return esc(t);
    }).join('');
    return { html: html + '\u200b', alamat };
  }

  function lepasBingkai() {
    ditandai.forEach(td => { td.style.outline = ''; td.style.outlineOffset = ''; });
    ditandai = [];
  }

  function bingkai(alamat) {
    lepasBingkai();
    alamat.forEach((warna, ref) => {
      const [a, b] = ref.split(':').map(x => {
        const m = x.match(/^([A-Z]+)(\d+)$/);
        return { r: m[2] - 1, c: Grid.colIndex(m[1]) };
      });
      const z = b || a;
      let n = 0;
      for (let r = Math.min(a.r, z.r); r <= Math.max(a.r, z.r) && n < 300; r++) {
        for (let c = Math.min(a.c, z.c); c <= Math.max(a.c, z.c) && n < 300; c++, n++) {
          const td = document.querySelector(`td[data-row="${r}"][data-col="${c}"]`);
          if (!td) continue;
          td.style.outline = '2px solid ' + warna;
          td.style.outlineOffset = '-2px';
          ditandai.push(td);
        }
      }
    });
  }

  function bersih(el) {
    if (el) el.classList.remove('wr');
    lapis.remove();
    lepasBingkai();
    tanda = '';
  }

  function periksa() {
    const el = document.querySelector('.cell-edit');
    if (!el) { bersih(); jalan = false; return; }
    requestAnimationFrame(periksa);
    if (!el.value.startsWith('=')) { if (el.classList.contains('wr')) bersih(el); return; }

    if (lapis.nextSibling !== el) { el.before(lapis); tanda = ''; }
    el.classList.add('wr');
    const baru = [el.value, el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight].join('|');
    if (baru !== tanda || ditandai.some(td => !td.isConnected)) {
      tanda = baru;
      const cs = getComputedStyle(el);
      ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign',
       'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'boxSizing',
       'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']
        .forEach(k => { lapis.style[k] = cs[k]; });
      Object.assign(lapis.style, {
        left: el.offsetLeft + 'px', top: el.offsetTop + 'px',
        width: el.offsetWidth + 'px', height: el.offsetHeight + 'px'
      });
      const hasil = warnai(el.value);
      lapis.innerHTML = hasil.html;
      bingkai(hasil.alamat);
    }
    lapis.scrollTop = el.scrollTop;
  }

  document.addEventListener('focusin', e => {
    if (!jalan && e.target.classList && e.target.classList.contains('cell-edit')) {
      jalan = true;
      periksa();
    }
  });

  // ===== warna rumus di bilah atas =====
  function warnaiBilah() {
    const nilai = document.querySelector('#fbValue');
    if (nilai && nilai.textContent.startsWith('=')) nilai.innerHTML = warnai(nilai.textContent).html;
  }
  const infoLama = Grid.updateFormulaBar;
  Grid.updateFormulaBar = function() {
    infoLama.apply(this, arguments);
    warnaiBilah();
  };
  document.addEventListener('input', e => {
    if (e.target.classList && e.target.classList.contains('cell-edit')) warnaiBilah();
  });
})(typeof window !== 'undefined' ? window : globalThis);
