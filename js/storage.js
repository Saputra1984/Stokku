(function(global) {
  'use strict';
  const KEY = 'stokku_v2';
  const DEFAULT = {
    version: 2, files: [],
    settings: { theme: 'dark', lastOpenedFileId: null, drive: { connected: false, autoSync: false } }
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const Storage = {
    data: null,
    loadError: false,
    _lastSaveErrorAt: 0,

    init() { this.load(); return this; },

    load() {
      this.loadError = false;
      let raw = null;
      try { raw = localStorage.getItem(KEY); } catch (e) {}
      if (!raw) { this.data = clone(DEFAULT); return; }

      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (e) {}
      const cleaned = parsed ? this._cleanData(parsed) : null;

      if (!cleaned) {
        try { localStorage.setItem(KEY + '_corrupt', raw); } catch (e) {}
        this.loadError = true;
        this.data = clone(DEFAULT);
        return;
      }
      this.data = cleaned;
    },

    save() {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.data));
        return true;
      } catch (e) {
        const now = Date.now();
        if (now - this._lastSaveErrorAt > 10000) {
          this._lastSaveErrorAt = now;
          const App = global.Stokku && global.Stokku.App;
          if (App && App.toast) App.toast('❌ Gagal menyimpan ke HP (penyimpanan penuh?). Segera backup!', 'error');
        }
        return false;
      }
    },

    uid(prefix) { return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },
    getFiles() { return this.data.files || []; },
    getFile(id) { return (this.data.files || []).find(f => f.id === id) || null; },

    // Membuat file baru dengan mode 'note' (Daftar) atau 'excel'
    createFile(nama, mode = 'note') {
      if (!nama || !nama.trim()) return null;
      const now = Date.now();
      
      const defaultSheet = {
        id: this.uid('sheet'),
        name: 'Sheet1',
        kolom: [], baris: [],
        view: { freeze: { cols: 0 } }
      };

      const file = {
        id: this.uid('file'), 
        nama: nama.trim(), 
        mode: mode, // 'note' atau 'excel'
        createdAt: now, updatedAt: now,
        sheets: [defaultSheet],
        activeSheetId: defaultSheet.id,
        sharePresets: []
      };
      
      this.data.files.push(file); this.save(); return file;
    },

    renameFile(id, nama) {
      const f = this.getFile(id); if (!f || !nama.trim()) return false;
      f.nama = nama.trim(); f.updatedAt = Date.now(); this.save(); return true;
    },

    deleteFile(id) {
      this.data.files = this.data.files.filter(f => f.id !== id);
      if (this.data.settings && this.data.settings.lastOpenedFileId === id) this.data.settings.lastOpenedFileId = null;
      this.save();
    },

    getSetting(key) { return this.data.settings ? this.data.settings[key] : undefined; },
    setSetting(key, value) { if (!this.data.settings) this.data.settings = {}; this.data.settings[key] = value; this.save(); },

    // ---------- MIGRASI & VALIDASI DATA ----------
    _cleanFile(f) {
      if (!f || typeof f !== 'object') return null;
      const now = Date.now();
      
      // MIGRASI: Jika file lama (belum ada sheets), konversi otomatis
      if (!f.sheets && Array.isArray(f.kolom) && Array.isArray(f.baris)) {
        f.sheets = [{
          id: this.uid('sheet'),
          name: 'Sheet1',
          kolom: f.kolom,
          baris: f.baris,
          view: f.view || { freeze: { cols: 0 } }
        }];
        f.activeSheetId = f.sheets[0].id;
        delete f.kolom;
        delete f.baris;
        delete f.view;
      }

      if (!Array.isArray(f.sheets) || f.sheets.length === 0) return null;

      // Bersihkan setiap sheet
	  f.sheets = f.sheets.map(sheet => {
  	  if (!sheet || typeof sheet !== 'object') return null;
  	  const cleanKolom = (sheet.kolom || []).filter(k => k && typeof k.id === 'string').map(k => ({
   	   ...k, label: String(k.label || ''), width: Number(k.width) > 0 ? Number(k.width) : 120
 	   }));
  	  const cleanBaris = (sheet.baris || []).filter(r => r && typeof r === 'object').map(r => ({
  	    ...r,
   	   id: (typeof r.id === 'string' && r.id) ? r.id : this.uid('r'),
   	   cells: (r.cells && typeof r.cells === 'object' && !Array.isArray(r.cells)) ? r.cells : {}
  	  }));
  	  return {
   	   ...sheet,
  	    id: sheet.id || this.uid('sheet'),
   	   name: sheet.name || 'Sheet',
  	    kolom: cleanKolom,
  	    baris: cleanBaris,
   	   merges: Array.isArray(sheet.merges) ? sheet.merges : [], // <-- TAMBAHKAN INI
    	  view: (sheet.view && typeof sheet.view === 'object') ? sheet.view : { freeze: { cols: 0 } }
	    };
	  }).filter(Boolean);

      // Pastikan activeSheetId valid
      if (!f.activeSheetId || !f.sheets.find(s => s.id === f.activeSheetId)) {
        f.activeSheetId = f.sheets[0].id;
      }

      return {
        ...f,
        id: (typeof f.id === 'string' && f.id) ? f.id : this.uid('file'),
        nama: String(f.nama || 'Tanpa nama'),
        mode: f.mode || 'note', // Default ke note jika tidak ada
        createdAt: f.createdAt || now,
        updatedAt: f.updatedAt || now,
        sheets: f.sheets,
        activeSheetId: f.activeSheetId
      };
    },

    _cleanData(d) {
      if (!d || typeof d !== 'object' || !Array.isArray(d.files)) return null;
      const used = new Set();
      const files = [];
      d.files.forEach(f => {
        const cf = this._cleanFile(f);
        if (!cf) return;
        if (used.has(cf.id)) cf.id = this.uid('file');
        used.add(cf.id);
        files.push(cf);
      });
      const settings = Object.assign(clone(DEFAULT.settings), (d.settings && typeof d.settings === 'object') ? d.settings : {});
      if (!settings.drive || typeof settings.drive !== 'object') settings.drive = clone(DEFAULT.settings.drive);
      return Object.assign({}, d, { version: 2, files, settings });
    },

    isValidData(d) { return !!this._cleanData(d); },

    replaceAll(data) {
      const cleaned = this._cleanData(data);
      if (!cleaned) return false;

      // file bergembok di HP tidak boleh hilang atau terbuka gemboknya
      ((this.data && this.data.files) || []).filter(f => f.locked).forEach(lama => {
        const baru = cleaned.files.find(f => f.id === lama.id);
        if (baru) baru.locked = true;      // isi ikut backup, gembok tetap
        else cleaned.files.push(lama);     // tidak ada di backup: pertahankan
      });

      const localDrive = this.data && this.data.settings && this.data.settings.drive;
      cleaned.settings.drive = localDrive || clone(DEFAULT.settings.drive);
      this.data = cleaned;
      this.save();
      return true;
    },

    // Backup (tetap sama, otomatis mendukung multi-sheet)
    backupFile(id) {
      const f = this.getFile(id); if (!f) return;
      const payload = { type: 'stokku-file', version: 3, exportedAt: Date.now(), file: f };
      this._download(JSON.stringify(payload, null, 2), `stokku-${this._safeName(f.nama)}-${this._today()}.json`);
    },
    backupAll() {
      const payload = { type: 'stokku-all', version: 3, exportedAt: Date.now(), data: this.data };
      this._download(JSON.stringify(payload, null, 2), `stokku-backup-all-${this._today()}.json`);
    },
    importJSON(text, opts) {
      opts = opts || {};
      let payload;
      try { payload = JSON.parse(text); } catch (e) { return { ok: false, msg: 'JSON rusak' }; }
      if (!payload || typeof payload !== 'object') return { ok: false, msg: 'Format tidak valid' };
      const isAll = payload.type === 'stokku-all' && payload.data;
      const isFile = payload.type === 'stokku-file' && payload.file;
      const isLegacy = Array.isArray(payload.files);

      if (opts.replace) {
        if (isAll) return this.replaceAll(payload.data) ? { ok: true, msg: 'Data diganti total' } : { ok: false, msg: 'Format tidak valid' };
        if (isFile) {
          const cf = this._cleanFile(payload.file);
          if (!cf) return { ok: false, msg: 'Format tidak valid' };
          this.data.files = [cf]; this.save();
          return { ok: true, msg: 'File tunggal dimuat' };
        }
        if (isLegacy) return this.replaceAll({ files: payload.files, settings: this.data.settings }) ? { ok: true, msg: 'Data diganti' } : { ok: false, msg: 'Format tidak valid' };
        return { ok: false, msg: 'Format tidak valid' };
      }

      const incoming = isAll ? (payload.data && payload.data.files) : isFile ? [payload.file] : isLegacy ? payload.files : null;
      if (!Array.isArray(incoming)) return { ok: false, msg: 'Format tidak valid' };

      const existingIds = new Set((this.data.files || []).map(f => f.id));
      let added = 0;
      incoming.forEach(f => {
        const cf = this._cleanFile(f);
        if (!cf) return;
        if (existingIds.has(cf.id)) cf.id = this.uid('file');
        existingIds.add(cf.id);
        this.data.files.push(cf);
        added++;
      });
      if (!added) return { ok: false, msg: 'Tidak ada file valid' };
      this.save();
      return { ok: true, msg: 'Backup diimport: ' + added + ' file' };
    },
    _download(c, f) {
      const b = new Blob([c], { type: 'application/json' }), u = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = u; a.download = f; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 1500);
    },
    _safeName(s) { return String(s || 'file').replace(/[^a-z0-9_-]/gi, '-').toLowerCase(); },
    _today() { return new Date().toISOString().slice(0, 10); }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Storage = Storage;
})(typeof window !== 'undefined' ? window : globalThis);
