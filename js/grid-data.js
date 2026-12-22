// grid-data.js  (MUAT KETIGA, setelah grid-core.js dan grid-ui.js)
// Isi: autofill, gabung sel, format, freeze, baris/kolom, menu Lainnya/Kolom,
//      sortir, merapikan, lebar kolom otomatis, copy/paste.
(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;
  const Grid = global.Stokku.Grid;
  const S = Grid.S;
  const { MAX_COLS, NUM_RE, isNumeric } = Grid.K;
  Grid.V = Grid.V || {}; Grid.V.data = '2026-12-19h';

  Object.assign(Grid, {

    // ============ AUTOFILL ============
    performAutoFill(srcMinR, srcMinC, srcMaxR, srcMaxC, targetR, targetC, opts) {
      const copyOnly = !!(opts && opts.copyOnly);
      const sheet = this.getSheet();
      if (!sheet) return;

      targetR = Math.max(0, Math.min(targetR, sheet.baris.length - 1));
      targetC = Math.max(0, Math.min(targetC, sheet.kolom.length - 1));

      const isDown = targetR > srcMaxR;
      const isUp = targetR < srcMinR;
      const isRight = targetC > srcMaxC;
      const isLeft = targetC < srcMinC;
      if (!(isDown || isUp || isRight || isLeft)) return;

      const vertical = isDown || isUp;

      let startFillR, endFillR, startFillC, endFillC;
      if (vertical) {
        startFillR = isDown ? srcMaxR + 1 : targetR;
        endFillR = isDown ? targetR : srcMinR - 1;
        startFillC = srcMinC;
        endFillC = srcMaxC;
      } else {
        startFillC = isRight ? srcMaxC + 1 : targetC;
        endFillC = isRight ? targetC : srcMinC - 1;
        startFillR = srcMinR;
        endFillR = srcMaxR;
      }

      if (this._hitsMerge(sheet, Math.min(startFillR, endFillR), Math.max(startFillR, endFillR),
                          Math.min(startFillC, endFillC), Math.max(startFillC, endFillC))) {
        this._warnMerge();
        return;
      }

      this.pushUndo();

      // Angka bersih saja yang dianggap seri (mis. 1,2,3). "007" atau "3 pcs" disalin apa adanya.
      const numOf = (r, c) => {
        const cell = sheet.baris[r].cells[sheet.kolom[c].id];
        if (!cell || cell.formula) return null;
        const v = cell.v;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        if (typeof v === 'string' && NUM_RE.test(v.trim())) return parseFloat(v);
        return null;
      };
      const calcSeq = (vals) => {
        if (vals.length === 0 || vals.some(v => v === null)) return null;
        if (vals.length === 1) return { first: vals[0], last: vals[0], step: 1 };
        const step = (vals[vals.length - 1] - vals[0]) / (vals.length - 1);
        if (step === 0) return null;
        return { first: vals[0], last: vals[vals.length - 1], step };
      };

      const seqs = {};
      if (vertical) {
        for (let c = srcMinC; c <= srcMaxC; c++) {
          const vals = [];
          for (let r = srcMinR; r <= srcMaxR; r++) vals.push(numOf(r, c));
          seqs[c] = calcSeq(vals);
        }
      } else {
        for (let r = srcMinR; r <= srcMaxR; r++) {
          const vals = [];
          for (let c = srcMinC; c <= srcMaxC; c++) vals.push(numOf(r, c));
          seqs[r] = calcSeq(vals);
        }
      }

      const nRows = srcMaxR - srcMinR + 1;
      const nCols = srcMaxC - srcMinC + 1;
      const cellsToFlash = [];

      for (let r = Math.min(startFillR, endFillR); r <= Math.max(startFillR, endFillR); r++) {
        for (let c = Math.min(startFillC, endFillC); c <= Math.max(startFillC, endFillC); c++) {
          const colId = sheet.kolom[c].id;
          if (!sheet.baris[r].cells[colId]) sheet.baris[r].cells[colId] = {};
          const cell = sheet.baris[r].cells[colId];

          const srcR = srcMinR + ((((r - srcMinR) % nRows) + nRows) % nRows);
          const srcC = srcMinC + ((((c - srcMinC) % nCols) + nCols) % nCols);
          const srcColId = sheet.kolom[srcC].id;
          const srcCell = sheet.baris[srcR].cells[srcColId] || { v: '' };

          cell.format = srcCell.format ? JSON.parse(JSON.stringify(srcCell.format)) : {};

          const seq = copyOnly ? null : (vertical ? seqs[c] : seqs[r]);
          if (seq) {
            let n;
            if (vertical) n = isDown ? seq.last + seq.step * (r - srcMaxR) : seq.first - seq.step * (srcMinR - r);
            else n = isRight ? seq.last + seq.step * (c - srcMaxC) : seq.first - seq.step * (srcMinC - c);
            cell.v = String(Math.round(n * 1e10) / 1e10);
            delete cell.formula;
          } else if (srcCell.formula) {
            cell.formula = this.shiftFormula(srcCell.formula, r - srcR, c - srcC);
            cell.v = '';
          } else {
            cell.v = srcCell.v;
            delete cell.formula;
          }
          cellsToFlash.push({ r, c });
        }
      }

      for (let c = Math.min(startFillC, endFillC); c <= Math.max(startFillC, endFillC); c++) this._growCol(sheet, c);
      Storage.save();
      // Seleksi mencakup area sumber + area yang terisi
      S.selStart = { r: Math.min(srcMinR, startFillR, endFillR), c: Math.min(srcMinC, startFillC, endFillC) };
      S.selEnd = { r: Math.max(srcMaxR, startFillR, endFillR), c: Math.max(srcMaxC, startFillC, endFillC) };
      this.render();

      cellsToFlash.forEach(({ r, c }) => {
        const td = document.querySelector(`td[data-row="${r}"][data-col="${c}"]`);
        if (td) {
          td.classList.add('td-flash');
          setTimeout(() => td.classList.remove('td-flash'), 600);
        }
      });

      if (global.Stokku.App) global.Stokku.App.toast('✨ Auto-fill diterapkan');
    },

    // Isi ke bawah / kanan (Ctrl+D / Ctrl+R). Satu baris/kolom saja = salin dari sel di atas/kirinya.
    fillRange(dir) {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const { minR, maxR, minC, maxC } = this.getSelectionRange();
      const down = dir === 'down';
      const single = down ? minR === maxR : minC === maxC;
      const srcIdx = single ? (down ? minR - 1 : minC - 1) : (down ? minR : minC);
      if (srcIdx < 0) { if (App) App.toast('Tidak ada sel sumber di ' + (down ? 'atas' : 'kiri'), 'warning'); return; }

      if (this._hitsMerge(sheet, minR, maxR, minC, maxC)) { this._warnMerge(); return; }

      this.pushUndo();
      const copyCell = (src, dr, dc) => {
        const cp = JSON.parse(JSON.stringify(src || { v: '' }));
        if (cp.formula) cp.formula = this.shiftFormula(cp.formula, dr, dc);
        return cp;
      };

      if (down) {
        for (let c = minC; c <= maxC; c++) {
          const colId = sheet.kolom[c].id;
          const src = sheet.baris[srcIdx].cells[colId];
          for (let r = (single ? minR : minR + 1); r <= maxR; r++) {
            sheet.baris[r].cells[colId] = copyCell(src, r - srcIdx, 0);
          }
        }
      } else {
        const srcColId = sheet.kolom[srcIdx].id;
        for (let r = minR; r <= maxR; r++) {
          const row = sheet.baris[r];
          const src = row.cells[srcColId];
          for (let c = (single ? minC : minC + 1); c <= maxC; c++) {
            row.cells[sheet.kolom[c].id] = copyCell(src, 0, c - srcIdx);
          }
        }
      }
      for (let c = minC; c <= maxC; c++) this._growCol(sheet, c);
      Storage.save(); this.render();
      if (App) App.toast(down ? '⬇️ Diisi ke bawah' : '➡️ Diisi ke kanan');
    },

    // ============ GABUNG SEL ============
    mergeCells() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const { minR, maxR, minC, maxC } = this.getSelectionRange();

      if (minR === maxR && minC === maxC) {
        if (App) App.toast('Pilih 2 sel atau lebih untuk digabung', 'error');
        return;
      }

      const fz = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;
      if (fz > 0 && minC < fz && maxC >= fz) {
        if (App) App.toast('Gabung sel tidak boleh melintasi batas kolom beku', 'warning');
        return;
      }

      // Seperti Excel: hanya isi sel kiri-atas yang dipertahankan. Beri peringatan kalau ada data lain.
      let others = 0;
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          if (r === minR && c === minC) continue;
          const cell = sheet.baris[r] && sheet.baris[r].cells[sheet.kolom[c].id];
          if (!this.isEmptyCell(cell)) others++;
        }
      }

      const doMerge = () => {
        const s = this.getSheet();
        this.pushUndo();
        if (!s.merges) s.merges = [];

        s.merges = s.merges.filter(m =>
          (m.e.r < minR || m.s.r > maxR || m.e.c < minC || m.s.c > maxC)
        );
        s.merges.push({ s: { r: minR, c: minC }, e: { r: maxR, c: maxC } });

        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            if (r === minR && c === minC) continue;
            const colId = s.kolom[c].id;
            if (s.baris[r] && s.baris[r].cells[colId]) {
              s.baris[r].cells[colId] = { v: '' };
            }
          }
        }

        S.selStart = { r: minR, c: minC };
        S.selEnd = { r: maxR, c: maxC };
        Storage.save();
        this.render();
        if (App) App.closeModals();
      };

      if (others > 0 && App && App.promptConfirm) {
        App.promptConfirm({
          title: 'Gabung Sel',
          msg: `Hanya isi sel kiri-atas yang dipertahankan. ${others} sel lain berisi data dan akan dikosongkan. Lanjutkan?`,
          okText: 'Gabung', danger: false,
          onOk: doMerge
        });
      } else {
        doMerge();
      }
    },

    unmergeCells() {
      const sheet = this.getSheet(); if (!sheet || !sheet.merges) return;
      const App = global.Stokku.App;
      const { minR, maxR, minC, maxC } = this.getSelectionRange();

      const initialLength = sheet.merges.length;
      const kept = sheet.merges.filter(m =>
        (m.e.r < minR || m.s.r > maxR || m.e.c < minC || m.s.c > maxC)
      );

      if (kept.length !== initialLength) {
        // Seperti Excel/WPS: setelah dipisah, seluruh area bekas gabungan tetap terblok
        S.selStart = { r: minR, c: minC };
        S.selEnd = { r: maxR, c: maxC };
        this.pushUndo();
        sheet.merges = kept;
        Storage.save();
        this.render();
        if (App) App.toast('Sel dipisah');
      } else {
        if (App) App.toast('Tidak ada sel yang digabung di area ini', 'warning');
      }
      if (App) App.closeModals();
    },

    // Satu tombol: pisah kalau yang dipilih tepat satu sel gabungan, selain itu gabung
    toggleMerge() {
      const sheet = this.getSheet(); if (!sheet) return;
      const rg = this.getSelectionRange();
      const isOneMerge = (sheet.merges || []).some(m =>
        m.s.r === rg.minR && m.e.r === rg.maxR && m.s.c === rg.minC && m.e.c === rg.maxC);
      if (isOneMerge) this.unmergeCells(); else this.mergeCells();
    },

    // ============ FORMAT & FREEZE ============
    applyFormat(prop, val) {
      const sheet = this.getSheet(); if (!sheet) return;
      // Garis memakai model per sisi sel (grid-extra.js): border / borderColor / borderWidth
      if ((prop === 'border' || prop === 'borderColor' || prop === 'borderWidth') && this.applyBorders) {
        this.applyBorders(prop, val);
        return;
      }
      this.pushUndo();
      const { minR, maxR, minC, maxC } = this.getSelectionRange();

      // Keadaan sel pertama jadi acuan untuk semua sel (seperti Excel), bukan toggle per sel
      const firstCell = (sheet.baris[minR] && sheet.baris[minR].cells[sheet.kolom[minC].id]) || {};
      const fc = Object.assign({}, firstCell.format || {});
      // Bungkus teks saat ini (sel berisi baris baru dianggap sudah membungkus)
      const curWrap = fc.wrapText === true ||
        (fc.wrapText === undefined && String(firstCell.v == null ? '' : firstCell.v).indexOf('\n') !== -1);

      const boolKeys = { bold: 'bold', italic: 'italic', underline: 'underline', wrap: 'wrapText' };
      const valKeys = { align: 'align', color: 'color', num: 'numFormat', bg: 'bgColor' };

      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const colId = sheet.kolom[c].id;
          if (!sheet.baris[r].cells[colId]) sheet.baris[r].cells[colId] = { v: '' };
          const cell = sheet.baris[r].cells[colId];

          if (prop === 'clear') { delete cell.format; continue; }
          if (!cell.format) cell.format = {};
          const f = cell.format;

          if (prop === 'wrap') {
            f.wrapText = !curWrap;          // eksplisit true/false supaya bisa dimatikan
          }
          else if (boolKeys[prop]) {
            const k = boolKeys[prop];
            if (fc[k]) delete f[k]; else f[k] = true;
          }
          else if (prop === 'fontFamily') {
            if (!val) delete f.fontFamily; else f.fontFamily = val;
          }
          else if (prop === 'align-top' || prop === 'align-middle') {
            const v = prop === 'align-top' ? 'top' : 'middle';
            if (fc.alignVertical === v) delete f.alignVertical; else f.alignVertical = v;
          }
          else if (valKeys[prop]) {
            const k = valKeys[prop];
            if (fc[k] === val) delete f[k]; else f[k] = val;
          }
          else if (prop === 'size') {
            const sv = parseInt(val);
            if (isNaN(sv) || fc.fontSize === sv) delete f.fontSize; else f.fontSize = sv;
          }
          else if (prop === 'border') {
            if (val === 'clear') delete f.border; else f.border = val;
          }
        }
      }
      Storage.save(); this.render();
      this.updateFormatModalState();
    },

    toggleFreeze() {
      const sheet = this.getSheet();
      if (!sheet) return;
      if (!sheet.view) sheet.view = {};
      if (!sheet.view.freeze) sheet.view.freeze = { cols: 0 };
      const minC = Math.min(S.selStart.c, S.selEnd.c);

      if (sheet.view.freeze.cols === minC && minC > 0) {
        sheet.view.freeze.cols = 0;
        if (global.Stokku.App) global.Stokku.App.toast('Freeze dibuka');
      } else if (minC === 0) {
        if (sheet.view.freeze.cols > 0) {
          sheet.view.freeze.cols = 0;
          if (global.Stokku.App) global.Stokku.App.toast('Freeze dibuka');
        } else if (global.Stokku.App) {
          global.Stokku.App.toast('Pilih kolom SETELAH kolom yang mau dibekukan (mis. kolom B untuk membekukan A)');
          return;
        }
      } else {
        sheet.view.freeze.cols = minC;
        if (global.Stokku.App) global.Stokku.App.toast(`❄️ ${minC} kolom pertama dibekukan: tetap di tempat saat digulir ke kanan`);
      }
      Storage.save(); this.render();
    },

    // ============ BARIS & KOLOM ============
    addRow() {
      const sheet = this.getSheet(); if (!sheet) return;
      this.pushUndo();
      const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
      sheet.baris.push({ id: Storage.uid('r'), cells });
      Storage.save(); this.render();
      setTimeout(() => { const gm = document.querySelector('#gridMain'); if (gm) gm.scrollTop = 99999; }, 50);
    },

    addCol() {
      const sheet = this.getSheet(); if (!sheet) return;
      if (sheet.kolom.length >= MAX_COLS) return global.Stokku.App.toast('Maksimal 50 kolom', 'error');
      this.pushUndo();
      const newCol = { id: Storage.uid('c'), label: '', width: 120 };
      sheet.kolom.push(newCol);
      sheet.baris.forEach(r => r.cells[newCol.id] = { v: '' });
      Storage.save(); this.render();
    },

    insertColAt(idx) {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      if (sheet.kolom.length >= MAX_COLS) { if (App) App.toast('Maksimal 50 kolom', 'error'); return; }
      this.pushUndo();
      const newCol = { id: Storage.uid('c'), label: '', width: 120 };
      sheet.kolom.splice(idx, 0, newCol);
      global.Stokku.Formula.adjustFile(sheet, 'insertCol', idx);
      this.adjustMerges(sheet, 'col', 'insert', idx);
      this._adjustFreeze(sheet, 'insert', idx);
      sheet.baris.forEach(r => r.cells[newCol.id] = { v: '' });
      Storage.save(); this.render();
    },

    // ============ MENU LAINNYA ============
    openMoreMenu() {
      const sheet = this.getSheet();
      if (!sheet) return;
      const App = global.Stokku.App;

      document.querySelector('#gmInsertRow').onclick = () => {
        if (App) App.closeModals();
        const { minR } = this.getSelectionRange();
        this.pushUndo();
        const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
        sheet.baris.splice(minR, 0, { id: Storage.uid('r'), cells });
        global.Stokku.Formula.adjustFile(sheet, 'insertRow', minR);
        this.adjustMerges(sheet, 'row', 'insert', minR);
        if (this._adjustFreezeRows) this._adjustFreezeRows(sheet, 'insert', minR);
        Storage.save(); this.render();
      };

      document.querySelector('#gmInsertCol').onclick = () => {
        if (App) App.closeModals();
        if (sheet.kolom.length >= MAX_COLS) return App.toast('Maksimal 50 kolom', 'error');
        const { minC } = this.getSelectionRange();
        this.pushUndo();
        const newCol = { id: Storage.uid('c'), label: '', width: 120 };
        sheet.kolom.splice(minC, 0, newCol);
        global.Stokku.Formula.adjustFile(sheet, 'insertCol', minC);
        this.adjustMerges(sheet, 'col', 'insert', minC);
        this._adjustFreeze(sheet, 'insert', minC);
        sheet.baris.forEach(r => r.cells[newCol.id] = { v: '' });
        Storage.save(); this.render();
      };

      // Hapus SELURUH baris/kolom yang terpilih (bukan hanya satu)
      document.querySelector('#gmDelRow').onclick = () => {
        if (App) App.closeModals();
        const { minR, maxR, minC } = this.getSelectionRange();
        const count = maxR - minR + 1;
        if (sheet.baris.length - count < 1) return App.toast('Minimal 1 baris', 'error');
        this.pushUndo();
        for (let r = maxR; r >= minR; r--) {
          sheet.baris.splice(r, 1);
          global.Stokku.Formula.adjustFile(sheet, 'deleteRow', r);
          this.adjustMerges(sheet, 'row', 'delete', r);
          if (this._adjustFreezeRows) this._adjustFreezeRows(sheet, 'delete', r);
        }
        S.selStart = { r: Math.min(minR, sheet.baris.length - 1), c: minC };
        S.selEnd = { ...S.selStart };
        Storage.save(); this.render();
      };

      document.querySelector('#gmDelCol').onclick = () => {
        if (App) App.closeModals();
        const { minR, minC, maxC } = this.getSelectionRange();
        const count = maxC - minC + 1;
        if (sheet.kolom.length - count < 1) return App.toast('Minimal 1 kolom', 'error');
        this.pushUndo();
        for (let c = maxC; c >= minC; c--) {
          const colId = sheet.kolom[c].id;
          sheet.baris.forEach(r => delete r.cells[colId]);
          sheet.kolom.splice(c, 1);
          global.Stokku.Formula.adjustFile(sheet, 'deleteCol', c);
          this.adjustMerges(sheet, 'col', 'delete', c);
          this._adjustFreeze(sheet, 'delete', c);
        }
        S.selStart = { r: minR, c: Math.min(minC, sheet.kolom.length - 1) };
        S.selEnd = { ...S.selStart };
        Storage.save(); this.render();
      };

      document.querySelector('#gmClearCell').onclick = () => {
        if (App) App.closeModals();
        this.clearSelection();
      };

      document.querySelector('#gmInsCellRight').onclick = () => {
        if (App) App.closeModals();
        if (this._hitsMerge(sheet, S.selStart.r, S.selStart.r, S.selStart.c, sheet.kolom.length - 1)) return this._warnMerge();
        this.pushUndo();
        for (let c = sheet.kolom.length - 2; c >= S.selStart.c; c--) {
          sheet.baris[S.selStart.r].cells[sheet.kolom[c + 1].id] = sheet.baris[S.selStart.r].cells[sheet.kolom[c].id] || { v: '' };
        }
        sheet.baris[S.selStart.r].cells[sheet.kolom[S.selStart.c].id] = { v: '' };
        Storage.save(); this.render();
      };

      document.querySelector('#gmInsCellDown').onclick = () => {
        if (App) App.closeModals();
        if (this._hitsMerge(sheet, S.selStart.r, sheet.baris.length, S.selStart.c, S.selStart.c)) return this._warnMerge();
        this.pushUndo();
        const colId = sheet.kolom[S.selStart.c].id;
        // Tambah baris baru hanya kalau sel paling bawah di kolom ini terisi
        const lastCell = sheet.baris[sheet.baris.length - 1].cells[colId];
        const lastFilled = lastCell && ((lastCell.v !== '' && lastCell.v != null) || lastCell.formula);
        if (lastFilled) {
          const cells = {}; sheet.kolom.forEach(k => cells[k.id] = { v: '' });
          sheet.baris.push({ id: Storage.uid('r'), cells });
        }
        for (let r = sheet.baris.length - 2; r >= S.selStart.r; r--) {
          sheet.baris[r + 1].cells[colId] = sheet.baris[r].cells[colId] || { v: '' };
        }
        sheet.baris[S.selStart.r].cells[colId] = { v: '' };
        Storage.save(); this.render();
      };

      document.querySelector('#gmDelCellLeft').onclick = () => {
        if (App) App.closeModals();
        if (this._hitsMerge(sheet, S.selStart.r, S.selStart.r, S.selStart.c, sheet.kolom.length - 1)) return this._warnMerge();
        this.pushUndo();
        for (let c = S.selStart.c; c < sheet.kolom.length - 1; c++) {
          sheet.baris[S.selStart.r].cells[sheet.kolom[c].id] = sheet.baris[S.selStart.r].cells[sheet.kolom[c + 1].id] || { v: '' };
        }
        sheet.baris[S.selStart.r].cells[sheet.kolom[sheet.kolom.length - 1].id] = { v: '' };
        Storage.save(); this.render();
      };

      document.querySelector('#gmDelCellUp').onclick = () => {
        if (App) App.closeModals();
        if (this._hitsMerge(sheet, S.selStart.r, sheet.baris.length, S.selStart.c, S.selStart.c)) return this._warnMerge();
        this.pushUndo();
        for (let r = S.selStart.r; r < sheet.baris.length - 1; r++) {
          sheet.baris[r].cells[sheet.kolom[S.selStart.c].id] = sheet.baris[r + 1].cells[sheet.kolom[S.selStart.c].id] || { v: '' };
        }
        sheet.baris[sheet.baris.length - 1].cells[sheet.kolom[S.selStart.c].id] = { v: '' };
        Storage.save(); this.render();
      };

      document.querySelector('#gmFreeze').onclick = () => {
        if (App) App.closeModals(); this.toggleFreeze();
      };

      if (App) App.openModal('modalGridMenu');
    },

    // ============ SORTIR ============
    // Urutkan dari seleksi: kalau yang diblok beberapa baris (bukan seluruh kolom), hanya baris itu
    // yang diurutkan (seluruh baris ikut pindah); selain itu seluruh sheet. Kunci = kolom paling kiri seleksi.
    sortSelection(dir) {
      const sheet = this.getSheet(); if (!sheet) return;
      const rg = this.getSelectionRange();
      const col = sheet.kolom[rg.minC];
      if (!col) return;
      const whole = rg.minR === 0 && rg.maxR === sheet.baris.length - 1;
      if (rg.maxR > rg.minR && !whole) this.sortByColumn(col, dir, rg.minR, rg.maxR);
      else this.sortByColumn(col, dir);
    },

    // Urutkan baris berdasarkan satu kolom. Baris kosong SELALU di bawah.
    sortByColumn(col, dir, rowFrom, rowTo) {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const from = rowFrom == null ? 0 : rowFrom;
      const to = rowTo == null ? sheet.baris.length - 1 : rowTo;

      if (sheet.merges && sheet.merges.some(m => !(m.e.r < from || m.s.r > to))) {
        if (App) App.toast('Pisahkan sel yang digabung dulu sebelum menyortir', 'warning');
        return;
      }

      this.pushUndo();
      if (!sheet.view) sheet.view = {};
      if (!sheet.view.originalOrder) sheet.view.originalOrder = sheet.baris.map(b => b.id);

      const colIdx = sheet.kolom.findIndex(k => k.id === col.id);
      const keyed = sheet.baris.slice(from, to + 1).map((row, k) => {
        const i = from + k;
        const cell = row.cells[col.id] || { v: '' };
        const v = cell.formula
          ? global.Stokku.Formula.evaluate(cell.formula, i, colIdx, sheet).val
          : cell.v;
        return { row, i, v };
      });

      const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';
      const mul = dir === 'asc' ? 1 : -1;

      keyed.sort((a, b) => {
        const ba = isBlank(a.v), bb = isBlank(b.v);
        if (ba || bb) {
          if (ba && bb) return a.i - b.i;
          return ba ? 1 : -1;               // kosong selalu terakhir
        }
        const na = isNumeric(a.v), nb = isNumeric(b.v);
        if (na && nb) {
          const d = Number(a.v) - Number(b.v);
          return d ? d * mul : a.i - b.i;
        }
        if (na !== nb) return na ? -1 : 1;  // angka dulu, baru teks
        const d = String(a.v).localeCompare(String(b.v), 'id', { numeric: true, sensitivity: 'base' });
        return d ? d * mul : a.i - b.i;
      });

      const newRows = sheet.baris.slice(0, from).concat(keyed.map(k => k.row), sheet.baris.slice(to + 1));
      this.applyRowOrder(sheet, newRows);
      Storage.save(); this.render();
      const scope = (rowFrom == null) ? '' : ` (baris ${from + 1}–${to + 1})`;
      if (App) App.toast((dir === 'asc' ? 'Diurutkan A-Z / 1-9' : 'Diurutkan Z-A / 9-1') + scope);
    },

    // ============ MENU KOLOM ============
    openColMenu(colIndex) {
      const sheet = this.getSheet(); if (!sheet) return;
      const col = sheet.kolom[colIndex];
      if (!col) return;
      const App = global.Stokku.App;
      this._menuCol = colIndex;     // dipakai aksi col-* dari tombol di HTML

      document.querySelector('#cmRename').onclick = () => {
        if (App) App.closeModals();
        if (App) App.promptInput({
          title: 'Rename Kolom', label: 'Nama Kolom', value: col.label, okText: 'Simpan',
          onOk: (val) => { this.pushUndo(); col.label = val; Storage.save(); if (App) App.closeModals(); this.render(); }
        });
      };

      document.querySelector('#cmAutoFit').onclick = () => {
        if (App) App.closeModals(); this.pushUndo();
        const ctx = document.createElement('canvas').getContext('2d');
        col.fixed = false;
        col.width = this.autoFitColumn(sheet, colIndex, ctx);
        Storage.save(); this.render();
        if (App) App.toast('Lebar disesuaikan');
      };

      document.querySelector('#cmApplyFormula').onclick = () => {
        if (App) App.closeModals();
        const startRow = S.selStart.r;
        const startCell = sheet.baris[startRow] && sheet.baris[startRow].cells[col.id];
        if (!startCell || !startCell.formula) return App.toast('Pilih sel di kolom ini yang sudah ada rumusnya dulu', 'error');

        // Terapkan sampai baris data terakhir (di kolom lain), bukan sampai dasar sheet
        let lastRow = -1;
        sheet.baris.forEach((row, rIdx) => {
          sheet.kolom.forEach(k => {
            if (k.id === col.id) return;
            const cl = row.cells[k.id];
            if (cl && ((cl.v !== '' && cl.v != null) || cl.formula)) lastRow = rIdx;
          });
        });
        if (lastRow <= startRow) return App.toast('Tidak ada baris data di bawah sel ini', 'warning');

        this.pushUndo();
        const templateFormula = startCell.formula;

        for (let r = startRow + 1; r <= lastRow; r++) {
          if (!sheet.baris[r].cells[col.id]) sheet.baris[r].cells[col.id] = { v: '' };
          sheet.baris[r].cells[col.id].formula = this.shiftFormula(templateFormula, r - startRow, 0);
          sheet.baris[r].cells[col.id].v = '';
        }
        Storage.save(); this.render();
        if (App) App.toast('Rumus diterapkan ke bawah!');
      };

      document.querySelector('#cmSortAsc').onclick = () => {
        if (App) App.closeModals();
        this.sortByColumn(col, 'asc');
      };

      document.querySelector('#cmSortDesc').onclick = () => {
        if (App) App.closeModals();
        this.sortByColumn(col, 'desc');
      };

      document.querySelector('#cmSortRestore').onclick = () => {
        if (App) App.closeModals();
        if (!sheet.view || !sheet.view.originalOrder) return App.toast('Belum ada riwayat sortir', 'warning');
        if (sheet.merges && sheet.merges.length) return App.toast('Pisahkan sel yang digabung dulu', 'warning');
        this.pushUndo();
        const orderMap = new Map(sheet.view.originalOrder.map((id, idx) => [id, idx]));
        const sorted = sheet.baris.slice().sort((a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999));
        this.applyRowOrder(sheet, sorted);
        Storage.save(); this.render();
        if (App) App.toast('Kembali ke urutan awal');
      };

      document.querySelector('#cmDelete').onclick = () => {
        if (App) App.closeModals();
        // Kalau beberapa kolom sedang diblok penuh dan kolom ini termasuk, hapus semuanya
        const rg = this.getSelectionRange();
        const whole = rg.minR === 0 && rg.maxR === sheet.baris.length - 1 && colIndex >= rg.minC && colIndex <= rg.maxC;
        const from = whole ? rg.minC : colIndex;
        const to = whole ? rg.maxC : colIndex;
        const n = to - from + 1;
        if (sheet.kolom.length - n < 1) return App.toast('Minimal 1 kolom', 'error');
        const names = n === 1
          ? `kolom "${col.label || this.colLetter(from)}"`
          : `${n} kolom (${this.colLetter(from)}–${this.colLetter(to)})`;
        if (App) App.promptConfirm({
          title: 'Hapus Kolom', msg: `Hapus ${names}?`,
          onOk: () => {
            this.pushUndo();
            const idxs = [];
            for (let i = from; i <= to; i++) idxs.push(i);
            this._applyDeleteCols(sheet, idxs);
            Storage.save(); if (App) App.closeModals(); this.render();
          }
        });
      };

      if (App) App.openModal('modalColMenu');
    },

    // ============ MERAPIKAN ============
    _findTrim(sheet, r0, r1, c0, c1) {
      const clean = (s) => String(s).replace(/[ \t\u00a0]+/g, ' ').replace(/^ +| +$/gm, '');
      const out = [];
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const cell = sheet.baris[r] && sheet.baris[r].cells[sheet.kolom[c].id];
          if (!cell || cell.formula || typeof cell.v !== 'string') continue;
          const nv = clean(cell.v);
          if (nv !== cell.v) out.push([cell, nv]);
        }
      }
      return out;
    },

    _findEmptyRows(sheet) {
      const merges = sheet.merges || [];
      const out = [];
      sheet.baris.forEach((row, i) => {
        if (merges.some(m => i >= m.s.r && i <= m.e.r)) return;
        if (sheet.kolom.every(k => this.isEmptyCell(row.cells[k.id]))) out.push(i);
      });
      if (out.length >= sheet.baris.length) out.shift();   // sisakan minimal 1 baris
      return out;
    },

    _findEmptyCols(sheet) {
      const merges = sheet.merges || [];
      const out = [];
      sheet.kolom.forEach((k, ci) => {
        if (merges.some(m => ci >= m.s.c && ci <= m.e.c)) return;
        if (String(k.label || '').trim() !== '') return;
        if (sheet.baris.every(r => this.isEmptyCell(r.cells[k.id]))) out.push(ci);
      });
      if (out.length >= sheet.kolom.length) out.shift();   // sisakan minimal 1 kolom
      return out;
    },

    _applyDeleteRows(sheet, idxs) {
      idxs.slice().sort((a, b) => b - a).forEach(i => {
        sheet.baris.splice(i, 1);
        global.Stokku.Formula.adjustFile(sheet, 'deleteRow', i);
        this.adjustMerges(sheet, 'row', 'delete', i);
        if (this._adjustFreezeRows) this._adjustFreezeRows(sheet, 'delete', i);
      });
    },

    _applyDeleteCols(sheet, idxs) {
      idxs.slice().sort((a, b) => b - a).forEach(i => {
        const colId = sheet.kolom[i].id;
        sheet.baris.forEach(r => delete r.cells[colId]);
        sheet.kolom.splice(i, 1);
        global.Stokku.Formula.adjustFile(sheet, 'deleteCol', i);
        this.adjustMerges(sheet, 'col', 'delete', i);
        this._adjustFreeze(sheet, 'delete', i);
      });
      if (sheet.view && sheet.view.freeze && sheet.view.freeze.cols > sheet.kolom.length - 1) sheet.view.freeze.cols = 0;
    },

    // Pangkas spasi berlebih. Satu sel terpilih = seluruh sheet; blok = hanya blok itu.
    trimSpaces(rangeOverride) {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const rg = rangeOverride || this.getSelectionRange();
      const whole = !rangeOverride && this.rangeIsSingle(sheet, rg);
      const r0 = whole ? 0 : rg.minR, r1 = whole ? sheet.baris.length - 1 : rg.maxR;
      const c0 = whole ? 0 : rg.minC, c1 = whole ? sheet.kolom.length - 1 : rg.maxC;
      const changes = this._findTrim(sheet, r0, r1, c0, c1);
      if (changes.length === 0) { if (App) App.toast('Tidak ada spasi berlebih'); return; }
      this.pushUndo();
      changes.forEach(([cell, nv]) => { cell.v = nv; });
      Storage.save(); this.render();
      if (App) App.toast(`✂️ ${changes.length} sel dirapikan` + (whole ? ' (seluruh sheet)' : ''));
    },

    deleteEmptyRows() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const idxs = this._findEmptyRows(sheet);
      if (idxs.length === 0) { if (App) App.toast('Tidak ada baris kosong'); return; }
      this.pushUndo();
      this._applyDeleteRows(sheet, idxs);
      Storage.save(); this.render();
      if (App) App.toast(`🧹 ${idxs.length} baris kosong dihapus`);
    },

    deleteEmptyCols() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const idxs = this._findEmptyCols(sheet);
      if (idxs.length === 0) { if (App) App.toast('Tidak ada kolom kosong (tanpa judul dan isi)'); return; }
      this.pushUndo();
      this._applyDeleteCols(sheet, idxs);
      Storage.save(); this.render();
      if (App) App.toast(`🧹 ${idxs.length} kolom kosong dihapus`);
    },

    // Rapatkan isi kolom terpilih: sel kosong dibuang, isi naik ke atas (baris antar-kolom jadi tidak sejajar!)
    compactColumns() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const rg = this.getSelectionRange();
      if ((sheet.merges || []).some(m => !(m.e.c < rg.minC || m.s.c > rg.maxC))) {
        if (App) App.toast('Pisahkan sel yang digabung di kolom ini dulu', 'warning');
        return;
      }

      const plan = [];
      for (let c = rg.minC; c <= rg.maxC; c++) {
        const id = sheet.kolom[c].id;
        const filled = [];
        sheet.baris.forEach((row, i) => {
          const cell = row.cells[id];
          if (!this.isEmptyCell(cell)) filled.push({ cell, i });
        });
        if (filled.some((f, idx) => f.i !== idx)) plan.push({ id, filled });
      }
      if (plan.length === 0) { if (App) App.toast('Isi kolom sudah rapat'); return; }

      this.pushUndo();
      plan.forEach(({ id, filled }) => {
        sheet.baris.forEach((row, i) => {
          if (i < filled.length) {
            const f = filled[i];
            if (f.i !== i && f.cell.formula) f.cell.formula = this.shiftSameRowRefs(f.cell.formula, f.i + 1, i + 1);
            row.cells[id] = f.cell;
          } else {
            row.cells[id] = { v: '' };
          }
        });
      });
      Storage.save(); this.render();
      if (App) App.toast(`📏 ${plan.length} kolom dirapatkan`);
    },

    // ============ BANTUAN GABUNGAN / KOLOM BEKU ============
    _hitsMerge(sheet, r0, r1, c0, c1) {
      return (sheet.merges || []).some(m => !(m.e.r < r0 || m.s.r > r1 || m.e.c < c0 || m.s.c > c1));
    },

    _warnMerge() {
      const App = global.Stokku.App;
      if (App) App.toast('Pisahkan sel yang digabung di area ini dulu', 'warning');
    },

    // Jumlah kolom beku ikut menyesuaikan saat kolom disisipkan/dihapus di dalam area beku
    _adjustFreeze(sheet, op, idx) {
      const f = sheet.view && sheet.view.freeze;
      if (!f || !f.cols) return;
      if (idx < f.cols) f.cols += (op === 'insert' ? 1 : -1);
      if (f.cols < 0 || f.cols > sheet.kolom.length - 1) f.cols = 0;
    },

    // ============ UKURAN FONT / PADDING ASLI (diukur dari DOM) ============
    _fam() {
      if (!this._famV) {
        const c = document.querySelector('.cell');
        this._famV = (c && getComputedStyle(c).fontFamily) || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      }
      return this._famV;
    },

    _fs() {
      if (!this._fsV) {
        const c = document.querySelector('.cell');
        this._fsV = (c && parseFloat(getComputedStyle(c).fontSize)) || 13;
      }
      return this._fsV;
    },

    // Padding + garis kiri-kanan sel (td + isi sel) + sedikit cadangan
    _pad() {
      if (this._padV) return this._padV;
      const td = document.querySelector('td[data-col]');
      const cell = document.querySelector('.cell');
      if (!td || !cell) return 18;
      const h = (el) => {
        const cs = getComputedStyle(el);
        return (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) +
               (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      };
      this._padV = Math.ceil(h(td) + h(cell)) + 2;
      return this._padV;
    },

    _headFont() {
      const el = document.querySelector('.th-content');
      if (el) {
        const cs = getComputedStyle(el);
        return `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      }
      return 'bold 12px ' + this._fam();
    },

    _measure(str, fmt) {
      const ctx = this._canvasCtx();
      ctx.font = this._fontFor(fmt || {});
      return ctx.measureText(String(str)).width;
    },

    // ============ LEBAR KOLOM OTOMATIS ============
    _canvasCtx() {
      if (!this._ctx2d) this._ctx2d = document.createElement('canvas').getContext('2d');
      return this._ctx2d;
    },

    // Lebar kolom ikut membesar kalau teks tidak muat (tidak pernah mengecil, dan dilewati
    // untuk kolom yang lebarnya diatur manual dengan menyeret batas kolom).
    _growCol(sheet, ci) {
      const col = sheet && sheet.kolom[ci];
      if (!col || col.fixed) return false;
      const w = this.autoFitColumn(sheet, ci, this._canvasCtx(), { grow: true });
      if (w > (col.width || 120)) { col.width = w; return true; }
      return false;
    },

    _fontFor(fmt) {
      const fam = fmt.fontFamily || this._fam();
      const size = parseInt(fmt.fontSize, 10) || this._fs();
      return `${fmt.italic ? 'italic ' : ''}${fmt.bold ? 'bold ' : ''}${size}px ${fam}`;
    },

    // opts.grow = dipakai saat mengetik: sel yang teksnya bisa meluber ke sel kosong tidak memaksa
    // kolom melebar. Tanpa opts (tombol Rapikan / Auto-Fit) = pas dengan teks terpanjang.
    // Sel gabungan tidak ikut menentukan lebar kolom (seperti Excel).
    autoFitColumn(sheet, ci, ctx, opts) {
      const col = sheet.kolom[ci];
      const grow = !!(opts && opts.grow);
      const pad = this._pad();
      const allMerges = sheet.merges || [];
      const mAny = (r, c) => allMerges.find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
      const freezeCols = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;

      ctx.font = this._headFont();
      let maxW = Math.max(
        ctx.measureText(String(col.label || '')).width,
        ctx.measureText(this.colLetter(ci)).width
      );

      const WRAP_CAP = 320;                  // sel yang membungkus: lebar satu baris dibatasi, sisanya dibungkus
      sheet.baris.forEach((row, rIdx) => {
        if (opts && opts.rows && (rIdx < opts.rows[0] || rIdx > opts.rows[1])) return;   // hanya baris terpilih
        const cell = row.cells[col.id];
        if (!cell) return;
        const fmt = cell.format || {};
        if (mAny(rIdx, ci)) return;          // sel gabungan (lebar maupun tinggi) tidak menentukan lebar kolom
        let val = cell.formula ? global.Stokku.Formula.evaluate(cell.formula, rIdx, ci, sheet).val : cell.v;
        if (val == null || val === '') return;
        // Saat mengetik, sel yang membungkus tidak melebarkan kolom. Saat merapikan (Auto-Fit) ikut diukur
        // seperti Excel: selebar baris terpanjangnya (maks. WRAP_CAP), supaya tidak terpecah per huruf.
        const isWrap = !!this._effFmt(fmt, val).wrapText;
        if (grow && isWrap) return;
        const wasNum = isNumeric(val);
        if (fmt.numFormat && wasNum) val = this.formatValue(val, fmt.numFormat);
        if (grow && !wasNum) {
          const sp = this._spillInfo(sheet, rIdx, ci, val, fmt, freezeCols, mAny);
          if (sp && sp.full) return;          // cukup meluber ke sel kosong di sampingnya
        }
        ctx.font = this._fontFor(fmt);
        String(val).split('\n').forEach(line => {
          const w = Math.min(ctx.measureText(line).width, isWrap ? WRAP_CAP : Infinity);
          if (w > maxW) maxW = w;
        });
      });
      return Math.min(500, Math.max(36, Math.ceil(maxW) + pad));
    },

    autoFitAll() {
      const sheet = this.getSheet(); if (!sheet) return;
      this.pushUndo();
      const ctx = document.createElement('canvas').getContext('2d');
      sheet.kolom.forEach((k, ci) => { k.fixed = false; k.width = this.autoFitColumn(sheet, ci, ctx); });
      Storage.save(); this.render();
      if (global.Stokku.App) global.Stokku.App.toast('↔️ Lebar semua kolom disesuaikan');
    },

    // Rapikan Semua: pangkas spasi + hapus baris/kolom kosong + lebar otomatis (satu langkah undo)
    tidyAll() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const trims = this._findTrim(sheet, 0, sheet.baris.length - 1, 0, sheet.kolom.length - 1);
      const rows = this._findEmptyRows(sheet);
      this.pushUndo();
      trims.forEach(([cell, nv]) => { cell.v = nv; });
      this._applyDeleteRows(sheet, rows);
      const cols = this._findEmptyCols(sheet);
      this._applyDeleteCols(sheet, cols);
      const ctx = document.createElement('canvas').getContext('2d');
      sheet.kolom.forEach((k, ci) => { k.fixed = false; k.width = this.autoFitColumn(sheet, ci, ctx); });
      Storage.save(); this.render();
      if (App) App.toast(`✨ Dirapikan: ${trims.length} sel, ${rows.length} baris & ${cols.length} kolom kosong dihapus`);
    },

    // ============ CLIPBOARD / COPY-PASTE ============
    async copySelection() {
      const sheet = this.getSheet();
      if (!sheet) return;

      const { minR, maxR, minC, maxC } = this.getSelectionRange();

      const rows = [];
      const cellData = [];
      for (let r = minR; r <= maxR; r++) {
        const rowVals = [];
        const rowCells = [];
        for (let c = minC; c <= maxC; c++) {
          const colId = sheet.kolom[c].id;
          const cell = (sheet.baris[r] && sheet.baris[r].cells[colId]) || { v: '' };
          let val = cell.v;
          if (cell.formula) {
            val = global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val;
          }
          rowVals.push(String(val == null ? '' : val));
          rowCells.push(JSON.parse(JSON.stringify(cell)));
        }
        rows.push(rowVals.join('\t'));
        cellData.push(rowCells);
      }

      const tsv = rows.join('\n');
      window._stokkuClipboard = { tsv: tsv, cellData: cellData, srcR: minR, srcC: minC, isCut: false };

      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(tsv);
          if (global.Stokku.App) global.Stokku.App.toast('✅ Tersalin (' + (maxR - minR + 1) + '×' + (maxC - minC + 1) + ')', 'success');
        } else {
          if (global.Stokku.App) global.Stokku.App.toast('⚠️ Disimpan di buffer internal', 'warning');
        }
      } catch (e) {
        if (global.Stokku.App) global.Stokku.App.toast('⚠️ Disimpan di buffer internal', 'warning');
      }
    },

    async cutSelection() {
      await this.copySelection();
      if (window._stokkuClipboard) window._stokkuClipboard.isCut = true; // pindah: rumus tidak digeser
      this.clearSelection();
    },

    // Kosongkan isi sel, format (warna, tebal, dll.) tetap dipertahankan
    clearSelection() {
      const sheet = this.getSheet();
      if (!sheet) return;

      const { minR, maxR, minC, maxC } = this.getSelectionRange();
      this.pushUndo();

      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const colId = sheet.kolom[c].id;
          if (sheet.baris[r] && sheet.baris[r].cells[colId]) {
            const old = sheet.baris[r].cells[colId];
            const fresh = { v: '' };
            if (old.format) fresh.format = old.format;
            sheet.baris[r].cells[colId] = fresh;
          }
        }
      }

      Storage.save();
      this.render();
      if (global.Stokku.App) global.Stokku.App.toast('🗑 Sel dikosongkan', 'success');
    },

    async pasteFromClipboard() {
      let text = null;

      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          text = await navigator.clipboard.readText();
        }
      } catch (e) { /* diabaikan */ }

      if (text && window._stokkuClipboard && window._stokkuClipboard.tsv === text) {
        this.pasteFromBuffer();
        return;
      }

      if (text) {
        this.pasteFromText(text);
        return;
      }

      if (window._stokkuClipboard && window._stokkuClipboard.cellData) {
        this.pasteFromBuffer();
        return;
      }

      if (global.Stokku.App) global.Stokku.App.toast('❌ Clipboard kosong', 'error');
    },

    pasteFromBuffer() {
      const clip = window._stokkuClipboard;
      if (!clip || !clip.cellData) return;

      const sheet = this.getSheet();
      if (!sheet) return;

      const range = this.getSelectionRange();
      const { minR, minC } = range;
      const rows = clip.cellData.length;
      const cols = (clip.cellData[0] && clip.cellData[0].length) || 0;
      if (rows === 0 || cols === 0) return;

      // Seperti Excel: kalau area tujuan kelipatan ukuran salinan, isi berulang
      // (mis. 1 sel disalin lalu satu kolom diblok -> seluruh kolom terisi).
      const h = range.maxR - range.minR + 1;
      const w = range.maxC - range.minC + 1;
      const repR = (h > rows && h % rows === 0) ? h / rows : 1;
      const repC = (w > cols && w % cols === 0) ? w / cols : 1;
      const totR = rows * repR;
      const totC = Math.min(cols * repC, MAX_COLS - minC);
      if (totC <= 0) {
        if (global.Stokku.App) global.Stokku.App.toast('Melewati batas 50 kolom', 'error');
        return;
      }

      if (this._hitsMerge(sheet, minR, minR + totR - 1, minC, minC + totC - 1)) { this._warnMerge(); return; }
      this.pushUndo();

      while (sheet.baris.length < minR + totR) {
        const cells = {};
        sheet.kolom.forEach(k => cells[k.id] = { v: '' });
        sheet.baris.push({ id: Storage.uid('r'), cells });
      }
      while (sheet.kolom.length < minC + totC) {
        const newCol = { id: Storage.uid('c'), label: '', width: 120 };
        sheet.kolom.push(newCol);
        sheet.baris.forEach(r => r.cells[newCol.id] = { v: '' });
      }

      for (let i = 0; i < totR; i++) {
        for (let j = 0; j < totC; j++) {
          const tr = minR + i, tc = minC + j;
          const colId = sheet.kolom[tc].id;
          const copy = JSON.parse(JSON.stringify(clip.cellData[i % rows][j % cols]));
          // Salin: referensi relatif digeser (seperti Excel). Potong+tempel: rumus apa adanya.
          if (copy.formula && !clip.isCut) {
            const srcR = (clip.srcR || 0) + (i % rows);
            const srcC = (clip.srcC || 0) + (j % cols);
            copy.formula = this.shiftFormula(copy.formula, tr - srcR, tc - srcC);
          }
          sheet.baris[tr].cells[colId] = copy;
        }
      }

      for (let j = 0; j < totC; j++) this._growCol(sheet, minC + j);
      S.selStart = { r: minR, c: minC };
      S.selEnd = { r: minR + totR - 1, c: minC + totC - 1 };
      Storage.save();
      this.render();
      if (global.Stokku.App) global.Stokku.App.toast('✅ Ditempel (' + totR + '×' + totC + ')', 'success');
    },

    // Tempel hanya nilainya (tanpa rumus dan format)
    async pasteValuesOnly() {
      let text = null;
      try {
        if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText();
      } catch (e) { /* diabaikan */ }
      if (!text && window._stokkuClipboard) text = window._stokkuClipboard.tsv;
      if (!text) {
        if (global.Stokku.App) global.Stokku.App.toast('❌ Clipboard kosong', 'error');
        return;
      }
      this.pasteFromText(text, true);
    },

    // Parser teks tempel: mendukung tanda kutip dan baris baru di dalam sel
    parseDelimited(text, sep) {
      const rows = [];
      let row = [], cur = '', inQ = false, i = 0;
      const n = text.length;
      while (i < n) {
        const ch = text[i];
        if (inQ) {
          if (ch === '"') {
            if (text[i + 1] === '"') { cur += '"'; i += 2; continue; }
            inQ = false; i++; continue;
          }
          cur += ch; i++; continue;
        }
        if (sep && ch === '"' && cur === '') { inQ = true; i++; continue; }
        if (sep && ch === sep) { row.push(cur); cur = ''; i++; continue; }
        if (ch === '\r') { i++; continue; }
        if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; i++; continue; }
        cur += ch; i++;
      }
      row.push(cur);
      rows.push(row);
      while (rows.length > 1) {
        const l = rows[rows.length - 1];
        if (l.length === 1 && l[0] === '') rows.pop(); else break;
      }
      return rows;
    },

    pasteFromText(text, valuesOnly) {
      if (!text || typeof text !== 'string') return;

      // Tab = tabel dari Excel/Sheets. Koma hanya dianggap pemisah kalau jelas berbentuk CSV
      // (beberapa baris dengan jumlah koma sama). Teks biasa yang berkoma TIDAK dipecah.
      let sep = null;
      if (valuesOnly || text.indexOf('\t') !== -1) {
        sep = '\t';
      } else {
        const ls = text.split(/\r?\n/).filter(l => l !== '');
        if (ls.length >= 2) {
          const cnt = ls.map(l => (l.match(/,/g) || []).length);
          if (cnt[0] > 0 && cnt.every(x => x === cnt[0])) sep = ',';
        }
      }

      const parsed = this.parseDelimited(text, sep);
      if (parsed.length === 0) return;

      const rows = parsed.length;
      let cols = 0;
      parsed.forEach(r => { if (r.length > cols) cols = r.length; });

      const sheet = this.getSheet();
      if (!sheet) return;

      const { minR, minC } = this.getSelectionRange();
      cols = Math.min(cols, MAX_COLS - minC);
      if (cols <= 0) {
        if (global.Stokku.App) global.Stokku.App.toast('Melewati batas 50 kolom', 'error');
        return;
      }

      if (this._hitsMerge(sheet, minR, minR + rows - 1, minC, minC + cols - 1)) { this._warnMerge(); return; }
      this.pushUndo();

      while (sheet.baris.length < minR + rows) {
        const cells = {};
        sheet.kolom.forEach(k => cells[k.id] = { v: '' });
        sheet.baris.push({ id: Storage.uid('r'), cells });
      }
      while (sheet.kolom.length < minC + cols) {
        const newCol = { id: Storage.uid('c'), label: '', width: 120 };
        sheet.kolom.push(newCol);
        sheet.baris.forEach(r => r.cells[newCol.id] = { v: '' });
      }

      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          const tr = minR + i, tc = minC + j;
          const colId = sheet.kolom[tc].id;
          const val = parsed[i][j] !== undefined ? parsed[i][j] : '';

          const old = sheet.baris[tr].cells[colId];
          const fresh = (!valuesOnly && typeof val === 'string' && val.startsWith('='))
            ? { formula: val, v: '' }
            : { v: String(val) };
          // Teks tempel tidak menghapus format sel tujuan
          if (old && old.format) fresh.format = old.format;
          if (typeof val === 'string' && val.indexOf('\n') !== -1 && !(fresh.format && fresh.format.wrapText)) {
            fresh.format = Object.assign({}, fresh.format, { wrapText: true });   // teks berbaris banyak tampil utuh
          }
          sheet.baris[tr].cells[colId] = fresh;
        }
      }

      for (let j = 0; j < cols; j++) this._growCol(sheet, minC + j);
      S.selStart = { r: minR, c: minC };
      S.selEnd = { r: minR + rows - 1, c: minC + cols - 1 };
      Storage.save();
      this.render();
      if (global.Stokku.App) global.Stokku.App.toast('✅ Ditempel (' + rows + '×' + cols + ')', 'success');
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
