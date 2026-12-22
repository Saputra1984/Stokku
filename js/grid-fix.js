// grid-fix.js  (MUAT SETELAH grid-extra.js)
// Poin 1: sisip sel geser kanan tidak lagi membuang isi kolom terakhir.
// Poin 2: hapus, tempel, dan isi tidak lagi mengenai sel tersaring / tersembunyi.
// Poin 3, 5, 6, 7: sortir & baris beku, sisa kolom terhapus, format blok, angka 0.
// Poin 4, 8, 9, 10, 11, 12: rumus saat geser sel, Tab, salin/potong, luberan, undo.
(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;
  const Search = global.Stokku.Search;
  const Grid = global.Stokku.Grid;
  const S = Grid.S;
  const MAX_COLS = Grid.K.MAX_COLS;
  const toast = (msg, type) => { const A = global.Stokku.App; if (A) A.toast(msg, type); };

  // Baris/kolom yang sedang tidak terlihat (filter, pencarian, kolom disembunyikan)
  function hiddenSets(sheet) {
    const v = sheet.view || {};
    const rows = new Set(v.filterHidden || []);
    const cols = new Set(v.hiddenCols || []);
    if (Search.term !== '') {
      sheet.baris.forEach((row, i) => { if (!Search.matchRow(row, sheet, i)) rows.add(row.id); });
    }
    return { rows, cols };
  }

  // ---------- Hapus & isi: sel tersembunyi dikembalikan seperti semula ----------
  function protectHidden(name) {
    const base = Grid[name];
    Grid[name] = function(...args) {
      const sheet = this.getSheet();
      if (!sheet) return base.apply(this, args);
      const hid = hiddenSets(sheet);
      if (!hid.rows.size && !hid.cols.size) return base.apply(this, args);

      const saved = [];
      sheet.baris.forEach(row => {
        sheet.kolom.forEach(col => {
          if (!hid.rows.has(row.id) && !hid.cols.has(col.id)) return;
          const cell = row.cells[col.id];
          saved.push([row, col.id, cell ? JSON.stringify(cell) : null]);
        });
      });

      const result = base.apply(this, args);

      let changed = false;
      saved.forEach(([row, colId, json]) => {
        const now = row.cells[colId] ? JSON.stringify(row.cells[colId]) : null;
        if (now === json) return;
        if (json === null) delete row.cells[colId];
        else row.cells[colId] = JSON.parse(json);
        changed = true;
      });
      if (changed) { Storage.save(); this.render(); }
      return result;
    };
  }
  ['clearSelection', 'fillRange', 'performAutoFill'].forEach(protectHidden);

  // ---------- Tempel: ditolak kalau area tujuan memuat baris/kolom tersembunyi ----------
  function pasteBlocked(grid, nRows, nCols) {
    const sheet = grid.getSheet();
    if (!sheet) return false;
    const hid = hiddenSets(sheet);
    const rg = grid.getSelectionRange();
    const h = rg.maxR - rg.minR + 1, w = rg.maxC - rg.minC + 1;
    const totR = (h > nRows && h % nRows === 0) ? h : nRows;
    const totC = (w > nCols && w % nCols === 0) ? w : nCols;
    const blocked =
      sheet.baris.slice(rg.minR, rg.minR + totR).some(r => hid.rows.has(r.id)) ||
      sheet.kolom.slice(rg.minC, rg.minC + totC).some(k => hid.cols.has(k.id));
    if (blocked) toast('Area tempel memuat baris/kolom tersembunyi. Tampilkan dulu.', 'error');
    return blocked;
  }

  const baseBuffer = Grid.pasteFromBuffer;
  Grid.pasteFromBuffer = function() {
    const clip = global._stokkuClipboard;
    if (clip && clip.cellData && clip.cellData.length &&
        pasteBlocked(this, clip.cellData.length, clip.cellData[0].length)) return;
    return baseBuffer.call(this);
  };

  const baseText = Grid.pasteFromText;
  Grid.pasteFromText = function(text, valuesOnly) {
    if (typeof text === 'string' && text) {
      const sep = text.indexOf('\t') !== -1 ? '\t' : (valuesOnly ? null : ',');
      const lines = text.replace(/[\r\n]+$/, '').split('\n');
      const nCols = sep ? Math.max(...lines.map(l => l.split(sep).length)) : 1;
      if (pasteBlocked(this, lines.length, nCols)) return;
    }
    return baseText.call(this, text, valuesOnly);
  };

  // ---------- Sisipkan sel, geser kanan ----------
  const baseMenu = Grid.openMoreMenu;
  Grid.openMoreMenu = function() {
    baseMenu.call(this);
    const sheet = this.getSheet();
    const btn = document.querySelector('#gmInsCellRight');
    if (!sheet || !btn) return;

    btn.onclick = () => {
      const App = global.Stokku.App;
      if (App) App.closeModals();
      const r = S.selStart.r, c0 = S.selStart.c;
      if (this._hitsMerge(sheet, r, r, c0, sheet.kolom.length - 1)) return this._warnMerge();

      const row = sheet.baris[r];
      const lastCol = sheet.kolom[sheet.kolom.length - 1];
      const needCol = !this.isEmptyCell(row.cells[lastCol.id]);
      if (needCol && sheet.kolom.length >= MAX_COLS) {
        toast('Kolom terakhir terisi dan sudah 50 kolom', 'error');
        return;
      }

      this.pushUndo();
      if (needCol) {
        const col = { id: Storage.uid('c'), label: '', width: 120 };
        sheet.kolom.push(col);
        sheet.baris.forEach(b => b.cells[col.id] = { v: '' });
      }
      for (let c = sheet.kolom.length - 2; c >= c0; c--) {
        row.cells[sheet.kolom[c + 1].id] = row.cells[sheet.kolom[c].id] || { v: '' };
      }
      row.cells[sheet.kolom[c0].id] = { v: '' };
      Storage.save(); this.render();
    };
  };
  // ---------- Poin 3: sortir tidak memindahkan baris beku ----------
  const baseSort = Grid.sortByColumn;
  Grid.sortByColumn = function(col, dir, rowFrom, rowTo) {
    const sheet = this.getSheet();
    const fz = (sheet && sheet.view && sheet.view.freeze && sheet.view.freeze.rows) || 0;
    if (!fz) return baseSort.call(this, col, dir, rowFrom, rowTo);
    const from = Math.max(fz, rowFrom == null ? 0 : rowFrom);
    const to = rowTo == null ? sheet.baris.length - 1 : rowTo;
    if (from >= to) { toast('Tidak ada baris di bawah baris beku untuk diurutkan', 'warning'); return; }
    return baseSort.call(this, col, dir, from, to);
  };

  // ---------- Poin 5 & 7: rapikan data sebelum tabel digambar ----------
  const baseRender = Grid.render;
  Grid.render = function() {
    const sheet = this.getSheet();
    if (sheet && sheet.kolom.length) {
      let changed = false;
      // angka 0 (dan angka lain) disimpan sebagai teks supaya tidak tampil kosong saat diedit
      sheet.baris.forEach(row => Object.values(row.cells).forEach(cell => {
        if (cell && typeof cell.v === 'number') { cell.v = String(cell.v); changed = true; }
      }));
      // buang sisa kolom yang sudah dihapus
      const v = sheet.view;
      if (v) {
        const ids = new Set(sheet.kolom.map(k => k.id));
        if (v.hiddenCols) {
          let keep = v.hiddenCols.filter(id => ids.has(id));
          if (keep.length >= sheet.kolom.length) keep = [];
          if (keep.length !== v.hiddenCols.length) { v.hiddenCols = keep; changed = true; }
        }
        const stale = Object.keys(v.filters || {}).filter(id => !ids.has(id));
        if (stale.length) {
          stale.forEach(id => delete v.filters[id]);
          this._applyFilters(sheet);
          changed = true;
        }
      }
      if (changed) Storage.save();
    }
    return baseRender.call(this);
  };

  // ---------- Poin 6: memilih format yang sama tidak menghapusnya dari blok campuran ----------
  const FMT_KEYS = { color: 'color', bg: 'bgColor', num: 'numFormat', align: 'align', size: 'fontSize' };
  const baseFormat = Grid.applyFormat;
  Grid.applyFormat = function(prop, val) {
    const sheet = this.getSheet();
    const key = FMT_KEYS[prop];
    const want = prop === 'size' ? parseInt(val, 10) : val;
    let cells = [], mixed = false;
    if (sheet && key && want) {
      const rg = this.getSelectionRange();
      for (let r = rg.minR; r <= rg.maxR; r++) {
        for (let c = rg.minC; c <= rg.maxC; c++) cells.push([sheet.baris[r], sheet.kolom[c].id]);
      }
      const has = ([row, id]) => !!(row.cells[id] && row.cells[id].format && row.cells[id].format[key] === want);
      mixed = has(cells[0]) && !cells.every(has);
    }
    const result = baseFormat.call(this, prop, val);
    if (mixed) {
      cells.forEach(([row, id]) => {
        const cell = row.cells[id] || (row.cells[id] = { v: '' });
        cell.format = Object.assign({}, cell.format, { [key]: want });
      });
      Storage.save(); this.render(); this.updateFormatModalState();
    }
    return result;
  };
  // ---------- Poin 4: sisip / hapus sel ikut menyesuaikan rumus ----------
  const REF = /"[^"]*"|(\$?)\b([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?\b(?!\()/g;

  // kind: 'right' | 'left' (baris r, mulai kolom c)  atau  'down' | 'up' (kolom c, mulai baris r)
  function moveRefs(formula, kind, r, c) {
    const horiz = kind === 'right' || kind === 'left';
    const del = kind === 'left' || kind === 'up';
    const along = horiz ? 'c' : 'r', across = horiz ? 'r' : 'c';
    const line = horiz ? r : c, start = horiz ? c : r;
    const pos = (col, row) => ({ c: Grid.colIndex(col.toUpperCase()), r: Number(row) - 1 });
    const out = (p, d, e) => d + Grid.colLetter(p.c) + e + (p.r + 1);

    return formula.replace(REF, (m, d1, c1, e1, r1, d2, c2, e2, r2) => {
      if (m.charAt(0) === '"') return m;
      const a = pos(c1, r1), b = c2 ? pos(c2, r2) : null;
      // hanya referensi yang seluruhnya berada di baris / kolom yang digeser
      if (a[across] !== line || (b && b[across] !== line)) return m;
      if (del && a[along] === start && (!b || b[along] === start)) return '#REF!';
      [a, b].forEach((p, i) => {
        if (!p) return;
        if (!del && p[along] >= start) p[along]++;
        else if (del && (p[along] > start || (i === 1 && p[along] === start))) p[along]--;
      });
      return out(a, d1, e1) + (b ? ':' + out(b, d2, e2) : '');
    });
  }

  const CELL_OPS = { gmInsCellRight: 'right', gmInsCellDown: 'down', gmDelCellLeft: 'left', gmDelCellUp: 'up' };
  const menuBefore = Grid.openMoreMenu;
  Grid.openMoreMenu = function() {
    menuBefore.call(this);
    const sheet = this.getSheet();
    if (!sheet) return;
    Object.keys(CELL_OPS).forEach(id => {
      const btn = document.querySelector('#' + id);
      if (!btn || !btn.onclick) return;
      const run = btn.onclick;
      btn.onclick = (e) => {
        const r = S.selStart.r, c = S.selStart.c;
        let done = false;
        const push = this.pushUndo;
        this.pushUndo = function() { done = true; return push.call(this); };
        try { run.call(btn, e); } finally { this.pushUndo = push; }
        if (!done) return;
        sheet.baris.forEach(row => Object.values(row.cells).forEach(cell => {
          if (cell && cell.formula) cell.formula = moveRefs(cell.formula, CELL_OPS[id], r, c);
        }));
        Storage.save(); this.render();
      };
    });
  };

  // ---------- Poin 8: rumus lain dihitung ulang saat pindah dengan Tab ----------
  const baseNext = Grid.moveNext;
  Grid.moveNext = function(target) {
    baseNext.call(this, target);
    const sheet = this.getSheet();
    if (!sheet || !S.isEditing) return;
    document.querySelectorAll('td[data-row]').forEach(td => {
      const r = Number(td.dataset.row), c = Number(td.dataset.col);
      const row = sheet.baris[r], col = sheet.kolom[c];
      const cell = row && col && row.cells[col.id];
      const out = td.querySelector('.ct');
      if (!out || !cell || !cell.formula) return;
      let val = global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val;
      const nf = cell.format && cell.format.numFormat;
      if (nf && Grid.K.isNumeric(val)) val = this.formatValue(val, nf);
      out.textContent = val;
    });
  };

  // ---------- Poin 9: salin sel berisi baris baru / tab diberi tanda kutip ----------
  Grid.copySelection = async function() {
    const sheet = this.getSheet(); if (!sheet) return;
    const { minR, maxR, minC, maxC } = this.getSelectionRange();
    const lines = [], cellData = [];
    for (let r = minR; r <= maxR; r++) {
      const vals = [], cells = [];
      for (let c = minC; c <= maxC; c++) {
        const cell = sheet.baris[r].cells[sheet.kolom[c].id] || { v: '' };
        let v = cell.formula ? global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val : cell.v;
        v = String(v == null ? '' : v);
        vals.push(/[\t\r\n]|^"/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
        cells.push(JSON.parse(JSON.stringify(cell)));
      }
      lines.push(vals.join('\t'));
      cellData.push(cells);
    }
    const tsv = lines.join('\n');
    global._stokkuClipboard = { tsv, cellData, srcR: minR, srcC: minC, isCut: false };
    try {
      await navigator.clipboard.writeText(tsv);
      toast('✅ Tersalin (' + (maxR - minR + 1) + '×' + (maxC - minC + 1) + ')', 'success');
    } catch (e) { toast('⚠️ Disimpan di buffer internal', 'warning'); }
  };

  // ---------- Poin 10: potong ikut memindahkan format ----------
  Grid.cutSelection = async function() {
    await this.copySelection();
    const sheet = this.getSheet(); if (!sheet) return;
    if (global._stokkuClipboard) global._stokkuClipboard.isCut = true;
    const rg = this.getSelectionRange();
    const hid = hiddenSets(sheet);
    this.clearSelection();
    for (let r = rg.minR; r <= rg.maxR; r++) {
      for (let c = rg.minC; c <= rg.maxC; c++) {
        const row = sheet.baris[r], col = sheet.kolom[c];
        if (hid.rows.has(row.id) || hid.cols.has(col.id)) continue;
        if (row.cells[col.id]) delete row.cells[col.id].format;
      }
    }
    Storage.save(); this.render();
  };

  // ---------- Poin 11: luberan teks tidak menghitung kolom tersembunyi ----------
  const baseSpill = Grid._spillInfo;
  Grid._spillInfo = function(sheet, ...rest) {
    const hidden = (sheet.view && sheet.view.hiddenCols) || [];
    if (hidden.length) {
      sheet = Object.assign({}, sheet, {
        kolom: sheet.kolom.map(k => hidden.indexOf(k.id) === -1 ? k : Object.assign({}, k, { width: 0.001 }))
      });
    }
    return baseSpill.call(this, sheet, ...rest);
  };

  // ---------- Poin 12: freeze kolom dan ringkas sel bisa di-undo ----------
  const baseFreeze = Grid.toggleFreeze;
  Grid.toggleFreeze = function() { this._withUndo(() => { baseFreeze.call(this); return true; }); };
  if (global.document && document.addEventListener) {
    document.addEventListener('pointerdown', (e) => {
      if (e.target.classList && e.target.classList.contains('toggle-expand')) Grid.pushUndo();
    }, true);
  }

  Grid._moveRefs = moveRefs;
  // ---------- Tebal 1/2/3: kalau pilihan belum bergaris, langsung beri garis ----------
  const baseBorders = Grid.applyBorders;
  Grid.applyBorders = function(kind, val) {
    baseBorders.call(this, kind, val);
    if (kind !== 'borderWidth') return;
    const sheet = this.getSheet(); if (!sheet) return;
    const rg = this.getSelectionRange();
    for (let r = rg.minR; r <= rg.maxR; r++) {
      for (let c = rg.minC; c <= rg.maxC; c++) {
        const cell = sheet.baris[r].cells[sheet.kolom[c].id];
        const f = cell && cell.format;
        if (f && (f.bd || f.border)) return;
      }
    }
    baseBorders.call(this, 'border', 'all');
  };

  // ---------- Rumus: ketuk = pilih sel, geser = gulir saja ----------
  // Ketuk sel pertama -> C4. Ketuk sel terakhir -> C4:C6. Sel terpisah: pakai tombol koma.
  function insertRef(value, pos, ref) {
    let before = value.slice(0, pos);
    const m = before.match(/([A-Za-z]{1,3}\d+)(:[A-Za-z]{1,3}\d+)?$/);
    if (m) before = before.slice(0, m.index) + (m[1].toUpperCase() === ref ? ref : m[1] + ':' + ref);
    else before += ref;
    return { value: before + value.slice(pos), pos: before.length };
  }
  Grid._insertRef = insertRef;

  if (global.document && document.addEventListener) {
    let tap = null;
    document.addEventListener('pointerdown', (e) => {
      tap = null;
      if (!S.isEditing) return;
      const input = document.querySelector('.cell-edit');
      const td = e.target.closest && e.target.closest('td[data-row]');
      if (!input || !td || td.contains(input) || !input.value.startsWith('=')) return;
      e.preventDefault(); e.stopPropagation();
      Grid._keepEditUntil = Date.now() + 600;
      tap = { x: e.clientX, y: e.clientY, r: Number(td.dataset.row), c: Number(td.dataset.col), input };
    }, true);

    document.addEventListener('pointercancel', () => { tap = null; }, true);

    document.addEventListener('pointerup', (e) => {
      const t = tap; tap = null;
      if (!t || Math.abs(e.clientX - t.x) > 10 || Math.abs(e.clientY - t.y) > 10) return;
      const res = insertRef(t.input.value, t.input.selectionStart, Grid.colLetter(t.c) + (t.r + 1));
      Grid._keepEditUntil = Date.now() + 400;
      t.input.value = res.value;
      t.input.focus();
      t.input.setSelectionRange(res.pos, res.pos);
      t.input.dispatchEvent(new Event('input'));
    }, true);

    // Font: paksa teks sel mengikuti font yang dipilih
    const st = document.createElement('style');
    st.textContent = '.cell .ct{font-family:inherit !important}';
    if (document.head) document.head.appendChild(st);
  }
})(typeof window !== 'undefined' ? window : globalThis);
