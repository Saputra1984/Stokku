// docs.js  (MUAT PALING AKHIR): catatan teks kosong, tab multi-file, buka Word (.docx) & PDF
(function(global) {
  'use strict';
  const { Storage, App, Grid } = global.Stokku;

  const open = [];            // tab yang terbuka: id file, atau 'doc:n' untuk Word/PDF
  const docs = {};            // isi Word/PDF (hanya selama aplikasi terbuka)
  let active = null, docNo = 0;

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (text, fn, cls) => {
    const b = el('button', cls || 'btn', text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  const css = el('style');
  css.textContent =
    '#dx{position:fixed;left:0;right:0;top:0;height:var(--app-height,100dvh);z-index:900;display:none;flex-direction:column;background:var(--bg);color:var(--fg)}' +
    '#dx.open{display:flex}' +
    '.dx-tabs{display:flex;flex-shrink:0;gap:4px;overflow-x:auto;padding:6px;background:var(--bg-alt);border-bottom:1px solid var(--border)}' +
    '.dx-tab{display:flex;flex-shrink:0;border:1px solid var(--border);border-radius:8px}' +
    '.dx-tab.on{border-color:var(--accent);color:var(--accent)}' +
    '.dx-tab button,.dx-plus{background:none;border:0;color:inherit;font:inherit;font-size:13px;padding:6px 10px}' +
    '.dx-tools{display:flex;flex-shrink:0;gap:6px;padding:6px;overflow-x:auto}' +
    '.dx-body{flex:1;overflow:auto;padding:10px}' +
    '.dx-body,.dx-body *{-webkit-user-select:text;user-select:text}' +
    '.dx-body textarea{width:100%;height:100%;border:0;outline:0;resize:none;background:transparent;color:inherit;font-family:inherit;font-size:14px;line-height:1.5}' +
    '.dx-word{background:#fff;color:#111;padding:14px;border-radius:6px}' +
    '.dx-word img,.dx-body canvas{max-width:100%;height:auto}' +
    '.dx-word table{border-collapse:collapse}.dx-word td,.dx-word th{border:1px solid #999;padding:4px}' +
    '.dx-body pre{white-space:pre-wrap;font-family:inherit;font-size:12px;line-height:1.5;margin:4px 0 16px}';
  document.head.appendChild(css);

  const box = el('div'); box.id = 'dx';
  const topTabs = el('div', 'dx-tabs'), tools = el('div', 'dx-tools'), body = el('div', 'dx-body');
  box.append(topTabs, tools, body);
  document.body.appendChild(box);

  const gridTabs = el('div', 'dx-tabs');
  const sheetBar = document.getElementById('sheetTabsContainer');
  if (sheetBar) sheetBar.before(gridTabs);

  const nameOf = (id) => docs[id] ? docs[id].name : (Storage.getFile(id) || {}).nama;

  function drawTabs() {
    for (let i = open.length - 1; i >= 0; i--) if (!nameOf(open[i])) open.splice(i, 1);
    [topTabs, gridTabs].forEach(bar => {
      bar.innerHTML = '';
      open.forEach(id => {
        const tab = el('div', 'dx-tab' + (id === active ? ' on' : ''));
        tab.append(btn(nameOf(id), () => show(id), 'x'), btn('×', () => closeTab(id), 'x'));
        bar.appendChild(tab);
      });
      bar.appendChild(btn('+', chooser, 'dx-plus'));
    });
  }

  function addTab(id) {
    if (!open.includes(id)) open.push(id);
    active = id;
    drawTabs();
  }

  function hide() { box.classList.remove('open'); }

  function closeTab(id) {
    open.splice(open.indexOf(id), 1);
    delete docs[id];
    if (id !== active) return drawTabs();
    active = null;
    if (open.length) return show(open[open.length - 1]);
    hide(); App.navigate('#/'); drawTabs();
  }

  function frame() {
    App.hideFloatingOverlays();
    if (!history.state || history.state.stk !== 'file') {
      history.pushState({ stk: 'file' }, '', location.hash || '#/');
    }
    box.classList.add('open');
    tools.innerHTML = ''; body.innerHTML = '';
    tools.appendChild(btn('← Beranda', () => { hide(); App.navigate('#/'); }));
  }

  async function copyAll(text) {
    const ok = await App.copyText(text);
    App.toast(ok ? '✅ Tersalin' : '❌ Gagal menyalin');
  }

  function show(id) {
    if (docs[id]) { frame(); addTab(id); tools.appendChild(btn('Salin Semua Teks', () => copyAll(docs[id].text))); body.appendChild(docs[id].node); return; }
    const f = Storage.getFile(id);
    if (!f) return drawTabs();
    if (f.mode === 'text') return showNote(f);
    hide(); addTab(id);
    if (location.hash === '#/file/' + id) { if (Grid.S.currentFileId !== id) Grid.init(id); }
    else App.navigate('#/file/' + id);
  }

  function showNote(f) {
    frame(); addTab(f.id);
    if (global.Stokku.Note) return global.Stokku.Note.mount(f, tools, body, { copyAll, closeTab, drawTabs });
    const area = el('textarea');
    area.value = f.text || '';
    area.placeholder = 'Tulis atau tempel di sini...';
    const save = () => { f.text = area.value; f.updatedAt = Date.now(); Storage.save(); };
    area.addEventListener('input', save);
    tools.append(
      btn('Tempel', async () => {
        try {
          const t = await navigator.clipboard.readText();
          area.setRangeText(t, area.selectionStart, area.selectionEnd, 'end');
          save();
        } catch (e) { App.toast('Tekan lama di kotak teks, lalu pilih Tempel'); }
      }),
      btn('Salin Semua', () => copyAll(area.value)),
      btn('Ganti Nama', () => App.promptInput({
        title: 'Ganti Nama', label: 'Nama Catatan', value: f.nama,
        onOk: (v) => { if (Storage.renameFile(f.id, v || '')) { App.closeModals(); drawTabs(); } }
      })),
      btn('Hapus', () => {
        if (f.locked) return App.toast('🔒 File digembok. Buka gemboknya dulu.', 'error');
        App.promptConfirm({
          title: 'Hapus Catatan', msg: 'Hapus "' + f.nama + '"?',
          onOk: () => { App.closeModals(); Storage.deleteFile(f.id); closeTab(f.id); }
        });
      })
    );
    body.appendChild(area);
  }

  function newNote() {
    let n = 1;
    while (Storage.getFiles().some(f => f.nama === 'Catatan ' + n)) n++;
    const f = Storage.createFile('Catatan ' + n, 'text');
    f.text = ''; Storage.save();
    showNote(f);
  }

  // ---------- Word & PDF ----------
  const loadScript = (src) => new Promise((ok, fail) => {
    if (document.querySelector('script[src="' + src + '"]')) return ok();
    const s = el('script'); s.src = src;
    s.onload = ok; s.onerror = () => { s.remove(); fail(new Error('Butuh internet untuk memuat pembaca file')); };
    document.head.appendChild(s);
  });

  async function readWord(data) {
    await loadScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js');
    const node = el('div', 'dx-word');
    node.innerHTML = (await global.mammoth.convertToHtml({ arrayBuffer: data })).value;
    node.querySelectorAll('a').forEach(a => a.removeAttribute('href'));   // tautan dimatikan demi keamanan
    return { node, text: node.innerText || node.textContent };
  }

  async function readPdf(data) {
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    await loadScript(base + 'pdf.min.js');
    const lib = global.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
    const pdf = await lib.getDocument({ data, isEvalSupported: false }).promise;
    const node = el('div'), texts = [];
    const pages = Math.min(pdf.numPages, 30);
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = el('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const content = await page.getTextContent();
      const text = content.items.map(t => t.str + (t.hasEOL ? '\n' : '')).join('');
      texts.push(text);
      node.append(canvas, el('pre', '', text));
    }
    if (pdf.numPages > pages) node.appendChild(el('p', '', 'Hanya ' + pages + ' halaman pertama yang ditampilkan.'));
    return { node, text: texts.join('\n\n') };
  }

  const picker = el('input');
  picker.type = 'file';
  picker.accept = '.docx,.pdf,.txt,.md,.log,.csv,text/plain,text/csv,text/comma-separated-values';
  picker.style.display = 'none';
  document.body.appendChild(picker);

  const bersih = async (file) => (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  async function openText(file) {
    if (file.size > 1024 * 1024) throw new Error('File teks maksimal 1 MB');
    const text = await bersih(file);
    const f = Storage.createFile(file.name, 'text');
    f.text = text;
    if (!Storage.save()) { Storage.deleteFile(f.id); throw new Error('Penyimpanan penuh'); }
    showNote(f);
  }

  async function openCsv(file) {
    if (file.size > 1024 * 1024) throw new Error('File CSV maksimal 1 MB');
    const text = await bersih(file);
    const awal = text.split('\n')[0];
    const sep = [';', '\t', ','].sort((a, b) => awal.split(b).length - awal.split(a).length)[0];
    const rows = Grid.parseDelimited(text, sep);
    const lebar = Math.max(...rows.map(r => r.length));
    if (lebar > Grid.K.MAX_COLS || rows.length > 2000) throw new Error('CSV maksimal 50 kolom dan 2000 baris');

    const f = Storage.createFile(file.name.replace(/\.csv$/i, ''), 'excel');
    const sheet = f.sheets[0];
    for (let c = 0; c < lebar; c++) sheet.kolom.push({ id: Storage.uid('c'), label: '', width: 120 });
    rows.forEach(r => {
      const cells = {};
      sheet.kolom.forEach((k, c) => { cells[k.id] = { v: r[c] || '' }; });
      sheet.baris.push({ id: Storage.uid('r'), cells });
    });
    if (!Storage.save()) { Storage.deleteFile(f.id); throw new Error('Penyimpanan penuh'); }
    App.navigate('#/file/' + f.id);
  }

  picker.addEventListener('change', async () => {
  async function bukaFile(file) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (!['docx', 'pdf', 'txt', 'md', 'log', 'csv', 'xlsx'].includes(ext)) {
      return App.toast('Jenis file belum didukung', 'error');
    }
    App.toast('⏳ Membuka file...');
    try {
      if (ext === 'xlsx') return global.Stokku.Excel.importExcel(file);
      if (ext === 'csv') return await openCsv(file);
      if (ext !== 'docx' && ext !== 'pdf') return await openText(file);
      const data = await file.arrayBuffer();
      const result = ext === 'pdf' ? await readPdf(data) : await readWord(data);
      const id = 'doc:' + (++docNo);
      docs[id] = Object.assign({ name: file.name }, result);
      show(id);
    } catch (e) {
      console.error(e);
      App.toast('❌ Gagal membuka: ' + e.message, 'error');
    }
  }

  picker.addEventListener('change', () => {
    const file = picker.files[0];
    picker.value = '';
    if (file) bukaFile(file);
  });

  // file yang dibagikan dari aplikasi lain
  global.addEventListener('load', async () => {
    if (!global.caches) return;
    const inbox = await caches.open('share-inbox');
    const res = await inbox.match('./shared-file');
    if (!res) return;
    const blob = await res.blob();
    await inbox.delete('./shared-file');
    const nama = decodeURIComponent(res.headers.get('x-name') || 'file');
    bukaFile(new File([blob], nama, { type: blob.type }));
  });

  // ---------- Tombol + ----------
  const modal = el('div', 'modal');
  const content = el('div', 'modal-content');
  modal.appendChild(content);
  document.body.appendChild(modal);
  modal.addEventListener('click', (e) => { if (e.target === modal) App.closeModals(); });

  function chooser() {
    content.innerHTML = '';
    const item = (text, fn) => content.appendChild(btn(text, () => { App.closeModals(); fn(); }, 'menu-item'));
    item('📝 Catatan Teks Kosong', newNote);
    item('📄 Buka File', () => picker.click());
    Storage.getFiles().forEach(f => item(f.nama, () => show(f.id)));
    item('Batal', () => {});
    modal.classList.add('active');
    App.hideFloatingOverlays();
  }

  const headerRight = document.querySelector('#view-file .header-right');
  if (headerRight) headerRight.prepend(btn('+', chooser, 'icon-btn'));

  const fab = document.querySelector('#modalFab .modal-content');
  if (fab) {
    fab.append(
      btn('📝 Catatan Teks Kosong', () => { App.closeModals(); newNote(); }, 'menu-item'),
      btn('📄 Buka File', () => { App.closeModals(); picker.click(); }, 'menu-item')
    );
  }

  // Setiap spreadsheet yang dibuka masuk tab; catatan teks dibuka di editor teks
  const baseInit = Grid.init;
  Grid.init = function(id) {
    const f = Storage.getFile(id);
    if (f && f.mode === 'text') { showNote(f); return; }
    baseInit.call(this, id);
    hide(); addTab(id);
  };

  // kembali ke layar utama = semua tab ditutup
  global.addEventListener('popstate', () => {
    if ((history.state || {}).stk !== 'home' || document.querySelector('.modal.active')) return;
    open.length = 0;
    Object.keys(docs).forEach(id => delete docs[id]);
    active = null;
    hide();
    drawTabs();
  });
})(typeof window !== 'undefined' ? window : globalThis);
