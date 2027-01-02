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

  // ========== SEL GABUNGAN: salin, tempel, potong ==========
  const hits = (m, a) => !(m.e.r < a.minR || m.s.r > a.maxR || m.e.c < a.minC || m.s.c > a.maxC);
  const inside = (m, a) => m.s.r >= a.minR && m.e.r <= a.maxR && m.s.c >= a.minC && m.e.c <= a.maxC;
  const isOneMerge = (sheet, a) => (sheet.merges || []).some(m =>
    m.s.r === a.minR && m.e.r === a.maxR && m.s.c === a.minC && m.e.c === a.maxC);
  // isi salinan hanya satu nilai: satu sel, atau satu sel gabungan
  const isOneValue = (clip) => {
    const rows = clip.cellData.length, cols = clip.cellData[0].length;
    const ms = clip.merges || [];
    return (rows === 1 && cols === 1) || (ms.length === 1 &&
      ms[0].s.r === 0 && ms[0].s.c === 0 && ms[0].e.r === rows - 1 && ms[0].e.c === cols - 1);
  };

  function putOne(grid, sheet, rg, cell) {
    if (pasteBlocked(grid, 1, 1)) return;
    grid.pushUndo();
    sheet.baris[rg.minR].cells[sheet.kolom[rg.minC].id] = cell;
    Storage.save(); grid.render();
    toast('✅ Ditempel', 'success');
  }

  const mergeCopy = Grid.copySelection;
  Grid.copySelection = function() {
    const sheet = this.getSheet(); if (!sheet) return Promise.resolve();
    const rg = this.getSelectionRange();
    const done = mergeCopy.call(this);
    if (global._stokkuClipboard) {
      global._stokkuClipboard.merges = (sheet.merges || []).filter(m => inside(m, rg)).map(m => ({
        s: { r: m.s.r - rg.minR, c: m.s.c - rg.minC },
        e: { r: m.e.r - rg.minR, c: m.e.c - rg.minC }
      }));
    }
    return done;
  };

  const mergeCut = Grid.cutSelection;
  Grid.cutSelection = async function() {
    const sheet = this.getSheet(); if (!sheet) return;
    const rg = this.getSelectionRange();
    await mergeCut.call(this);
    const kept = (sheet.merges || []).filter(m => !inside(m, rg));
    if (kept.length !== (sheet.merges || []).length) {
      sheet.merges = kept;
      Storage.save(); this.render();
    }
  };

  const mergeBuffer = Grid.pasteFromBuffer;
  Grid.pasteFromBuffer = function() {
    const clip = global._stokkuClipboard;
    const sheet = this.getSheet();
    if (!sheet || !clip || !clip.cellData || !clip.cellData.length) return mergeBuffer.call(this);
    const rg = this.getSelectionRange();
    const rows = clip.cellData.length, cols = clip.cellData[0].length;
    const merges = clip.merges || [];

    // satu nilai ke sel gabungan: gabungan tujuan dipertahankan
    if (isOneMerge(sheet, rg) && isOneValue(clip)) {
      const cell = JSON.parse(JSON.stringify(clip.cellData[0][0]));
      if (cell.formula && !clip.isCut) {
        cell.formula = this.shiftFormula(cell.formula, rg.minR - clip.srcR, rg.minC - clip.srcC);
      }
      return putOne(this, sheet, rg, cell);
    }
    if (!merges.length) return mergeBuffer.call(this);

    const h = rg.maxR - rg.minR + 1, w = rg.maxC - rg.minC + 1;
    const totR = (h > rows && h % rows === 0) ? h : rows;
    const totC = (w > cols && w % cols === 0) ? w : cols;
    if (rg.minC + totC > MAX_COLS) { toast('Melewati batas 50 kolom', 'error'); return; }
    if (pasteBlocked(this, rows, cols)) return;

    const area = { minR: rg.minR, maxR: rg.minR + totR - 1, minC: rg.minC, maxC: rg.minC + totC - 1 };
    if ((sheet.merges || []).some(m => hits(m, area) && !inside(m, area))) return this._warnMerge();

    const added = [];
    for (let r = 0; r < totR; r += rows) {
      for (let c = 0; c < totC; c += cols) {
        merges.forEach(m => added.push({
          s: { r: area.minR + r + m.s.r, c: area.minC + c + m.s.c },
          e: { r: area.minR + r + m.e.r, c: area.minC + c + m.e.c }
        }));
      }
    }
    const fz = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;
    if (fz && added.some(m => m.s.c < fz && m.e.c >= fz)) {
      toast('Gabungan tidak boleh melintasi kolom beku', 'warning'); return;
    }

    this._withUndo(() => {
      const push = this.pushUndo;
      this.pushUndo = () => {};          // cukup satu langkah undo
      try {
        const widths = sheet.kolom.map(k => k.width);
        sheet.merges = (sheet.merges || []).filter(m => !hits(m, area));
        mergeBuffer.call(this);
        sheet.merges.push(...added);
        sheet.kolom.forEach((k, i) => { if (widths[i]) k.width = widths[i]; });
      } finally { this.pushUndo = push; }
      return true;
    });
    Storage.save(); this.render();
  };

  const mergeText = Grid.pasteFromText;
  Grid.pasteFromText = function(text, valuesOnly) {
    const sheet = this.getSheet();
    if (!sheet || typeof text !== 'string' || !text) return mergeText.call(this, text, valuesOnly);
    const rg = this.getSelectionRange();
    const clip = global._stokkuClipboard;
    const fromMerge = !!(clip && clip.tsv === text && clip.merges && clip.merges.length && isOneValue(clip));
    let val = text.replace(/[\t\r\n]+$/, '');
    if (val.indexOf('\t') !== -1 || (!fromMerge && !isOneMerge(sheet, rg))) {
      return mergeText.call(this, text, valuesOnly);
    }
    if (/^"[\s\S]*"$/.test(val)) val = val.slice(1, -1).replace(/""/g, '"');
    const old = sheet.baris[rg.minR].cells[sheet.kolom[rg.minC].id];
    const cell = (!valuesOnly && val.startsWith('=')) ? { formula: val, v: '' } : { v: val };
    if (old && old.format) cell.format = Object.assign({}, old.format);
    if (val.indexOf('\n') !== -1) cell.format = Object.assign({}, cell.format, { wrapText: true });
    putOne(this, sheet, rg, cell);
  };

  // ===== TAB melompati bagian dalam sel gabungan =====
  const mergeNext = Grid.adjustNext;
  Grid.adjustNext = function(sheet, r, c, target) {
    let p = mergeNext.call(this, sheet, r, c, target);
    if (target && typeof target.r === 'number') return p;     // diketuk langsung
    for (let i = 0; i < 1000 && p.r < sheet.baris.length; i++) {
      const m = (sheet.merges || []).find(m =>
        p.r >= m.s.r && p.r <= m.e.r && p.c >= m.s.c && p.c <= m.e.c);
      // berhenti kalau bukan gabungan, atau selnya memang tampil di layar
      if (!m || document.querySelector(`td[data-row="${p.r}"][data-col="${p.c}"]`)) break;
      let nr = p.r, nc = p.c;
      if (target && target.down) nr = m.e.r + 1;
      else {
        nc = m.e.c + 1;
        if (nc >= sheet.kolom.length) { nc = 0; nr++; }
      }
      p = mergeNext.call(this, sheet, nr, nc, target);
    }
    return p;
  };

  // ===== HAPUS KOLOM: hanya kolom yang dipilih, gabungan menyusut =====
  function chosenCols(sheet) {
    const top = Math.min(S.selStart.r, S.selEnd.r), bottom = Math.max(S.selStart.r, S.selEnd.r);
    if (top !== 0 || bottom !== sheet.baris.length - 1) return null;   // bukan pilihan kolom penuh
    return [Math.min(S.selStart.c, S.selEnd.c), Math.max(S.selStart.c, S.selEnd.c)];
  }

  // pindahkan isi gabungan sebelum kolom pertamanya dihapus
  const baseDelCols = Grid._applyDeleteCols;
  Grid._applyDeleteCols = function(sheet, idxs) {
    const del = new Set(idxs);
    (sheet.merges || []).forEach(m => {
      if (!del.has(m.s.c)) return;
      let k = m.s.c;
      while (del.has(k)) k++;
      if (k > m.e.c) return;                 // seluruh gabungan memang dihapus
      const row = sheet.baris[m.s.r];
      row.cells[sheet.kolom[k].id] = row.cells[sheet.kolom[m.s.c].id] || { v: '' };
    });
    return baseDelCols.call(this, sheet, idxs);
  };

  function deleteCols(grid, sheet, from, to) {
    if (sheet.kolom.length - (to - from + 1) < 1) return toast('Minimal 1 kolom', 'error');
    grid.pushUndo();
    const idxs = [];
    for (let i = from; i <= to; i++) idxs.push(i);
    grid._applyDeleteCols(sheet, idxs);
    S.selStart = { r: 0, c: Math.min(from, sheet.kolom.length - 1) };
    S.selEnd = { ...S.selStart };
    Storage.save(); grid.render();
  }

  // tombol "Hapus Kolom" di menu huruf kolom
  const delColMenu = Grid.openColMenu;
  Grid.openColMenu = function(ci) {
    delColMenu.call(this, ci);
    const sheet = this.getSheet();
    const btn = document.querySelector('#cmDelete');
    if (!sheet || !sheet.kolom[ci] || !btn) return;
    const run = btn.onclick;
    btn.onclick = (e) => {
      const raw = chosenCols(sheet);
      if (!raw) return run.call(btn, e);
      const App = global.Stokku.App;
      if (!App) return;
      App.closeModals();
      const inRaw = ci >= raw[0] && ci <= raw[1];
      const from = inRaw ? raw[0] : ci, to = inRaw ? raw[1] : ci;
      const nama = from === to ? this.colLetter(from) : this.colLetter(from) + '–' + this.colLetter(to);
      App.promptConfirm({
        title: 'Hapus Kolom', msg: `Hapus kolom ${nama}?`,
        onOk: () => { App.closeModals(); deleteCols(this, sheet, from, to); }
      });
    };
  };

  // tombol "Hapus Kolom" di Aksi Lanjutan
  const delMoreMenu = Grid.openMoreMenu;
  Grid.openMoreMenu = function() {
    delMoreMenu.call(this);
    const sheet = this.getSheet();
    const btn = document.querySelector('#gmDelCol');
    if (!sheet || !btn) return;
    const run = btn.onclick;
    btn.onclick = (e) => {
      const raw = chosenCols(sheet);
      if (!raw) return run.call(btn, e);
      const App = global.Stokku.App;
      if (App) App.closeModals();
      deleteCols(this, sheet, raw[0], raw[1]);
    };
  };

  // ===== Tombol pop-up hanya bereaksi kalau sentuhan dimulai di tombol itu =====
  if (global.document && document.addEventListener) {
    let tombolAwal = null;
    const POPUP = '#gridPopup, #fillTypePopup, #cellContextMenu, #modalFileAction';

    document.addEventListener('pointerdown', (e) => {
      tombolAwal = e.target.closest ? e.target.closest('button') : null;
    }, true);

    document.addEventListener('click', (e) => {
      const awal = tombolAwal;
      tombolAwal = null;
      if (e.detail === 0 || !e.target.closest || !e.target.closest(POPUP)) return;   // keyboard / bukan pop-up
      if (e.target.closest('button') !== awal) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
  }

  // ===== GABUNG SEL tanpa membuang teks =====
  const sidik = (c) => JSON.stringify([(c && c.v) || '', (c && c.formula) || '']);
  const salin = (o) => JSON.parse(JSON.stringify(o));

  Grid.mergeCells = function() {
    const sheet = this.getSheet(); if (!sheet) return;
    const App = global.Stokku.App;
    const { minR, maxR, minC, maxC } = this.getSelectionRange();
    if (minR === maxR && minC === maxC) return toast('Pilih 2 sel atau lebih', 'error');
    const fz = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;
    if (fz && minC < fz && maxC >= fz) return toast('Gabungan tidak boleh melintasi kolom beku', 'warning');

    this.pushUndo();
    const asal = [], isi = [], baris = [];
    for (let r = minR; r <= maxR; r++) {
      const teks = [];
      for (let c = minC; c <= maxC; c++) {
        const cell = sheet.baris[r].cells[sheet.kolom[c].id];
        if (!cell) continue;
        asal.push([r - minR, c - minC, salin(cell)]);
        if (this.isEmptyCell(cell)) continue;
        let v = cell.formula ? global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val : cell.v;
        const nf = cell.format && cell.format.numFormat;
        if (nf && Grid.K.isNumeric(v)) v = this.formatValue(v, nf);
        isi.push(cell);
        teks.push(String(v));
      }
      if (teks.length) baris.push(teks.join(' '));
    }

    const id = sheet.kolom[minC].id;
    const awal = sheet.baris[minR].cells[id] || { v: '' };
    let hasil = salin(isi.length === 1 ? isi[0] : awal);
    if (isi.length > 1) {
      hasil = { v: baris.join('\n'), format: Object.assign({}, awal.format) };
      if (baris.length > 1) hasil.format.wrapText = true;
    }
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) sheet.baris[r].cells[sheet.kolom[c].id] = { v: '' };
    }
    sheet.baris[minR].cells[id] = hasil;

    sheet.merges = (sheet.merges || []).filter(m =>
      m.e.r < minR || m.s.r > maxR || m.e.c < minC || m.s.c > maxC);
    sheet.merges.push({ s: { r: minR, c: minC }, e: { r: maxR, c: maxC },
      asal, hasil: sidik(hasil), h: maxR - minR, w: maxC - minC });
    S.selStart = { r: minR, c: minC };
    S.selEnd = { r: maxR, c: maxC };
    Storage.save(); this.render();
    if (App) App.closeModals();
  };

  // pisah sel: teks kembali ke tempat asal kalau isinya belum diubah
  const pisah = Grid.unmergeCells;
  Grid.unmergeCells = function() {
    const sheet = this.getSheet(); if (!sheet) return;
    const rg = this.getSelectionRange();
    const lama = (sheet.merges || []).filter(m => hits(m, rg));
    pisah.call(this);
    let berubah = false;
    lama.forEach(m => {
      if (!m.asal || m.e.r - m.s.r !== m.h || m.e.c - m.s.c !== m.w) return;
      const at = (r, c) => sheet.baris[m.s.r + r].cells[sheet.kolom[m.s.c + c].id];
      if (sidik(at(0, 0)) !== m.hasil) return;
      if (m.asal.some(([r, c]) => (r || c) && !this.isEmptyCell(at(r, c)))) return;
      m.asal.forEach(([r, c, cell]) => {
        sheet.baris[m.s.r + r].cells[sheet.kolom[m.s.c + c].id] = cell;
      });
      berubah = true;
    });
    if (berubah) { Storage.save(); this.render(); }
  };

  // ===== PASKAN TEKS: baris/gabungan dibungkus ke bawah, lebar tetap =====
  const paskan = Grid.tidySelection;
  Grid.tidySelection = function(kind) {
    const sheet = this.getSheet(); if (!sheet) return;
    const sc = this._selScope(sheet);
    if (kind !== 'fittext' || (sc.wholeCols && !sc.wholeRows)) return paskan.call(this, kind);
    const hidden = new Set((sheet.view && sheet.view.hiddenCols) || []);

    const ubah = this._withUndo(() => {
      for (let r = sc.r0; r <= sc.r1; r++) {
        for (let c = sc.c0; c <= sc.c1; c++) {
          const m = (sheet.merges || []).find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
          const ar = m ? m.s.r : r, ac = m ? m.s.c : c;
          const cell = sheet.baris[ar].cells[sheet.kolom[ac].id];
          if (!cell || this.isEmptyCell(cell)) continue;
          const v = cell.formula ? global.Stokku.Formula.evaluate(cell.formula, ar, ac, sheet).val : cell.v;
          if (Grid.K.isNumeric(v)) continue;
          let lebar = 0;
          for (let k = ac; k <= (m ? m.e.c : ac); k++) {
            if (!hidden.has(sheet.kolom[k].id)) lebar += sheet.kolom[k].width || 120;
          }
          const text = String(v);
          if (text.indexOf('\n') !== -1 || this._measure(text, cell.format) + this._pad() > lebar) {
            cell.format = Object.assign({}, cell.format, { wrapText: true });
            delete cell.collapsed;
          }
        }
      }
      this._fitRowHeights(sheet, sc.r0, sc.r1);
      return true;
    });

    if (!ubah) return toast('✅ Sudah pas');
    Storage.save(); this.render();
    toast('✨ Teks dipaskan');
  };

  // ===== BARIS BARU mengikuti format baris sebelahnya =====
  function warisi(sheet, baru, dariAtas) {
    const src = dariAtas ? baru - 1 : baru + 1;
    if (!sheet.baris[src] || !sheet.baris[baru]) return false;
    let ada = false;
    sheet.kolom.forEach((k, c) => {
      const m = (sheet.merges || []).find(m =>
        src >= m.s.r && src <= m.e.r && c >= m.s.c && c <= m.e.c);
      const cell = m ? sheet.baris[m.s.r].cells[sheet.kolom[m.s.c].id] : sheet.baris[src].cells[k.id];
      if (!cell || !cell.format) return;
      const format = JSON.parse(JSON.stringify(cell.format));
      if (format.bd) {                       // sambungkan garis antar baris
        const dekat = dariAtas ? 't' : 'b';
        const tepi = format.bd[dariAtas ? 'b' : 't'];
        if (tepi) format.bd[dekat] = Object.assign({}, tepi);
        else delete format.bd[dekat];
      }
      const target = sheet.baris[baru].cells[k.id] || { v: '' };
      sheet.baris[baru].cells[k.id] = Object.assign({}, target, { format });
      ada = true;
    });
    return ada;
  }

  // tombol "+ Tambah Baris"
  const tambahBaris = Grid.addRow;
  Grid.addRow = function() {
    tambahBaris.call(this);
    const sheet = this.getSheet();
    if (sheet && warisi(sheet, sheet.baris.length - 1, true)) { Storage.save(); this.render(); }
  };

  // Tab di ujung tabel yang menambah baris otomatis
  const tabBaris = Grid.moveNext;
  Grid.moveNext = function(target) {
    const sheet = this.getSheet();
    const jumlah = sheet ? sheet.baris.length : 0;
    tabBaris.call(this, target);
    if (!sheet || sheet.baris.length <= jumlah) return;
    if (!warisi(sheet, sheet.baris.length - 1, true)) return;
    Storage.save();
    S.isEditing = false;
    this.render();
    this.startEdit();
  };

  // "Insert Baris" di Aksi Lanjutan
  const menuBaris = Grid.openMoreMenu;
  Grid.openMoreMenu = function() {
    menuBaris.call(this);
    const sheet = this.getSheet();
    const btn = document.querySelector('#gmInsertRow');
    if (!sheet || !btn) return;
    const run = btn.onclick;
    btn.onclick = (e) => {
      const lama = new Set(sheet.baris.map(b => b.id));
      run.call(btn, e);
      const i = sheet.baris.findIndex(b => !lama.has(b.id));
      if (i >= 0 && warisi(sheet, i, i > 0)) { Storage.save(); this.render(); }
    };
  };

  // ===== ISIAN CEPAT: ikut bentuk gabungan + pilihan timpa =====
  const isiLama = Grid.performAutoFill;
  Grid.performAutoFill = function(r0, c0, r1, c1, tr, tc, opts) {
    const sheet = this.getSheet(); if (!sheet) return;
    const args = [r0, c0, r1, c1, tr, tc, opts];
    tr = Math.max(0, Math.min(tr, sheet.baris.length - 1));
    tc = Math.max(0, Math.min(tc, sheet.kolom.length - 1));
    const tegak = tr > r1 || tr < r0;
    const maju = tegak ? tr > r1 : tc > c1;
    if (!tegak && tc >= c0 && tc <= c1) return;

    const src = { minR: r0, maxR: r1, minC: c0, maxC: c1 };
    const gab = (sheet.merges || []).filter(m => inside(m, src));
    const h = r1 - r0 + 1, w = c1 - c0 + 1;
    const area = tegak
      ? { minR: maju ? r1 + 1 : tr, maxR: maju ? tr : r0 - 1, minC: c0, maxC: c1 }
      : { minR: r0, maxR: r1, minC: maju ? c1 + 1 : tc, maxC: maju ? tc : c0 - 1 };

    let n = 0;
    if (gab.length) {       // bulatkan ke kelipatan ukuran sumber
      const size = tegak ? h : w;
      const jarak = tegak ? (maju ? tr - r1 : r0 - tr) : (maju ? tc - c1 : c0 - tc);
      const sisa = tegak
        ? (maju ? sheet.baris.length - 1 - r1 : r0)
        : (maju ? sheet.kolom.length - 1 - c1 : c0);
      n = Math.min(Math.ceil(jarak / size), Math.floor(sisa / size));
      if (n < 1) return toast('Ruang tidak cukup untuk gabungan', 'warning');
      if (tegak) { if (maju) area.maxR = r1 + n * h; else area.minR = r0 - n * h; }
      else { if (maju) area.maxC = c1 + n * w; else area.minC = c0 - n * w; }
      const hid = hiddenSets(sheet);
      if (sheet.baris.slice(area.minR, area.maxR + 1).some(b => hid.rows.has(b.id)) ||
          sheet.kolom.slice(area.minC, area.maxC + 1).some(k => hid.cols.has(k.id))) {
        return toast('Tampilkan dulu baris/kolom tersembunyi', 'warning');
      }
      if ((sheet.merges || []).some(m => hits(m, area) && !inside(m, area))) return this._warnMerge();
      const fz = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;
      if (fz && !tegak && area.minC < fz && area.maxC >= fz) return toast('Melintasi kolom beku', 'warning');
    } else if (this._hitsMerge(sheet, area.minR, area.maxR, area.minC, area.maxC)) {
      return this._warnMerge();
    }

    const jalan = () => {
      if (!gab.length) return isiLama.apply(this, args);
      this.pushUndo();
      sheet.merges = (sheet.merges || []).filter(m => !hits(m, area));
      const salinSaja = !!(opts && opts.copyOnly);
      const angka = (cell) => cell && !cell.formula && Grid.K.NUM_RE.test(String(cell.v).trim());

      // seri angka dihitung per jalur searah tarikan
      for (let j = 0; j < (tegak ? w : h); j++) {
        const jalur = [];
        for (let i = 0; i < (tegak ? h : w); i++) {
          const r = r0 + (tegak ? i : j), c = c0 + (tegak ? j : i);
          jalur.push({ r, c, cell: sheet.baris[r].cells[sheet.kolom[c].id] || { v: '' } });
        }
        const isi = jalur.filter(x => !this.isEmptyCell(x.cell));
        const seri = !salinSaja && isi.length > 0 && isi.every(x => angka(x.cell));
        const step = seri && isi.length > 1
          ? (Number(isi[isi.length - 1].cell.v) - Number(isi[0].cell.v)) / (isi.length - 1) : 1;

        for (let k = 1; k <= n; k++) {
          const geser = (maju ? k : -k) * (tegak ? h : w);
          const dr = tegak ? geser : 0, dc = tegak ? 0 : geser;
          jalur.forEach(x => {
            const cell = salin(x.cell);
            if (cell.formula) cell.formula = this.shiftFormula(cell.formula, dr, dc);
            else if (seri && isi.includes(x)) {
              const tambah = step * isi.length * (maju ? k : -k);
              cell.v = String(Math.round((Number(cell.v) + tambah) * 1e10) / 1e10);
            }
            sheet.baris[x.r + dr].cells[sheet.kolom[x.c + dc].id] = cell;
          });
        }
      }
      for (let k = 1; k <= n; k++) {
        const geser = (maju ? k : -k) * (tegak ? h : w);
        const dr = tegak ? geser : 0, dc = tegak ? 0 : geser;
        gab.forEach(m => sheet.merges.push({
          s: { r: m.s.r + dr, c: m.s.c + dc }, e: { r: m.e.r + dr, c: m.e.c + dc }
        }));
      }
      S.selStart = { r: Math.min(r0, area.minR), c: Math.min(c0, area.minC) };
      S.selEnd = { r: Math.max(r1, area.maxR), c: Math.max(c1, area.maxC) };
      Storage.save(); this.render();
      toast('✨ Isian diterapkan');
    };

    const hid = hiddenSets(sheet);
    let terisi = 0;
    for (let r = area.minR; r <= area.maxR; r++) {
      for (let c = area.minC; c <= area.maxC; c++) {
        const b = sheet.baris[r], k = sheet.kolom[c];
        if (!hid.rows.has(b.id) && !hid.cols.has(k.id) && !this.isEmptyCell(b.cells[k.id])) terisi++;
      }
    }
    const App = global.Stokku.App;
    if (!terisi || !App) return jalan();
    App.promptConfirm({
      title: 'Timpa data?', msg: `${terisi} sel tujuan sudah berisi data. Batal lewat tombol ✕.`,
      okText: 'Timpa', onOk: () => { App.closeModals(); jalan(); }
    });
  };

  // ===== Tombol DAFTAR: 1. 2. 3. / • * - # di dalam satu sel =====
  (function daftar() {
    const bar = global.document && document.querySelector('#tbEditing');
    if (!bar || !bar.querySelector) return;
    const TANDA = /^(\d+\.|[•*\-#]) /;

    const tombol = document.querySelector('#tbList');
    if (!tombol) return;

    const menu = document.createElement('div');
    menu.style.cssText = 'position:fixed;left:8px;right:8px;z-index:80;display:none;gap:6px;padding:8px;' +
      'background:var(--bg-alt);border:1px solid var(--border);border-radius:10px';
    document.body.appendChild(menu);

    const terapkan = (input) => {      // simpan dan sesuaikan tinggi kotak
      input.dispatchEvent(new Event('input'));
    };
    const tutup = () => { menu.style.display = 'none'; };

    function pasang(jenis) {
      const input = document.querySelector('.cell-edit');
      tutup();
      if (!input) return;
      const v = input.value, pos = input.selectionStart;
      if (v.startsWith('=')) return toast('Daftar tidak berlaku untuk rumus', 'warning');
      const awal = v.slice(0, pos).lastIndexOf('\n') + 1;
      const lama = (v.slice(awal).match(TANDA) || [''])[0];
      let baru = '';
      if (jenis === '1.') {
        const atas = v.slice(0, Math.max(0, awal - 1)).split('\n').pop().match(/^(\d+)\. /);
        baru = (atas ? Number(atas[1]) + 1 : 1) + '. ';
      } else if (jenis) baru = jenis + ' ';
      input.value = v.slice(0, awal) + baru + v.slice(awal + lama.length);
      const p = Math.max(awal + baru.length, pos + baru.length - lama.length);
      input.setSelectionRange(p, p);
      terapkan(input);
    }

    [['1.', '1. 2. 3.'], ['•', '•'], ['*', '*'], ['-', '-'], ['#', '#'], ['', 'Hapus']].forEach(([jenis, nama]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = nama; b.style.flex = '1';
      b.addEventListener('pointerdown', (e) => e.preventDefault());   // keyboard tetap terbuka
      b.addEventListener('click', () => pasang(jenis));
      menu.appendChild(b);
    });

    tombol.addEventListener('pointerdown', (e) => e.preventDefault());
    tombol.addEventListener('click', () => {
      if (menu.style.display !== 'none') return tutup();
      menu.style.display = 'flex';
      menu.style.top = (tombol.getBoundingClientRect().top - menu.offsetHeight - 8) + 'px';
    });
    document.addEventListener('focusout', (e) => {
      if (e.target.classList && e.target.classList.contains('cell-edit')) tutup();
    });

    // Enter: lanjutkan tanda dari baris sebelumnya
    document.addEventListener('input', (e) => {
      const input = e.target;
      if (!input.classList || !input.classList.contains('cell-edit')) return;
      const enter = e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph' ||
        (e.inputType === 'insertText' && (e.data === null || e.data === '\n'));
      const v = input.value, pos = input.selectionStart;
      if (!enter || v[pos - 1] !== '\n' || v.startsWith('=')) return;
      const awal = v.slice(0, pos - 1).lastIndexOf('\n') + 1;
      const baris = v.slice(awal, pos - 1);
      const m = baris.match(TANDA);
      if (!m) return;
      let p;
      if (baris === m[0]) {            // baris kosong: hentikan daftar
        input.value = v.slice(0, awal) + v.slice(pos);
        p = awal;
      } else {
        const next = /^\d/.test(m[1]) ? (parseInt(m[1], 10) + 1) + '. ' : m[0];
        input.value = v.slice(0, pos) + next + v.slice(pos);
        p = pos + next.length;
      }
      input.setSelectionRange(p, p);
      terapkan(input);
    });
  })();

  // ===== PENCARIAN per kata: diurutkan, tidak ada baris yang hilang =====
  if (Search) {
    Search.matchRow = () => true;        // semua baris tetap tampil
    const PISAH = /[^\p{L}\p{N}]+/u;
    let cariLalu = '';

    function nilaiBaris(grid, sheet, r, words, frasa) {
      const hidden = new Set((sheet.view && sheet.view.hiddenCols) || []);
      const isi = [];
      sheet.kolom.forEach((k, c) => {
        if (hidden.has(k.id)) return;
        const m = (sheet.merges || []).find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
        const ar = m ? m.s.r : r, ac = m ? m.s.c : c;
        let t = grid._cellText(sheet, ar, ac);
        if (!t) return;
        const cell = sheet.baris[ar].cells[sheet.kolom[ac].id];
        const nf = cell && cell.format && cell.format.numFormat;
        if (nf && Grid.K.isNumeric(t)) t += ' ' + grid.formatValue(t, nf);
        isi.push(t);
      });
      if (!isi.length) return -1;                    // baris kosong paling bawah
      const teks = isi.join(' ').toLowerCase().replace(/\s+/g, ' ');
      const kata = new Set(teks.split(PISAH));
      let skor = teks.includes(frasa) ? 1000 : 0;
      words.forEach(w => {
        if (teks.includes(w)) skor += 100;
        if (kata.has(w)) skor += 10;
      });
      return skor;
    }

    const sesudahRender = Grid.afterRender;
    Grid.afterRender = function(sheet) {
      sesudahRender.call(this, sheet);
      const frasa = String(Search.term || '').toLowerCase().trim().replace(/\s+/g, ' ');
      const baru = frasa !== cariLalu;
      cariLalu = frasa;
      if (!frasa) return;

      const table = document.querySelector('#gridContainer table.grid-table');
      if (!table || !table.tBodies[0]) return;
      const words = [...new Set(frasa.split(' '))];
      const beku = (sheet.view && sheet.view.freeze && sheet.view.freeze.rows) || 0;
      const daftar = [];
      Array.from(table.tBodies[0].rows).forEach(tr => {
        const head = tr.querySelector('td[data-rowhead]');
        if (!head) return;
        const r = Number(head.dataset.rowhead);
        if (r >= beku) daftar.push({ tr, r, skor: nilaiBaris(this, sheet, r, words, frasa) });
      });
      daftar.sort((a, b) => b.skor - a.skor || a.r - b.r)
        .forEach(x => table.tBodies[0].appendChild(x.tr));

      const gm = document.querySelector('#gridMain');
      if (baru && gm) gm.scrollTop = 0;              // langsung lihat hasil teratas
    };
  }

  // ===== WARNA OTOMATIS: satu baris diwarnai dari hasil kolom Warna =====
  const RGB = { merah: '239,68,68', kuning: '234,179,8', hijau: '34,197,94' };

  function warnaBaris(grid, sheet, r, atur) {
    const c = sheet.kolom.findIndex(k => k.id === atur.colId);
    if (c < 0 || !sheet.baris[r]) return null;
    const cell = sheet.baris[r].cells[atur.colId];
    if (!cell) return null;
    let v = cell.v;
    if (cell.formula) {
      // stok yang dirujuk masih kosong: polos
      const ref = cell.formula.replace(/"[^"]*"/g, '')
        .match(/\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?(?![\w(])/i);
      if (ref) {
        const c1 = grid.colIndex(ref[1].toUpperCase()), r1 = ref[2] - 1;
        const c2 = ref[3] ? grid.colIndex(ref[3].toUpperCase()) : c1;
        const r2 = ref[4] ? ref[4] - 1 : r1;
        let ada = false;
        for (let y = Math.min(r1, r2); y <= Math.max(r1, r2) && !ada; y++) {
          for (let x = Math.min(c1, c2); x <= Math.max(c1, c2); x++) {
            if (sheet.baris[y] && sheet.kolom[x] && grid._cellText(sheet, y, x) !== '') { ada = true; break; }
          }
        }
        if (!ada) return null;
      }
      v = global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val;
    }
    if (!Grid.K.isNumeric(v)) return null;
    const n = Number(v);
    return n <= atur.merah ? 'merah' : n <= atur.kuning ? 'kuning' : 'hijau';
  }

  function warnai(grid, sheet) {
    if (!sheet) return;
    const atur = sheet.view && sheet.view.warna;
    document.querySelectorAll('#gridContainer td[data-col]').forEach(td => {
      if (td.dataset.warna) { td.style.backgroundImage = ''; delete td.dataset.warna; }
      if (!atur) return;
      const r = Number(td.dataset.row), col = sheet.kolom[Number(td.dataset.col)];
      const cell = col && sheet.baris[r] && sheet.baris[r].cells[col.id];
      const manual = cell && cell.format && cell.format.bgColor;
      if (manual && manual !== 'transparent') return;        // warna sendiri dipertahankan
      const w = warnaBaris(grid, sheet, r, atur);
      if (!w) return;
      const rgba = `rgba(${RGB[w]},.28)`;
      td.style.backgroundImage = `linear-gradient(${rgba},${rgba})`;
      td.dataset.warna = '1';
    });
  }

  const renderWarna = Grid.afterRender;
  Grid.afterRender = function(sheet) { renderWarna.call(this, sheet); warnai(this, sheet); };

  const tabWarna = Grid.moveNext;
  Grid.moveNext = function(target) { tabWarna.call(this, target); warnai(this, this.getSheet()); };

  function aturWarna() {
    const sheet = Grid.getSheet(), App = global.Stokku.App;
    const col = sheet && sheet.kolom[Grid._menuCol];
    if (!col || !App) return;
    const lama = sheet.view && sheet.view.warna;
    App.promptInput({
      title: '🎨 Warna Otomatis', label: 'Batas merah,kuning (kosongkan untuk mematikan)',
      value: lama && lama.colId === col.id ? lama.merah + ',' + lama.kuning : '3,5',
      okText: 'Terapkan',
      onOk: (val) => {
        const a = String(val).trim().split(/[,;\s]+/).map(Number);
        const mati = !String(val).trim();
        if (!mati && !(a.length === 2 && a.every(isFinite) && a[0] < a[1])) {
          return toast('Isi dua angka, contoh: 3,5', 'error');
        }
        Grid.pushUndo();
        const view = sheet.view || (sheet.view = {});
        if (mati) delete view.warna;
        else view.warna = { colId: col.id, merah: a[0], kuning: a[1] };
        Storage.save(); App.closeModals(); Grid.render();
        toast(mati ? 'Warna otomatis dimatikan' : '🎨 Warna otomatis aktif');
      }
    });
  }

  const menuKolom = document.querySelector('#modalColMenu .modal-content');
  if (menuKolom) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'menu-item'; b.textContent = '🎨 Warna Otomatis';
    b.onclick = () => { global.Stokku.App.closeModals(); aturWarna(); };
    menuKolom.insertBefore(b, document.querySelector('#cmDelete'));
  }

  // ===== ZOOM HALUS =====
  let cubit = null, frame = 0;
  const zoomAsli = Grid.setZoom;

  Grid.setZoom = function(z, fx, fy) {
    const box = document.querySelector('#gridContainer');
    if (!this._pinching || !box) return zoomAsli.call(this, z, fx, fy);
    z = Math.max(0.4, Math.min(4, z));
    if (!cubit) {
      const kotak = box.getBoundingClientRect(), lama = this.getZoom();
      cubit = { z, fx, fy };
      box.style.transformOrigin = `${(fx - kotak.left) / lama}px ${(fy - kotak.top) / lama}px`;
      box.style.willChange = 'transform';
      const ov = document.querySelector('#selectionOverlay');
      if (ov) ov.style.display = 'none';
    }
    cubit.z = z;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cubit) box.style.transform = `scale(${cubit.z / this.getZoom()})`;
    });
  };

  const simpanZoom = Grid._saveZoom;
  Grid._saveZoom = function() {
    if (cubit) {
      const box = document.querySelector('#gridContainer'), c = cubit;
      cubit = null;
      cancelAnimationFrame(frame); frame = 0;
      box.style.transform = box.style.transformOrigin = box.style.willChange = '';
      zoomAsli.call(this, c.z, c.fx, c.fy);
      this.positionSelectionOverlay();
    }
    simpanZoom.call(this);
  };
})(typeof window !== 'undefined' ? window : globalThis);
