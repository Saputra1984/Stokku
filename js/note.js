// note.js : editor catatan
(function(global) {
  'use strict';
  const { Storage } = global.Stokku;
  const App = () => global.Stokku.App;
  const bar = document.getElementById('noteBar');
  if (!bar) return;

  const css = document.createElement('style');
  css.textContent =
    '#noteBar{position:sticky;top:-10px;z-index:2;background:var(--bg-alt);padding:4px}' +
    '.nb-row{display:flex;gap:4px;overflow-x:auto;padding:2px 0}' +
    '.nb-row>*{flex:0 0 auto;width:auto;min-width:38px;padding:6px 10px;font-size:13px}' +
    '.nb-row input[type=color]{width:24px;height:18px;border:0;padding:0;background:none;vertical-align:middle}' +
    '#noteEditor{min-height:60vh;outline:0;padding:10px 4px;font-size:16px;line-height:1.6;white-space:pre-wrap;word-break:break-word}' +
    '#noteEditor ul,#noteEditor ol{padding-left:26px}' +
    '.modal.active{z-index:950!important}';
  document.head.appendChild(css);

  const ed = document.createElement('div');
  ed.id = 'noteEditor'; ed.contentEditable = 'true';
  let note = null, api = null, timer = null, range = null, kotor = false;

  // hanya tag dan gaya yang aman (data bisa berasal dari file impor)
  const BOLEH = ['DIV','P','BR','B','STRONG','I','EM','U','S','SPAN','FONT','UL','OL','LI','TABLE','TBODY','TR','TD','TH','H1','H2','H3'];
  function aman(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.body.querySelectorAll('script,style,iframe,object,svg,math').forEach(n => n.remove());
    Array.from(doc.body.querySelectorAll('*')).forEach(n => {
      if (!BOLEH.includes(n.tagName)) return n.replaceWith(...n.childNodes);
      Array.from(n.attributes).forEach(a => {
        const ok = (a.name === 'style' && !/url\(|expression|position/i.test(a.value)) ||
          (n.tagName === 'FONT' && ['face','color','size'].includes(a.name));
        if (!ok) n.removeAttribute(a.name);
      });
    });
    return doc.body.innerHTML;
  }

  function simpan() {
    clearTimeout(timer);
    if (!note || !kotor || !Storage.getFile(note.id)) return;
    note.html = ed.innerHTML;
    note.text = ed.innerText;
    note.updatedAt = Date.now();
    if (Storage.save()) kotor = false;
  }
  const berubah = () => { kotor = true; clearTimeout(timer); timer = setTimeout(simpan, 500); };
  ed.addEventListener('input', berubah);
  ed.addEventListener('blur', simpan);
  global.addEventListener('popstate', simpan);
  global.addEventListener('pagehide', simpan);

  ed.addEventListener('keydown', e => e.stopPropagation());   // jangan ditangkap tombol grid
  ed.addEventListener('paste', e => {                          // tempel sebagai teks bersih
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });

  document.addEventListener('selectionchange', () => {
    const s = getSelection();
    if (s.rangeCount && ed.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange();
  });
  function fokus() {
    ed.focus();
    if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
  }
  function perintah(cmd, val) {
    fokus();
    document.execCommand('styleWithCSS', false, cmd !== 'fontSize');
    document.execCommand(cmd, false, val);
    berubah();
  }

  bar.querySelectorAll('button').forEach(b => b.addEventListener('pointerdown', e => e.preventDefault()));
  bar.querySelectorAll('button[data-cmd]').forEach(b => b.addEventListener('click', () => perintah(b.dataset.cmd)));
  bar.querySelectorAll('select[data-cmd],input[data-cmd]').forEach(i => i.addEventListener('change', () => {
    if (i.value) perintah(i.dataset.cmd, i.value);
    if (i.tagName === 'SELECT') i.value = '';
  }));

  // paragraf awal masuk ke dalam
  bar.querySelector('#nbIndent').addEventListener('click', () => {
    fokus();
    const blok = () => Array.from(ed.querySelectorAll('div,p'))
      .filter(b => range && range.intersectsNode(b) && !b.querySelector('div,p'));
    let list = blok();
    if (!list.length) { document.execCommand('formatBlock', false, 'div'); range = getSelection().getRangeAt(0); list = blok(); }
    const pasang = list.some(b => !b.style.textIndent);
    list.forEach(b => { b.style.textIndent = pasang ? '2.5em' : ''; });
    berubah();
  });

  bar.querySelector('#nbSave').addEventListener('click', () => {
    kotor = true; simpan();
    App().toast('✅ Tersimpan', 'success');
    const d = global.Stokku.Drive; if (d) d.syncOnSave();
  });
  bar.querySelector('#nbCopy').addEventListener('click', () => api.copyAll(ed.innerText));
  bar.querySelector('#nbRename').addEventListener('click', () => {
    simpan();
    App().promptInput({
      title: 'Ganti Nama', label: 'Nama Catatan', value: note.nama,
      onOk: v => { if (Storage.renameFile(note.id, v || '')) { App().closeModals(); api.drawTabs(); } }
    });
  });
  bar.querySelector('#nbDelete').addEventListener('click', () => {
    if (note.locked) return App().toast('🔒 File digembok. Buka gemboknya dulu.', 'error');
    App().promptConfirm({
      title: 'Hapus Catatan', msg: 'Hapus "' + note.nama + '"?',
      onOk: () => { const id = note.id; App().closeModals(); note = null; Storage.deleteFile(id); api.closeTab(id); }
    });
  });

  global.Stokku.Note = {
    mount(f, tools, body, fungsi) {
      simpan();
      note = f; api = fungsi; kotor = false; range = null;
      const lama = String(f.text || '').split('\n')
        .map(l => '<div>' + (App().esc(l) || '<br>') + '</div>').join('');
      ed.innerHTML = f.html ? aman(f.html) : (f.text ? lama : '');
      bar.style.display = '';
      body.append(bar, ed);
      document.execCommand('defaultParagraphSeparator', false, 'div');
    }
  };

  // ===== TABEL =====
  css.textContent +=
    '#noteEditor table{border-collapse:collapse;width:100%;table-layout:fixed;margin:6px 0}' +
    '#noteEditor td,#noteEditor th{border:1px solid var(--fg-muted);padding:4px 6px;vertical-align:top;text-indent:0}';

  bar.querySelector('#nbTable').addEventListener('click', () => {
    App().promptInput({
      title: '▦ Sisipkan Tabel', label: 'Baris x Kolom', value: '3x3', okText: 'Buat',
      onOk: v => {
        const [r, c] = String(v).toLowerCase().split('x').map(n => parseInt(n, 10));
        if (!(r >= 1 && r <= 50 && c >= 1 && c <= 10)) return App().toast('Maksimal 50 baris x 10 kolom', 'error');
        App().closeModals();
        const baris = '<tr>' + '<td><br></td>'.repeat(c) + '</tr>';
        perintah('insertHTML', '<table><tbody>' + baris.repeat(r) + '</tbody></table><div><br></div>');
      }
    });
  });

  bar.querySelectorAll('[data-tabel]').forEach(b => b.addEventListener('click', () => {
    let n = range && range.startContainer;
    if (n && n.nodeType !== 1) n = n.parentElement;
    const sel = n && n.closest('td,th');
    if (!sel || !ed.contains(sel)) return App().toast('Taruh kursor di dalam tabel dulu');
    const tr = sel.parentElement, tabel = sel.closest('table'), i = sel.cellIndex;
    const kosong = () => { const td = document.createElement('td'); td.appendChild(document.createElement('br')); return td; };
    const aksi = b.dataset.tabel;

    if (aksi === 'baris') {
      const baru = document.createElement('tr');
      Array.from(tr.cells).forEach(() => baru.appendChild(kosong()));
      tr.after(baru);
    } else if (aksi === 'kolom') {
      if (tr.cells.length >= 10) return App().toast('Maksimal 10 kolom');
      Array.from(tabel.rows).forEach(x => x.insertBefore(kosong(), x.cells[i + 1] || null));
    } else if (aksi === 'hapusBaris') {
      tr.remove();
    } else if (aksi === 'hapusKolom') {
      Array.from(tabel.rows).forEach(x => { if (x.cells[i]) x.deleteCell(i); });
    }
    if (aksi === 'hapusTabel' || !tabel.rows.length || !tabel.rows[0].cells.length) tabel.remove();
    berubah();
  }));
})(typeof window !== 'undefined' ? window : globalThis);
