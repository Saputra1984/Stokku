// grid-extra.js  (MUAT KEEMPAT, setelah grid-core.js, grid-ui.js, grid-data.js)
// Fitur tambahan: tinggi baris, sembunyikan/tampilkan kolom, bekukan baris, filter per kolom.
// Cara kerja: core memanggil Grid.afterRender(sheet) setelah menggambar tabel; di sini DOM
// "didandani" (sembunyikan kolom/baris, atur tinggi, tempel tombol). Data disimpan di sheet.view:
//   view.hiddenCols   = [id kolom]            view.freeze = { cols, rows }
//   view.rowHeights   = { id baris: px }      view.filterOn / view.filters / view.filterHidden
// Semua perubahan lewat pushUndo() sehingga bisa di-undo.
(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;
  const Grid = global.Stokku.Grid;
  const S = Grid.S;
  Grid.V = Grid.V || {}; Grid.V.extra = '2026-12-19h';

  const baseRun = Grid.run;
  const EXT_ACTIONS = ['col-hide', 'col-show-all', 'freeze-rows', 'row-height', 'row-autofit', 'filter-toggle', 'filter-clear',
    'col-fit', 'col-tidy', 'row-tidy', 'tidy-sel', 'fit-text'];

  Object.assign(Grid, {

    // ============ UMUM ============
    _view(sheet) { if (!sheet.view) sheet.view = {}; return sheet.view; },

    _toast(msg, type) { const App = global.Stokku.App; if (App) App.toast(msg, type); },

    _ensurePositioned(el) {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    },

    _gxCss() {
      if (document.getElementById('gridExtraCss')) return;
      const st = document.createElement('style');
      st.id = 'gridExtraCss';
      st.textContent = [
        '.gx-hide{display:none !important}',
        '.gx-fon thead .th-content{padding-right:26px}',
        '.gx-rh{position:absolute;left:0;right:0;bottom:0;height:18px;z-index:14;touch-action:none;cursor:row-resize}',
        '.gx-rh::after{content:"";position:absolute;left:15%;right:15%;bottom:0;height:3px;border-radius:2px;background:var(--accent,#0a8f6a);opacity:0}',
        '.gx-rh.on::after{opacity:.85}',
        '.gx-uh{position:absolute;left:0;top:50%;transform:translateY(-50%);z-index:13;min-width:14px;height:22px;padding:0 3px;border:0;border-radius:0 5px 5px 0;background:var(--accent,#0a8f6a);color:#fff;font-size:11px;line-height:22px}',
        '.gx-fbtn{position:absolute;right:12px;bottom:3px;z-index:13;width:22px;height:20px;padding:0;border:1px solid var(--border,#ccc);border-radius:5px;background:var(--bg,#fff);color:var(--fg-muted,#666);font-size:11px;line-height:18px}',
        '.gx-fbtn.act{background:var(--accent,#0a8f6a);border-color:var(--accent,#0a8f6a);color:#fff}',
        '.gx-frz{background-color:var(--bg,#fff)}',
        '.gx-frz-last{box-shadow:0 2px 0 var(--accent,#0a8f6a)}',
        '.gx-frz-col-last{box-shadow:2px 0 0 var(--accent,#0a8f6a)}',
        '.gx-frz-col-last.gx-frz-last{box-shadow:2px 0 0 var(--accent,#0a8f6a),0 2px 0 var(--accent,#0a8f6a)}',
        '.gx-frz-last.selected,.gx-frz-last.range-selected{box-shadow:inset 0 0 0 9999px var(--cell-selected-bg,rgba(10,143,106,.12)),0 2px 0 var(--accent,#0a8f6a)}',
        '.gx-frz-col-last.selected,.gx-frz-col-last.range-selected{box-shadow:inset 0 0 0 9999px var(--cell-selected-bg,rgba(10,143,106,.12)),2px 0 0 var(--accent,#0a8f6a)}',
        '#gxFilterBack{position:fixed;left:0;top:0;right:0;bottom:0;z-index:69;background:rgba(0,0,0,.25)}',
        '#gxFilter{position:fixed;left:10px;right:10px;top:70px;max-width:420px;margin:0 auto;max-height:72vh;z-index:70;display:flex;flex-direction:column;background:var(--bg-alt,#fff);color:var(--fg,#111);border:1px solid var(--border,#ddd);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.3);overflow:hidden}',
        '#gxFilter .gx-fh{padding:12px 14px;font-weight:700;border-bottom:1px solid var(--border,#ddd)}',
        '#gxFilter .gx-ft{display:flex;gap:6px;padding:8px 10px}',
        '#gxFilter .gx-fb{flex:1;padding:8px 6px;border:1px solid var(--border,#ccc);border-radius:8px;background:var(--bg,#fff);color:var(--fg,#111);font-size:13px}',
        '#gxFilter .gx-fb.gx-ok{background:var(--accent,#0a8f6a);border-color:var(--accent,#0a8f6a);color:#fff;font-weight:700}',
        '#gxFilter .gx-fs{margin:0 10px;padding:8px 10px;border:1px solid var(--border,#ccc);border-radius:8px;background:var(--bg,#fff);color:var(--fg,#111);font-size:14px}',
        '#gxFilter .gx-fl{flex:1;min-height:60px;overflow:auto;padding:4px 10px}',
        '#gxFilter .gx-fo{display:flex;align-items:center;gap:10px;padding:9px 4px;border-bottom:1px solid var(--border,#eee)}',
        '#gxFilter .gx-fo input{width:18px;height:18px;accent-color:var(--accent,#0a8f6a)}',
        '#gxFilter .gx-fv{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '#gxFilter .gx-fc{color:var(--fg-muted,#888);font-size:12px}',
        '#gxFilter .gx-ff{display:flex;gap:6px;padding:10px;border-top:1px solid var(--border,#ddd)}'
      ].join('');
      document.head.appendChild(st);
    },

    // ============ KAIT DARI CORE ============
    // Dipanggil core setiap selesai menggambar tabel.
    afterRender(sheet) {
      this._gxCss();
      const box = document.querySelector('#gridContainer');
      const table = box && box.querySelector('table.grid-table');
      if (!table) return;
      const view = sheet.view || {};
      const z = this.getZoom();
      const hidden = new Set(view.hiddenCols || []);
      const fHidden = new Set(view.filterHidden || []);
      const freeze = view.freeze || {};
      const frozenCols = freeze.cols || 0;
      const frozenRows = freeze.rows || 0;
      table.classList.toggle('gx-fon', !!view.filterOn);        // ruang untuk tombol filter di judul kolom
      const ths = Array.from(table.querySelectorAll('thead th')).filter(th => th.querySelector('.th-content'));
      const colOf = (th) => parseInt(th.querySelector('.th-content').dataset.col, 10);

      // --- 1. kolom tersembunyi (+ posisi kiri kolom beku dihitung ulang) ---
      if (hidden.size) {
        const lefts = {};
        let left = 80;
        sheet.kolom.forEach((k, i) => {
          if (i >= frozenCols || hidden.has(k.id)) return;
          lefts[i] = left;
          left += (k.width || 120);
        });
        ths.forEach(th => {
          const i = colOf(th);
          const k = sheet.kolom[i];
          if (!k) return;
          if (hidden.has(k.id)) th.classList.add('gx-hide');
          else if (lefts[i] !== undefined) th.style.left = lefts[i] + 'px';
        });
        table.querySelectorAll('td[data-col]').forEach(td => {
          const i = parseInt(td.dataset.col, 10);
          const k = sheet.kolom[i];
          if (!k) return;
          if (hidden.has(k.id)) td.classList.add('gx-hide');
          else if (lefts[i] !== undefined) td.style.left = lefts[i] + 'px';
        });
        // tombol kecil di tepi kiri kolom yang didahului kolom tersembunyi: ketuk = tampilkan
        ths.forEach(th => {
          if (th.classList.contains('gx-hide')) return;
          const i = colOf(th);
          const run = [];
          for (let j = i - 1; j >= 0 && sheet.kolom[j] && hidden.has(sheet.kolom[j].id); j--) run.push(sheet.kolom[j].id);
          if (!run.length) return;
          this._ensurePositioned(th);
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'gx-uh'; b.textContent = '‹›';
          b.title = 'Tampilkan kolom tersembunyi';
          b.addEventListener('pointerdown', (e) => e.stopPropagation());
          b.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); this.showCols(run); });
          th.appendChild(b);
        });
      }

      // garis penanda di tepi kanan kolom beku (supaya terlihat bahwa freeze aktif)
      if (frozenCols > 0) {
        let lastC = -1;
        for (let i = 0; i < Math.min(frozenCols, sheet.kolom.length); i++) if (!hidden.has(sheet.kolom[i].id)) lastC = i;
        if (lastC >= 0) {
          table.querySelectorAll('td[data-col="' + lastC + '"]').forEach(td => td.classList.add('gx-frz-col-last'));
          ths.forEach(th => { if (colOf(th) === lastC) th.classList.add('gx-frz-col-last'); });
        }
      }

      // --- 2. baris: tersaring, tinggi manual, pegangan tinggi, baris beku ---
      const heights = view.rowHeights || {};
      const vp = this._vpad(table);
      const trs = table.tBodies[0] ? Array.from(table.tBodies[0].rows) : [];
      const frozen = [];
      trs.forEach(tr => {
        const head = tr.querySelector('td[data-rowhead]');
        if (!head) return;
        const r = parseInt(head.dataset.rowhead, 10);
        const row = sheet.baris[r];
        if (!row) return;
        if (fHidden.has(row.id)) { tr.classList.add('gx-hide'); return; }
        if (heights[row.id]) this._setRowH(tr, heights[row.id], vp);
        const hd = document.createElement('div');
        hd.className = 'gx-rh'; hd.dataset.r = String(r);
        head.appendChild(hd);
        this._bindRowHandle(hd, tr, r);
        if (r < frozenRows) frozen.push(tr);
      });

      if (frozen.length) {
        let top = table.tHead ? table.tHead.getBoundingClientRect().height / z : 0;
        frozen.forEach((tr, n) => {
          const h = tr.getBoundingClientRect().height / z;
          Array.from(tr.cells).forEach(td => {
            const stickyX = getComputedStyle(td).position === 'sticky';
            td.style.position = 'sticky';
            td.style.top = top + 'px';
            td.style.zIndex = stickyX ? '12' : '9';
            td.classList.add('gx-frz');
            if (n === frozen.length - 1) td.classList.add('gx-frz-last');
          });
          top += h;
        });
      }

      // --- 3. tombol filter di judul kolom ---
      if (view.filterOn) {
        const filters = view.filters || {};
        ths.forEach(th => {
          if (th.classList.contains('gx-hide')) return;
          const i = colOf(th);
          const k = sheet.kolom[i];
          if (!k) return;
          this._ensurePositioned(th);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'gx-fbtn' + (filters[k.id] ? ' act' : '');
          b.textContent = '▾';
          b.title = 'Filter kolom';
          b.addEventListener('pointerdown', (e) => e.stopPropagation());
          b.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); this._openFilter(i); });
          th.appendChild(b);
        });
      }
    },

    // Tab / Enter-ke-bawah melewati kolom tersembunyi dan baris yang tersaring
    adjustNext(sheet, r, c, target) {
      if (target && typeof target.r === 'number') return { r, c };      // ketukan langsung: apa adanya
      const v = sheet.view || {};
      const hc = new Set(v.hiddenCols || []);
      const fh = new Set(v.filterHidden || []);
      if (!hc.size && !fh.size) return { r, c };
      const nC = sheet.kolom.length, nR = sheet.baris.length;
      for (let guard = 0; guard < 10000; guard++) {
        if (r < nR && fh.has(sheet.baris[r].id)) { r++; continue; }
        if (c < nC && hc.has(sheet.kolom[c].id)) {
          c++;
          if (c >= nC) { c = 0; r++; }
          continue;
        }
        break;
      }
      return { r, c };
    },

    // ============ DATA YANG TERLIHAT (untuk Share / Ekspor di app) ============
    // Kolom yang tidak disembunyikan, urut seperti di sheet.
    visibleCols(sheet) {
      sheet = sheet || this.getSheet();
      if (!sheet) return [];
      const hidden = new Set((sheet.view && sheet.view.hiddenCols) || []);
      return sheet.kolom.filter(k => !hidden.has(k.id));
    },

    // Baris yang tidak tersaring filter, urut seperti di sheet.
    visibleRows(sheet) {
      sheet = sheet || this.getSheet();
      if (!sheet) return [];
      const hidden = new Set((sheet.view && sheet.view.filterHidden) || []);
      return sheet.baris.filter(r => !hidden.has(r.id));
    },

    // Gabungan dimatikan selama ada baris yang tersaring (supaya rowspan tidak rusak)
    filtersActive(sheet) {
      return !!(sheet && sheet.view && sheet.view.filterHidden && sheet.view.filterHidden.length);
    },

    // ============ TINGGI BARIS ============
    // Padding + garis vertikal sel (td + isi) + cadangan
    _vpad(table) {
      const td = table.querySelector('td[data-col]');
      const c = table.querySelector('.cell');
      if (!td || !c) return 10;
      const f = (el) => {
        const cs = getComputedStyle(el);
        return (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) +
               (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
      };
      return Math.ceil(f(td) + f(c)) + 1;
    },

    // Tinggi manual: baris persis setinggi h dan isi sel dipotong (seperti Excel)
    _setRowH(tr, h, vp) {
      if (vp == null) vp = this._vpad(tr.closest('table'));
      tr.style.height = h + 'px';
      Array.from(tr.cells).forEach(td => {
        td.style.height = h + 'px';
        if (td.rowSpan > 1 || td.colSpan > 1) return;       // isi sel gabungan sudah dipotong di areanya
        const c = td.querySelector('.cell');
        if (!c) return;
        c.style.minHeight = '0';
        if (c.style.overflow !== 'visible') {                // sel yang meluber ke samping (1 baris) tidak perlu
          c.style.maxHeight = Math.max(8, h - vp) + 'px';
          c.style.overflow = 'hidden';
        }
      });
    },

    // Seret batas bawah nomor baris = ubah tinggi; ketuk dua kali = tinggi otomatis
    _bindRowHandle(hd, tr, r) {
      hd.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); e.preventDefault();
        const sheet = this.getSheet();
        const row = sheet && sheet.baris[r];
        if (!row) return;
        const z = this.getZoom();
        const y0 = e.clientY;
        const h0 = tr.getBoundingClientRect().height / z;
        let moved = false, pushed = false;
        hd.classList.add('on');

        const onMove = (ev) => {
          if (ev.cancelable) ev.preventDefault();
          if (!moved && Math.abs(ev.clientY - y0) < 5) return;
          moved = true;
          if (!pushed) { this.pushUndo(); pushed = true; }
          const h = Math.round(Math.max(18, Math.min(500, h0 + (ev.clientY - y0) / z)));
          const v = this._view(sheet);
          v.rowHeights = v.rowHeights || {};
          v.rowHeights[row.id] = h;
          this._setRowH(tr, h);
          this.positionSelectionOverlay();
        };
        const onUp = () => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', onUp);
          document.removeEventListener('pointercancel', onUp);
          hd.classList.remove('on');
          if (moved) { Storage.save(); this.render(); return; }
          const now = Date.now(), lt = this._lastRowTap;
          if (lt && lt.r === r && now - lt.t < 400) { this._lastRowTap = null; this.rowAutoFit(r, r); }
          else this._lastRowTap = { r, t: now };
        };
        document.addEventListener('pointermove', onMove, { passive: false });
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);
      });
    },

    setRowHeight(r0, r1, h) {
      const sheet = this.getSheet(); if (!sheet) return;
      h = Math.round(Number(h));
      if (!isFinite(h) || h < 18 || h > 500) { this._toast('Tinggi baris harus 18–500', 'error'); return; }
      this.pushUndo();
      const v = this._view(sheet);
      v.rowHeights = v.rowHeights || {};
      for (let r = r0; r <= r1; r++) if (sheet.baris[r]) v.rowHeights[sheet.baris[r].id] = h;
      Storage.save(); this.render();
      this._toast('↕️ Tinggi baris ' + h);
    },

    // Paskan tinggi baris dengan isinya: tinggi manual dilepas (baris membesar sesuai teks yang membungkus),
    // lalu sel gabungan yang isinya lebih tinggi dari areanya membuat baris-barisnya ditinggikan.
    // Teks satu baris yang terpotong ke samping tidak ditangani di sini (itu urusan lebar kolom).
    _fitRowHeights(sheet, r0, r1) {
      const v = this._view(sheet);
      let reset = 0, grown = 0;
      if (v.rowHeights) {
        for (let r = r0; r <= r1; r++) {
          const row = sheet.baris[r];
          if (row && v.rowHeights[row.id] !== undefined) { delete v.rowHeights[row.id]; reset++; }
        }
      }
      this.render();                                   // tinggi alami (otomatis) terbentuk dulu
      const adds = {};
      (sheet.merges || []).forEach(m => {
        if (m.e.r < r0 || m.s.r > r1) return;
        const td = document.querySelector(`td[data-row="${m.s.r}"][data-col="${m.s.c}"]`);
        const tr = td && td.closest('tr');
        const cell = td && td.querySelector('.cell');
        if (!cell || !tr || tr.classList.contains('gx-hide')) return;
        const need = cell.scrollHeight + 4;
        const area = cell.clientHeight;
        if (need > area + 1) {
          const n = m.e.r - m.s.r + 1;
          const extra = Math.ceil((need - area) / n);
          for (let r = m.s.r; r <= m.e.r; r++) adds[r] = Math.max(adds[r] || 0, extra);
        }
      });
      const z = this.getZoom();
      Object.keys(adds).forEach(k => {
        const r = parseInt(k, 10), row = sheet.baris[r];
        const head = document.querySelector(`td[data-rowhead="${r}"]`);
        const tr = head && head.closest('tr');
        if (!row || !tr || tr.classList.contains('gx-hide')) return;
        const cur = tr.getBoundingClientRect().height / z;
        v.rowHeights = v.rowHeights || {};
        v.rowHeights[row.id] = Math.min(500, Math.ceil(cur + adds[k]));
        grown++;
      });
      if (grown) this.render();
      return { reset, grown };
    },

    rowAutoFit(r0, r1) {
      const sheet = this.getSheet(); if (!sheet) return;
      let res = { reset: 0, grown: 0 };
      const changed = this._withUndo(() => { res = this._fitRowHeights(sheet, r0, r1); return true; });
      if (!changed) { this._toast('✅ Tinggi baris sudah pas'); return; }
      Storage.save(); this.render();
      this._toast('↕️ ' + Math.max(res.reset, res.grown) + ' baris dipaskan');
    },

    promptRowHeight() {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const rg = this.getSelectionRange();
      const cur = ((sheet.view && sheet.view.rowHeights) || {})[sheet.baris[rg.minR].id] || '';
      if (!App || !App.promptInput) { this._toast('Dialog tidak tersedia', 'error'); return; }
      App.promptInput({
        title: 'Tinggi Baris', label: 'Tinggi (px, 18–500)', value: String(cur), okText: 'Terapkan',
        onOk: (val) => { App.closeModals(); this.setRowHeight(rg.minR, rg.maxR, val); }
      });
    },

    // ============ RAPIKAN PER KOLOM / PER BARIS / PER BLOK ============
    // Satu langkah undo untuk seluruh rangkaian perubahan; kalau tidak ada yang berubah, tidak mencatat undo.
    _withUndo(fn) {
      const file = this.getFile();
      if (!file) return false;
      const before = JSON.stringify(file);
      if (!fn()) return false;
      if (JSON.stringify(file) === before) return false;
      S.undoStack.push(before);
      if (S.undoStack.length > this.K.MAX_UNDO) S.undoStack.shift();
      file.updatedAt = Date.now();
      S.redoStack = [];
      const App = global.Stokku.App;
      if (App && App.markDirty) App.markDirty();
      this.updateUndoButtons();
      return true;
    },

    _selScope(sheet) {
      const rg = this.getSelectionRange();
      return {
        r0: rg.minR, r1: rg.maxR, c0: rg.minC, c1: rg.maxC,
        wholeCols: rg.minR === 0 && rg.maxR === sheet.baris.length - 1,
        wholeRows: rg.minC === 0 && rg.maxC === sheet.kolom.length - 1
      };
    },

    // kind: 'cols'  = kolom terpilih: pangkas spasi + lebar pas teks (semua baris)
    //       'rows'  = baris terpilih: pangkas spasi + tinggi otomatis
    //       'block' = blok sel: pangkas spasi di blok + lebar pas (hanya baris blok) + tinggi otomatis
    //       'sel'   = pilih sendiri dari bentuk pilihan (kolom penuh / baris penuh / blok)
    //       'fitcols' = hanya lebar kolom terpilih pas teks
    tidySelection(kind) {
      const sheet = this.getSheet(); if (!sheet) return;
      const sc = this._selScope(sheet);
      let mode = kind;
      if (kind === 'sel') {
        if (sc.wholeCols && !sc.wholeRows) mode = 'cols';
        else if (sc.wholeRows && !sc.wholeCols) mode = 'rows';
        else mode = 'block';
      }
      const lastR = sheet.baris.length - 1, lastC = sheet.kolom.length - 1;
      const doTrim = mode !== 'fitcols' && mode !== 'fittext';
      const doW = mode === 'cols' || mode === 'block' || mode === 'fitcols' || mode === 'fittext';
      const doH = mode === 'rows' || mode === 'block' || mode === 'fittext';
      const tr0 = mode === 'cols' || mode === 'fitcols' ? 0 : sc.r0;
      const tr1 = mode === 'cols' || mode === 'fitcols' ? lastR : sc.r1;
      const tc0 = mode === 'rows' ? 0 : sc.c0;
      const tc1 = mode === 'rows' ? lastC : sc.c1;
      const widthRows = (mode === 'block' || ((mode === 'fitcols' || mode === 'fittext') && !sc.wholeCols)) ? [sc.r0, sc.r1] : null;
      const hr = (mode === 'fittext' && sc.wholeCols) ? [0, lastR] : [sc.r0, sc.r1];     // baris yang dipaskan tingginya
      const stat = { cells: 0, cols: 0, rows: 0 };
      const v = this._view(sheet);

      const changed = this._withUndo(() => {
        if (doTrim) {
          const t = this._findTrim(sheet, tr0, tr1, tc0, tc1);
          t.forEach(([cell, nv]) => { cell.v = nv; });
          stat.cells = t.length;
        }
        if (doW) {
          const ctx = this._canvasCtx();
          for (let ci = sc.c0; ci <= sc.c1; ci++) {
            const col = sheet.kolom[ci];
            if (!col) continue;
            const w = this.autoFitColumn(sheet, ci, ctx, widthRows ? { rows: widthRows } : undefined);
            if (w !== (col.width || 120) || col.fixed) stat.cols++;
            col.width = w;
            col.fixed = false;
          }
        }
        if (doH) {
          const fh = this._fitRowHeights(sheet, hr[0], hr[1]);
          stat.rows += Math.max(fh.reset, fh.grown);
        }
        return true;
      });

      if (!changed) { this._toast('✅ Sudah rapi'); return; }
      Storage.save(); this.render();
      const parts = [];
      if (stat.cells) parts.push(stat.cells + ' sel dirapikan');
      if (stat.cols) parts.push(stat.cols + ' kolom disesuaikan');
      if (stat.rows) parts.push(stat.rows + ' baris dipaskan');
      this._toast('✨ ' + (parts.join(', ') || 'Dirapikan'));
    },

    // ============ GARIS (BORDER) PER SISI SEL ============
    // applyFormat('border', mode): 'all' Semua Garis | 'outer' Garis Luar | 'thick' Tebal Luar | 'bottom' garis bawah | 'clear' Hapus
    // applyFormat('borderColor', '#hex' | 'auto')  dan  applyFormat('borderWidth', 1|2|3)
    // Warna/tebal juga dipakai untuk perintah garis berikutnya dan mengubah garis yang sudah ada di pilihan.
    _cellRef(sheet, r, c, create) {
      const row = sheet.baris[r], col = sheet.kolom[c];
      if (!row || !col) return null;
      let cell = row.cells[col.id];
      if (!cell && create) cell = row.cells[col.id] = { v: '' };
      return cell || null;
    },

    // Garis lama (format.border: all/thick/bottom) -> model per sisi
    _legacyToBd(cell) {
      const f = cell && cell.format;
      if (!f || !f.border) return;
      const e = (w) => ({ w, c: 'var(--accent)' });
      const bd = f.bd || {};
      if (f.border === 'all') ['t', 'r', 'b', 'l'].forEach(k => { if (!bd[k]) bd[k] = e(1); });
      else if (f.border === 'thick') ['t', 'r', 'b', 'l'].forEach(k => { if (!bd[k]) bd[k] = e(3); });
      else if (f.border === 'bottom') { if (!bd.b) bd.b = e(2); }
      f.bd = bd;
      delete f.border;
    },

    // Satu tepi disimpan di dua sel yang berbatasan (sel itu dan tetangganya) supaya selalu konsisten.
    _setEdge(sheet, r, c, side, spec) {
      const opp = { t: 'b', b: 't', l: 'r', r: 'l' }[side];
      const dr = side === 't' ? -1 : (side === 'b' ? 1 : 0);
      const dc = side === 'l' ? -1 : (side === 'r' ? 1 : 0);
      const put = (cell, sd) => {
        if (!cell.format) cell.format = {};
        this._legacyToBd(cell);
        const bd = cell.format.bd || (cell.format.bd = {});
        if (spec) {
          const edge = { w: spec.w, c: spec.c || null };
          if (spec.s && spec.s !== 'solid') edge.s = spec.s;            // 'dashed' | 'double'
          bd[sd] = edge;
        } else delete bd[sd];
        if (!Object.keys(bd).length) delete cell.format.bd;
        if (!Object.keys(cell.format).length) delete cell.format;
      };
      const me = this._cellRef(sheet, r, c, !!spec);
      if (me) put(me, side);
      const nb = this._cellRef(sheet, r + dr, c + dc, !!spec);
      if (nb) put(nb, opp);
    },

    // Ubah warna/tebal garis yang sudah ada di pilihan (dan sisi tetangga yang berhadapan)
    _restyleBorders(sheet, rg, patch) {
      const opp = { t: 'b', b: 't', l: 'r', r: 'l' };
      const dir = { t: [-1, 0], b: [1, 0], l: [0, -1], r: [0, 1] };
      return this._withUndo(() => {
        for (let r = rg.minR; r <= rg.maxR; r++) {
          for (let c = rg.minC; c <= rg.maxC; c++) {
            const cell = this._cellRef(sheet, r, c, false);
            if (!cell) continue;
            this._legacyToBd(cell);
            const bd = cell.format && cell.format.bd;
            if (!bd) continue;
            Object.keys(bd).forEach(sd => {
              bd[sd] = Object.assign({}, bd[sd], patch);
              const nb = this._cellRef(sheet, r + dir[sd][0], c + dir[sd][1], false);
              const nbd = nb && nb.format && nb.format.bd;
              if (nbd && nbd[opp[sd]]) nbd[opp[sd]] = Object.assign({}, nbd[opp[sd]], patch);
            });
          }
        }
        return true;
      });
    },

    applyBorders(kind, val) {
      const sheet = this.getSheet(); if (!sheet) return;
      const rg = this.getSelectionRange();
      const { minR, maxR, minC, maxC } = rg;

      if (kind === 'borderColor' || kind === 'borderWidth') {
        const patch = {};
        if (kind === 'borderColor') { S.borderColor = (!val || val === 'auto') ? null : String(val); patch.c = S.borderColor; }
        else { S.borderWidth = Math.max(1, Math.min(3, parseInt(val, 10) || 1)); patch.w = S.borderWidth; }
        if (this._restyleBorders(sheet, rg, patch)) { Storage.save(); this.render(); }
        this.updateFormatModalState();
        return;
      }

      const mode = val;
      const pen = (w) => ({ w: w || S.borderWidth || 1, c: S.borderColor });
      const changed = this._withUndo(() => {
        if (mode === 'clear') {
          for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) {
            ['t', 'r', 'b', 'l'].forEach(sd => this._setEdge(sheet, r, c, sd, null));
          }
        } else if (mode === 'all') {
          for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) {
            ['t', 'r', 'b', 'l'].forEach(sd => this._setEdge(sheet, r, c, sd, pen()));
          }
        } else if (mode === 'outer' || mode === 'thick') {
          const spec = pen(mode === 'thick' ? 3 : 0);
          for (let c = minC; c <= maxC; c++) { this._setEdge(sheet, minR, c, 't', spec); this._setEdge(sheet, maxR, c, 'b', spec); }
          for (let r = minR; r <= maxR; r++) { this._setEdge(sheet, r, minC, 'l', spec); this._setEdge(sheet, r, maxC, 'r', spec); }
        } else if (mode === 'bottom' || mode === 'double') {
          // "Garis bawah" = dua garis (ganda) di tepi bawah pilihan
          for (let c = minC; c <= maxC; c++) this._setEdge(sheet, maxR, c, 'b', { w: 3, c: S.borderColor, s: 'double' });
        } else if (mode === 'dashed') {
          // garis putus-putus mengelilingi pilihan
          const spec = { w: S.borderWidth || 1, c: S.borderColor, s: 'dashed' };
          for (let c = minC; c <= maxC; c++) { this._setEdge(sheet, minR, c, 't', spec); this._setEdge(sheet, maxR, c, 'b', spec); }
          for (let r = minR; r <= maxR; r++) { this._setEdge(sheet, r, minC, 'l', spec); this._setEdge(sheet, r, maxC, 'r', spec); }
        } else {
          return false;
        }
        return true;
      });
      if (changed) { Storage.save(); this.render(); }
      this.updateFormatModalState();
    },

    // ============ SEMBUNYIKAN / TAMPILKAN KOLOM ============
    hideColumns(c0, c1) {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      const hidden = new Set(v.hiddenCols || []);
      const ids = [];
      for (let c = c0; c <= c1; c++) {
        const k = sheet.kolom[c];
        if (k && !hidden.has(k.id)) ids.push(k.id);
      }
      if (!ids.length) return;
      if (hidden.size + ids.length >= sheet.kolom.length) { this._toast('Minimal 1 kolom harus terlihat', 'error'); return; }
      if ((sheet.merges || []).some(m => !(m.e.c < c0 || m.s.c > c1))) {
        this._toast('Pisahkan sel yang digabung di kolom ini dulu', 'warning');
        return;
      }
      this.pushUndo();
      v.hiddenCols = Array.from(hidden).concat(ids);
      const now = new Set(v.hiddenCols);
      let target = -1;
      for (let j = c1 + 1; j < sheet.kolom.length && target < 0; j++) if (!now.has(sheet.kolom[j].id)) target = j;
      for (let j = c0 - 1; j >= 0 && target < 0; j--) if (!now.has(sheet.kolom[j].id)) target = j;
      if (target >= 0) {
        S.selStart = { r: Math.min(S.selStart.r, sheet.baris.length - 1), c: target };
        S.selEnd = { ...S.selStart };
      }
      Storage.save(); this.render();
      this._toast('🙈 ' + ids.length + ' kolom disembunyikan');
    },

    showCols(ids) {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      const set = new Set(ids);
      if (!(v.hiddenCols || []).some(id => set.has(id))) return;
      this.pushUndo();
      v.hiddenCols = v.hiddenCols.filter(id => !set.has(id));
      Storage.save(); this.render();
      this._toast('👁 Kolom ditampilkan');
    },

    showAllCols() {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      if (!v.hiddenCols || !v.hiddenCols.length) { this._toast('Tidak ada kolom tersembunyi'); return; }
      this.pushUndo();
      v.hiddenCols = [];
      Storage.save(); this.render();
      this._toast('👁 Semua kolom ditampilkan');
    },

    // Dari menu kolom: pakai blok kolom yang ada kalau seluruh kolom terblok, selain itu kolom menu itu
    _hideSelectedCols() {
      const sheet = this.getSheet(); if (!sheet) return;
      const rg = this.getSelectionRange();
      const whole = rg.minR === 0 && rg.maxR === sheet.baris.length - 1;
      let c0 = rg.minC, c1 = rg.maxC;
      if (!whole && this._menuCol != null) { c0 = c1 = this._menuCol; }
      this.hideColumns(c0, c1);
    },

    // ============ BEKUKAN BARIS ============
    // Pilih baris SETELAH baris yang mau dibekukan (sama seperti bekukan kolom)
    toggleFreezeRows() {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      if (!v.freeze) v.freeze = { cols: 0 };
      const fr = v.freeze.rows || 0;
      const minR = this.getSelectionRange().minR;
      if (fr > 0 && (fr === minR || minR === 0)) {
        this.pushUndo(); v.freeze.rows = 0;
        this._toast('Baris dibuka');
      } else if (minR === 0) {
        this._toast('Pilih baris SETELAH baris yang mau dibekukan (mis. baris 2 untuk membekukan baris 1)');
        return;
      } else {
        this.pushUndo(); v.freeze.rows = minR;
        this._toast('❄️ Baris 1–' + minR + ' dibekukan: tetap di tempat saat digulir ke bawah');
      }
      Storage.save(); this.render();
    },

    _adjustFreezeRows(sheet, op, idx) {
      const f = sheet.view && sheet.view.freeze;
      if (!f || !f.rows) return;
      if (idx < f.rows) f.rows += (op === 'insert' ? 1 : -1);
      if (f.rows < 0 || f.rows > sheet.baris.length - 1) f.rows = 0;
    },

    // ============ FILTER KOLOM ============
    _cellText(sheet, r, c) {
      const row = sheet.baris[r], col = sheet.kolom[c];
      const cell = row && col && row.cells[col.id];
      if (!cell) return '';
      const v = cell.formula ? global.Stokku.Formula.evaluate(cell.formula, r, c, sheet).val : cell.v;
      return v == null ? '' : String(v).trim();
    },

    // Hitung baris mana yang tersembunyi. Seperti Excel: hasil disimpan; mengedit sel tidak langsung
    // menyembunyikan barisnya. Buka lagi filter kolomnya lalu OK untuk menerapkan ulang.
    _applyFilters(sheet) {
      const v = this._view(sheet);
      const filters = v.filters || {};
      const idx = {};
      sheet.kolom.forEach((k, i) => { idx[k.id] = i; });
      const sets = Object.keys(filters).filter(id => idx[id] !== undefined)
        .map(id => ({ ci: idx[id], vals: new Set(filters[id].vals) }));
      if (!sets.length) { v.filterHidden = []; return 0; }
      const out = [];
      sheet.baris.forEach((row, r) => {
        if (!sets.every(f => f.vals.has(this._cellText(sheet, r, f.ci)))) out.push(row.id);
      });
      v.filterHidden = out;
      return out.length;
    },

    _fixSelectionVisible(sheet) {
      const hid = new Set((sheet.view && sheet.view.filterHidden) || []);
      if (!hid.size) return;
      let r = Math.min(S.selStart.r, sheet.baris.length - 1);
      while (r < sheet.baris.length && hid.has(sheet.baris[r].id)) r++;
      if (r >= sheet.baris.length) { r = 0; while (r < sheet.baris.length && hid.has(sheet.baris[r].id)) r++; }
      if (r < sheet.baris.length) { S.selStart = { r, c: S.selStart.c }; S.selEnd = { ...S.selStart }; }
    },

    _setColFilter(col, vals) {
      const sheet = this.getSheet(); if (!sheet) return;
      this.pushUndo();
      const v = this._view(sheet);
      v.filters = v.filters || {};
      if (vals == null) delete v.filters[col.id]; else v.filters[col.id] = { vals };
      const n = this._applyFilters(sheet);
      this._closeFilter();
      this._fixSelectionVisible(sheet);
      Storage.save(); this.render();
      this._toast(n ? '🔎 ' + n + ' baris disembunyikan' : 'Semua baris ditampilkan');
    },

    toggleFilter() {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      this.pushUndo();
      if (v.filterOn) {
        v.filterOn = false; v.filters = {}; v.filterHidden = [];
        this._toast('Filter dimatikan');
      } else {
        v.filterOn = true;
        this._toast('Filter menyala: ketuk ▾ di judul kolom');
      }
      Storage.save(); this.render();
    },

    clearFilters() {
      const sheet = this.getSheet(); if (!sheet) return;
      const v = this._view(sheet);
      const hasF = !!(v.filters && Object.keys(v.filters).length);
      const hasH = !!(v.filterHidden && v.filterHidden.length);     // mis. baris tersembunyi hasil impor Excel
      if (!hasF && !hasH) { this._toast('Tidak ada filter aktif'); return; }
      this.pushUndo();
      v.filters = {}; v.filterHidden = [];
      Storage.save(); this.render();
      this._toast('Semua filter dihapus');
    },

    _closeFilter() {
      ['gxFilter', 'gxFilterBack'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
      });
    },

    _openFilter(ci) {
      const sheet = this.getSheet(); if (!sheet) return;
      const col = sheet.kolom[ci]; if (!col) return;
      this._closeFilter();
      const cur = sheet.view && sheet.view.filters && sheet.view.filters[col.id];

      const counts = new Map();
      for (let r = 0; r < sheet.baris.length; r++) {
        const t = this._cellText(sheet, r, ci);
        counts.set(t, (counts.get(t) || 0) + 1);
      }
      const keys = Array.from(counts.keys()).sort((a, b) => {
        if (a === b) return 0;
        if (a === '') return 1;
        if (b === '') return -1;
        return a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' });
      });
      const checked = new Set(cur ? cur.vals : keys);
      const SHOW = 500;

      const el = (tag, cls, txt) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
      };
      const btn = (txt, fn) => { const b = el('button', 'gx-fb', txt); b.type = 'button'; b.addEventListener('click', fn); return b; };

      const back = el('div'); back.id = 'gxFilterBack';
      const panel = el('div'); panel.id = 'gxFilter';
      panel.appendChild(el('div', 'gx-fh', 'Filter: ' + (col.label || this.colLetter(ci))));

      const tools = el('div', 'gx-ft');
      tools.appendChild(btn('A → Z', () => { this._closeFilter(); this.sortByColumn(col, 'asc'); }));
      tools.appendChild(btn('Z → A', () => { this._closeFilter(); this.sortByColumn(col, 'desc'); }));
      panel.appendChild(tools);

      const search = el('input', 'gx-fs');
      search.type = 'search'; search.placeholder = 'Cari nilai...';
      panel.appendChild(search);

      const items = [];
      const list = el('div', 'gx-fl');
      keys.slice(0, SHOW).forEach(k => {
        const lab = el('label', 'gx-fo');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = checked.has(k);
        lab.appendChild(cb);
        lab.appendChild(el('span', 'gx-fv', k === '' ? '(Kosong)' : k));
        lab.appendChild(el('span', 'gx-fc', String(counts.get(k))));
        list.appendChild(lab);
        items.push({ k, cb, lab });
      });

      const sel = el('div', 'gx-ft');
      const visible = (i) => i.lab.style.display !== 'none';
      sel.appendChild(btn('Pilih semua', () => items.forEach(i => { if (visible(i)) i.cb.checked = true; })));
      sel.appendChild(btn('Kosongkan', () => items.forEach(i => { if (visible(i)) i.cb.checked = false; })));
      panel.appendChild(sel);
      panel.appendChild(list);

      search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        items.forEach(i => {
          const t = (i.k === '' ? '(kosong)' : i.k).toLowerCase();
          i.lab.style.display = (!q || t.indexOf(q) !== -1) ? '' : 'none';
        });
      });

      const foot = el('div', 'gx-ff');
      foot.appendChild(btn('Hapus Filter', () => this._setColFilter(col, null)));
      foot.appendChild(btn('Batal', () => this._closeFilter()));
      const ok = btn('OK', () => {
        const vals = items.filter(i => i.cb.checked).map(i => i.k);
        keys.slice(SHOW).forEach(k => { if (checked.has(k)) vals.push(k); });   // nilai di luar daftar tampil
        this._setColFilter(col, vals.length === keys.length ? null : vals);
      });
      ok.classList.add('gx-ok');
      foot.appendChild(ok);
      panel.appendChild(foot);

      back.addEventListener('pointerdown', () => this._closeFilter());
      document.body.appendChild(back);
      document.body.appendChild(panel);
    }
  });

  // ============ PANAH KEYBOARD MELEWATI KOLOM TERSEMBUNYI / BARIS TERSARING ============
  const baseMove = Grid.moveSelection;
  Grid.moveSelection = function(dr, dc, extend) {
    baseMove.call(this, dr, dc, extend);
    const sheet = this.getSheet();
    if (!sheet) return;
    const v = sheet.view || {};
    const hc = new Set(v.hiddenCols || []);
    const fh = new Set(v.filterHidden || []);
    if (!hc.size && !fh.size) return;
    for (let i = 0; i < 500; i++) {
      const p = extend ? S.selEnd : S.selStart;
      const rowHid = !!(sheet.baris[p.r] && fh.has(sheet.baris[p.r].id));
      const colHid = !!(sheet.kolom[p.c] && hc.has(sheet.kolom[p.c].id));
      if (!rowHid && !colHid) break;
      const before = p.r + ',' + p.c;
      baseMove.call(this, rowHid ? dr : 0, colHid ? dc : 0, extend);
      const q = extend ? S.selEnd : S.selStart;
      if (q.r + ',' + q.c === before) break;          // sudah di ujung tabel
    }
  };

  // ============ AKSI TOMBOL (data-grid-action) ============
  Grid.run = function(action, value, el) {
    if (EXT_ACTIONS.indexOf(action) === -1) return baseRun.call(this, action, value, el);
    this.hidePopup(); this.hidePalette();
    const rg = this.getSelectionRange();
    switch (action) {
      case 'col-hide': this._hideSelectedCols(); break;
      case 'col-show-all': this.showAllCols(); break;
      case 'freeze-rows': this.toggleFreezeRows(); break;
      case 'row-height': this.promptRowHeight(); break;
      case 'row-autofit': this.rowAutoFit(rg.minR, rg.maxR); break;
      case 'filter-toggle': this.toggleFilter(); break;
      case 'filter-clear': this.clearFilters(); break;
      // menu kolom: pakai blok kolom yang ada, atau kolom yang menunya sedang dibuka
      case 'col-fit': this._selectMenuCol(); this.tidySelection('fitcols'); break;
      case 'col-tidy': this._selectMenuCol(); this.tidySelection('cols'); break;
      // aksi lanjutan: ikut bentuk pilihan
      case 'row-tidy': this.tidySelection('rows'); break;
      case 'tidy-sel': this.tidySelection('sel'); break;
      // paskan teks: lebar kolom dan tinggi baris pilihan disesuaikan supaya teks tidak terpotong (tanpa mengubah isi)
      case 'fit-text': this.tidySelection('fittext'); break;
      default: break;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
