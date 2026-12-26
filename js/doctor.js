// doctor.js : Periksa & Normalkan
(function(global) {
  'use strict';
  const { Storage, Grid, Search } = global.Stokku;
  const S = Grid.S;
  const LOG = 'stokku_errors';
  const app = () => global.Stokku.App;

  // ---------- Catatan error ----------
  const bacaLog = () => { try { return JSON.parse(localStorage.getItem(LOG)) || []; } catch (e) { return []; } };
  function catat(pesan, file, baris) {
    const log = bacaLog();
    log.push(`${new Date().toLocaleString('id-ID')} | ${pesan} | ${String(file || '').split('/').pop()}:${baris || '-'}`);
    try { localStorage.setItem(LOG, JSON.stringify(log.slice(-30))); } catch (e) {}
  }
  global.addEventListener('error', e => { if (e.message) catat(e.message, e.filename, e.lineno); });
  global.addEventListener('unhandledrejection', e => catat(String((e.reason && e.reason.message) || e.reason)));

  // ---------- Segarkan: hanya keadaan sementara ----------
  function segarkan() {
    const ed = document.querySelector('.cell-edit');
    if (ed) ed.blur();
    Object.assign(S, { isEditing: false, isMoving: false, isSelecting: false, isFilling: false, isResizingSelection: false });
    Grid._pinching = false;
    Grid._keepEditUntil = 0;
    Grid.exitFillMode(true);
    Grid.hidePopup(); Grid.hidePalette(); Grid._closeFilter();
    ['fillPreview', 'cellContextMenu'].forEach(id => {
      const el = document.getElementById(id); if (el) el.style.display = 'none';
    });
    if (Search) Search.setTerm('');
    const input = document.querySelector('#inputSearch'); if (input) input.value = '';
    const bar = document.querySelector('#searchBar'); if (bar) bar.style.display = 'none';
    if (app().getCurrentFileId() && Grid.getSheet()) { Grid.render(); Grid.updateToolbar(); }
  }

  // ---------- Periksa data ----------
  function periksa() {
    const out = [];
    const file = app().getCurrentFileId() ? Grid.getFile() : null;
    if (!file) return out;

    file.sheets.forEach(sheet => {
      const nR = sheet.baris.length, nC = sheet.kolom.length;
      if (!nR || !nC) return;
      const ada = (teks, fix) => out.push({ teks: `[${sheet.name}] ${teks}`, fix });
      const alamat = (r, c) => Grid.colLetter(c) + (r + 1);
      const colIds = new Set(sheet.kolom.map(k => k.id));
      const rowIds = new Set(sheet.baris.map(b => b.id));

      // gabungan rusak, tumpang tindih, atau menutupi teks
      const baik = [];
      let buang = 0;
      (sheet.merges || []).forEach(m => {
        const sah = m && m.s && m.e && [m.s.r, m.s.c, m.e.r, m.e.c].every(Number.isInteger) &&
          m.s.r >= 0 && m.s.c >= 0 && m.e.r < nR && m.e.c < nC &&
          m.e.r >= m.s.r && m.e.c >= m.s.c && (m.e.r > m.s.r || m.e.c > m.s.c);
        if (!sah || baik.some(x => !(x.e.r < m.s.r || x.s.r > m.e.r || x.e.c < m.s.c || x.s.c > m.e.c))) {
          buang++; return;
        }
        let tertutup = false;
        for (let r = m.s.r; r <= m.e.r; r++) {
          for (let c = m.s.c; c <= m.e.c; c++) {
            if ((r !== m.s.r || c !== m.s.c) && !Grid.isEmptyCell(sheet.baris[r].cells[sheet.kolom[c].id])) tertutup = true;
          }
        }
        if (tertutup) ada(`Gabungan di ${alamat(m.s.r, m.s.c)} menutupi teks (akan dipisah)`,
          () => { sheet.merges = sheet.merges.filter(x => x !== m); });
        baik.push(m);
      });
      if (buang) ada(`${buang} gabungan rusak atau tumpang tindih`,
        () => { sheet.merges = sheet.merges.filter(m => baik.includes(m)); });

      // isi sel
      sheet.baris.forEach((row, r) => {
        Object.keys(row.cells).forEach(id => {
          const cell = row.cells[id];
          if (!colIds.has(id)) {
            if (Grid.isEmptyCell(cell)) ada(`Sisa sel kosong dari kolom terhapus (baris ${r + 1})`, () => delete row.cells[id]);
            return;
          }
          const c = sheet.kolom.findIndex(k => k.id === id);
          if (!cell || typeof cell !== 'object') {
            ada(`Sel ${alamat(r, c)} rusak`, () => { row.cells[id] = { v: cell == null ? '' : String(cell) }; });
            return;
          }
          if (typeof cell.v !== 'string' && !cell.formula) {
            ada(`Tipe isi ${alamat(r, c)} tidak wajar`, () => { cell.v = cell.v == null ? '' : String(cell.v); });
          }
          if (cell.formula) {
            const hasil = String(global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val);
            if (cell.formula.includes('#REF!') || hasil.startsWith('#')) {
              ada(`Rumus bermasalah di ${alamat(r, c)}: ${cell.formula} (hanya dilaporkan)`, null);
            }
          }
        });
      });

      // lebar kolom dan pengaturan tampilan
      sheet.kolom.forEach((k, c) => {
        if (!(k.width >= 20 && k.width <= 2000)) ada(`Lebar kolom ${Grid.colLetter(c)} tidak wajar`, () => { k.width = 120; });
      });
      const v = sheet.view || {};
      const hid = v.hiddenCols || [];
      if (hid.some(id => !colIds.has(id)) || (hid.length && hid.filter(id => colIds.has(id)).length >= nC)) {
        ada('Daftar kolom tersembunyi rusak', () => {
          const sisa = hid.filter(id => colIds.has(id));
          v.hiddenCols = sisa.length >= nC ? [] : sisa;
        });
      }
      if (Object.keys(v.filters || {}).some(id => !colIds.has(id))) {
        ada('Filter dari kolom terhapus', () => {
          Object.keys(v.filters).forEach(id => { if (!colIds.has(id)) delete v.filters[id]; });
          Grid._applyFilters(sheet);
        });
      }
      const tersembunyi = v.filterHidden || [];
      if (tersembunyi.length && !Object.keys(v.filters || {}).length) {
        ada(`${tersembunyi.length} baris tersembunyi tanpa filter aktif`, () => { v.filterHidden = []; });
      }
      const f = v.freeze || {};
      [['cols', nC], ['rows', nR]].forEach(([key, max]) => {
        if (f[key] && !(f[key] > 0 && f[key] < max)) ada('Batas beku tidak wajar', () => { f[key] = 0; });
      });
      Object.keys(v.rowHeights || {}).forEach(id => {
        const h = v.rowHeights[id];
        if (!rowIds.has(id) || !(h >= 18 && h <= 500)) ada('Tinggi baris tersimpan tidak wajar', () => delete v.rowHeights[id]);
      });
    });
    return out;
  }

  // ---------- Jendela laporan ----------
  const modal = document.createElement('div');
  modal.className = 'modal'; modal.id = 'modalDoctor';
  modal.innerHTML = `<div class="modal-content bottom-sheet">
    <div class="modal-header"><span>🩺 Periksa &amp; Normalkan</span><button class="modal-close" data-x>✕</button></div>
    <pre id="drText" style="white-space:pre-wrap;word-break:break-word;font-size:12px;max-height:45vh;overflow:auto"></pre>
    <button class="btn btn-primary btn-block" data-fix>Perbaiki Data</button>
    <button class="btn btn-block" data-copy>Salin Laporan</button>
    <button class="btn btn-block" data-clear>Hapus Catatan Error</button></div>`;
  document.body.appendChild(modal);
  const q = s => modal.querySelector(s);

  function tampil() {
    const temuan = periksa(), log = bacaLog();
    const daftar = temuan.slice(0, 50).map(t => '• ' + t.teks).join('\n');
    q('#drText').textContent =
      (app().getCurrentFileId() ? `Temuan data: ${temuan.length}\n${daftar}` : 'Buka sebuah file untuk memeriksa datanya.') +
      `\n\nCatatan error: ${log.length}\n${log.slice(-10).join('\n')}`;
    q('[data-fix]').style.display = temuan.some(t => t.fix) ? '' : 'none';
    app().openModal('modalDoctor');
  }

  q('[data-x]').onclick = () => app().closeModals();
  q('[data-copy]').onclick = async () => {
    const ok = await app().copyText(q('#drText').textContent);
    app().toast(ok ? '✅ Tersalin' : '❌ Gagal menyalin');
  };
  q('[data-clear]').onclick = () => { try { localStorage.removeItem(LOG); } catch (e) {} tampil(); };
  q('[data-fix]').onclick = () => {
    Grid._withUndo(() => { periksa().forEach(t => { if (t.fix) t.fix(); }); return true; });
    Storage.save(); Grid.render();
    app().toast('✅ Data diperbaiki (bisa di-Undo)', 'success');
    tampil();
  };

  // ---------- Tombol di Menu Utama dan Aksi Lanjutan ----------
  ['#modalMenu', '#modalGridMenu'].forEach(sel => {
    const box = document.querySelector(sel + ' .modal-content');
    if (!box) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'menu-item';
    b.textContent = '🩺 Periksa & Normalkan';
    b.onclick = () => { app().closeModals(); segarkan(); tampil(); };
    box.insertBefore(b, box.children[1]);
  });
})(typeof window !== 'undefined' ? window : globalThis);
