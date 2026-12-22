// grid-ui.js  (MUAT KEDUA, setelah grid-core.js)
// Isi: overlay seleksi, pop-up, bilah cepat, palet warna, mode isian,
//      seret header, jembatan tombol HTML (data-grid-action).
(function(global) {
  'use strict';
  const Grid = global.Stokku.Grid;
  const S = Grid.S;
  Grid.V = Grid.V || {}; Grid.V.ui = '2026-12-19h';

  Object.assign(Grid, {

    // ============ CONTEXT MENU ============
    // Dulu menu daftar; sekarang pop-up kotak ikon ala WPS (lihat showPopup)
    showContextMenuAt(x, y, r, c) {
      const rg = this.getSelectionRange();
      if (r < rg.minR || r > rg.maxR || c < rg.minC || c > rg.maxC) {
        S.selStart = { r, c };
        S.selEnd = { r, c };
        this.updateSelectionVisualsOnly();
      }
      this.showPopup();
    },

    hideContextMenu() {
      this.hidePopup();
      this.hidePalette();
      this._hideQuick();
    },

    // ============ SELECTION OVERLAY ============
    positionSelectionOverlay() {
      const rect = this._overlayCore();
      this._positionFloaters(rect);
    },

    _overlayCore() {
      const overlay = document.querySelector('#selectionOverlay');
      if (!overlay) return;

      const gridMain = document.querySelector('#gridMain');
      const sheet = this.getSheet();
      if (!sheet || S.isEditing || !gridMain) { overlay.style.display = 'none'; return; }

      const { minR, maxR, minC, maxC } = this.getSelectionRange();
      const firstCell = this.findCellEl(sheet, minR, minC);
      const lastCell = this.findCellEl(sheet, maxR, maxC);
      if (!firstCell || !lastCell) { overlay.style.display = 'none'; return; }

      // Pakai kotak <td> (bukan isi sel) supaya sel gabungan terukur setinggi/selebar sebenarnya
      const firstRect = (firstCell.closest('td') || firstCell).getBoundingClientRect();
      const lastRect = (lastCell.closest('td') || lastCell).getBoundingClientRect();

      const gmRect = gridMain.getBoundingClientRect();
      const thead = document.querySelector('.grid-table thead');
      const theadRect = thead ? thead.getBoundingClientRect() : null;

      let safeTop = Math.max(gmRect.top, theadRect ? theadRect.bottom : gmRect.top);
      // Blok di bawah baris beku tidak boleh menimpa baris beku saat digulir
      const fzRows = (sheet.view && sheet.view.freeze && sheet.view.freeze.rows) || 0;
      if (fzRows > 0 && minR >= fzRows) {
        for (let r = fzRows - 1; r >= 0; r--) {
          const ft = document.querySelector(`td[data-row="${r}"]`);
          const fr = ft && ft.getBoundingClientRect();
          if (fr && fr.height > 0) { safeTop = Math.max(safeTop, fr.bottom); break; }   // baris beku terlihat terakhir
        }
      }
      const rownum = document.querySelector('.grid-table tbody .col-rownum');
      let safeLeft = Math.max(gmRect.left, rownum ? rownum.getBoundingClientRect().right : gmRect.left);
      // Blok di luar kolom beku tidak boleh menimpa kolom beku saat digulir
      const fzCols = (sheet.view && sheet.view.freeze && sheet.view.freeze.cols) || 0;
      if (fzCols > 0 && minC >= fzCols) {
        const fzTd = document.querySelector(`td[data-col="${fzCols - 1}"]`);
        if (fzTd) safeLeft = Math.max(safeLeft, fzTd.getBoundingClientRect().right);
      }
      const safeRight = gmRect.right;
      const safeBottom = gmRect.bottom;

      const left = Math.max(firstRect.left, safeLeft);
      const top = Math.max(firstRect.top, safeTop);
      const right = Math.min(lastRect.right, safeRight);
      const bottom = Math.min(lastRect.bottom, safeBottom);
      const width = right - left;
      const height = bottom - top;

      if (width <= 2 || height <= 2) {
        overlay.style.display = 'none';
        return;
      }

      overlay.style.display = 'block';
      overlay.style.left = left + 'px';
      overlay.style.top = top + 'px';
      overlay.style.width = width + 'px';
      overlay.style.height = height + 'px';

      overlay.classList.toggle('near-top', firstRect.top < safeTop + 38);
      overlay.classList.toggle('near-bottom', lastRect.bottom > safeBottom - 38);
      overlay.classList.toggle('near-left', firstRect.left < safeLeft + 38);
      overlay.classList.toggle('near-right', lastRect.right > safeRight - 38);

      overlay.classList.toggle('clip-top', firstRect.top < safeTop);
      overlay.classList.toggle('clip-bottom', lastRect.bottom > safeBottom);
      overlay.classList.toggle('clip-left', firstRect.left < safeLeft);
      overlay.classList.toggle('clip-right', lastRect.right > safeRight);
      return { left, top, width, height };
    },

    bindOverlayEvents() {
      const overlay = document.querySelector('#selectionOverlay');
      if (!overlay || overlay._bound) return;
      overlay._bound = true;

      const self = this;

      overlay.querySelectorAll('.sel-arrow').forEach(arrow => {
        arrow.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          self.startFillFromArrow(arrow.dataset.dir);
        });
      });

      overlay.querySelectorAll('.sel-handle').forEach(handle => {
        handle.addEventListener('pointerdown', (e) => {
          e.stopPropagation(); e.preventDefault();
          self.startResizeSelection(handle.dataset.handle, e.clientX, e.clientY);
        });
      });

      const gm = document.querySelector('#gridMain');
      if (gm && !gm._overlayScrollBound) {
        gm._overlayScrollBound = true;
        let ticking = false;
        gm.addEventListener('scroll', () => {
          if (ticking) return;
          ticking = true;
          requestAnimationFrame(() => {
            ticking = false;
            const G = global.Stokku.Grid;
            if (!G) return;
            G.hidePopup(); G.hidePalette();
            G.positionSelectionOverlay();
          });
        }, { passive: true });
      }
    },

    startResizeSelection(which, x0, y0) {
      const sheet = this.getSheet();
      if (!sheet) return;
      let movedFlag = false;
      const range = this.getSelectionRange();
      let fixedR, fixedC;
      if (which === 'tl') {
        fixedR = range.maxR;
        fixedC = range.maxC;
      } else {
        fixedR = range.minR;
        fixedC = range.minC;
      }

      S.isResizingSelection = true;

      const updateTarget = (cx, cy) => {
        const el = document.elementFromPoint(cx, cy);
        const cellEl = el && el.closest ? el.closest('.cell') : null;
        if (!cellEl || cellEl.dataset.r === undefined) return;
        let nr = parseInt(cellEl.dataset.r);
        let nc = parseInt(cellEl.dataset.c);
        nr = Math.max(0, Math.min(nr, sheet.baris.length - 1));
        nc = Math.max(0, Math.min(nc, sheet.kolom.length - 1));

        if (which === 'tl') {
          S.selStart = { r: nr, c: nc };
          S.selEnd = { r: fixedR, c: fixedC };
        } else {
          S.selStart = { r: fixedR, c: fixedC };
          S.selEnd = { r: nr, c: nc };
        }
        this.updateSelectionVisualsOnly();
      };

      const onMove = (ev) => {
        ev.preventDefault();
        const cx = ev.clientX !== undefined ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : null);
        const cy = ev.clientY !== undefined ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : null);
        if (cx == null || cy == null) return;

        if (x0 != null && (Math.abs(cx - x0) > 6 || Math.abs(cy - y0) > 6)) movedFlag = true;
        const gm = document.querySelector('#gridMain');
        const vh = window.innerHeight;
        if (gm) {
          if (cy < 80) gm.scrollTop -= 15;
          else if (cy > vh - 140) gm.scrollTop += 15;
          if (cx < 40) gm.scrollLeft -= 15;
          else if (cx > window.innerWidth - 20) gm.scrollLeft += 15;
        }
        updateTarget(cx, cy);
      };

      const onUp = () => {
        S.isResizingSelection = false;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onUp);
        this.render();
        this.updateFormulaBar();
        // Seperti WPS: ketuk pegangan kanan-bawah = masuk mode isian; geser = perluas blok lalu tampil menu
        if (!movedFlag && which === 'br') this.enterFillMode();
        else if (movedFlag) this.showPopup();
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp);
    },

    startFillFromArrow(dir) {
      const sheet = this.getSheet(); if (!sheet) return;
      const App = global.Stokku.App;
      const { minR, maxR, minC, maxC } = this.getSelectionRange();
      let targetR = null, targetC = null;
      let moved = false;

      let prev = document.getElementById('fillPreview');
      if (!prev) {
        prev = document.createElement('div');
        prev.id = 'fillPreview';
        document.body.appendChild(prev);
      }
      const ovRect = () => {
        const ov = document.querySelector('#selectionOverlay');
        return ov ? ov.getBoundingClientRect() : null;
      };

      const onMove = (ev) => {
        ev.preventDefault();
        const cx = ev.clientX !== undefined ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : null);
        const cy = ev.clientY !== undefined ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : null);
        if (cx == null || cy == null) return;

        const gm = document.querySelector('#gridMain');
        if (gm) {
          if (cy < 120) gm.scrollTop -= 15;
          else if (cy > window.innerHeight - 140) gm.scrollTop += 15;
          if (cx < 40) gm.scrollLeft -= 15;
          else if (cx > window.innerWidth - 20) gm.scrollLeft += 15;
        }

        const elAt = document.elementFromPoint(cx, cy);
        const cellEl = elAt && elAt.closest ? elAt.closest('.cell') : null;
        if (cellEl && cellEl.dataset.r !== undefined) {
          targetR = parseInt(cellEl.dataset.r);
          targetC = parseInt(cellEl.dataset.c);
          moved = true;

          // Pratinjau area yang akan terisi (garis putus-putus)
          const base = ovRect();
          if (base) {
            const cr = cellEl.getBoundingClientRect();
            let L = base.left, T = base.top, R = base.right, B = base.bottom;
            if (dir === 'down') B = Math.max(B, cr.bottom);
            else if (dir === 'up') T = Math.min(T, cr.top);
            else if (dir === 'right') R = Math.max(R, cr.right);
            else L = Math.min(L, cr.left);
            prev.style.display = 'block';
            prev.style.left = L + 'px'; prev.style.top = T + 'px';
            prev.style.width = (R - L) + 'px'; prev.style.height = (B - T) + 'px';
          }
        }
      };

      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onUp);
        prev.style.display = 'none';

        if (!moved || targetR === null || targetC === null) {
          if (App && !S.fillModeOn) App.toast('Seret panah untuk mengisi seri');
          return;
        }

        if (dir === 'down') { if (targetR <= maxR) targetR = maxR + 1; targetC = maxC; }
        else if (dir === 'up') {
          if (minR === 0) { if (App) App.toast('Sudah di baris paling atas'); return; }
          if (targetR >= minR) targetR = minR - 1;
          targetC = minC;
        }
        else if (dir === 'right') { if (targetC <= maxC) targetC = maxC + 1; targetR = maxR; }
        else if (dir === 'left') {
          if (minC === 0) { if (App) App.toast('Sudah di kolom paling kiri'); return; }
          if (targetC >= minC) targetC = minC - 1;
          targetR = minR;
        }

        this.performAutoFill(minR, minC, maxR, maxC, targetR, targetC, { copyOnly: S.fillType === 'copy' });
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp);
    },

    // ============ JEMBATAN KE TOMBOL DI HTML ============
    // Semua tombol dan ikon SVG ada di HTML (lihat grid-ui.html) dan gayanya di grid-ui.css.
    //  - elemen apa pun dengan data-grid-action="aksi" (+ data-value="nilai") menjalankan Grid.run(aksi, nilai)
    //  - wadah melayang (#gridPopup, #gridQuickBar, #gridPaletteFont, #gridPaletteFill, #fillModeBar,
    //    #fillTypePopup) dibuka/ditutup dengan class "open" dan diposisikan lewat style left/top/bottom
    //  - kalau sebuah wadah tidak dipasang di HTML, fitur itu diam-diam dilewati (tidak error)
    _el(id) { return document.getElementById(id); },
    _open(el, on) { if (el) el.classList.toggle('open', !!on); },

    // Pengaman tampilan: bilah mode isian hanya boleh terlihat saat mode isian aktif (class "open").
    // Tanpa ini bilah itu menutupi header aplikasi terus-menerus. Gaya saat terbuka tetap dari CSS Anda.
    _injectFloatCss() {
      if (document.getElementById('gridFloatCss')) return;
      const st = document.createElement('style');
      st.id = 'gridFloatCss';
      st.textContent =
        '#fillModeBar:not(.open){display:none !important}' +
        ':where(#fillModeBar.open){display:flex;position:fixed;left:0;right:0;top:0;z-index:60;align-items:center;' +
        'justify-content:space-between;gap:12px;padding:12px 16px;background:var(--bg-alt,#fff);color:var(--fg,#111);' +
        'border-bottom:1px solid var(--border,#ddd);font-size:14px}' +
        ':where(#fillModeBar button){background:none;border:0;color:var(--accent,#0a8f6a);font-weight:700;font-size:15px;padding:4px 8px}';
      document.head.appendChild(st);
    },

    bindUiActions() {
      if (this._uiBound) return;
      this._uiBound = true;
      this._injectFloatCss();
      const find = (e) => (e.target && e.target.closest) ? e.target.closest('[data-grid-action]') : null;

      // Tombol dengan data-grid-keepfocus (mis. Tab) jalan saat disentuh dan tidak mengambil fokus
      // dari kotak edit, supaya keyboard tidak menutup.
      document.addEventListener('pointerdown', (e) => {
        const b = find(e);
        if (!b || !b.hasAttribute('data-grid-keepfocus')) return;
        e.preventDefault();
        b._skipClick = true;
        if (!b.classList.contains('off') && !b.disabled) this._dispatch(b);
      }, true);

      document.addEventListener('click', (e) => {
        const b = find(e);
        if (!b) return;
        if (b._skipClick) { b._skipClick = false; e.preventDefault(); return; }
        if (b.classList.contains('off') || b.disabled) return;
        this._dispatch(b);
      });

      // Ketuk di luar pop-up / palet = tutup (ketuk pada sel ditangani logika sel sendiri)
      document.addEventListener('pointerdown', (e) => {
        if (!this._popupOpen && !this._palOpen) return;
        const t = e.target;
        if (t && t.closest && (t.closest('#gridPopup') || t.closest('.gw-palette') || t.closest('#gridQuickBar') || t.closest('.cell'))) return;
        this.hidePopup(); this.hidePalette();
      }, true);
    },

    _dispatch(b) {
      // Tombol di dalam modal: tutup modalnya dulu (seperti tombol menu lama)
      if (b.closest && b.closest('.modal')) {
        const App = global.Stokku.App;
        if (App) App.closeModals();
      }
      this.run(b.dataset.gridAction, b.dataset.value, b);
    },

    // Daftar aksi yang bisa dipakai tombol mana pun lewat data-grid-action
    run(action, value) {
      const App = global.Stokku.App;
      const togglesPalette = (action === 'font-color' || action === 'fill-color');
      if (!togglesPalette) this.hidePalette();
      if (action !== 'fill-type' && action !== 'fill-done') this.hidePopup();
      const formatModal = () => { const t = document.querySelector('#tbFormat'); if (t) t.click(); };

      switch (action) {
        // --- pop-up & bilah cepat ---
        case 'edit': case 'keyboard': this.startEdit(); break;
        case 'copy': this.copySelection(); break;
        case 'cut': this.cutSelection(); break;
        case 'paste': this.pasteFromClipboard(); break;
        case 'paste-values': this.pasteValuesOnly(); break;
        case 'clear': this.clearSelection(); break;
        case 'format': case 'para': formatModal(); break;
        case 'merge': this.toggleMerge(); break;
        case 'merge-cells': this.mergeCells(); break;
        case 'unmerge-cells': this.unmergeCells(); break;
        case 'more': this.openMoreMenu(); break;
        case 'bold': case 'italic': case 'underline': this.applyFormat(action); break;
        case 'font-color': this.togglePalette('color'); break;
        case 'fill-color': this.togglePalette('bg'); break;
        case 'apply-font-color': this._lastF = value; this.applyFormat('color', value); break;
        case 'apply-fill-color': this._lastB = (value === 'transparent') ? '#cccccc' : value; this.applyFormat('bg', value); break;

        // --- mode isian ---
        case 'fill-mode': this.enterFillMode(); break;
        case 'fill-done': this.exitFillMode(); break;
        case 'fill-type': S.fillType = (value === 'copy') ? 'copy' : 'series'; this._refreshFillType(); break;

        // --- seleksi & data ---
        case 'select-all': this.selectAll(); break;
        case 'select-col': { const rg = this.getSelectionRange(); const sh = this.getSheet(); if (sh) { S.selStart = { r: 0, c: rg.minC }; S.selEnd = { r: sh.baris.length - 1, c: rg.maxC }; this.render(); } break; }
        case 'select-row': { const rg = this.getSelectionRange(); const sh = this.getSheet(); if (sh) { S.selStart = { r: rg.minR, c: 0 }; S.selEnd = { r: rg.maxR, c: sh.kolom.length - 1 }; this.render(); } break; }
        case 'collapse': this.collapseSelection(); break;
        case 'check-all': {
          // baris yang tersaring (disembunyikan filter) tidak ikut dicentang
          const boxes = Array.from(document.querySelectorAll('.row-checkbox')).filter(b => !b.closest('tr.gx-hide'));
          const all = boxes.length > 0 && boxes.every(b => b.checked);
          boxes.forEach(b => b.checked = !all);
          if (App) App.toast(all ? 'Centang dilepas' : '☑ Semua baris dicentang');
          break;
        }
        case 'sort-asc': this.sortSelection('asc'); break;
        case 'sort-desc': this.sortSelection('desc'); break;
        case 'fill-down': this.fillRange('down'); break;
        case 'fill-right': this.fillRange('right'); break;

        // --- merapikan ---
        case 'trim': this.trimSpaces(); break;
        case 'del-empty-rows': this.deleteEmptyRows(); break;
        case 'del-empty-cols': this.deleteEmptyCols(); break;
        case 'compact': this.compactColumns(); break;
        case 'fit-all': this.autoFitAll(); break;
        case 'tidy': this.tidyAll(); break;

        // --- menu kolom (kolom yang sedang dibuka menunya) ---
        case 'col-insert-left': if (this._menuCol != null) this.insertColAt(this._menuCol); break;
        case 'col-insert-right': if (this._menuCol != null) this.insertColAt(this._menuCol + 1); break;
        case 'col-copy': this._selectMenuCol(); this.copySelection(); break;
        case 'col-compact': this._selectMenuCol(); this.compactColumns(); break;
        case 'col-trim': {
          const sh = this.getSheet();
          if (sh && this._menuCol != null) this.trimSpaces({ minR: 0, maxR: sh.baris.length - 1, minC: this._menuCol, maxC: this._menuCol });
          break;
        }

        // --- edit & lain-lain ---
        case 'tab-right': this.moveNext(); break;
        case 'tab-down': this.moveDown(); break;
        case 'undo': this.undo(); break;
        case 'redo': this.redo(); break;
        case 'escape': this.escape(); break;
        default: break;
      }
    },

    // Pakai blok kolom yang sudah ada kalau kolom menu ini termasuk di dalamnya
    _selectMenuCol() {
      const sheet = this.getSheet();
      const ci = this._menuCol;
      if (!sheet || ci == null) return;
      const rg = this.getSelectionRange();
      const whole = rg.minR === 0 && rg.maxR === sheet.baris.length - 1 && ci >= rg.minC && ci <= rg.maxC;
      if (!whole) this.selectColumn(ci);
    },

    // ---------- Pop-up (#gridPopup) ----------
    isPopupOpen() { return !!this._popupOpen; },

    showPopup() {
      const sheet = this.getSheet();
      const el = this._el('gridPopup');
      if (!sheet || !el || S.isEditing || S.fillModeOn) return;
      this._popupOpen = true;

      const rg = this.getSelectionRange();
      const single = this.rangeIsSingle(sheet, rg);
      const multi = !(rg.minR === rg.maxR && rg.minC === rg.maxC);
      const isOneMerge = (sheet.merges || []).some(m =>
        m.s.r === rg.minR && m.e.r === rg.maxR && m.s.c === rg.minC && m.e.c === rg.maxC);

      el.querySelectorAll('[data-grid-action="edit"]').forEach(b => b.classList.toggle('off', !single));
      el.querySelectorAll('[data-grid-action="merge"]').forEach(b => b.classList.toggle('off', !(multi || isOneMerge)));
      el.querySelectorAll('[data-grid-label="merge"]').forEach(s => { s.textContent = isOneMerge ? 'Pisah' : 'Gabung'; });

      this._open(el, true);
      this._placePopup(this._lastRect);
    },

    hidePopup() {
      this._popupOpen = false;
      this._open(this._el('gridPopup'), false);
    },

    _placePopup(rect) {
      const el = this._el('gridPopup');
      if (!el || !this._popupOpen) return;
      if (!rect) { this.hidePopup(); return; }
      const w = el.offsetWidth, h = el.offsetHeight;
      const vw = window.innerWidth, vh = window.innerHeight;
      const limitBottom = vh - 130;                       // sisakan ruang untuk bilah bawah
      let top = rect.top + rect.height + 12;              // utamanya di bawah blok (seperti WPS)
      if (top + h > limitBottom) top = rect.top - h - 12; // kalau tidak muat, di atas
      if (top < 70) top = Math.max(70, Math.min((vh - h) / 2, limitBottom - h)); // blok sangat besar: tengah layar
      let left = rect.left + rect.width / 2 - w / 2;
      left = Math.max(8, Math.min(left, vw - w - 8));
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    },

    // ---------- Bilah format cepat (#gridQuickBar) ----------
    _hideQuick() { this._open(this._el('gridQuickBar'), false); },

    _placeQuick() {
      const sheet = this.getSheet();
      const el = this._el('gridQuickBar');
      if (!el) return;
      const tb = document.querySelector('#tbMain');
      const r = tb ? tb.getBoundingClientRect() : null;
      const bottom = (r && r.height > 0) ? (window.innerHeight - r.top + 8) : 70;
      this._open(el, true);
      el.style.bottom = bottom + 'px';

      const rg = this.getSelectionRange();
      const col = sheet && sheet.kolom[rg.minC];
      const cell = col && sheet.baris[rg.minR] && sheet.baris[rg.minR].cells[col.id];
      const bold = !!(cell && cell.format && cell.format.bold);
      const multi = !(rg.minR === rg.maxR && rg.minC === rg.maxC);
      const isOneMerge = !!(sheet && (sheet.merges || []).some(m =>
        m.s.r === rg.minR && m.e.r === rg.maxR && m.s.c === rg.minC && m.e.c === rg.maxC));
      el.querySelectorAll('[data-grid-action="bold"]').forEach(b => b.classList.toggle('on', bold));
      el.querySelectorAll('[data-grid-action="merge"]').forEach(b => b.classList.toggle('off', !(multi || isOneMerge)));
      const f = this._el('gridFontColorBar'), g = this._el('gridFillColorBar');
      if (f && this._lastF) f.style.background = this._lastF;
      if (g && this._lastB) g.style.background = this._lastB;
    },

    // ---------- Palet warna (#gridPaletteFont / #gridPaletteFill) ----------
    togglePalette(kind) {
      const id = kind === 'color' ? 'gridPaletteFont' : 'gridPaletteFill';
      const el = this._el(id);
      if (!el) return;
      if (this._palOpen && this._palKind === kind) { this.hidePalette(); return; }
      this.hidePalette();
      this._palKind = kind;
      this._palOpen = true;
      this._open(el, true);
      const q = this._el('gridQuickBar');
      const qr = q ? q.getBoundingClientRect() : null;
      el.style.bottom = (qr && qr.height ? (window.innerHeight - qr.top + 8) : 130) + 'px';
      el.style.left = Math.max(8, (window.innerWidth - el.offsetWidth) / 2) + 'px';
    },

    hidePalette() {
      this._palOpen = false;
      this._open(this._el('gridPaletteFont'), false);
      this._open(this._el('gridPaletteFill'), false);
    },

    // ---------- Mode isian ("Tarik panah untuk mengisi sel") ----------
    enterFillMode() {
      if (S.isEditing) return;
      if (!this.getSheet()) return;
      S.fillModeOn = true;
      document.body.classList.add('fill-mode');
      this.hidePopup(); this.hidePalette();
      this._open(this._el('fillModeBar'), true);
      this._refreshFillType();
      this.positionSelectionOverlay();
    },

    exitFillMode(silent) {
      S.fillModeOn = false;
      if (document.body && document.body.classList) document.body.classList.remove('fill-mode');
      this._open(this._el('fillModeBar'), false);
      this._hideFillUI();
      const prev = this._el('fillPreview');
      if (prev) prev.style.display = 'none';
      if (!silent) this.positionSelectionOverlay();
    },

    _refreshFillType() {
      const el = this._el('fillTypePopup');
      if (!el) return;
      el.querySelectorAll('[data-grid-action="fill-type"]').forEach(b => b.classList.toggle('on', b.dataset.value === S.fillType));
    },

    _hideFillUI() { this._open(this._el('fillTypePopup'), false); },

    _placeFillUI(rect) {
      const el = this._el('fillTypePopup');
      if (!el) return;
      if (!rect) { this._open(el, false); return; }
      this._open(el, true);
      const w = el.offsetWidth, h = el.offsetHeight;
      const vw = window.innerWidth, vh = window.innerHeight;
      const limitBottom = vh - 130;
      let top = rect.top + rect.height + 52;               // di bawah panah bawah
      if (top + h > limitBottom) top = rect.top - h - 52;  // atau di atas panah atas
      if (top < 70) top = Math.max(70, (vh - h) / 2);
      let left = rect.left + rect.width / 2 - w / 2;
      left = Math.max(8, Math.min(left, vw - w - 8));
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    },

    // Dipanggil setiap kali kotak seleksi diposisikan ulang
    _positionFloaters(rect) {
      this._lastRect = rect || null;
      const fileView = document.querySelector('#view-file');
      const fileActive = !!(fileView && fileView.classList.contains('active'));
      const modalOpen = !!document.querySelector('.modal.active');

      if (S.isEditing || !fileActive || modalOpen) {
        this.hidePopup(); this.hidePalette(); this._hideQuick(); this._hideFillUI();
        return;
      }
      if (S.fillModeOn) {
        this._hideQuick(); this.hidePopup(); this.hidePalette();
        this._placeFillUI(rect);
        return;
      }
      this._hideFillUI();
      this._placeQuick();
      if (this._popupOpen) this._placePopup(rect);
    },

    // ============ KELUAR BLOK / TAB KE BAWAH ============
    moveDown() { this.moveNext({ down: true }); },

    // Lepas blok: kembali ke satu sel (sel awal blok)
    collapseSelection() {
      this.hidePopup(); this.hidePalette();
      S.selEnd = { ...S.selStart };
      this.render();
      this.updateFormulaBar();
    },

    // Tombol Esc: tutup mode isian / menu, lalu lepas blok
    escape() {
      if (S.isEditing) return;
      if (S.fillModeOn) { this.exitFillMode(); return; }
      if (this.isPopupOpen() || this._palOpen) { this.hidePopup(); this.hidePalette(); return; }
      this.collapseSelection();
    },

    // ============ HEADER: seret untuk blok kelompok ============
    _refreshHeaderVisuals() {
      const rg = this.getSelectionRange();
      document.querySelectorAll('.grid-table thead th').forEach(th => {
        const tc = th.querySelector('.th-content');
        if (!tc) return;
        const c = parseInt(tc.dataset.col, 10);
        th.classList.toggle('col-head-selected', c >= rg.minC && c <= rg.maxC);
      });
      document.querySelectorAll('td[data-rowhead]').forEach(td => {
        const r = parseInt(td.dataset.rowhead, 10);
        td.classList.toggle('row-head-selected', r >= rg.minR && r <= rg.maxR);
      });
    },

    // kind: 'col' (huruf A,B,C) atau 'row' (nomor 1,2,3)
    _headerPointer(kind, idx, e) {
      const sheet = this.getSheet();
      if (!sheet || S.isEditing) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (S.fillModeOn) this.exitFillMode();
      this.hidePalette();
      const popupWasOpen = this.isPopupOpen();
      this.hidePopup();

      const isCol = kind === 'col';
      const lastR = sheet.baris.length - 1, lastC = sheet.kolom.length - 1;
      const rg = this.getSelectionRange();
      const whole = isCol ? (rg.minR === 0 && rg.maxR === lastR) : (rg.minC === 0 && rg.maxC === lastC);
      const lo = isCol ? rg.minC : rg.minR, hi = isCol ? rg.maxC : rg.maxR;
      const covered = whole && idx >= lo && idx <= hi;                         // sudah terblok
      const extend = !!(e.shiftKey && e.pointerType === 'mouse' && whole);     // Shift+klik (desktop)
      const anchor = extend ? (isCol ? S.selStart.c : S.selStart.r) : idx;
      const setSel = (a, b) => {
        if (isCol) { S.selStart = { r: 0, c: a }; S.selEnd = { r: lastR, c: b }; }
        else { S.selStart = { r: a, c: 0 }; S.selEnd = { r: b, c: lastC }; }
      };
      const curEnd = () => (isCol ? S.selEnd.c : S.selEnd.r);

      const x0 = e.clientX, y0 = e.clientY;
      let moved = false, dragged = false;

      if (!covered || extend) { setSel(anchor, idx); this.updateSelectionVisualsOnly(); }

      const onMove = (ev) => {
        const cx = ev.clientX, cy = ev.clientY;
        if (cx == null || cy == null) return;
        if (!moved && (Math.abs(cx - x0) > 8 || Math.abs(cy - y0) > 8)) {
          moved = true;
          if (covered && !extend) setSel(idx, idx);   // menyeret dari kelompok lama = mulai kelompok baru
        }
        if (!moved) return;
        if (ev.cancelable) ev.preventDefault();

        // gulir otomatis di tepi layar
        const gm = document.querySelector('#gridMain');
        if (gm) {
          if (isCol) {
            if (cx > window.innerWidth - 40) gm.scrollLeft += 18;
            else if (cx < 110) gm.scrollLeft -= 18;
          } else {
            if (cy > window.innerHeight - 170) gm.scrollTop += 18;
            else if (cy < 150) gm.scrollTop -= 18;
          }
        }

        const elAt = document.elementFromPoint(cx, cy);
        let n = null;
        if (elAt && elAt.closest) {
          if (isCol) {
            const t = elAt.closest('[data-col]');
            if (t) n = parseInt(t.dataset.col, 10);
          } else {
            const t = elAt.closest('[data-rowhead], td[data-row]');
            if (t) n = parseInt(t.dataset.rowhead != null ? t.dataset.rowhead : t.dataset.row, 10);
          }
        }
        if (n != null && !isNaN(n) && n !== curEnd()) {
          setSel(anchor, n);
          dragged = true;
          this.updateSelectionVisualsOnly();
        } else if (!dragged && covered && !extend) {
          this.updateSelectionVisualsOnly();
        }
      };

      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);

        if (dragged || (moved && covered && !extend)) {      // selesai menyeret kelompok: tampilkan menu
          this.render(); this.updateFormulaBar(); this.showPopup();
          return;
        }
        if (moved) { this.updateSelectionVisualsOnly(); this.updateFormulaBar(); return; }

        if (covered && !extend) {                            // ketuk lagi pada yang sudah terblok
          if (isCol) this.openColMenu(idx);
          else if (!popupWasOpen) { this.updateFormulaBar(); this.showPopup(); }
        } else {
          this.render(); this.updateFormulaBar();
        }
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    },

    // ============ ZOOM (cubit dua jari / Ctrl+roda) ============
    bindZoom() {
      const gm = document.querySelector('#gridMain');
      if (!gm || gm._zoomBound) return;
      gm._zoomBound = true;
      gm.style.touchAction = 'pan-x pan-y';   // browser tidak ikut memperbesar halaman di area grid
      let d0 = 1, z0 = 1, on = false;
      const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

      gm.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          on = true; this._pinching = true;
          d0 = dist(e.touches) || 1; z0 = this.getZoom();
          this.hidePopup(); this.hidePalette();
        }
      }, { passive: true });

      gm.addEventListener('touchmove', (e) => {
        if (!on || e.touches.length !== 2) return;
        if (e.cancelable) e.preventDefault();
        const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        this.setZoom(z0 * dist(e.touches) / d0, mx, my);
      }, { passive: false });

      const end = (e) => {
        if (!on) return;
        if (e.touches && e.touches.length >= 2) return;
        on = false;
        setTimeout(() => { this._pinching = false; }, 300);
        this._saveZoom();
      };
      gm.addEventListener('touchend', end, { passive: true });
      gm.addEventListener('touchcancel', end, { passive: true });

      gm.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.setZoom(this.getZoom() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
        clearTimeout(this._zoomSaveT);
        this._zoomSaveT = setTimeout(() => this._saveZoom(), 400);
      }, { passive: false });
    },

    // Titik (fx,fy) di layar tetap berada di tempatnya selama zoom (seperti Excel/WPS)
    setZoom(z, fx, fy) {
      const gm = document.querySelector('#gridMain');
      const box = document.querySelector('#gridContainer');
      if (!gm || !box) return;
      z = Math.max(0.4, Math.min(4, Math.round(z * 100) / 100));
      const old = this.getZoom();
      if (z === old) return;
      const gr = gm.getBoundingClientRect();
      if (fx == null) fx = gr.left + gr.width / 2;
      if (fy == null) fy = gr.top + gr.height / 2;
      const cx = (gm.scrollLeft + fx - gr.left) / old;
      const cy = (gm.scrollTop + fy - gr.top) / old;
      S.zoom = z;
      box.style.zoom = z === 1 ? '' : String(z);
      gm.scrollLeft = cx * z - (fx - gr.left);
      gm.scrollTop = cy * z - (fy - gr.top);
      this.positionSelectionOverlay();
    },

    _saveZoom() {
      try { localStorage.setItem('stokku_zoom', String(S.zoom)); } catch (e) { /* diabaikan */ }
      const App = global.Stokku.App;
      if (App) App.toast('🔍 Zoom ' + Math.round(S.zoom * 100) + '%');
    },

    // Ubah lebar kolom langsung di DOM saat menyeret (tanpa render ulang)
    _applyColWidthLive(ci, w) {
      const th = document.querySelector(`.grid-table thead th:nth-child(${ci + 3})`);
      if (th) { th.style.width = w + 'px'; th.style.minWidth = w + 'px'; }
      document.querySelectorAll(`td[data-col="${ci}"]`).forEach(td => {
        td.style.width = w + 'px';
        td.style.minWidth = w + 'px';
      });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
