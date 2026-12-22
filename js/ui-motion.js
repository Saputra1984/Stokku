(function () {
  'use strict';

  // 1. Efek ripple ringan di SEMUA tombol (aman untuk data-grid-keepfocus & cell-edit)
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest(
      '.btn, .icon-btn, .tb-btn, .menu-item, .gx-btn, .gx-fb, .gx-fbtn, .gx-uh, .tab-btn, .ctx-item, .sheet-tab, .sheet-add-btn'
    );
    if (!btn || btn.disabled || btn.classList.contains('off')) return;

    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement('span');
    ripple.className = 'ui-ripple';
    ripple.style.width = ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;

    btn.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  }, { passive: true });

  // 2. Baca state asli langsung dari Grid & sheet.view
  function getGridState() {
    try {
      const Grid = window.Stokku && window.Stokku.Grid;
      const sheet = Grid && typeof Grid.getSheet === 'function' ? Grid.getSheet() : null;
      const view = (sheet && sheet.view) || {};
      const freeze = view.freeze || {};
      const S = (Grid && Grid.S) || {};
      const dirtyDot = document.getElementById('dirtyDot');
      return {
        freezeCols: (freeze.cols || 0) > 0,
        freezeRows: (freeze.rows || 0) > 0,
        filterOn: !!view.filterOn,
        hasFilters: !!(
          (view.filters && Object.keys(view.filters).length > 0) ||
          (view.filterHidden && view.filterHidden.length > 0)
        ),
        hasHiddenCols: !!(view.hiddenCols && view.hiddenCols.length > 0),
        fillModeOn: !!S.fillModeOn,
        isDirty: !!(dirtyDot && dirtyDot.style.display !== 'none')
      };
    } catch (e) {
      return {
        freezeCols: false,
        freezeRows: false,
        filterOn: false,
        hasFilters: false,
        hasHiddenCols: false,
        fillModeOn: false,
        isDirty: false
      };
    }
  }

  function setToggleBtn(btn, active, activeHtml, idleHtml, cls = 'is-active-ui') {
    if (!btn) return;
    btn.classList.toggle(cls, active);
    btn.setAttribute('aria-pressed', String(active));
    if (activeHtml && idleHtml) {
      btn.innerHTML = active ? activeHtml : idleHtml;
    }
  }

  function syncAllButtons() {
    const st = getGridState();

    // Freeze / Unfreeze Kolom & Baris
    setToggleBtn(
      document.getElementById('gmFreeze'),
      st.freezeCols,
      '<svg class="ico"><use href="#ic-freeze"/></svg> Unfreeze (Kolom)',
      '<svg class="ico"><use href="#ic-freeze"/></svg> Freeze (Kolom)',
      'is-frozen'
    );
    setToggleBtn(
      document.querySelector('[data-grid-action="freeze-rows"]'),
      st.freezeRows,
      '<svg class="ico"><use href="#ic-freeze"/></svg> Unfreeze (Baris)',
      '<svg class="ico"><use href="#ic-freeze"/></svg> Freeze (Baris)',
      'is-frozen'
    );

    // Filter Kolom
    setToggleBtn(
      document.querySelector('[data-grid-action="filter-toggle"]'),
      st.filterOn,
      'Filter Kolom (Aktif)',
      'Filter Kolom (Mati)',
      'is-active-ui'
    );

    // Isian Cepat
    setToggleBtn(
      document.querySelector('[data-grid-action="fill-mode"]'),
      st.fillModeOn,
      'Isian Cepat (Aktif)',
      'Isian Cepat (seret panah)',
      'is-active-ui'
    );

    // Penanda halus bila ada kolom tersembunyi / filter aktif / perubahan belum disimpan
    const showAllBtn = document.querySelector('[data-grid-action="col-show-all"]');
    if (showAllBtn) showAllBtn.classList.toggle('is-hint-ui', st.hasHiddenCols);

    const clearFilterBtn = document.querySelector('[data-grid-action="filter-clear"]');
    if (clearFilterBtn) clearFilterBtn.classList.toggle('is-hint-ui', st.hasFilters);

    const saveBtn = document.getElementById('btnSave');
    if (saveBtn) saveBtn.classList.toggle('is-hint-ui', st.isDirty);
  }

  // 3. Sinkronkan setiap selesai klik tombol / buka menu / pindah sheet / simpan
  document.addEventListener('click', (e) => {
    if (
      e.target.closest('[data-grid-action]') ||
      e.target.closest('#gmFreeze') ||
      e.target.closest('#tbMore') ||
      e.target.closest('#btnSave') ||
      e.target.closest('#btnUndo') ||
      e.target.closest('#btnRedo') ||
      e.target.closest('.sheet-tab') ||
      e.target.closest('.th-content')
    ) {
      setTimeout(syncAllButtons, 0);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(syncAllButtons, 150));
  } else {
    setTimeout(syncAllButtons, 150);
  }
})();

// Tombol toolbar menyala sesuai format sel yang dipilih
(function () {
  'use strict';
  const Grid = window.Stokku && window.Stokku.Grid;
  if (!Grid) return;

  const style = document.createElement('style');
  style.textContent =
    '#tbMain .gw-item.is-on-ui{background:var(--accent)!important;color:#fff!important;border-radius:8px}';
  document.head.appendChild(style);

  function mark(action, on) {
    document.querySelectorAll('#tbMain [data-grid-action="' + action + '"]').forEach(btn => {
      btn.classList.toggle('is-on-ui', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function syncFormatButtons() {
    const sheet = Grid.getSheet();
    if (!sheet) return;
    const rg = Grid.getSelectionRange();
    const row = sheet.baris[rg.minR], col = sheet.kolom[rg.minC];
    const cell = row && col && row.cells[col.id];
    const f = (cell && cell.format) || {};

    mark('bold', !!f.bold);
    mark('font-color', !!f.color);
    mark('fill-color', !!f.bgColor && f.bgColor !== 'transparent');
    mark('merge', (sheet.merges || []).some(m =>
      m.s.r === rg.minR && m.e.r === rg.maxR && m.s.c === rg.minC && m.e.c === rg.maxC));
  }

  // updateFormulaBar dipanggil setiap pilihan sel atau tampilan berubah
  const base = Grid.updateFormulaBar;
  Grid.updateFormulaBar = function () {
    base.apply(this, arguments);
    syncFormatButtons();
  };
})();
