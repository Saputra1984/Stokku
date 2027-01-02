// formulabar.js : bilah isi sel bisa diedit, fx tetap di mode edit, kurung berpasangan
(function(global) {
  'use strict';
  const { Grid } = global.Stokku;
  const S = Grid.S;
  const $ = s => document.querySelector(s);
  const App = () => global.Stokku.App;
  const bar = $('#formulaBar'), nilai = $('#fbValue');
  if (!bar || !nilai) return;

  const css = document.createElement('style');
  css.textContent =
    '#formulaBar{height:auto;align-items:flex-start}' +
    '#fbValue,#fbEdit{flex:1;min-width:0}' +
    '#fbValue{max-height:4.5em;overflow-y:auto;white-space:pre-wrap;word-break:break-word;line-height:1.5;min-height:1.5em}' +
    '#fbEdit .cell-edit{max-height:4.5em!important;overflow-y:auto!important;min-height:1.5em;padding:2px 6px;line-height:1.5}' +
    '.fb-btn{display:none;border:0;background:none;color:var(--accent);font-size:20px;padding:0 10px}';
  document.head.appendChild(css);

  const host = document.createElement('div');
  host.id = 'fbEdit'; host.style.display = 'none';
  bar.appendChild(host);

  const tombol = (teks, fn) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'fb-btn'; b.textContent = teks;
    b.addEventListener('pointerdown', e => e.preventDefault());
    b.addEventListener('click', fn);
    bar.appendChild(b);
    return b;
  };
  const batal = tombol('✕', () => {
    const el = $('.cell-edit');
    if (el) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  const ok = tombol('✓', () => {
    const el = $('.cell-edit');
    if (el) { Grid._keepEditUntil = 0; el.blur(); }
  });

  function rapikan() {
    const diBilah = S.isEditing && !!host.querySelector('.cell-edit');
    if (!S.isEditing) host.innerHTML = '';
    host.style.display = diBilah ? 'block' : 'none';
    nilai.style.display = diBilah ? 'none' : '';
    batal.style.display = ok.style.display = S.isEditing ? 'block' : 'none';
  }

  // ketuk bilah = pindahkan kotak edit ke bilah
  nilai.addEventListener('pointerdown', e => { if (S.isEditing) e.preventDefault(); });
  nilai.addEventListener('click', () => {
    const sheet = Grid.getSheet(); if (!sheet) return;
    if (!S.isEditing) {
      const rg = Grid.getSelectionRange();
      if (!Grid.rangeIsSingle(sheet, rg)) return;
      const cell = sheet.baris[rg.minR].cells[sheet.kolom[rg.minC].id] || {};
      Grid.startEdit(String(cell.formula || cell.v || ''));
    }
    const el = $('.cell-edit'); if (!el) return;
    Grid._keepEditUntil = Date.now() + 500;
    host.style.display = 'block';
    host.appendChild(el);
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.dispatchEvent(new Event('input'));
    rapikan();
  });

  const mulai = Grid.startEdit;
  Grid.startEdit = function(prefill) {
    if (!S.isEditing) host.innerHTML = '';
    mulai.call(this, prefill === undefined ? null : prefill);
    rapikan();
  };
  const toolbar = Grid.updateToolbar;
  Grid.updateToolbar = function() { toolbar.call(this); rapikan(); };
  const info = Grid.updateFormulaBar;
  Grid.updateFormulaBar = function() {
    info.apply(this, arguments); rapikan();
    requestAnimationFrame(() => Grid.positionSelectionOverlay());   // tinggi bilah bisa berubah
  };

  // ---------- kurung berpasangan ----------
  const sisip = (el, teks, mundur) => {
    el.setRangeText(teks, el.selectionStart, el.selectionEnd, 'end');
    if (mundur) el.setSelectionRange(el.selectionStart - mundur, el.selectionStart - mundur);
    el.dispatchEvent(new Event('input'));
  };

  document.addEventListener('input', e => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('cell-edit')) return;
    if (!host.contains(el)) nilai.textContent = el.value;      // bilah ikut tampil
    if (e.inputType !== 'insertText' || !el.value.startsWith('=')) return;
    const p = el.selectionStart;
    if (e.data === '(') el.setRangeText(')', p, p);
    else if (e.data === ')' && el.value[p] === ')') el.setRangeText('', p, p + 1);
    else return;
    el.setSelectionRange(p, p);
  });

  // tombol ( ) di bilah keyboard, dan fx di bilah bawah
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest) return;
    if (e.target.closest('#tbFx') || (S.isEditing && e.target.closest('#modalFormula'))) e.preventDefault();
  }, true);

  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const el = $('.cell-edit');
    const kurung = e.target.closest('[data-ins="("], [data-ins=")"]');
    if (kurung && el && el.value.startsWith('=')) {
      e.stopImmediatePropagation();
      const p = el.selectionStart;
      if (kurung.dataset.ins === '(') sisip(el, '()', 1);
      else if (el.value[p] === ')') el.setSelectionRange(p + 1, p + 1);
      else sisip(el, ')');
      return;
    }

    if (e.target.closest('#tbFx') && S.isEditing) {      // jangan keluar dari edit
      e.stopImmediatePropagation();
      $('#formulaGuide').style.display = 'none';
      $('#modalFormula').classList.add('active');
      return;
    }

    const fx = e.target.closest('[data-fx]');
    if (!fx) return;
    e.stopImmediatePropagation();
    const nama = fx.dataset.fx.slice(1, -1);
    const sedangEdit = S.isEditing;
    App().closeModals();
    if (!sedangEdit) {
      const teks = nama ? '=' + nama + '()' : '=';
      Grid.startEdit(teks);
      setTimeout(() => {
        const baru = $('.cell-edit');
        if (baru && nama) baru.setSelectionRange(teks.length - 1, teks.length - 1);
      }, 90);
      return;
    }
    if (!el) return;
    el.focus();
    if (!el.value.startsWith('=')) {          // teks biasa diganti rumus
      el.value = '=';
      el.setSelectionRange(1, 1);
    }
    if (nama) sisip(el, nama + '()', 1);
    else el.dispatchEvent(new Event('input'));
  }, true);

  rapikan();
})(typeof window !== 'undefined' ? window : globalThis);
