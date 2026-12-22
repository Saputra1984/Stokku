// grid-core.js  (MUAT PERTAMA)
// Isi: state bersama (Grid.S), konstanta (Grid.K), helper rumus, undo/redo,
//      tab sheet, render, event sel, edit sel, seleksi dasar.
(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;
  const Search = global.Stokku.Search;

  const MAX_UNDO = 100;
  const MAX_COLS = 50;

  // Referensi sel: A1, $A1, A$1, $A$1 (bukan nama fungsi seperti LOG10( )
  const REF_RE = /(\$?)\b([A-Za-z]{1,3})(\$?)(\d+)\b(?!\()/g;
  // Angka "bersih" (tanpa nol di depan, supaya kode barang 007 tidak berubah)
  const NUM_RE = /^-?(0|[1-9]\d*)(\.\d+)?$/;

  const isNumeric = (v) => {
    if (typeof v === 'number') return isFinite(v);
    return typeof v === 'string' && v.trim() !== '' && isFinite(Number(v));
  };
  // Buang karakter yang bisa merusak atribut style (anti injeksi dari file impor)
  const safeCss = (v) => String(v).replace(/["<>;{}\\]/g, '');

  // State bersama: dibaca/ditulis oleh grid-core, grid-ui, dan grid-data
  const S = {
    currentFileId: null,
    selStart: { r: 0, c: 0 },
    selEnd: { r: 0, c: 0 },
    isSelecting: false,
    isEditing: false,
    isMoving: false,
    isFilling: false,
    isResizingSelection: false,
    undoStack: [],
    redoStack: [],
    lastTap: { t: 0, r: -1, c: -1 },
    fillModeOn: false,      // mode isian (panah muncul, seperti WPS)
    fillType: 'series',     // 'series' = Isian Cepat, 'copy' = Salin Sel
    borderColor: null,      // warna pena garis untuk perintah garis berikutnya (null = warna teks tema)
    borderWidth: 1,         // tebal pena garis (px) untuk Semua Garis / Garis Luar
    zoom: (function() {     // zoom tampilan grid (cubit layar), disimpan di perangkat ini
      try { const v = parseFloat(localStorage.getItem('stokku_zoom')); if (v >= 0.4 && v <= 4) return v; } catch (e) {}
      return 1;
    })()
  };

  const Grid = {
    S: S,
    V: { core: '2026-12-19h' },      // penanda versi: dicocokkan dengan grid-ui.js dan grid-data.js saat init
    K: { MAX_UNDO, MAX_COLS, REF_RE, NUM_RE, isNumeric, safeCss },

    init(fileId) {
      S.currentFileId = fileId;
      S.undoStack = []; S.redoStack = [];
      S.selStart = { r: 0, c: 0 }; S.selEnd = { r: 0, c: 0 };
      S.isEditing = false; S.isMoving = false; S.isFilling = false; S.isSelecting = false;
      S.isResizingSelection = false;
      S.borderColor = null; S.borderWidth = 1;          // pena garis kembali ke bawaan tiap file dibuka
      Search.setTerm('');
      if (document.querySelector('#inputSearch')) document.querySelector('#inputSearch').value = '';

      this.exitFillMode(true);
      this.bindOverlayEvents();
      this.bindUiActions();
      this.bindZoom();
      this.renderSheetTabs();
      this.render();
      this.updateToolbar();
      this._checkVersions();
    },

    getFile() { return Storage.getFile(S.currentFileId); },

    getSheet() {
      const file = this.getFile();
      if (!file) return null;
      return file.sheets.find(s => s.id === file.activeSheetId) || file.sheets[0];
    },

    colLetter(index) {
      let temp, letter = '';
      let i = index;
      while (i >= 0) {
        temp = i % 26;
        letter = String.fromCharCode(65 + temp) + letter;
        i = Math.floor(i / 26) - 1;
      }
      return letter;
    },

    colIndex(letter) {
      let idx = 0;
      for (let i = 0; i < letter.length; i++) {
        idx = idx * 26 + (letter.charCodeAt(i) - 64);
      }
      return idx - 1;
    },

    // ============ HELPER RUMUS ============
    // Ubah semua referensi sel di rumus (kecuali yang ada di dalam tanda kutip)
    mapRefs(formula, fn) {
      return String(formula).split(/("[^"]*")/).map((seg, i) => {
        if (i % 2 === 1) return seg;
        return seg.replace(REF_RE, (m, d1, L, d2, n) => fn(d1, L, d2, n));
      }).join('');
    },

    // Geser referensi relatif (dipakai autofill, tempel, terapkan rumus)
    shiftFormula(formula, rowOff, colOff) {
      return this.mapRefs(formula, (d1, L, d2, n) => {
        let c = this.colIndex(L.toUpperCase());
        let r = parseInt(n, 10) - 1;
        if (!d1) c += colOff;
        if (!d2) r += rowOff;
        if (c < 0 || r < 0) return '#REF!';
        return d1 + this.colLetter(c) + d2 + (r + 1);
      });
    },

    // Setelah baris pindah (sortir), referensi ke baris yang SAMA ikut pindah
    shiftSameRowRefs(formula, fromRow, toRow) {
      return this.mapRefs(formula, (d1, L, d2, n) => {
        if (!d2 && parseInt(n, 10) === fromRow) return d1 + L + d2 + toRow;
        return d1 + L + d2 + n;
      });
    },

    applyRowOrder(sheet, newRows) {
      const oldIdx = new Map();
      sheet.baris.forEach((row, i) => oldIdx.set(row.id, i));
      sheet.baris = newRows;
      sheet.baris.forEach((row, newI) => {
        const oldI = oldIdx.get(row.id);
        if (oldI === undefined || oldI === newI) return;
        Object.keys(row.cells).forEach(k => {
          const cell = row.cells[k];
          if (cell && cell.formula) {
            cell.formula = this.shiftSameRowRefs(cell.formula, oldI + 1, newI + 1);
          }
        });
      });
    },

    adjustMerges(sheet, axis, op, idx) {
      if (!sheet.merges || !sheet.merges.length) return;
      const k = axis === 'row' ? 'r' : 'c';
      const out = [];
      sheet.merges.forEach(m => {
        const s = m.s[k], e = m.e[k];
        if (op === 'insert') {
          if (s >= idx) { m.s[k]++; m.e[k]++; }
          else if (e >= idx) { m.e[k]++; }
          out.push(m);
        } else {
          if (s === idx && e === idx) return;
          if (s > idx) { m.s[k]--; m.e[k]--; }
          else if (e >= idx) { m.e[k]--; }
          out.push(m);
        }
      });
      sheet.merges = out.filter(m => !(m.s.r === m.e.r && m.s.c === m.e.c));
    },

    clampSelection() {
      const sheet = this.getSheet();
      if (!sheet) return;
      const maxR = Math.max(0, sheet.baris.length - 1);
      const maxC = Math.max(0, sheet.kolom.length - 1);
      S.selStart = { r: Math.min(S.selStart.r, maxR), c: Math.min(S.selStart.c, maxC) };
      S.selEnd = { r: Math.min(S.selEnd.r, maxR), c: Math.min(S.selEnd.c, maxC) };
    },

    // ============ UNDO / REDO ============
    pushUndo() {
      const file = this.getFile();
      if (!file) return;
      S.undoStack.push(JSON.stringify(file));
      if (S.undoStack.length > MAX_UNDO) S.undoStack.shift();
      file.updatedAt = Date.now();
      S.redoStack = [];
      if (global.Stokku.App) global.Stokku.App.markDirty();
      this.updateUndoButtons();
    },

    undo() {
      if (S.undoStack.length === 0) return;
      S.redoStack.push(JSON.stringify(this.getFile()));
      const prev = JSON.parse(S.undoStack.pop());
      Storage.data.files = Storage.data.files.map(f => f.id === S.currentFileId ? prev : f);
      Storage.save(); this.renderSheetTabs(); this.render(); this.updateUndoButtons();
      if (global.Stokku.App) {
        global.Stokku.App.markDirty();
        global.Stokku.App.toast('Undo');
      }
    },

    redo() {
      if (S.redoStack.length === 0) return;
      S.undoStack.push(JSON.stringify(this.getFile()));
      const next = JSON.parse(S.redoStack.pop());
      Storage.data.files = Storage.data.files.map(f => f.id === S.currentFileId ? next : f);
      Storage.save(); this.renderSheetTabs(); this.render(); this.updateUndoButtons();
      if (global.Stokku.App) {
        global.Stokku.App.markDirty();
        global.Stokku.App.toast('Redo');
      }
    },

    updateUndoButtons() {
      const u = document.querySelector('#btnUndo'), r = document.querySelector('#btnRedo');
      if (u) u.disabled = S.undoStack.length === 0;
      if (r) r.disabled = S.redoStack.length === 0;
    },

    formatValue(val, fmt) {
      if (val === null || val === undefined || val === '') return '';
      if (fmt === 'rupiah') return 'Rp ' + Number(val).toLocaleString('id-ID');
      if (fmt === 'number') return Number(val).toLocaleString('id-ID');
      if (fmt === 'percent') return (Math.round(Number(val) * 10000) / 100) + '%';
      return val;
    },

    // Gaya teks sel (dipakai render dan moveNext supaya konsisten)
    // spill = {w} kalau teks boleh meluber ke sel kosong di sebelahnya; collapsed = sel sedang diringkas
    buildCellStyle(fmt, spill, collapsed, merged) {
      fmt = fmt || {};
      let s = '';
      if (fmt.bold) s += 'font-weight:bold;';
      if (fmt.italic) s += 'font-style:italic;';
      if (fmt.underline) s += 'text-decoration:underline;';
      if (fmt.align) s += `text-align:${safeCss(fmt.align)};`;
      if (fmt.color) s += `color:${safeCss(fmt.color)};`;
      if (fmt.fontSize) s += `font-size:${parseInt(fmt.fontSize, 10) || 13}px;`;
      if (fmt.fontFamily) s += `font-family:${safeCss(fmt.fontFamily)};`;

      if (!collapsed) {
        // Rata kiri/tengah/kanan dan atas/tengah/bawah dipetakan ke flexbox supaya benar-benar
        // bekerja (text-align saja tidak berpengaruh pada isi flex yang selebar teksnya).
        const al = fmt.align;
        const jc = al === 'center' ? 'center' : (al === 'right' ? 'flex-end' : 'flex-start');
        const aiBase = fmt.alignVertical === 'top' ? 'flex-start' : (fmt.alignVertical === 'bottom' ? 'flex-end' : 'center');
        // "safe": kalau isi lebih tinggi dari sel, awal teks tetap terlihat (tidak terpotong di atas dan bawah sekaligus)
        const ai = aiBase === 'flex-start' ? 'align-items:flex-start;' : `align-items:${aiBase};align-items:safe ${aiBase};`;
        // contain:inline-size = isi sel tidak ikut menentukan lebar kolom (lebar kolom hanya dari judulnya),
        // baik tabel memakai tata letak tetap maupun otomatis
        s += `display:flex;box-sizing:border-box;width:100%;contain:inline-size;justify-content:${jc};${ai}`;
      } else {
        if (fmt.alignVertical === 'top') s += 'align-items:flex-start;';
        else if (fmt.alignVertical === 'middle') s += 'align-items:center;';
      }

      if (fmt.wrapText) s += 'white-space:pre-wrap;word-break:break-word;';
      else s += 'white-space:nowrap;' + (spill ? 'overflow:visible;' : 'overflow:hidden;text-overflow:ellipsis;');
      // Sel gabungan: isi memenuhi tepat area gabungan dan DIPOTONG di tepinya (seperti Excel/WPS);
      // posisi absolut juga membuat isi tidak ikut menentukan tinggi baris.
      if (merged) s += 'position:absolute;left:0;top:0;right:0;bottom:0;overflow:hidden;';
      return s;
    },

    // ============ TAMPILAN SEL ============
    getZoom() { return S.zoom || 1; },

    // Garis per sisi sel: format.bd = { t, r, b, l }; tiap sisi { w: tebal px (1-3), c: warna atau null = warna teks tema }.
    // Sel gabungan: tepi atas/kiri dari sel pojok kiri-atas, tepi kanan dari sel ujung kanan, tepi bawah dari sel ujung bawah.
    _cellBorders(sheet, r, c, merge) {
      const cellAt = (rr, cc) => { const row = sheet.baris[rr], col = sheet.kolom[cc]; return row && col && row.cells[col.id]; };
      const bdOf = (cell) => (cell && cell.format && cell.format.bd) || null;
      if (!merge) return bdOf(cellAt(r, c));
      const a = bdOf(cellAt(merge.s.r, merge.s.c));
      const rt = bdOf(cellAt(merge.s.r, merge.e.c));
      const bt = bdOf(cellAt(merge.e.r, merge.s.c));
      const out = {};
      if (a && a.t) out.t = a.t;
      if (a && a.l) out.l = a.l;
      if (rt && rt.r) out.r = rt.r;
      if (bt && bt.b) out.b = bt.b;
      return out;
    },

    _borderCss(bd) {
      if (!bd) return '';
      const names = { t: 'top', r: 'right', b: 'bottom', l: 'left' };
      let s = '';
      Object.keys(names).forEach(k => {
        const e = bd[k];
        if (!e) return;
        const st = e.s === 'dashed' ? 'dashed' : (e.s === 'double' ? 'double' : 'solid');
        let w = Math.max(1, Math.min(6, parseInt(e.w, 10) || 1));
        if (st === 'double') w = Math.max(3, w);          // garis ganda baru terlihat dua garis kalau tebalnya >= 3px
        s += `border-${names[k]}:${w}px ${st} ${e.c ? safeCss(e.c) : 'var(--fg)'};`;
      });
      return s;
    },

    // Kalau ketiga file grid tidak sama versinya (biasanya cache browser menyimpan file lama), beri tahu
    _checkVersions() {
      const v = this.V || {};
      if (v.core && v.core === v.ui && v.core === v.data && (v.extra === undefined || v.extra === v.core)) return;
      const App = global.Stokku.App;
      if (App) App.toast('⚠️ Versi file grid tidak sama (core ' + (v.core || '-') + ', ui ' + (v.ui || '-') +
        ', data ' + (v.data || '-') + '). Kosongkan cache lalu muat ulang.', 'error');
    },

    // Bungkus teks efektif: sel berisi baris baru dan belum diatur manual dianggap membungkus (seperti Excel)
    _effFmt(fmt, val) {
      fmt = fmt || {};
      if (fmt.wrapText === undefined && val != null && String(val).indexOf('\n') !== -1) {
        return Object.assign({}, fmt, { wrapText: true });
      }
      return fmt;
    },

    // Seperti Excel: mengetik baris baru (Enter) di dalam sel otomatis menyalakan "bungkus teks"
    _autoWrap(cell, val) {
      if (typeof val === 'string' && val.indexOf('\n') !== -1 && !(cell.format && cell.format.wrapText !== undefined)) {
        cell.format = cell.format || {};
        cell.format.wrapText = true;
      }
    },

    // Isi sel: teks dibungkus <span> supaya rata teks, pemotongan (...) dan peluberan bekerja
    // text = teks MENTAH (belum di-escape). Di sini di-escape, dan baris baru dijadikan <br>
    // supaya tampil sebagai baris terpisah apa pun aturan CSS-nya.
    buildCellInner(text, fmt, spill) {
      fmt = fmt || {};
      const App = global.Stokku.App;
      const esc = (x) => (App && App.esc) ? App.esc(x) : String(x);
      const raw = text == null ? '' : String(text);
      const html = fmt.wrapText ? raw.split(/\r?\n/).map(esc).join('<br>') : esc(raw);
      let s;
      if (fmt.wrapText) s = 'min-width:0;max-width:100%;';
      else if (spill) s = `flex:none;max-width:${Math.round(spill.w)}px;overflow:hidden;text-overflow:ellipsis;pointer-events:none;`;
      else s = 'min-width:0;overflow:hidden;text-overflow:ellipsis;';
      return `<span class="ct" style="${s}">${html}</span>`;
    },

    // Hitung lebar yang tersedia kalau teks meluber ke sel kosong di sampingnya (seperti Excel/WPS).
    // Rata kiri meluber ke kanan, rata kanan ke kiri, rata tengah ke dua sisi. Berhenti di sel berisi,
    // sel gabungan, ujung tabel, atau batas kolom beku. Hasil: null (tidak perlu) atau {w, full}.
    _spillInfo(sheet, r, c, text, fmt, freezeCols, getMerge) {
      const str = String(text == null ? '' : text);
      if (str === '' || str.indexOf('\n') !== -1) return null;
      const own = sheet.kolom[c].width || 120;
      const fs = parseInt(fmt.fontSize, 10) || this._fs();
      const pad = this._pad();
      if (str.length * fs <= own - pad) return null;            // pasti muat, tidak perlu mengukur
      const need = Math.ceil(this._measure(str, fmt)) + pad;
      if (need <= own) return null;

      const row = sheet.baris[r];
      const frozenC = freezeCols > 0 && c < freezeCols;
      const canUse = (k) => freezeCols > 0 ? (frozenC ? k < freezeCols : k >= freezeCols) : true;
      const isEmpty = (k) => {
        if (k < 0 || k >= sheet.kolom.length || !canUse(k)) return false;
        if (getMerge(r, k)) return false;
        return this.isEmptyCell(row.cells[sheet.kolom[k].id]);
      };
      const room = (dir) => {
        let sum = 0, k = c + dir;
        while (isEmpty(k)) { sum += sheet.kolom[k].width || 120; k += dir; }
        return sum;
      };
      let w;
      if (fmt.align === 'right') w = own + room(-1);
      else if (fmt.align === 'center') w = own + 2 * Math.min(room(-1), room(1));
      else w = own + room(1);
      if (w <= own) return null;
      return { w: Math.min(w, need), full: w >= need };
    },

    // Sel gabungan: isinya setinggi seluruh area gabungan (supaya rata tengah/bawah dan area ketuk benar)
    _fitMergedCells() {
      // Tidak perlu mengukur lagi: isi sel gabungan diposisikan absolut memenuhi area gabungan
      // (lihat buildCellStyle). Fungsi ini dipertahankan supaya pemanggilnya tidak putus.
    },

    // ============ SHEET TABS ============
    renderSheetTabs() {
      const file = this.getFile();
      const container = document.querySelector('#sheetTabsContainer');
      if (!file || !container) return;

      container.innerHTML = '';
      file.sheets.forEach(sheet => {
        const btn = document.createElement('button');
        btn.className = 'sheet-tab' + (sheet.id === file.activeSheetId ? ' active' : '');
        btn.textContent = sheet.name;
        // Ketuk tab yang sedang aktif = ganti nama; ketuk tab lain = pindah sheet
        btn.addEventListener('click', () => {
          const f = this.getFile();
          if (f && f.activeSheetId === sheet.id) this.renameSheet(sheet.id);
          else this.switchSheet(sheet.id);
        });
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.deleteSheet(sheet.id);
        });
        container.appendChild(btn);
      });

      const addBtn = document.createElement('button');
      addBtn.className = 'sheet-add-btn';
      addBtn.textContent = '+';
      addBtn.addEventListener('click', () => this.addSheet());
      container.appendChild(addBtn);
    },

    switchSheet(sheetId) {
      const file = this.getFile();
      if (!file) return;
      file.activeSheetId = sheetId;
      Storage.save();
      S.selStart = { r: 0, c: 0 }; S.selEnd = { r: 0, c: 0 };
      this.renderSheetTabs();
      this.render();
    },

    addSheet() {
      const file = this.getFile();
      if (!file) return;
      this.pushUndo();
      let n = file.sheets.length + 1;
      while (file.sheets.some(s => s.name === `Sheet${n}`)) n++;
      const newSheet = {
        id: Storage.uid('sheet'),
        name: `Sheet${n}`,
        kolom: [], baris: [], merges: [],
        view: { freeze: { cols: 0 } }
      };
      file.sheets.push(newSheet);
      file.activeSheetId = newSheet.id;
      Storage.save();
      this.renderSheetTabs();
      this.render();
      if (global.Stokku.App) global.Stokku.App.toast('Sheet baru ditambahkan');
    },

    renameSheet(sheetId) {
      const App = global.Stokku.App;
      if (!App || !App.promptInput) return;
      const file = this.getFile();
      if (!file) return;
      const sh = file.sheets.find(s => s.id === sheetId);
      if (!sh) return;
      App.promptInput({
        title: 'Ganti Nama Sheet', label: 'Nama Sheet', value: sh.name, okText: 'Simpan',
        onOk: (val) => {
          const name = String(val || '').trim();
          if (!name) return;
          const f = this.getFile();
          const target = f.sheets.find(s => s.id === sheetId);
          if (!target) return;
          if (f.sheets.some(s => s.id !== sheetId && s.name === name)) {
            App.toast('Nama sheet sudah dipakai', 'error');
            return;
          }
          this.pushUndo();
          target.name = name;
          Storage.save();
          App.closeModals();
          this.renderSheetTabs();
        }
      });
    },

    deleteSheet(sheetId) {
      const file = this.getFile();
      if (!file || file.sheets.length <= 1) {
        if (global.Stokku.App) global.Stokku.App.toast('Minimal 1 Sheet', 'error');
        return;
      }
      if (global.Stokku.App) {
        global.Stokku.App.promptConfirm({
          title: 'Hapus Sheet', msg: 'Hapus sheet ini secara permanen?',
          onOk: () => {
            this.pushUndo();
            const f = this.getFile();
            f.sheets = f.sheets.filter(s => s.id !== sheetId);
            if (f.activeSheetId === sheetId) f.activeSheetId = f.sheets[0].id;
            Storage.save();
            global.Stokku.App.closeModals();
            this.renderSheetTabs();
            this.render();
          }
        });
      }
    },

    // ============ SELEKSI DASAR ============
    // Rentang seleksi. Kalau menyentuh sel gabungan, rentang diperluas mencakup seluruh gabungan itu
    getSelectionRange() {
      let minR = Math.min(S.selStart.r, S.selEnd.r);
      let maxR = Math.max(S.selStart.r, S.selEnd.r);
      let minC = Math.min(S.selStart.c, S.selEnd.c);
      let maxC = Math.max(S.selStart.c, S.selEnd.c);

      const sheet = this.getSheet();
      if (sheet && sheet.merges && sheet.merges.length) {
        let changed = true;
        while (changed) {
          changed = false;
          sheet.merges.forEach(m => {
            const overlap = !(m.e.r < minR || m.s.r > maxR || m.e.c < minC || m.s.c > maxC);
            if (!overlap) return;
            if (m.s.r < minR) { minR = m.s.r; changed = true; }
            if (m.e.r > maxR) { maxR = m.e.r; changed = true; }
            if (m.s.c < minC) { minC = m.s.c; changed = true; }
            if (m.e.c > maxC) { maxC = m.e.c; changed = true; }
          });
        }
      }
      return { minR, maxR, minC, maxC };
    },

    // Satu sel, atau persis satu sel gabungan
    rangeIsSingle(sheet, rg) {
      if (rg.minR === rg.maxR && rg.minC === rg.maxC) return true;
      return !!(sheet && sheet.merges && sheet.merges.some(m =>
        m.s.r === rg.minR && m.e.r === rg.maxR && m.s.c === rg.minC && m.e.c === rg.maxC));
    },

    // Elemen .cell untuk (r,c); kalau tertutup sel gabungan, pakai sel utama gabungan itu
    findCellEl(sheet, r, c) {
      let el = document.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
      if (el) return el;
      const m = sheet && sheet.merges && sheet.merges.find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
      if (m) el = document.querySelector(`.cell[data-r="${m.s.r}"][data-c="${m.s.c}"]`);
      return el;
    },

    isEmptyCell(cell) {
      if (!cell) return true;
      if (cell.formula) return false;
      return cell.v === '' || cell.v == null || String(cell.v).trim() === '';
    },

    selectCell(r, c) {
      S.selStart = { r, c }; S.selEnd = { r, c }; this.render();
    },

    selectColumn(c, extend) {
      const sheet = this.getSheet(); if (!sheet) return;
      const last = sheet.baris.length - 1;
      if (extend && S.selStart.r === 0 && S.selEnd.r === last) S.selEnd = { r: last, c };
      else { S.selStart = { r: 0, c }; S.selEnd = { r: last, c }; }
      this.render();
    },

    selectRow(r) {
      const sheet = this.getSheet(); if (!sheet) return;
      const lastC = sheet.kolom.length - 1;
      S.selStart = { r, c: 0 }; S.selEnd = { r, c: lastC };
      this.render();
    },

    selectAll() {
      const sheet = this.getSheet(); if (!sheet) return;
      S.selStart = { r: 0, c: 0 };
      S.selEnd = { r: sheet.baris.length - 1, c: sheet.kolom.length - 1 };
      this.render();
    },

    // Panah keyboard: pindah sel; dengan Shift = perluas blok
    moveSelection(dr, dc, extend) {
      const sheet = this.getSheet(); if (!sheet || S.isEditing) return;
      const maxR = sheet.baris.length - 1, maxC = sheet.kolom.length - 1;
      const clamp = (v, hi) => Math.max(0, Math.min(v, hi));
      if (extend) {
        S.selEnd = { r: clamp(S.selEnd.r + dr, maxR), c: clamp(S.selEnd.c + dc, maxC) };
      } else {
        const rg = this.getSelectionRange();
        const r = dr > 0 ? rg.maxR + 1 : (dr < 0 ? rg.minR - 1 : S.selStart.r);
        const c = dc > 0 ? rg.maxC + 1 : (dc < 0 ? rg.minC - 1 : S.selStart.c);
        S.selStart = { r: clamp(r, maxR), c: clamp(c, maxC) };
        S.selEnd = { ...S.selStart };
      }
      this.render();
      const tr = extend ? S.selEnd : S.selStart;
      const td = document.querySelector(`td[data-row="${tr.r}"][data-col="${tr.c}"]`);
      if (td && td.scrollIntoView) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },

    updateSelectionVisualsOnly() {
      const sheet = this.getSheet();
      const rg = this.getSelectionRange();
      const { minR, maxR, minC, maxC } = rg;
      const single = this.rangeIsSingle(sheet, rg);

      // Satu kali lewat semua td (jauh lebih cepat daripada querySelector per sel)
      document.querySelectorAll('td[data-row]').forEach(td => {
        td.classList.remove('range-selected', 'selected');
        const r = parseInt(td.dataset.row, 10);
        const c = parseInt(td.dataset.col, 10);
        if (r >= minR && r <= maxR && c >= minC && c <= maxC) {
          td.classList.add(single ? 'selected' : 'range-selected');
        }
      });

      this._refreshHeaderVisuals();
      this.positionSelectionOverlay();
    },

    // ============ RENDER ============
    render() {
      const file = this.getFile();
      const sheet = this.getSheet();
      const container = document.querySelector('#gridContainer');
      if (!file || !sheet || !container) return;
      this._padV = null; this._famV = null; this._fsV = null;   // ukuran font/padding diukur ulang tiap render

      if (sheet.kolom.length === 0 && sheet.baris.length === 0) {
        if (file.mode === 'note') {
          sheet.kolom = [
            { id: Storage.uid('c'), label: 'Barang', width: 150 },
            { id: Storage.uid('c'), label: 'Qty', width: 80 },
            { id: Storage.uid('c'), label: 'Harga', width: 100 }
          ];
          for (let i = 0; i < 20; i++) {
            const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
            sheet.baris.push({ id: Storage.uid('r'), cells });
          }
        } else {
          for (let i = 0; i < 10; i++) {
            sheet.kolom.push({ id: Storage.uid('c'), label: '', width: 120 });
          }
          for (let i = 0; i < 200; i++) {
            const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
            sheet.baris.push({ id: Storage.uid('r'), cells });
          }
        }
        Storage.save();
      }

      // Jaga-jaga: sheet tanpa kolom tapi punya baris (mis. data lama)
      if (sheet.kolom.length === 0) {
        sheet.kolom.push({ id: Storage.uid('c'), label: '', width: 120 });
        sheet.baris.forEach(r => r.cells[sheet.kolom[0].id] = { v: '' });
        Storage.save();
      }
      if (sheet.baris.length === 0) {
        const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
        sheet.baris.push({ id: Storage.uid('r'), cells });
        Storage.save();
      }

      this.clampSelection();
      if (!sheet.merges) sheet.merges = [];

      const freeze = (sheet.view && sheet.view.freeze) || { cols: 0 };
      let colOffsets = [80];
      for (let i = 0; i < sheet.kolom.length; i++) {
        colOffsets.push(colOffsets[i] + (sheet.kolom[i].width || 120));
      }

      const selRg = this.getSelectionRange();
      const { minR, maxR, minC, maxC } = selRg;
      const selSingle = this.rangeIsSingle(sheet, selRg);

      let html = '<table class="grid-table"><thead><tr>';
      html += '<th class="col-check" data-act="checkall" style="position:sticky;left:0;z-index:12"><div style="font-size:10px">☑</div></th>';
      html += '<th class="col-rownum" data-act="selectall" style="position:sticky;left:40px;z-index:12">#</th>';

      sheet.kolom.forEach((k, i) => {
        const isFirst = i === 0;
        const width = k.width || 120;
        const inColRange = (i >= minC && i <= maxC);
        let stickyStyle = (i < freeze.cols) ? `position:sticky; left:${colOffsets[i]}px; z-index:11; background:var(--bg-alt);` : '';

        html += `<th style="width:${width}px;min-width:${width}px;${stickyStyle}" class="${isFirst ? 'col-first' : ''} ${inColRange ? 'col-head-selected' : ''}">`;
        html += `<div class="th-content" data-col="${i}"><span class="th-letter">${this.colLetter(i)}</span>${global.Stokku.App ? global.Stokku.App.esc(k.label || '') : (k.label || '')}</div>`;
        html += `<div class="resize-handle" data-col="${i}"></div></th>`;
      });
      html += `<th style="width:40px;position:relative"><button id="btnAddColTop" style="width:100%;height:100%;background:transparent;border:none;color:var(--accent);font-size:18px;cursor:pointer">+</button></th></tr></thead><tbody>`;

      let visibleCount = 0;
      // Selama pencarian aktif (baris tersaring) atau kalau gabungan melintasi batas kolom beku,
      // sel gabungan digambar biasa supaya tabel tidak rusak.
      const useMerges = Search.term === '' && !(this.filtersActive && this.filtersActive(sheet));
      const crossFreeze = (m) => freeze.cols > 0 && m.s.c < freeze.cols && m.e.c >= freeze.cols;
      const getMerge = (r, c) => useMerges
        ? sheet.merges.find(m => !crossFreeze(m) && r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c)
        : undefined;
      // Hanya baris sungguhan (tidak ada lagi baris pengisi yang menyebabkan seleksi loncat)
      const renderRowCount = sheet.baris.length;

      for (let rIdx = 0; rIdx < renderRowCount; rIdx++) {
        const row = sheet.baris[rIdx];

        if (Search.term !== '') {
          if (!Search.matchRow(row, sheet, rIdx)) continue;
        }

        visibleCount++;
        const inRowRange = (rIdx >= minR && rIdx <= maxR);

        html += `<tr>`;
        html += `<td class="col-check" style="position:sticky;left:0;z-index:8;background:var(--bg)"><input type="checkbox" class="row-checkbox" data-row="${rIdx}"></td>`;
        html += `<td class="col-rownum ${inRowRange ? 'row-head-selected' : ''}" data-rowhead="${rIdx}" style="position:sticky;left:40px;z-index:8;background:var(--bg-alt);text-align:center;font-size:11px;color:var(--fg-muted)">${rIdx + 1}</td>`;

        sheet.kolom.forEach((k, cIdx) => {
          const merge = getMerge(rIdx, cIdx);
          if (merge && (merge.s.r !== rIdx || merge.s.c !== cIdx)) return;

          const cell = row.cells[k.id] || { v: '' };
          let displayVal = cell.v;

          if (cell.formula) {
            const res = global.Stokku.Formula.evaluate(cell.formula, rIdx, cIdx, sheet);
            displayVal = res.val;
          }

          const fmt = cell.format || {};
          const wasNum = isNumeric(displayVal);
          if (fmt.numFormat && wasNum) {
            displayVal = this.formatValue(displayVal, fmt.numFormat);
          }

          // Seperti Excel/WPS: teks (bukan angka, tidak dibungkus) meluber ke sel kosong di sampingnya
          const efmt = this._effFmt(fmt, displayVal);
          let spill = null;
          if (!merge && !wasNum && !efmt.wrapText && !cell.collapsed) {
            spill = this._spillInfo(sheet, rIdx, cIdx, displayVal, efmt, freeze.cols, getMerge);
          }

          const styleStr = this.buildCellStyle(efmt, spill, cell.collapsed, !!merge);

          const isFirst = cIdx === 0;
          let tdStyle = (cIdx < freeze.cols) ? `position:sticky; left:${colOffsets[cIdx]}px; z-index:8;` : '';
          if (fmt.bgColor && fmt.bgColor !== 'transparent') {
            const bg = safeCss(fmt.bgColor);
            tdStyle += (cIdx < freeze.cols)
              ? `background-image:linear-gradient(${bg},${bg});`
              : `background-color:${bg};`;
          }

          if (spill) tdStyle += (cIdx < freeze.cols) ? 'overflow:visible;' : 'position:relative;z-index:3;overflow:visible;';
          if (merge && cIdx >= freeze.cols) tdStyle += 'position:relative;';

          if (fmt.border === 'all') tdStyle += 'border: 1px solid var(--accent);';
          else if (fmt.border === 'thick') tdStyle += 'border: 3px solid var(--accent);';
          else if (fmt.border === 'bottom') tdStyle += 'border-bottom: 2px solid var(--accent);';
          tdStyle += this._borderCss(this._cellBorders(sheet, rIdx, cIdx, merge));      // garis per sisi (format.bd)

          let spanAttr = '';
          if (merge) {
            const rowSpan = merge.e.r - merge.s.r + 1;
            const colSpan = merge.e.c - merge.s.c + 1;
            spanAttr = `rowspan="${rowSpan}" colspan="${colSpan}"`;
          }

          const inRange = (rIdx >= minR && rIdx <= maxR && cIdx >= minC && cIdx <= maxC);
          let cls = 'cell';
          if (isFirst) cls += ' col-first';
          if (cell.collapsed) cls += ' is-collapsed';

          const safeText = global.Stokku.App ? global.Stokku.App.esc(displayVal) : displayVal;
          let tdCls = inRange ? (selSingle ? 'selected' : 'range-selected') : '';
          if (cIdx < freeze.cols) tdCls += ' frozen-col';
          if (cell.formula) tdCls += ' has-formula';

          let toggleBtn = '';
          if (String(displayVal).length > 50) {
            toggleBtn = `<div class="toggle-expand" data-r="${rIdx}" data-c="${cIdx}">${cell.collapsed ? '▼' : '▲'}</div>`;
          }

          html += `<td class="${tdCls}" data-row="${rIdx}" data-col="${cIdx}" style="${tdStyle}" ${spanAttr}>`;
          html += `<div class="${cls}" data-r="${rIdx}" data-c="${cIdx}" tabindex="-1" style="${styleStr}">${this.buildCellInner(displayVal, efmt, spill)}${toggleBtn}</div>`;
          html += `</td>`;
        });
        html += `</tr>`;
      }

      html += '</tbody></table>';
      if (visibleCount === 0 && Search.term !== '') {
        html = `<div class="empty"><div class="empty-icon">🔍</div><div class="empty-title">Tidak ada hasil</div></div>`;
      } else {
        html += `<button class="add-btn-row" id="btnAddRowBottom">+ Tambah Baris</button>`;
      }

      container.style.zoom = S.zoom === 1 ? '' : String(S.zoom);
      container.innerHTML = html;
      this._fitMergedCells();
      this.bindEvents(sheet);
      if (this.afterRender) this.afterRender(sheet);   // kait untuk grid-extra.js (kolom tersembunyi, tinggi baris, dll.)
      this.updateFormulaBar();
      this.bindOverlayEvents();
      this.positionSelectionOverlay();
    },

    // ============ EVENT SEL ============
    bindCellEvents(el) {
      const r = parseInt(el.dataset.r);
      const c = parseInt(el.dataset.c);

      // Klik kanan (mouse) membuka menu; tekan-lama di layar sentuh ditangani di pointerdown
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (this._lastLongPress && Date.now() - this._lastLongPress < 1000) return;
        this.showContextMenuAt(e.clientX, e.clientY, r, c);
      });

      el.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('toggle-expand')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        if (S.isEditing) {
          const input = document.querySelector('.cell-edit');
          if (input && input.value.startsWith('=')) {
            e.preventDefault();
            const ref = this.colLetter(c) + (r + 1);
            const start = input.selectionStart; const end = input.selectionEnd; const val = input.value;
            input.value = val.substring(0, start) + ref + val.substring(end);
            input.selectionStart = input.selectionEnd = start + ref.length;
            input.focus();
          } else if (input) {
            // Bukan rumus: simpan sel ini dan LANJUT mengedit sel yang diketuk (keyboard tetap terbuka)
            e.preventDefault();
            this._keepEditUntil = Date.now() + 400;
            this.moveNext({ r, c });
          }
          return;
        }

        if (S.fillModeOn) this.exitFillMode();
        const isTouch = e.pointerType !== 'mouse';
        const pressX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
        const pressY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
        let moved = false;
        let longPressFired = false;

        const popupWasOpen = this.isPopupOpen();
        this.hidePalette();
        const rgBefore = this.getSelectionRange();
        const wasSelected = r >= rgBefore.minR && r <= rgBefore.maxR && c >= rgBefore.minC && c <= rgBefore.maxC;
        // Sentuh di dalam blok yang sudah ada: blok dipertahankan (untuk menampilkan menu)
        const keepRange = isTouch && wasSelected && !popupWasOpen && !this.rangeIsSingle(this.getSheet(), rgBefore);

        S.isSelecting = !isTouch;
        if (isTouch) {
          // Layar sentuh: seleksi baru ditentukan saat jari diangkat (kalau tidak bergeser),
          // supaya menggulir atau mencubit tidak menghilangkan blok yang sudah ada.
        } else if (e.shiftKey) {
          S.selEnd = { r, c };            // Shift+klik: perluas blok dari sel awal
          this.updateSelectionVisualsOnly();
        } else {
          S.selStart = { r, c };
          S.selEnd = { r, c };
          this.updateSelectionVisualsOnly();
        }

        let longPressTimer = null;
        if (isTouch) {
          longPressTimer = setTimeout(() => {
            longPressTimer = null;
            if (!moved) {
              longPressFired = true;
              S.isSelecting = false;
              this._lastLongPress = Date.now();
              if (navigator.vibrate) navigator.vibrate(30);
              // Sel/blok yang SUDAH terpilih: tampilkan panah isian cepat (salin / seri 1,2,3).
              // Sel yang belum terpilih: pilih dulu lalu tampilkan menu pop-up.
              if (wasSelected) this.enterFillMode();
              else this.showContextMenuAt(pressX, pressY, r, c);
            }
          }, 550);
        }

        const onMove = (ev) => {
          const cx = ev.clientX !== undefined ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : null);
          const cy = ev.clientY !== undefined ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : null);
          if (cx == null || cy == null) return;

          if (Math.abs(cx - pressX) > 8 || Math.abs(cy - pressY) > 8) {
            moved = true;
            if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
          }

          if (isTouch) {
            if (moved) S.isSelecting = false;
            return;
          }

          if (!S.isSelecting) return;
          ev.preventDefault();
          const elAt = document.elementFromPoint(cx, cy);
          const cellEl = elAt && elAt.closest ? elAt.closest('.cell') : null;
          if (cellEl && cellEl.dataset.r !== undefined) {
            const nr = parseInt(cellEl.dataset.r);
            const nc = parseInt(cellEl.dataset.c);
            if (nr !== S.selEnd.r || nc !== S.selEnd.c) {
              S.selEnd = { r: nr, c: nc };
              this.updateSelectionVisualsOnly();
            }
          }
        };

        const onUp = (ev) => {
          if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          document.removeEventListener('pointercancel', onUp);
          if (longPressFired) return;
          S.isSelecting = false;

          // Sentuhan dibatalkan browser (mulai menggulir) atau sedang mencubit: jangan ubah apa pun
          if ((ev && ev.type === 'pointercancel') || this._pinching) {
            S.lastTap = { t: 0, r: -1, c: -1 };
            return;
          }
          if (isTouch && !moved && !keepRange) { S.selStart = { r, c }; S.selEnd = { r, c }; }

          // Deteksi ketuk dua kali sendiri
          const now = Date.now();
          const isDouble = !moved && S.lastTap.r === r && S.lastTap.c === c && (now - S.lastTap.t) < 350;
          S.lastTap = moved ? { t: 0, r: -1, c: -1 } : { t: now, r, c };

          // Tidak perlu membangun ulang seluruh tabel hanya karena ketukan
          this.updateSelectionVisualsOnly();
          this.updateFormulaBar();
          if (isDouble) {
            S.lastTap = { t: 0, r: -1, c: -1 };
            this.hidePopup();
            this.startEdit();
          } else if (!moved && wasSelected && !popupWasOpen) {
            this.showPopup();           // ketuk sel yang sudah terpilih = menu pop-up
          } else {
            this.hidePopup();
          }
        };

        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
      });

      el.addEventListener('dblclick', () => this.startEdit());
    },

    bindEvents(sheet) {
      document.querySelectorAll('.cell').forEach(el => this.bindCellEvents(el));

      document.querySelectorAll('.toggle-expand').forEach(btn => {
        btn.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          const r = parseInt(btn.dataset.r);
          const c = parseInt(btn.dataset.c);
          const colId = sheet.kolom[c].id;
          if (!sheet.baris[r].cells[colId]) sheet.baris[r].cells[colId] = { v: '' };
          const cell = sheet.baris[r].cells[colId];
          cell.collapsed = !cell.collapsed;
          Storage.save(); this.render();
        });
      });

      // Huruf kolom / nomor baris: ketuk = blok satu; SERET = blok kelompok (A-B-C / 1-2-3);
      // ketuk lagi pada yang sudah terblok = menu. Pojok kiri atas = blok semua sel.
      document.querySelectorAll('.th-content').forEach(el => {
        el.addEventListener('pointerdown', (e) => this._headerPointer('col', parseInt(el.dataset.col, 10), e));
      });
      document.querySelectorAll('td[data-rowhead]').forEach(el => {
        el.addEventListener('pointerdown', (e) => this._headerPointer('row', parseInt(el.dataset.rowhead, 10), e));
      });
      document.querySelectorAll('th[data-act="selectall"], th[data-act="checkall"]').forEach(th => {
        th.addEventListener('click', () => {
          this.hidePalette();
          const sh = this.getSheet();
          const rg = this.getSelectionRange();
          const all = !!sh && rg.minR === 0 && rg.minC === 0 && rg.maxR === sh.baris.length - 1 && rg.maxC === sh.kolom.length - 1;
          if (all) this.collapseSelection();            // ketuk pojok lagi = lepas blok
          else { this.selectAll(); this.showPopup(); }
        });
      });

      document.querySelectorAll('.resize-handle').forEach(el => {
        el.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          const startX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0].clientX);
          const colIdx = parseInt(el.dataset.col);
          const startW = sheet.kolom[colIdx].width || 120;
          let isResizing = true;
          let didMove = false;

          const onMove = (ev) => {
            if (!isResizing) return;
            ev.preventDefault();
            const clientX = ev.clientX !== undefined ? ev.clientX : (ev.touches && ev.touches[0].clientX);
            if (clientX === undefined || clientX === null) return;
            if (Math.abs(clientX - startX) > 4) didMove = true;

            const w = Math.max(36, startW + (clientX - startX) / this.getZoom());
            sheet.kolom[colIdx].width = w;
            this._applyColWidthLive(colIdx, w);
          };

          const onUp = () => {
            if (!isResizing) return;
            isResizing = false;
            global.removeEventListener('pointermove', onMove);
            global.removeEventListener('pointerup', onUp);
            global.removeEventListener('pointercancel', onUp);
            global.removeEventListener('touchmove', onMove);
            global.removeEventListener('touchend', onUp);

            if (!didMove) {
              // Ketuk batas kolom dua kali = lebar otomatis (pas dengan teks)
              sheet.kolom[colIdx].width = startW;
              this._applyColWidthLive(colIdx, startW);
              const now = Date.now();
              const lt = this._lastHandleTap;
              if (lt && lt.col === colIdx && now - lt.t < 400) {
                this._lastHandleTap = null;
                this.pushUndo();
                sheet.kolom[colIdx].fixed = false;
                sheet.kolom[colIdx].width = this.autoFitColumn(sheet, colIdx, this._canvasCtx());
                Storage.save(); this.render();
                if (global.Stokku.App) global.Stokku.App.toast('↔️ Lebar kolom disesuaikan');
              } else {
                this._lastHandleTap = { col: colIdx, t: now };
              }
              return;
            }
            sheet.kolom[colIdx].fixed = true;   // diatur manual: tidak ikut melebar otomatis
            Storage.save(); this.render();
          };

          global.addEventListener('pointermove', onMove);
          global.addEventListener('pointerup', onUp);
          global.addEventListener('pointercancel', onUp);
          global.addEventListener('touchmove', onMove, { passive: false });
          global.addEventListener('touchend', onUp);
        });
      });

      document.querySelector('#btnAddRowBottom')?.addEventListener('click', () => this.addRow());
      document.querySelector('#btnAddColTop')?.addEventListener('click', () => this.addCol());
    },

    updateFormulaBar() {
      const sheet = this.getSheet(); if (!sheet) return;
      if (!sheet.baris[S.selStart.r] || !sheet.kolom[S.selStart.c]) return;

      const rg = this.getSelectionRange();
      const { minR, maxR, minC, maxC } = rg;

      const refStart = this.colLetter(minC) + (minR + 1);
      const refEnd = this.colLetter(maxC) + (maxR + 1);
      document.querySelector('#fbCell').textContent = refStart === refEnd ? refStart : `${refStart}:${refEnd}`;

      if (this.rangeIsSingle(sheet, rg)) {
        const cell = (sheet.baris[minR] && sheet.baris[minR].cells[sheet.kolom[minC].id]) || { v: '' };
        document.querySelector('#fbValue').textContent = cell.formula || cell.v || '';
      } else {
        document.querySelector('#fbValue').textContent = '(Blok ' + refStart + ':' + refEnd + ')';
      }
    },

    updateToolbar() {
      const tbMain = document.querySelector('#tbMain');
      const tbEditing = document.querySelector('#tbEditing');
      if (!tbMain || !tbEditing) return;

      if (S.isEditing) {
        tbMain.style.display = 'flex';
        tbEditing.style.display = 'flex';
      } else {
        tbMain.style.display = 'flex';
        tbEditing.style.display = 'none';
      }
    },

    updateFormatModalState() {
      const sheet = this.getSheet();
      if (!sheet) return;

      document.querySelectorAll('.fmt-btn').forEach(b => b.classList.remove('active-format'));

      const minR = Math.min(S.selStart.r, S.selEnd.r);
      const minC = Math.min(S.selStart.c, S.selEnd.c);
      if (!sheet.baris[minR] || !sheet.kolom[minC]) return;
      const colId = sheet.kolom[minC].id;
      const cell = sheet.baris[minR].cells[colId] || {};
      const fmt = cell.format || {};

      if (fmt.bold) document.querySelector('[data-fmt="bold"]')?.classList.add('active-format');
      if (fmt.italic) document.querySelector('[data-fmt="italic"]')?.classList.add('active-format');
      if (fmt.underline) document.querySelector('[data-fmt="underline"]')?.classList.add('active-format');
      if (fmt.align) document.querySelector(`[data-fmt="align-${fmt.align}"]`)?.classList.add('active-format');
      if (fmt.fontSize) document.querySelector(`[data-fmt="size-${fmt.fontSize}"]`)?.classList.add('active-format');
      if (fmt.numFormat) document.querySelector(`[data-fmt="num-${fmt.numFormat}"]`)?.classList.add('active-format');
      if (fmt.border) document.querySelector(`[data-fmt="border-${fmt.border}"]`)?.classList.add('active-format');
      if (fmt.wrapText) document.querySelector('[data-fmt="wrap"]')?.classList.add('active-format');
      if (fmt.alignVertical) document.querySelector(`[data-fmt="align-${fmt.alignVertical}"]`)?.classList.add('active-format');

      const selFont = document.querySelector('#selFontFamily');
      if (selFont) selFont.value = fmt.fontFamily || '';

      const selSize = document.querySelector('#selFontSize');
      if (selSize) selSize.value = fmt.fontSize ? String(fmt.fontSize) : '';

      document.querySelectorAll('.color-swatch-btn').forEach(b => b.classList.remove('active-color'));

      if (fmt.color) {
        const activeText = document.querySelector(`#textColorPalette .color-swatch-btn[data-color="${fmt.color}"]`);
        if (activeText) activeText.classList.add('active-color');
      }

      if (fmt.bgColor) {
        const activeBg = document.querySelector(`#bgColorPalette .color-swatch-btn[data-color="${fmt.bgColor}"]`);
        if (activeBg) activeBg.classList.add('active-color');
      }
    },

    // ============ EDIT SEL ============
    startEdit(prefill = null) {
      if (S.isEditing) return;
      const sheet = this.getSheet(); if (!sheet) return;
      const rgEdit = this.getSelectionRange();
      if (!this.rangeIsSingle(sheet, rgEdit)) return;   // sel tunggal atau satu sel gabungan
      S.selStart = { r: rgEdit.minR, c: rgEdit.minC };
      S.selEnd = { ...S.selStart };
      this.hidePopup(); this.hidePalette();
      if (!sheet.baris[S.selStart.r] || !sheet.kolom[S.selStart.c]) return;

      const el = document.querySelector(`.cell[data-r="${S.selStart.r}"][data-c="${S.selStart.c}"]`);
      if (!el) return;

      // Sel gabungan: kotak pengetikan setinggi seluruh area gabungan (seperti Excel)
      let areaMinH = 0;
      const edTd = el.closest('td');
      if (edTd && (edTd.rowSpan > 1 || edTd.colSpan > 1)) {
        const tcs = getComputedStyle(edTd);
        areaMinH = Math.max(0, edTd.getBoundingClientRect().height / this.getZoom()
          - (parseFloat(tcs.paddingTop) || 0) - (parseFloat(tcs.paddingBottom) || 0) - 2);
      }

      S.isEditing = true;
      this.updateToolbar();
      this.positionSelectionOverlay();

      const colId = sheet.kolom[S.selStart.c].id;
      const cell = sheet.baris[S.selStart.r].cells[colId] || { v: '' };
      const currentVal = prefill !== null ? prefill : (cell.formula || cell.v || '');

      const input = document.createElement('textarea');
      input.className = 'cell-edit';
      input.value = currentVal;
      input.rows = 1;
      input.dataset.r = S.selStart.r;
      input.dataset.c = S.selStart.c;
      input.style.fontWeight = cell.format?.bold ? 'bold' : 'normal';
      input.style.fontStyle = cell.format?.italic ? 'italic' : 'normal';

      el.replaceWith(input);

      const autoGrow = () => { input.style.height = 'auto'; input.style.height = Math.max(areaMinH, input.scrollHeight) + 'px'; };
      input.addEventListener('input', autoGrow);

      setTimeout(() => { input.focus(); autoGrow(); if (prefill === null) input.select(); else input.setSelectionRange(input.value.length, input.value.length); }, 50);

      const commit = () => {
        if (!S.isEditing || S.isMoving) return;
        if (this._keepEditUntil && Date.now() < this._keepEditUntil) {
          // Fokus sempat berpindah karena ketukan ke sel lain: kembalikan fokus, jangan tutup edit
          setTimeout(() => {
            if (!S.isEditing) return;
            const inp = document.querySelector('.cell-edit');
            if (inp) inp.focus();
          }, 0);
          return;
        }
        S.isEditing = false;

        const s = this.getSheet();
        const r = parseInt(input.dataset.r);
        const c = parseInt(input.dataset.c);
        if (!s || !s.baris[r] || !s.kolom[c]) { this.render(); this.updateToolbar(); return; }

        const currentColId = s.kolom[c].id;
        const existing = s.baris[r].cells[currentColId] || { v: '' };
        const newVal = input.value;

        // Hanya simpan + catat undo kalau isinya benar-benar berubah
        if (newVal !== (existing.formula || existing.v || '')) {
          this.pushUndo();
          if (!s.baris[r].cells[currentColId]) s.baris[r].cells[currentColId] = {};
          if (newVal.startsWith('=')) {
            s.baris[r].cells[currentColId].formula = newVal;
            s.baris[r].cells[currentColId].v = '';
          } else {
            s.baris[r].cells[currentColId].v = newVal;
            delete s.baris[r].cells[currentColId].formula;
            this._autoWrap(s.baris[r].cells[currentColId], newVal);
          }
          this._growCol(s, c);
          Storage.save();
        }
        this.render(); this.updateToolbar();
      };

      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { S.isEditing = false; this.render(); this.updateToolbar(); }
      });
    },

    // target: {r,c} = pindah ke sel itu; {down:true} = ke bawah; kosong = ke sel di kanan (Tab)
    moveNext(target) {
      if (!S.isEditing) return;
      const sheet = this.getSheet();
      if (!sheet) return;

      const input = document.querySelector('.cell-edit');
      if (!input) return;

      S.isMoving = true;

      const oldR = parseInt(input.dataset.r);
      const oldC = parseInt(input.dataset.c);
      if (!sheet.baris[oldR] || !sheet.kolom[oldC]) {
        S.isEditing = false; S.isMoving = false; this.render(); this.updateToolbar();
        return;
      }
      const oldColId = sheet.kolom[oldC].id;
      const newVal = input.value;

      const before = sheet.baris[oldR].cells[oldColId] || { v: '' };
      if (newVal !== (before.formula || before.v || '')) {
        this.pushUndo();
        if (!sheet.baris[oldR].cells[oldColId]) sheet.baris[oldR].cells[oldColId] = {};
        if (newVal.startsWith('=')) {
          sheet.baris[oldR].cells[oldColId].formula = newVal;
          sheet.baris[oldR].cells[oldColId].v = '';
        } else {
          sheet.baris[oldR].cells[oldColId].v = newVal;
          delete sheet.baris[oldR].cells[oldColId].formula;
          this._autoWrap(sheet.baris[oldR].cells[oldColId], newVal);
        }
        if (this._growCol(sheet, oldC)) this._applyColWidthLive(oldC, sheet.kolom[oldC].width);
        Storage.save();
      }

      // Gambar ulang sel lama dengan gaya lengkap (warna, font, wrap ikut terjaga)
      const oldTd = document.querySelector(`td[data-row="${oldR}"][data-col="${oldC}"]`);
      if (oldTd) {
        const oc = sheet.baris[oldR].cells[oldColId] || { v: '' };
        let displayVal = oc.formula
          ? global.Stokku.Formula.evaluate(oc.formula, oldR, oldC, sheet).val
          : oc.v;

        const fmt = oc.format || {};
        if (fmt.numFormat && isNumeric(displayVal)) {
          displayVal = this.formatValue(displayVal, fmt.numFormat);
        }

        const safeText = global.Stokku.App ? global.Stokku.App.esc(displayVal) : displayVal;

        const oldDiv = document.createElement('div');
        oldDiv.className = 'cell';
        if (oldC === 0) oldDiv.classList.add('col-first');
        if (oc.collapsed) oldDiv.classList.add('is-collapsed');
        oldDiv.dataset.r = oldR;
        oldDiv.dataset.c = oldC;
        oldDiv.tabIndex = -1;
        const efmtOld = this._effFmt(fmt, displayVal);
        oldDiv.style.cssText = this.buildCellStyle(efmtOld, null, oc.collapsed, oldTd.rowSpan > 1 || oldTd.colSpan > 1);
        oldDiv.innerHTML = this.buildCellInner(displayVal, efmtOld, null);

        oldTd.innerHTML = '';
        oldTd.appendChild(oldDiv);
        this.bindCellEvents(oldDiv);
        this._fitMergedCells();
      }

      let nextR = oldR;
      const mHere = (sheet.merges || []).find(m => oldR >= m.s.r && oldR <= m.e.r && oldC >= m.s.c && oldC <= m.e.c);
      let nextC = (mHere ? mHere.e.c : oldC) + 1;
      if (nextC >= sheet.kolom.length) {
        nextR++;
        nextC = 0;
      }
      // Kalau tujuan ada di dalam sel gabungan pada baris yang sama, pindah ke sel utamanya
      const mNext = (sheet.merges || []).find(m => nextR >= m.s.r && nextR <= m.e.r && nextC >= m.s.c && nextC <= m.e.c);
      if (mNext && mNext.s.r === nextR) nextC = mNext.s.c;
      if (target && target.down) { nextR = oldR + 1; nextC = oldC; }
      else if (target && typeof target.r === 'number') { nextR = target.r; nextC = target.c; }

      if (this.adjustNext) { const a = this.adjustNext(sheet, nextR, nextC, target); nextR = a.r; nextC = a.c; }

      if (nextR >= sheet.baris.length) {
        const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
        sheet.baris.push({ id: Storage.uid('r'), cells });
        Storage.save();
        S.isEditing = false;
        this.render();
        S.selStart = { r: nextR, c: nextC };
        S.selEnd = { ...S.selStart };
        S.isMoving = false;
        this.startEdit();
        return;
      }

      S.selStart = { r: nextR, c: nextC };
      S.selEnd = { ...S.selStart };

      const newTd = document.querySelector(`td[data-row="${nextR}"][data-col="${nextC}"]`);

      // Sel tujuan tidak ada di layar (baris tersaring pencarian atau sel tertutup gabungan):
      // akhiri edit dengan rapi supaya grid tidak macet.
      if (!newTd) {
        S.isEditing = false;
        S.isMoving = false;
        this.render();
        this.updateToolbar();
        return;
      }

      document.querySelectorAll('td.selected, td.range-selected').forEach(td => td.classList.remove('selected', 'range-selected'));
      newTd.classList.add('selected');
      newTd.innerHTML = '';

      input.dataset.r = nextR;
      input.dataset.c = nextC;
      newTd.appendChild(input);

      const nextColId = sheet.kolom[nextC].id;
      const nextCell = sheet.baris[nextR].cells[nextColId] || { v: '' };
      input.value = nextCell.formula || nextCell.v || '';

      input.style.fontWeight = nextCell.format?.bold ? 'bold' : 'normal';
      input.style.fontStyle = nextCell.format?.italic ? 'italic' : 'normal';
      input.style.fontSize = nextCell.format?.fontSize ? nextCell.format.fontSize + 'px' : '13px';

      input.style.height = 'auto';
      input.style.height = input.scrollHeight + 'px';

      newTd.scrollIntoView({ block: 'nearest', inline: 'nearest' });

      S.isMoving = false;

      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);

      this.updateFormulaBar();
    },

    setActiveCellValue: function(val) {
      const sheet = this.getSheet(); if (!sheet) return;
      const colId = sheet.kolom[S.selStart.c].id;
      this.pushUndo();
      if (!sheet.baris[S.selStart.r].cells[colId]) sheet.baris[S.selStart.r].cells[colId] = {};
      sheet.baris[S.selStart.r].cells[colId].v = val;
      delete sheet.baris[S.selStart.r].cells[colId].formula;
      this._growCol(sheet, S.selStart.c);
      Storage.save(); this.render();
    }
  };

  global.Stokku.Grid = Grid;
})(typeof window !== 'undefined' ? window : globalThis);
