// pin.js : paku kolom / baris di posisi layar
(function(global) {
  'use strict';
  const { Storage, Grid } = global.Stokku;
  const S = Grid.S;
  const toast = (m, t) => { const A = global.Stokku.App; if (A) A.toast(m, t); };

  const css = document.createElement('style');
  css.textContent =
    '.grid-table .pn{background-color:var(--bg)}' +
    '.grid-table thead .pn{background-color:var(--bg-alt)}' +
    '.grid-table .pn-c:not(.selected):not(.range-selected){box-shadow:-2px 0 0 var(--accent),2px 0 0 var(--accent)}' +
    '.grid-table .pn-r:not(.selected):not(.range-selected){box-shadow:0 -2px 0 var(--accent),0 2px 0 var(--accent)}';
  document.head.appendChild(css);

  const head = (c) => { const t = document.querySelector(`.th-content[data-col="${c}"]`); return t && t.closest('th'); };
  const rowTr = (r) => { const t = document.querySelector(`td[data-rowhead="${r}"]`); return t && t.parentElement; };
  const ukuran = () => {
    const gm = document.querySelector('#gridMain'), z = Grid.getZoom();
    return { gm, z, W: gm.clientWidth / z, H: gm.clientHeight / z };
  };
  // daftar yang dipaku, urut sesuai tabel
  const dipaku = (list, pin) => list.map((item, i) => ({ item, i })).filter(x => pin && pin.ids.includes(x.item.id));

  function tempel(el, styles, cls) {
    Object.assign(el.style, { position: 'sticky' }, styles);
    el.classList.add('pn', cls);
  }

  function pasang(sheet) {
    const pins = sheet && sheet.view && sheet.view.pins;
    if (!pins || !document.querySelector('#gridContainer table')) return;
    const { z, W, H } = ukuran();

    let x = pins.cols ? pins.cols.x : 0;
    dipaku(sheet.kolom, pins.cols).forEach(({ i }) => {
      const th = head(i);
      if (!th || th.classList.contains('gx-hide')) return;
      const w = th.getBoundingClientRect().width / z;
      const s = { left: x + 'px', right: Math.max(0, W - x - w) + 'px' };
      tempel(th, Object.assign({ zIndex: 12 }, s), 'pn-c');
      document.querySelectorAll(`td[data-col="${i}"]`).forEach(td => {
        if (td.colSpan === 1) tempel(td, Object.assign({ zIndex: 9 }, s), 'pn-c');
      });
      x += w;
    });

    let y = pins.rows ? pins.rows.y : 0;
    dipaku(sheet.baris, pins.rows).forEach(({ i }) => {
      const tr = rowTr(i);
      if (!tr) return;
      const h = tr.getBoundingClientRect().height / z;
      Array.from(tr.cells).forEach(td => {
        if (td.rowSpan > 1) return;
        const silang = td.classList.contains('pn-c');
        const nomor = td.classList.contains('col-rownum') || td.classList.contains('col-check');
        tempel(td, { top: y + 'px', bottom: Math.max(0, H - y - h) + 'px', zIndex: silang ? 11 : nomor ? 10 : 9 }, 'pn-r');
      });
      y += h;
    });
  }

  function paku(axis) {
    const sheet = Grid.getSheet(); if (!sheet) return;
    const kol = axis === 'cols';
    const i = kol ? S.selStart.c : S.selStart.r;
    const list = kol ? sheet.kolom : sheet.baris;
    const id = list[i].id;
    const nama = kol ? 'Kolom ' + Grid.colLetter(i) : 'Baris ' + (i + 1);
    const view = sheet.view || (sheet.view = {});
    const pins = view.pins || {};
    const lama = pins[axis];
    const pos = kol ? 'x' : 'y';
    const el = kol ? head(i) : rowTr(i);
    if (!el) return;

    const { gm, z, W, H } = ukuran();
    const rect = el.getBoundingClientRect(), box = gm.getBoundingClientRect();
    const size = (kol ? rect.width : rect.height) / z;
    const sekarang = dipaku(list, lama);

    if (lama && lama.ids.includes(id)) {          // lepas satu
      Grid.pushUndo();
      if (sekarang[0].i === i) lama[pos] += size; // yang lain tetap di tempat
      lama.ids = lama.ids.filter(v => v !== id);
      if (!lama.ids.length) delete pins[axis];
      view.pins = pins;
      Storage.save(); Grid.render();
      return toast(nama + ' dilepas');
    }

    const freeze = view.freeze || {};
    if (i < ((kol ? freeze.cols : freeze.rows) || 0)) return toast(nama + ' sudah di-freeze', 'warning');
    const silang = (sheet.merges || []).some(m => {
      const a = kol ? m.s.c : m.s.r, b = kol ? m.e.c : m.e.r;
      return a !== b && i >= a && i <= b;
    });
    if (silang) return toast(nama + ' dilintasi sel gabungan', 'warning');

    let total = size;
    sekarang.forEach(p => {
      const n = kol ? head(p.i) : rowTr(p.i);
      if (n) total += (kol ? n.getBoundingClientRect().width : n.getBoundingClientRect().height) / z;
    });
    const layar = kol ? W : H;
    if (total > layar * (kol ? 0.6 : 0.5)) return toast('Terlalu banyak yang dipaku untuk layar ini', 'warning');

    const min = kol ? 80 : (document.querySelector('.grid-table thead').getBoundingClientRect().height / z);
    Grid.pushUndo();
    let baru = lama;
    if (!baru) {                                   // pertama: diam di posisi sekarang
      const kini = (kol ? rect.left - box.left : rect.top - box.top) / z;
      baru = { ids: [] };
      baru[pos] = Math.max(min, Math.min(kini, layar - size));
    } else if (sekarang.length && i < sekarang[0].i) {
      baru[pos] = Math.max(min, baru[pos] - size);  // disisipkan sebelum yang pertama
    }
    baru.ids.push(id);
    pins[axis] = baru;
    view.pins = pins;
    Storage.save(); Grid.render();
    toast('📌 ' + nama + ' dipaku');
  }

  function lepasSemua() {
    const sheet = Grid.getSheet();
    if (!sheet || !sheet.view || !sheet.view.pins) return toast('Tidak ada yang dipaku');
    Grid.pushUndo();
    delete sheet.view.pins;
    Storage.save(); Grid.render();
    toast('Semua paku dilepas');
  }

  const sesudah = Grid.afterRender;
  Grid.afterRender = function(sheet) { sesudah.call(this, sheet); pasang(sheet); };
  global.addEventListener('resize', () => { if (!S.isEditing) pasang(Grid.getSheet()); });

  const menu = document.querySelector('#modalGridMenu .modal-content');
  const acuan = document.querySelector('#gmFreeze');
  if (menu && acuan) {
    [['📌 Paku / Lepas Kolom', () => paku('cols')],
     ['📌 Paku / Lepas Baris', () => paku('rows')],
     ['📌 Lepas Semua Paku', lepasSemua]].forEach(([teks, fn]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'menu-item'; b.textContent = teks;
      b.onclick = () => { global.Stokku.App.closeModals(); fn(); };
      menu.insertBefore(b, acuan);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
