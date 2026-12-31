// keypad.js : keyboard angka & rumus
(function(global) {
  'use strict';
  const { Grid } = global.Stokku;
  const S = Grid.S;
  const KEY = 'stokku_keypad';
  let angka = false;
  try { angka = localStorage.getItem(KEY) === '1'; } catch (e) {}

  // [label, isi] ; isi diawali '@' = perintah
  const UTAMA = [
    ['ABC','@abc'], ['(','('], [')',')'], [':',':'], ['⌫','@hapus'],
    ['7','7'], ['8','8'], ['9','9'], ['÷','/'], ['fx','@fx'],
    ['4','4'], ['5','5'], ['6','6'], ['×','*'], ['%','%'],
    ['1','1'], ['2','2'], ['3','3'], ['−','-'], ['&','&'],
    ['0','0'], ['000','000'], ['.','.'], ['+','+'], ['=','='],
    ['Batal','@batal'], ['←','@kiri'], ['→','@kanan'], [',',','], ['↵','@enter'], ['Spasi',' ']
  ];
  const FX = [
    ...['SUM','AVG','MIN','MAX','COUNT','COUNTA','IF','AND','OR','NOT','IFERROR','SUMIF','COUNTIF','SUMPRODUCT','VLOOKUP','ROUND','ROUNDUP','ROUNDDOWN','INT','ABS','MOD'].map(n => [n, '@f:' + n]),
    ['"','"'], ['>','>'], ['<','<'], ['>=','>='], ['<=','<='], ['<>','<>'], ['^','^'], ['$','$'],
    ['⌫','@hapus'], ['Kembali','@utama']
  ];

  const css = document.createElement('style');
  css.textContent =
    '#keypad{max-height:45vh;overflow-y:auto;display:none;flex-shrink:0;grid-template-columns:repeat(5,1fr);gap:4px;padding:6px;' +
    'background:var(--bg-alt);border-top:1px solid var(--border)}' +
    '#keypad button{height:40px;border:1px solid var(--border);border-radius:8px;background:var(--bg);' +
    'color:var(--fg);font-size:17px;touch-action:manipulation}';
  document.head.appendChild(css);

  const pad = document.createElement('div');
  pad.id = 'keypad';
  document.querySelector('#view-file').appendChild(pad);

  const editor = () => document.querySelector('.cell-edit');

  function isi(teks, mundur) {
    const el = editor(); if (!el) return;
    el.setRangeText(teks, el.selectionStart, el.selectionEnd, 'end');
    if (mundur) el.setSelectionRange(el.selectionStart - mundur, el.selectionStart - mundur);
    el.dispatchEvent(new Event('input'));
  }

  function ganti(mode) {                 // pindah keyboard angka <-> HP
    angka = mode;
    try { localStorage.setItem(KEY, mode ? '1' : '0'); } catch (e) {}
    const el = editor(); if (!el) return;
    el.setAttribute('inputmode', mode ? 'none' : 'text');
    const a = el.selectionStart, b = el.selectionEnd;
    Grid._keepEditUntil = Date.now() + 400;
    el.blur(); el.focus();               // supaya keyboard HP ikut tutup / buka
    el.setSelectionRange(a, b);
    Grid.updateToolbar();
  }

  function tekan(v) {
    const el = editor(); if (!el) return;
    if (v === '(') return isi('()', 1);
    if (v === ')' && el.value[el.selectionStart] === ')') {
      return el.setSelectionRange(el.selectionStart + 1, el.selectionStart + 1);
    }
    if (v[0] !== '@') return isi(v);
    const a = el.selectionStart, b = el.selectionEnd;
    if (v === '@hapus') {
      if (a === b && a === 0) return;
      el.setRangeText('', a === b ? a - 1 : a, b, 'end');
      el.dispatchEvent(new Event('input'));
    } else if (v === '@kiri' || v === '@kanan') {
      const p = Math.max(0, v === '@kiri' ? a - 1 : b + 1);
      el.setSelectionRange(p, p);
    } else if (v === '@fx') gambar(FX);
    else if (v === '@utama') gambar(UTAMA);
    else if (v.startsWith('@f:')) {
      if (a === 0 && b === el.value.length) el.value = '';      // seluruh isi terpilih: ganti
      if (!el.value.startsWith('=')) {
        const p = el.selectionStart;
        el.value = '=' + el.value;
        el.setSelectionRange(p + 1, p + 1);
      }
      isi(v.slice(3) + '()', 1);
      gambar(UTAMA);
    }
    else if (v === '@abc') ganti(false);
    else if (v === '@enter') Grid.run('tab-down');
    else if (v === '@batal') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  }

  function tombol(label, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.addEventListener('pointerdown', e => e.preventDefault());   // kursor tetap di sel
    b.addEventListener('click', fn);
    return b;
  }

  function gambar(daftar) {
    pad.innerHTML = '';
    daftar.forEach(([label, v]) => {
      const b = tombol(label, () => tekan(v));
      if (label === 'Spasi') b.style.gridColumn = '1 / -1';
      pad.appendChild(b);
    });
  }
  gambar(UTAMA);

  // tombol "123" di bilah keyboard
  const bar = document.querySelector('#tbEditing');
  if (bar) {
    const b = tombol('123', () => ganti(!angka));
    b.className = 'tb-btn';
    bar.insertBefore(b, bar.firstChild);
  }

  const mulai = Grid.startEdit;
  Grid.startEdit = function(prefill) {
    mulai.call(this, prefill === undefined ? null : prefill);
    const el = editor();
    if (el && angka) el.setAttribute('inputmode', 'none');
  };

  const toolbar = Grid.updateToolbar;
  Grid.updateToolbar = function() {
    toolbar.call(this);
    pad.style.display = S.isEditing && angka ? 'grid' : 'none';
    if (!S.isEditing) gambar(UTAMA);
  };
})(typeof window !== 'undefined' ? window : globalThis);
