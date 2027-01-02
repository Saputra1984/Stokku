(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;

  // Drive dipanggil lewat pembungkus, supaya tetap jalan walau drive.js dimuat
  // SETELAH app.js (sebelumnya yang tertangkap selamanya hanya objek kosong).
  const Drive = {};
  ['init', 'login', 'logout', 'upload', 'download', 'updateUI', 'syncOnSave'].forEach(m => {
    Drive[m] = (...a) => {
      const d = global.Stokku.Drive;
      return d && typeof d[m] === 'function' ? d[m](...a) : undefined;
    };
  });

  // Ubah ke false kalau aplikasi sudah siap dirilis (supaya Service Worker/offline aktif lagi)
  const DEV_DISABLE_SW = false;

  const $ = s => document.querySelector(s);
  const $$ = s => document.querySelectorAll(s);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function tgl(ts) { if (!ts) return '-'; const d = new Date(ts); const b = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des']; return d.getDate() + ' ' + b[d.getMonth()] + ' ' + d.getFullYear(); }

  function toast(msg, type) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.className = 'show ' + (type || '');
    clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.remove('show'), type === 'error' ? 3000 : 2000);
  }

  // Salin teks: pakai Clipboard API, cadangan execCommand (untuk http / WebView lama)
  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* lanjut ke cadangan */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function applyTheme(theme) {
    document.body.classList.remove('theme-dark', 'theme-light');
    document.body.classList.add('theme-' + (theme || 'dark'));
    const btn = $('#btnTheme'); if (btn) btn.textContent = theme === 'light' ? '☀️' : '🌙';
  }

  function toggleTheme() {
    const cur = Storage.getSetting('theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    Storage.setSetting('theme', next); applyTheme(next);
  }

  let currentFileId = null;
  function navigate(hash) {
    hash = hash || '#/';
    const diFile = history.state && history.state.stk === 'file';
    if (hash !== '#/') history[diFile ? 'replaceState' : 'pushState']({ stk: 'file' }, '', hash);
    else if (diFile) return history.back();
    else history.replaceState(history.state, '', '#/');
    handleRoute();
  }

  function handleRoute() {
    // Selesaikan edit sel yang masih terbuka sebelum pindah halaman (supaya tidak hilang)
    const ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('cell-edit')) ae.blur();

    const hash = location.hash || '#/';
    const match = hash.match(/^#\/file\/(.+)$/);
    if (match) openFile(match[1]); else openHome();
  }

  function showView(id) {
    $$('.view').forEach(v => v.classList.remove('active'));
    const v = $('#view-' + id); if (v) v.classList.add('active');
  }

  function hideFloatingOverlays() {
    const ov = $('#selectionOverlay'); if (ov) ov.style.display = 'none';
    if (global.Stokku.Grid && global.Stokku.Grid.hideContextMenu) {
      global.Stokku.Grid.hideContextMenu();
    } else {
      const cm = $('#cellContextMenu'); if (cm) cm.style.display = 'none';
    }
  }

  function openHome() {
    currentFileId = null; showView('home'); renderHome();
    document.body.classList.remove('excel-mode');
    const hs = $('#homeSearch'); if (hs) hs.value = '';
    hideFloatingOverlays();
  }

  function openFile(id) {
    const file = Storage.getFile(id);
    if (!file) { toast('File tidak ditemukan', 'error'); navigate('#/'); return; }
    currentFileId = id;
    Storage.setSetting('lastOpenedFileId', id);
    const nameEl = $('#fileName'); if (nameEl) nameEl.textContent = file.nama;
    showView('file'); markClean();
    if ($('#searchBar')) $('#searchBar').style.display = 'none';

    const isExcelMode = file.mode === 'excel';
    const tabsContainer = $('#sheetTabsContainer');
    if (tabsContainer) tabsContainer.style.display = isExcelMode ? 'flex' : 'none';

    const btnMerge = $('#btnMergeCell');
    const btnUnmerge = $('#btnUnmergeCell');
    const lblMerge = btnMerge?.previousElementSibling;
    if (btnMerge) btnMerge.style.display = isExcelMode ? 'block' : 'none';
    if (btnUnmerge) btnUnmerge.style.display = isExcelMode ? 'block' : 'none';
    if (lblMerge && lblMerge.classList.contains('form-label')) lblMerge.style.display = isExcelMode ? 'block' : 'none';

    if (isExcelMode) document.body.classList.add('excel-mode');
    else document.body.classList.remove('excel-mode');

    hideFloatingOverlays();

    setTimeout(() => {
      if (global.Stokku.Grid) global.Stokku.Grid.init(id);
    }, 10);
  }

  // Pratinjau kartu: sel pertama yang berisi (bukan hanya A1 yang sering kosong)
  function filePreview(f) {
    if (f.mode === 'text') return String(f.text || '').slice(0, 80) || 'Tidak ada isi...';
    const sheet0 = (f.sheets && f.sheets[0]) || f;
    if (!sheet0 || !sheet0.baris || !sheet0.kolom) return 'Tidak ada isi...';
    const maxR = Math.min(sheet0.baris.length, 30);
    for (let r = 0; r < maxR; r++) {
      const cells = (sheet0.baris[r] && sheet0.baris[r].cells) || {};
      for (let k = 0; k < sheet0.kolom.length; k++) {
        const c = cells[sheet0.kolom[k].id];
        if (!c) continue;
        if (c.v !== '' && c.v != null) return String(c.v).slice(0, 80);
        if (c.formula) return String(c.formula).slice(0, 80);
      }
    }
    return 'Tidak ada isi...';
  }

  let actionFileId = null;

  function openFileActions(id) {
    const f = Storage.getFile(id); if (!f) return;
    actionFileId = id;
    $('#faTitle').textContent = f.nama;
    $('#faLock').textContent = f.locked ? '🔓 Buka Gembok' : '🔒 Gembok';
    openModal('modalFileAction');
  }

  function renameFileUI(id) {
    const f = Storage.getFile(id); if (!f) return;
    promptInput({
      title: '✏️ Ganti Nama', label: 'Nama Baru', value: f.nama,
      onOk: (nama) => {
        if (!nama || !nama.trim()) return toast('Nama wajib diisi', 'error');
        Storage.renameFile(id, nama);
        closeModals();
        if (currentFileId === id) $('#fileName').textContent = nama.trim();
        else renderHome();
        toast('✅ Nama diganti', 'success');
      }
    });
  }

  function deleteFileUI(id) {
    const f = Storage.getFile(id); if (!f) return;
    if (f.locked) return toast('🔒 File digembok. Buka gemboknya dulu.', 'error');
    promptConfirm({
      title: '🗑 Hapus File', msg: `Hapus file "${f.nama}"?`,
      onOk: () => {
        Storage.deleteFile(id);
        closeModals();
        toast('File dihapus', 'success');
        if (currentFileId === id) { currentFileId = null; navigate('#/'); }
        else renderHome();
      }
    });
  }

  function renderHome() {
    const list = $('#fileList'); if (!list) return;
    const term = ($('#homeSearch')?.value || '').toLowerCase();
    const files = Storage.getFiles().filter(f => String(f.nama || '').toLowerCase().includes(term));
    if (!files.length) {
      list.innerHTML = '<div class="empty"><div class="empty-icon">📔</div><div class="empty-title">Belum ada catatan</div><div class="empty-sub">Tekan tombol + untuk membuat baru.</div></div>';
      return;
    }
    list.innerHTML = '';
    [...files].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach(f => {
      const card = document.createElement('div');
      card.className = 'file-card clean-card'; card.dataset.id = f.id;
      card.innerHTML = `
        <div class="file-info">
          <div class="file-name">${f.locked ? '🔒 ' : ''}${esc(f.nama)}</div>
          <div class="file-preview">${esc(filePreview(f))}</div>
          <div class="file-meta">${tgl(f.updatedAt)}</div>
        </div>`;

      let timer = null, held = false, x = 0, y = 0;
      const cancel = () => clearTimeout(timer);
      card.addEventListener('pointerdown', (e) => {
        held = false; x = e.clientX; y = e.clientY;
        cancel();
        timer = setTimeout(() => {
          held = true;
          if (navigator.vibrate) navigator.vibrate(30);
          openFileActions(f.id);
        }, 550);
      });
      card.addEventListener('pointermove', (e) => {
        if (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10) cancel();
      });
      card.addEventListener('pointerup', cancel);
      card.addEventListener('pointercancel', cancel);
      card.addEventListener('contextmenu', (e) => e.preventDefault());
      card.addEventListener('click', () => { if (!held) navigate('#/file/' + f.id); });
      list.appendChild(card);
    });
  }

  function openModal(id) {
    if (document.activeElement) document.activeElement.blur();
    hideFloatingOverlays();
    const m = $('#' + id); if (m) m.classList.add('active');
  }

  function closeModals() {
    if ($('#modalScan') && $('#modalScan').classList.contains('active')) { stopScan(); }
    $$('.modal').forEach(m => m.classList.remove('active'));
    // Kotak seleksi disembunyikan saat modal dibuka; munculkan lagi setelah modal ditutup
    requestAnimationFrame(() => {
      if (currentFileId && global.Stokku.Grid && global.Stokku.Grid.positionSelectionOverlay) {
        global.Stokku.Grid.positionSelectionOverlay();
      }
      if (_lastSharePngUrl) {
        URL.revokeObjectURL(_lastSharePngUrl);
        _lastSharePngUrl = null;
      }
    });
  }

  let inputModalCallback = null;
  function promptInput(opts) {
    opts = opts || {};
    if ($('#modalInputTitle')) $('#modalInputTitle').textContent = opts.title || 'Input';
    if ($('#modalInputLabel')) $('#modalInputLabel').textContent = opts.label || 'Nama';
    if ($('#modalInputField')) { $('#modalInputField').value = opts.value || ''; $('#modalInputField').placeholder = opts.placeholder || ''; }
    if ($('#modalInputOk')) $('#modalInputOk').textContent = opts.okText || 'Simpan';
    inputModalCallback = opts.onOk; openModal('modalInput');
    setTimeout(() => { if ($('#modalInputField')) $('#modalInputField').focus(); }, 100);
  }

  let confirmCallback = null;
  function promptConfirm(opts) {
    opts = opts || {};
    if ($('#modalConfirmTitle')) $('#modalConfirmTitle').textContent = opts.title || 'Konfirmasi';
    if ($('#modalConfirmMsg')) $('#modalConfirmMsg').textContent = opts.msg || '';
    const okBtn = $('#modalConfirmOk');
    if (okBtn) { okBtn.textContent = opts.okText || 'Ya'; okBtn.className = 'btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger'); }
    confirmCallback = opts.onOk; openModal('modalConfirm');
  }

  function markDirty() { const d = $('#dirtyDot'); if (d) d.style.display = 'inline'; }
  function markClean() { const d = $('#dirtyDot'); if (d) d.style.display = 'none'; }

  function openShareModal() {
    const file = Storage.getFile(currentFileId);
    const G = global.Stokku.Grid;
    if (!file || !G) return;
    const sheet = G.getSheet();
    const rg = G.getSelectionRange();

    // baris yang tampil di layar (tidak tersaring)
    const shown = Array.from(document.querySelectorAll('td[data-rowhead]'))
      .filter(td => !td.closest('tr.gx-hide'))
      .map(td => Number(td.dataset.rowhead));
    const checked = shown.filter(r => document.querySelector(`.row-checkbox[data-row="${r}"]:checked`));

    const cols = G.visibleCols(sheet);
    const picked = checked.length ? cols : cols.filter(k => {
      const i = sheet.kolom.indexOf(k);
      return i >= rg.minC && i <= rg.maxC;
    });

    // buang baris yang benar-benar kosong
    const hasData = r => picked.some(k => {
      const c = sheet.kolom.indexOf(k);
      const m = (sheet.merges || []).find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
      const cell = m ? sheet.baris[m.s.r].cells[sheet.kolom[m.s.c].id] : sheet.baris[r].cells[k.id];
      return !G.isEmptyCell(cell);
    });
    const rowIdx = (checked.length ? checked : shown.filter(r => r >= rg.minR && r <= rg.maxR)).filter(hasData);
    if (!rowIdx.length) return toast('Tidak ada data untuk dibagikan', 'error');

    const listEl = $('#shareColList');
    if (!listEl) return;
    listEl.innerHTML = '';
    cols.forEach(col => {
      const label = document.createElement('label');
      label.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:12px;background:var(--bg-elevated);padding:4px 8px;border-radius:4px;cursor:pointer';
      const name = col.label || G.colLetter(sheet.kolom.indexOf(col));
      label.innerHTML = `<input type="checkbox" ${picked.includes(col) ? 'checked' : ''} value="${esc(col.id)}"> ${esc(name)}`;
      label.querySelector('input').addEventListener('change', updateSharePreview);
      listEl.appendChild(label);
    });

    window._shareData = {
      file: { nama: file.nama, kolom: sheet.kolom, baris: sheet.baris, merges: sheet.merges || [], rowIdx },
      selectedRows: rowIdx.map(r => sheet.baris[r])
    };
    updateSharePreview();
    openModal('modalShare');
  }

  let _lastSharePngUrl = null;

  function getSelectedShareCols() {
    return Array.from(document.querySelectorAll('#shareColList input:checked')).map(cb => cb.value);
  }

  function getShareText(format) {
    if (!window._shareData || !global.Stokku.Share) return '';
    const { file, selectedRows } = window._shareData;
    return global.Stokku.Share.buildText(file, selectedRows, getSelectedShareCols(), format);
  }

  function updateSharePreview() {
    if (!window._shareData) return;
    const format = $('#shareFormat')?.value || 'chat';
    const txtEl = $('#sharePreview');
    const imgWrap = $('#sharePreviewImgWrap');
    const imgEl = $('#sharePreviewImg');
    const btnCopy = $('#btnShareCopy');
    const btnCsv = $('#btnShareCSV');
    const btnPng = $('#btnSharePNG');

    if (format === 'png') {
      if (txtEl) txtEl.style.display = 'none';
      if (imgWrap) imgWrap.style.display = 'block';
      if (btnCopy) btnCopy.style.display = 'none';
      if (btnCsv) btnCsv.style.display = 'none';
      if (btnPng) btnPng.style.display = '';

      if (global.Stokku.Share && global.Stokku.Share.buildPngBlob) {
        const { file, selectedRows } = window._shareData;
        global.Stokku.Share.buildPngBlob(file, selectedRows, getSelectedShareCols(), { checkbox: true })
          .then(blob => {
            if (_lastSharePngUrl) URL.revokeObjectURL(_lastSharePngUrl);
            _lastSharePngUrl = URL.createObjectURL(blob);
            if (imgEl) imgEl.src = _lastSharePngUrl;
          })
          .catch(() => { if (imgEl) imgEl.removeAttribute('src'); });
      }
      return;
    }

    if (txtEl) {
      txtEl.style.display = '';
      txtEl.value = getShareText(format);
    }
    if (imgWrap) imgWrap.style.display = 'none';
    if (btnCopy) btnCopy.style.display = '';
    if (btnCsv) btnCsv.style.display = '';
    if (btnPng) btnPng.style.display = 'none';
  }

  let scanStream = null; let scanLoopId = null; let barcodeDetector = null;
  async function startScan() {
    openModal('modalScan'); $('#scanStatus').textContent = 'Mempersiapkan kamera...'; $('#scanStatus').className = '';
    if (!('BarcodeDetector' in window)) { $('#scanStatus').textContent = '❌ Browser tidak mendukung scan.'; $('#scanStatus').className = 'err'; return; }
    try {
      const supported = await BarcodeDetector.getSupportedFormats();
      const use = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'].filter(f => supported.includes(f));
      barcodeDetector = use.length > 0 ? new BarcodeDetector({ formats: use }) : new BarcodeDetector();
    } catch (e) { barcodeDetector = new BarcodeDetector(); }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      // Modal sudah ditutup selagi kamera dimuat? Matikan kamera, jangan dibiarkan menyala.
      if (!$('#modalScan') || !$('#modalScan').classList.contains('active')) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      scanStream = stream;
      const video = $('#scanVideo'); video.srcObject = scanStream; await video.play();
      $('#scanStatus').textContent = 'Arahkan kamera ke barcode...'; scanLoop();
    } catch (e) { $('#scanStatus').textContent = '❌ Gagal akses kamera: ' + e.message; $('#scanStatus').className = 'err'; }
  }
  async function scanLoop() {
    if (!barcodeDetector || !scanStream) return;
    const video = $('#scanVideo');
    if (video.readyState !== video.HAVE_ENOUGH_DATA) { scanLoopId = requestAnimationFrame(scanLoop); return; }
    try {
      const barcodes = await barcodeDetector.detect(video);
      if (barcodes.length > 0) {
        const code = String(barcodes[0].rawValue || '').trim();
        if (code) {
          $('#scanStatus').textContent = '✅ Terdeteksi: ' + code; $('#scanStatus').className = 'ok';
          if (navigator.vibrate) navigator.vibrate(100);
          stopScan();
          setTimeout(() => { closeModals(); if (global.Stokku.Grid) global.Stokku.Grid.setActiveCellValue(code); toast('✅ Kode terisi', 'success'); }, 400);
          return;
        }
      }
    } catch (e) {}
    scanLoopId = requestAnimationFrame(scanLoop);
  }
  function stopScan() {
    if (scanLoopId) { cancelAnimationFrame(scanLoopId); scanLoopId = null; }
    if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
    const video = $('#scanVideo'); if (video) video.srcObject = null;
  }

  function getRGBA(rId, gId, bId, aId) {
    const r = document.getElementById(rId).value;
    const g = document.getElementById(gId).value;
    const b = document.getElementById(bId).value;
    const a = document.getElementById(aId).value / 100;
    return `rgba(${r},${g},${b},${a})`;
  }

  function updatePreview(previewId, rId, gId, bId, aId) {
    const color = getRGBA(rId, gId, bId, aId);
    const el = document.getElementById(previewId);
    if (!el) return;
    el.style.background = color;
    if (color.endsWith(',0)')) {
      el.style.background = 'transparent';
      el.style.border = '1px dashed var(--fg-muted)';
    } else {
      el.style.border = '1px solid var(--border)';
    }
  }

  function getColorHistory() {
    const s = Storage.data.settings;
    if (!s.colorHistory) s.colorHistory = {};
    if (!Array.isArray(s.colorHistory.text)) s.colorHistory.text = [];
    if (!Array.isArray(s.colorHistory.bg)) s.colorHistory.bg = [];
    return s.colorHistory;
  }

  function addColorToHistory(color, type) {
    const arr = getColorHistory()[type];
    const idx = arr.indexOf(color);
    if (idx > -1) arr.splice(idx, 1);
    arr.unshift(color);
    if (arr.length > 5) arr.pop();
    Storage.save();
    renderColorHistory();
  }

  function renderColorHistory() {
    const hist = getColorHistory();

    const txtEl = $('#historyTextColors');
    if (txtEl) {
      txtEl.innerHTML = '';
      hist.text.forEach(color => {
        const sw = document.createElement('div');
        sw.className = 'color-swatch';
        sw.style.background = color;
        sw.addEventListener('click', () => {
          if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('color', color);
          addColorToHistory(color, 'text');
        });
        txtEl.appendChild(sw);
      });
    }

    const bgEl = $('#historyBgColors');
    if (bgEl) {
      bgEl.innerHTML = '';
      hist.bg.forEach(color => {
        const sw = document.createElement('div');
        sw.className = 'color-swatch';
        sw.style.background = color;
        if (color === 'transparent' || color.endsWith(',0)')) sw.style.border = '1px dashed var(--fg-muted)';
        sw.addEventListener('click', () => {
          if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('bg', color);
          addColorToHistory(color, 'bg');
        });
        bgEl.appendChild(sw);
      });
    }
  }

  function init() {
    if (Storage && Storage.init) Storage.init();
    applyTheme(Storage.getSetting('theme') || 'dark');
    Drive.init();

    function setAppHeight() {
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      document.documentElement.style.setProperty('--app-height', `${vh}px`);
      // Keyboard muncul: pastikan sel yang sedang diedit tetap terlihat
      const editing = document.querySelector('.cell-edit');
      if (editing && editing.scrollIntoView) editing.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    window.visualViewport?.addEventListener('resize', setAppHeight);
    window.visualViewport?.addEventListener('scroll', setAppHeight);
    setAppHeight();

    if ($('#btnTheme')) $('#btnTheme').addEventListener('click', toggleTheme);

    if ($('#homeSearch')) $('#homeSearch').addEventListener('input', renderHome);
    if ($('#fabNew')) $('#fabNew').addEventListener('click', () => openModal('modalFab'));

    if ($('#fabOptionBelanja')) {
      $('#fabOptionBelanja').addEventListener('click', () => {
        closeModals();
        promptInput({
          title: '📝 Daftar Baru', label: 'Nama Catatan', placeholder: 'cth: Belanja Bulanan', okText: 'Buat',
          onOk: (nama) => {
            if (!nama || !nama.trim()) return toast('Nama wajib diisi', 'error');
            const f = Storage.createFile(nama, 'note');
            f.sheets[0].kolom = [
              { id: Storage.uid('c'), label: 'Barang', width: 150 },
              { id: Storage.uid('c'), label: 'Qty', width: 80 },
              { id: Storage.uid('c'), label: 'Harga', width: 100 }
            ];
            for (let i = 0; i < 5; i++) {
              const cells = {}; f.sheets[0].kolom.forEach(k => cells[k.id] = { v: '' });
              f.sheets[0].baris.push({ id: Storage.uid('r'), cells });
            }
            Storage.save();
            closeModals(); toast('✅ Catatan dibuat', 'success'); navigate('#/file/' + f.id);
          }
        });
      });
    }

    if ($('#fabOptionExcel')) {
      $('#fabOptionExcel').addEventListener('click', () => {
        closeModals();
        promptInput({
          title: '📗 Spreadsheet Baru', label: 'Nama File', placeholder: 'cth: Laporan Keuangan', okText: 'Buat',
          onOk: (nama) => {
            if (!nama || !nama.trim()) return toast('Nama wajib diisi', 'error');
            const f = Storage.createFile(nama, 'excel');
            Storage.save();
            closeModals(); toast('✅ Spreadsheet dibuat', 'success'); navigate('#/file/' + f.id);
          }
        });
      });
    }

    if ($('#fabOptionImportExcel')) {
      $('#fabOptionImportExcel').addEventListener('click', () => {
        closeModals();
        const fileInput = $('#fileImport');
        if (fileInput) {
          fileInput.accept = ".xlsx, .xls";
          fileInput.click();
        }
      });
    }

    if ($('#btnMenu')) $('#btnMenu').addEventListener('click', () => openModal('modalMenu'));
    if ($('#menuAbout')) $('#menuAbout').addEventListener('click', () => { closeModals(); openModal('modalAbout'); });
    if ($('#menuDonasi')) $('#menuDonasi').addEventListener('click', () => { closeModals(); openModal('modalDonasi'); });
    if ($('#btnAboutDonasi')) $('#btnAboutDonasi').addEventListener('click', () => { closeModals(); openModal('modalDonasi'); });
    if ($('#menuDrive')) $('#menuDrive').addEventListener('click', () => { closeModals(); Drive.updateUI(); openModal('modalDrive'); });
    if ($('#menuBackupAll')) $('#menuBackupAll').addEventListener('click', () => { closeModals(); Storage.backupAll(); toast('✅ Terunduh', 'success'); });
    if ($('#menuImport')) {
      $('#menuImport').addEventListener('click', () => {
        closeModals();
        const fileInput = $('#fileImport');
        if (fileInput) { fileInput.accept = ".json"; fileInput.click(); }
      });
    }

    if ($('#btnDriveLogin')) $('#btnDriveLogin').addEventListener('click', () => Drive.login());
    if ($('#btnDriveLogout')) $('#btnDriveLogout').addEventListener('click', () => Drive.logout());
    if ($('#btnDriveUpload')) $('#btnDriveUpload').addEventListener('click', () => Drive.upload(false));
    if ($('#btnDriveDownload')) $('#btnDriveDownload').addEventListener('click', () => Drive.download());
    if ($('#driveAutoSync')) {
      $('#driveAutoSync').addEventListener('change', (e) => {
        const s = Storage.data.settings; s.drive = s.drive || {}; s.drive.autoSync = e.target.checked; Storage.save();
        toast(e.target.checked ? '✅ Upload ke Drive saat Simpan: aktif' : 'Upload saat Simpan: nonaktif', 'success');
      });
    }

    if ($('#fileImport')) {
      $('#fileImport').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0]; if (!f) return;
        const lower = f.name.toLowerCase(); // .XLSX dari HP/WA juga dikenali
        if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
          if (global.Stokku.Excel) global.Stokku.Excel.importExcel(f);
          else toast('❌ Modul Excel belum siap', 'error');
        } else {
          const reader = new FileReader();
          reader.onload = (ev) => {
            const r = Storage.importJSON(ev.target.result, { replace: false });
            if (r.ok) { toast('✅ ' + r.msg, 'success'); closeModals(); navigate('#/'); renderHome(); }
            else { toast('❌ ' + r.msg, 'error'); }
          };
          reader.readAsText(f);
        }
        e.target.value = '';
      });
    }

    if ($('#btnBack')) $('#btnBack').addEventListener('click', () => navigate('#/'));
    if ($('#btnCloseFile')) $('#btnCloseFile').addEventListener('click', () => navigate('#/'));
    if ($('#btnFileMenu')) $('#btnFileMenu').addEventListener('click', () => openModal('modalFileMenu'));

    if ($('#fileMenuRename')) {
      $('#fileMenuRename').addEventListener('click', () => {
        closeModals(); const f = Storage.getFile(currentFileId); if (!f) return;
        promptInput({
          title: '✏️ Rename File', label: 'Nama Baru', value: f.nama, okText: 'Simpan',
          onOk: (nama) => {
            if (!nama || !nama.trim()) return toast('Nama wajib diisi', 'error');
            Storage.renameFile(currentFileId, nama); if ($('#fileName')) $('#fileName').textContent = nama.trim();
            closeModals(); markDirty(); toast('✅ File di-rename', 'success');
          }
        });
      });
    }

    if ($('#fileMenuBackup')) {
      $('#fileMenuBackup').innerHTML = '📗 Ekspor Excel (.xlsx)';
      $('#fileMenuBackup').addEventListener('click', () => {
        closeModals();
        if (currentFileId && global.Stokku.Excel) global.Stokku.Excel.exportExcel(currentFileId);
      });
    }

    $('#fileMenuDelete')?.addEventListener('click', () => { closeModals(); deleteFileUI(currentFileId); });
    $('#faRename')?.addEventListener('click', () => { closeModals(); renameFileUI(actionFileId); });
    $('#faDelete')?.addEventListener('click', () => { closeModals(); deleteFileUI(actionFileId); });
    $('#faLock')?.addEventListener('click', () => {
      const f = Storage.getFile(actionFileId); if (!f) return;
      f.locked = !f.locked;
      Storage.save(); closeModals(); renderHome();
      toast(f.locked ? '🔒 File digembok' : '🔓 Gembok dibuka', 'success');
    });

    if ($('#btnSave')) {
      $('#btnSave').addEventListener('click', () => {
        // Kalau sel masih diedit, selesaikan dulu supaya isinya ikut tersimpan
        const ae = document.activeElement;
        if (ae && ae.classList && ae.classList.contains('cell-edit')) ae.blur();

        Storage.save();
        const f = Storage.getFile(currentFileId);
        if (f) { f.view = f.view || {}; f.view.savedAt = Date.now(); Storage.save(); }
        markClean(); toast('✅ Tersimpan', 'success');
        Drive.syncOnSave();
      });
    }

    if ($('#btnSearch')) {
      $('#btnSearch').addEventListener('click', () => {
        const bar = $('#searchBar');
        if (bar.style.display === 'none') { bar.style.display = 'flex'; $('#inputSearch').focus(); }
        else { bar.style.display = 'none'; $('#inputSearch').value = ''; if (global.Stokku.Search) global.Stokku.Search.setTerm(''); if (global.Stokku.Grid) global.Stokku.Grid.render(); }
      });
    }
    if ($('#inputSearch')) {
      let searchTimeout;
      $('#inputSearch').addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => { if (global.Stokku.Search) global.Stokku.Search.setTerm(e.target.value); if (global.Stokku.Grid) global.Stokku.Grid.render(); }, 300);
      });
    }
    if ($('#btnClearSearch')) {
      $('#btnClearSearch').addEventListener('click', () => {
        $('#inputSearch').value = ''; if (global.Stokku.Search) global.Stokku.Search.setTerm('');
        if (global.Stokku.Grid) global.Stokku.Grid.render(); $('#searchBar').style.display = 'none';
      });
    }

    $('#btnUndo')?.addEventListener('click', () => { if (global.Stokku.Grid) global.Stokku.Grid.undo(); });
    $('#btnRedo')?.addEventListener('click', () => { if (global.Stokku.Grid) global.Stokku.Grid.redo(); });
    $('#tbEdit')?.addEventListener('click', () => { if (global.Stokku.Grid) global.Stokku.Grid.startEdit(); });
    $('#tbScan')?.addEventListener('click', startScan);
    $('#tbMore')?.addEventListener('click', () => { if (global.Stokku.Grid) global.Stokku.Grid.openMoreMenu(); });

    $('#tbFx')?.addEventListener('click', () => {
      if (currentFileId) {
        const guide = $('#formulaGuide'); if (guide) guide.style.display = 'none';
        openModal('modalFormula');
      }
    });

    $('#btnToggleGuide')?.addEventListener('click', () => {
      const guide = $('#formulaGuide'); if (!guide) return;
      guide.style.display = (guide.style.display === 'none' || guide.style.display === '') ? 'block' : 'none';
    });

    $('#tbFormat')?.addEventListener('click', () => {
      if (currentFileId) {
        if (global.Stokku.Grid) global.Stokku.Grid.updateFormatModalState();
        renderColorHistory();
        openModal('modalFormat');
      }
    });

    // --- CLIPBOARD MENU LISTENERS (dari modal GridMenu) ---
    if ($('#gmCopy')) $('#gmCopy').addEventListener('click', () => { closeModals(); if (global.Stokku.Grid) global.Stokku.Grid.copySelection(); });
    if ($('#gmCut')) $('#gmCut').addEventListener('click', () => { closeModals(); if (global.Stokku.Grid) global.Stokku.Grid.cutSelection(); });
    if ($('#gmPaste')) $('#gmPaste').addEventListener('click', () => { closeModals(); if (global.Stokku.Grid) global.Stokku.Grid.pasteFromClipboard(); });

    // --- CELL CONTEXT MENU LISTENERS (tekan-lama / klik kanan sel) ---
    if ($('#cellContextMenu')) {
      document.querySelectorAll('#cellContextMenu .ctx-item').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!global.Stokku.Grid) return;
          const action = btn.dataset.ctx;
          global.Stokku.Grid.hideContextMenu();
          if (action === 'edit') global.Stokku.Grid.startEdit();
          else if (action === 'copy') global.Stokku.Grid.copySelection();
          else if (action === 'cut') global.Stokku.Grid.cutSelection();
          else if (action === 'paste') global.Stokku.Grid.pasteFromClipboard();
          else if (action === 'clear') global.Stokku.Grid.clearSelection();
        });
      });
    }

    // --- KEYBOARD (desktop / keyboard Bluetooth) ---
    document.addEventListener('keydown', (e) => {
      const G = global.Stokku.Grid;
      const editing = document.querySelector('.cell-edit');

      // Saat mengedit sel: Tab = sel berikutnya; Enter (desktop) = selesai; Shift+Enter = baris baru
      if (editing) {
        if (e.target !== editing) return;
        if (e.key === 'Tab') {
          e.preventDefault();
          if (G) G.moveNext();
        } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && window.matchMedia('(pointer: fine)').matches) {
          e.preventDefault();
          editing.blur();
        }
        return;
      }

      if (!G || !currentFileId) return;
      if (document.querySelector('.modal.active')) return;
      const ae = document.activeElement;
      const tag = ae ? ae.tagName : '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].indexOf(tag) !== -1) return;

      const isMod = e.ctrlKey || e.metaKey;
      if (isMod) {
        const k = e.key.toLowerCase();
        if (k === 'c') { e.preventDefault(); G.copySelection(); }
        else if (k === 'x') { e.preventDefault(); G.cutSelection(); }
        else if (k === 'v') { e.preventDefault(); if (e.shiftKey) G.pasteValuesOnly(); else G.pasteFromClipboard(); }
        else if (k === 'a') { e.preventDefault(); G.selectAll(); }
        else if (k === 'd') { e.preventDefault(); G.fillRange('down'); }
        else if (k === 'r') { e.preventDefault(); G.fillRange('right'); }
        else if (k === 'z') { e.preventDefault(); if (e.shiftKey) G.redo(); else G.undo(); }
        else if (k === 'y') { e.preventDefault(); G.redo(); }
        return;
      }

      // Tombol biasa tidak boleh mencuri fungsi tombol/tautan yang sedang fokus
      if (e.altKey || tag === 'BUTTON' || tag === 'A') return;

      // Panah = pindah sel; Shift+panah = perluas blok
      const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (arrows[e.key]) {
        e.preventDefault();
        G.moveSelection(arrows[e.key][0], arrows[e.key][1], e.shiftKey);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); G.clearSelection(); }
      else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); G.startEdit(); }
      else if (e.key.length === 1) { e.preventDefault(); G.startEdit(e.key); } // langsung ketik = mulai edit
    });

    function renderPalettes() {
      const stdColors = [
        '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#efefef', '#ffffff',
        '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#9900ff',
        '#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#d9d2e9',
        '#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#b4a7d6'
      ];

      const txtPalette = document.getElementById('textColorPalette');
      const bgPalette = document.getElementById('bgColorPalette');

      // applyFormat sudah memperbarui tampilan modal format sendiri
      if (txtPalette) {
        txtPalette.innerHTML = '';
        stdColors.forEach(color => {
          const btn = document.createElement('button');
          btn.className = 'color-swatch-btn';
          btn.style.background = color;
          btn.dataset.color = color;
          btn.onclick = () => { if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('color', color); };
          txtPalette.appendChild(btn);
        });
      }

      if (bgPalette) {
        bgPalette.innerHTML = '';
        stdColors.forEach(color => {
          const btn = document.createElement('button');
          btn.className = 'color-swatch-btn';
          btn.style.background = color;
          btn.dataset.color = color;
          btn.onclick = () => { if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('bg', color); };
          bgPalette.appendChild(btn);
        });
        const btnTrans = document.createElement('button');
        btnTrans.className = 'color-swatch-btn transparent-swatch';
        btnTrans.title = 'Hapus Warna';
        btnTrans.onclick = () => { if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('bg', 'transparent'); };
        bgPalette.appendChild(btnTrans);
      }
    }
    renderPalettes();

    if ($('#btnToggleRGBA_Text')) {
      $('#btnToggleRGBA_Text').onclick = () => {
        const el = $('#advancedColorText');
        el.style.display = el.style.display === 'none' ? 'block' : 'none';
        if (el.style.display === 'block') updatePreview('previewTextColor', 'sliderTextR', 'sliderTextG', 'sliderTextB', 'sliderTextA');
      };
    }
    if ($('#btnToggleRGBA_Bg')) {
      $('#btnToggleRGBA_Bg').onclick = () => {
        const el = $('#advancedColorBg');
        el.style.display = el.style.display === 'none' ? 'block' : 'none';
        if (el.style.display === 'block') updatePreview('previewBgColor', 'sliderBgR', 'sliderBgG', 'sliderBgB', 'sliderBgA');
      };
    }

    if ($('#btnMergeCell')) {
      $('#btnMergeCell').addEventListener('click', () => {
        if (global.Stokku.Grid) global.Stokku.Grid.mergeCells();
      });
    }
    if ($('#btnUnmergeCell')) {
      $('#btnUnmergeCell').addEventListener('click', () => {
        if (global.Stokku.Grid) global.Stokku.Grid.unmergeCells();
      });
    }

    $('#tbShare')?.addEventListener('click', openShareModal);

    $('#shareFormat')?.addEventListener('change', updateSharePreview);
    $('#shareColNames')?.addEventListener('change', updateSharePreview);
    $('#btnShareCopy')?.addEventListener('click', async () => {
      const ok = await copyText($('#sharePreview').value);
      toast(ok ? '✅ Tersalin' : '❌ Gagal menyalin', ok ? 'success' : 'error');
    });
    $('#btnShareWA')?.addEventListener('click', () => {
      const format = $('#shareFormat')?.value || 'chat';
      if (format === 'png') {
        if (!window._shareData || !global.Stokku.Share?.sharePng) return;
        const { file, selectedRows } = window._shareData;
        global.Stokku.Share.sharePng(file, selectedRows, getSelectedShareCols(), {
          checkbox: true,
          title: file.nama || 'Daftar Data',
          filename: (file.nama || 'stokku-tabel') + '.png'
        }).catch(err => toast('❌ ' + (err?.message || 'Gagal membagikan PNG'), 'error'));
        return;
      }
      window.open(`https://wa.me/?text=${encodeURIComponent($('#sharePreview').value)}`, '_blank');
    });

    $('#btnSharePNG')?.addEventListener('click', () => {
      if (!window._shareData || !global.Stokku.Share?.sharePng) return;
      const { file, selectedRows } = window._shareData;
      global.Stokku.Share.sharePng(file, selectedRows, getSelectedShareCols(), {
        checkbox: true,
        title: file.nama || 'Daftar Data',
        filename: (file.nama || 'stokku-tabel') + '.png'
      })
        .then(() => toast('✅ Gambar siap', 'success'))
        .catch(err => toast('❌ ' + (err?.message || 'Gagal menyimpan PNG'), 'error'));
    });
    $('#btnShareCSV')?.addEventListener('click', () => {
      // Selalu unduh dalam format CSV, apa pun format yang sedang dipilih di pratinjau
      const sel = $('#shareFormat');
      const hasCsv = sel && Array.from(sel.options).some(o => o.value === 'csv');
      const text = hasCsv ? getShareText('csv') : $('#sharePreview').value;
      const blob = new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `export-${Date.now()}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('✅ CSV terunduh', 'success');
    });

    document.querySelectorAll('.fmt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!global.Stokku.Grid) return;
        const fmt = btn.dataset.fmt;
        if (fmt === 'bold') global.Stokku.Grid.applyFormat('bold');
        else if (fmt === 'italic') global.Stokku.Grid.applyFormat('italic');
        else if (fmt === 'underline') global.Stokku.Grid.applyFormat('underline');
        else if (fmt === 'clear') global.Stokku.Grid.applyFormat('clear');
        else if (fmt === 'wrap') global.Stokku.Grid.applyFormat('wrap');
        else if (fmt.startsWith('align-')) global.Stokku.Grid.applyFormat(fmt === 'align-top' || fmt === 'align-middle' ? fmt : 'align', fmt.replace('align-', ''));
        else if (fmt.startsWith('num-')) global.Stokku.Grid.applyFormat('num', fmt.replace('num-', ''));
        else if (fmt.startsWith('size-')) global.Stokku.Grid.applyFormat('size', fmt.replace('size-', ''));
        else if (fmt === 'border-all') global.Stokku.Grid.applyFormat('border', 'all');
        else if (fmt === 'border-bottom') global.Stokku.Grid.applyFormat('border', 'bottom');
        else if (fmt === 'border-clear') global.Stokku.Grid.applyFormat('border', 'clear');
        else if (fmt === 'border-thick') global.Stokku.Grid.applyFormat('border', 'thick');
        else if (fmt === 'border-outer') global.Stokku.Grid.applyFormat('border', 'outer');
        else if (fmt.startsWith('border-w-')) global.Stokku.Grid.applyFormat('borderWidth', fmt.replace('border-w-', ''));
        else if (fmt === 'border-dashed') global.Stokku.Grid.applyFormat('border', 'dashed');
      });
    });

    $('#selFontFamily')?.addEventListener('change', (e) => {
      if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('fontFamily', e.target.value);
    });
    $('#selFontSize')?.addEventListener('change', (e) => {
      if (global.Stokku.Grid) global.Stokku.Grid.applyFormat('size', e.target.value);
    });

    ['sliderTextR', 'sliderTextG', 'sliderTextB', 'sliderTextA'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        updatePreview('previewTextColor', 'sliderTextR', 'sliderTextG', 'sliderTextB', 'sliderTextA');
      });
    });
    $('#btnApplyTextColor')?.addEventListener('click', () => {
      if (!global.Stokku.Grid) return;
      const color = getRGBA('sliderTextR', 'sliderTextG', 'sliderTextB', 'sliderTextA');
      global.Stokku.Grid.applyFormat('color', color);
      addColorToHistory(color, 'text');
    });

    ['sliderBgR', 'sliderBgG', 'sliderBgB', 'sliderBgA'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        updatePreview('previewBgColor', 'sliderBgR', 'sliderBgG', 'sliderBgB', 'sliderBgA');
      });
    });
    $('#btnApplyBgColor')?.addEventListener('click', () => {
      if (!global.Stokku.Grid) return;
      const color = getRGBA('sliderBgR', 'sliderBgG', 'sliderBgB', 'sliderBgA');
      global.Stokku.Grid.applyFormat('bg', color);
      addColorToHistory(color, 'bg');
    });

    document.querySelectorAll('[data-fx]').forEach(btn => {
      btn.addEventListener('click', () => {
        closeModals(); const prefix = btn.dataset.fx;
        if (global.Stokku.Grid) global.Stokku.Grid.startEdit(prefix);
      });
    });

    // Aksi jalan saat DIKETUK; pointerdown hanya menjaga keyboard tetap terbuka
    const onTap = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', e => e.preventDefault());
      el.addEventListener('click', fn);
    };

    document.querySelectorAll('[data-ins]').forEach(btn => {
      onTap(btn, () => {
        const char = btn.dataset.ins;
        const input = document.querySelector('.cell-edit');
        if (!input) return;
        const start = input.selectionStart, end = input.selectionEnd, val = input.value;
        input.value = val.substring(0, start) + char + val.substring(end);
        input.selectionStart = input.selectionEnd = start + char.length;
        input.dispatchEvent(new Event('input'));
      });
    });

    onTap($('#tbTabNext'), () => {
      if (global.Stokku.Grid) global.Stokku.Grid.moveNext();
    });
    onTap($('#tbTabDown'), () => {
      if (global.Stokku.Grid) global.Stokku.Grid.run('tab-down');
    });
    onTap($('#tbEsc'), () => {
      const editing = document.querySelector('.cell-edit');
      if (editing) return editing.blur();
      if (global.Stokku.Grid) global.Stokku.Grid.run('escape');
    });

    $('#tbEditDone')?.addEventListener('click', () => { const input = document.querySelector('.cell-edit'); if (input) input.blur(); });

    $$('[data-close]').forEach(el => el.addEventListener('click', closeModals));
    $('#modalInputOk')?.addEventListener('click', () => { if (inputModalCallback) inputModalCallback($('#modalInputField').value); });
    $('#modalInputField')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#modalInputOk').click(); });
    $('#modalConfirmOk')?.addEventListener('click', () => { if (confirmCallback) confirmCallback(); });

    let exitTimer = null;
    const pushHome = () => history.pushState({ stk: 'home' }, '', '#/');
    window.addEventListener('popstate', () => {
      clearTimeout(exitTimer);
      const st = (history.state || {}).stk;
      if ($('.modal.active')) {          // kembali = tutup jendela dulu
        closeModals();
        if (st === 'base') pushHome();
        else history.pushState({ stk: 'file' }, '', currentFileId ? '#/file/' + currentFileId : '#/');
        return;
      }
      if (st === 'base') {
        toast('Tekan sekali lagi untuk keluar');
        exitTimer = setTimeout(() => {
          if (history.state && history.state.stk === 'base') pushHome();
        }, 2000);
        return;
      }
      $('#dx')?.classList.remove('open');   // tutup catatan / Word / PDF
      history.replaceState({ stk: 'home' }, '', '#/');   // kembali tidak pernah membuka file
      handleRoute();
    });

    const awal = location.hash;
    if (!history.state || history.state.stk === 'base') {
      history.replaceState({ stk: 'base' }, '', '#/');
      pushHome();
      if (/^#\/file\//.test(awal)) history.pushState({ stk: 'file' }, '', awal);
    }
    handleRoute();
  }

  global.Stokku.App = {
    init, $, $$, esc, tgl, toast, navigate, openModal, closeModals, promptInput, promptConfirm, applyTheme,
    getCurrentFileId: () => currentFileId, markDirty, markClean, hideFloatingOverlays, copyText
  };

  // Aman walau script dimuat setelah DOMContentLoaded (mis. defer / dimuat dinamis)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Matikan Service Worker selama pengembangan agar tidak cache error
  if (DEV_DISABLE_SW && 'serviceWorker' in navigator && typeof window !== 'undefined') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.getRegistrations().then(regs => {
        regs.forEach(r => r.unregister());
      }).catch(() => {});
    });
  }

  if (!DEV_DISABLE_SW && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(console.error));
  }
})(typeof window !== 'undefined' ? window : globalThis);
