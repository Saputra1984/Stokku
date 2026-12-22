(function(global) {
  'use strict';
  const Storage = global.Stokku.Storage;

  // ⚠️ GANTI DENGAN CLIENT ID DARI GOOGLE CLOUD CONSOLE ⚠️
  const CLIENT_ID = '136974429026-dfe89p8a0hj1lp8l9nr5tivhpqhclrvl.apps.googleusercontent.com';
  const SCOPES = 'https://www.googleapis.com/auth/drive.appdata';
  const FILE_NAME = 'stokku_backup.json';
  const TOKEN_KEY = 'stokku_drive_token';

  let tokenClient = null;
  let accessToken = null;
  let expiresAt = 0;
  let userEmail = '';
  let isSyncing = false;

  const toast = (msg, type) => { const A = global.Stokku.App; if (A && A.toast) A.toast(msg, type); };

  const driveSettings = () => {
    const s = Storage.data.settings;
    if (!s.drive) s.drive = { connected: false, autoSync: false };
    return s.drive;
  };

  const Drive = {
    // ---------- Token ----------
    _valid: function() { return !!accessToken && Date.now() < expiresAt; },

    _setToken: function(token, expiresIn) {
      accessToken = token;
      expiresAt = Date.now() + ((Number(expiresIn) || 3600) * 1000) - 60000; // sisakan 1 menit
      userEmail = 'Tersambung';
      try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ t: accessToken, exp: expiresAt })); } catch (e) {}
    },

    _restoreToken: function() {
      try {
        const raw = sessionStorage.getItem(TOKEN_KEY);
        if (!raw) return;
        const o = JSON.parse(raw);
        if (o && o.t && o.exp > Date.now()) {
          accessToken = o.t; expiresAt = o.exp; userEmail = 'Tersambung';
          this.updateUI();
        } else {
          sessionStorage.removeItem(TOKEN_KEY);
        }
      } catch (e) {}
    },

    _clearToken: function() {
      accessToken = null; expiresAt = 0;
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
    },

    // ---------- Login ----------
    init: function(retry = 0) {
      if (retry === 0 && !this._valid()) this._restoreToken();

      if (!global.google || !global.google.accounts || !global.google.accounts.oauth2) {
        if (retry < 5) {
          setTimeout(() => this.init(retry + 1), 1000);
        }
        return;
      }
      tokenClient = global.google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: (resp) => {
          if (resp.error) return toast('❌ Login gagal: ' + resp.error, 'error');
          this._setToken(resp.access_token, resp.expires_in);

          const d = driveSettings();
          d.connected = true;
          d.lastSync = d.lastSync || null;
          Storage.save();

          this.updateUI();
          toast('✅ Terhubung ke Google Drive', 'success');
        }
      });
    },

    login: function() {
      if (CLIENT_ID.includes('GANTI_DENGAN')) {
        const help = document.querySelector('#driveSetupHelp');
        if (help) help.style.display = 'block';
        return toast('❌ Client ID belum disetel. Baca panduan di bawah.', 'error');
      }

      if (!tokenClient) this.init();
      if (!tokenClient) return toast('❌ Google belum siap, tunggu sebentar.', 'error');
      tokenClient.requestAccessToken({ prompt: 'consent' });
    },

    logout: function() {
      if (accessToken && global.google?.accounts?.oauth2?.revoke) {
        global.google.accounts.oauth2.revoke(accessToken, () => {});
      }
      this._clearToken();
      driveSettings().connected = false;
      Storage.save();
      this.updateUI();
      this.updateDot('none');
      toast('🚪 Logout dari Drive', 'success');
    },

    // ---------- Request ----------
    _fetch: async function(url, opts = {}) {
      if (!this._valid()) {
        this._clearToken();
        this.updateUI();
        this.updateDot('error');
        throw new Error('Sesi Drive habis, silakan login ulang');
      }
      opts.headers = Object.assign({}, opts.headers || {}, {
        'Authorization': 'Bearer ' + accessToken
      });
      const res = await fetch(url, opts);
      if (res.status === 401) {
        this._clearToken();
        this.updateUI();
        this.updateDot('error');
        throw new Error('Sesi Drive habis, silakan login ulang');
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res;
    },

    _findFile: async function() {
      const url = 'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,modifiedTime)&q=name%3D%27' + encodeURIComponent(FILE_NAME) + '%27';
      const res = await this._fetch(url);
      const json = await res.json();
      return (json.files && json.files.length > 0) ? json.files[0] : null;
    },

    // ---------- Upload ----------
    // opts: { silent, force, fromSave }  (boleh juga boolean untuk kompatibilitas: upload(false))
    upload: async function(opts) {
      if (typeof opts === 'boolean') opts = { silent: opts };
      opts = opts || {};

      if (!this._valid()) { if (!opts.silent) toast('Login dulu', 'error'); return; }
      if (isSyncing) return;

      isSyncing = true;
      this.updateDot('syncing');
      if (!opts.silent && !opts.fromSave) toast('⏳ Upload ke Drive...');

      try {
        const d = driveSettings();
        const file = await this._findFile();

        // Proteksi: jangan menimpa backup Drive tanpa sepengetahuan pengguna
        if (file && !opts.force) {
          const remoteT = Date.parse(file.modifiedTime) || 0;
          const last = d.lastSync || 0;
          let reason = null;
          if (!last) reason = 'new-device';
          else if (remoteT > last + 1000) reason = 'newer';
          else if (Storage.getFiles().length === 0) reason = 'empty';
          if (reason) {
            this.updateDot('none');
            this._askOverwrite(reason, opts);
            return;
          }
        }

        // Pengaturan Drive milik perangkat, tidak ikut di-backup
        const snapshot = Object.assign({}, Storage.data, {
          settings: Object.assign({}, Storage.data.settings, { drive: undefined })
        });
        const payload = JSON.stringify(snapshot);
        let res;

        if (file) {
          res = await this._fetch('https://www.googleapis.com/upload/drive/v3/files/' + file.id + '?uploadType=media&fields=id,modifiedTime', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: payload
          });
        } else {
          const boundary = '-------stokku' + Date.now();
          const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'] });
          const body =
            '--' + boundary + '\r\n' +
            'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
            meta + '\r\n' +
            '--' + boundary + '\r\n' +
            'Content-Type: application/json\r\n\r\n' +
            payload + '\r\n' +
            '--' + boundary + '--';

          res = await this._fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
            method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: body
          });
        }

        // lastSync memakai waktu server Drive (bebas masalah selisih jam HP)
        let json = null;
        try { json = await res.json(); } catch (e) {}
        d.lastSync = (json && Date.parse(json.modifiedTime)) || Date.now();
        Storage.save();

        this.updateUI();
        this.updateDot('synced');
        setTimeout(() => this.updateDot('none'), 3000);
        if (opts.fromSave) toast('✅ Tersimpan & ter-backup ke Drive', 'success');
        else if (!opts.silent) toast('✅ Backup terupload', 'success');
      } catch (e) {
        this.updateDot('error');
        if (!opts.silent) toast('❌ Upload gagal: ' + e.message, 'error');
      } finally {
        isSyncing = false;
      }
    },

    _askOverwrite: function(reason, opts) {
      const msgs = {
        'new-device': 'HP ini belum pernah sinkron, tetapi di Drive sudah ada backup. Upload akan MENIMPA backup di Drive. Lebih aman Restore dulu. Tetap timpa?',
        'newer': 'Backup di Drive lebih baru daripada sinkron terakhir di HP ini (mungkin dari perangkat lain). Upload akan MENIMPA perubahan itu. Tetap timpa?',
        'empty': 'Tidak ada file sama sekali di HP ini. Upload akan MENGOSONGKAN backup di Drive. Tetap lanjut?'
      };
      const App = global.Stokku.App;
      if (!App || !App.promptConfirm) return;
      App.promptConfirm({
        title: '⚠️ Timpa backup Drive?',
        msg: msgs[reason],
        okText: 'Timpa',
        onOk: () => {
          App.closeModals();
          this.upload(Object.assign({}, opts, { force: true }));
        }
      });
    },

    // Dipanggil dari tombol Simpan: upload hanya jika "upload otomatis" aktif
    syncOnSave: function() {
      const d = Storage.data.settings && Storage.data.settings.drive;
      if (!d || !d.autoSync) return;
      if (!this._valid()) {
        toast('☁️ Belum login Drive, hanya tersimpan di HP');
        return;
      }
      this.upload({ fromSave: true });
    },

    // Dipertahankan agar pemanggil lama tidak error; auto-sync berbasis timer sudah dihapus
    scheduleAutoSync: function() {},

    // ---------- Download / Restore ----------
    download: async function() {
      if (!this._valid()) return toast('Login dulu', 'error');
      toast('⏳ Download dari Drive...');
      this.updateDot('syncing');

      try {
        const file = await this._findFile();
        if (!file) {
          this.updateDot('none');
          return toast('❌ Belum ada backup di Drive', 'error');
        }

        const res = await this._fetch('https://www.googleapis.com/drive/v3/files/' + file.id + '?alt=media');
        let remote;
        try { remote = await res.json(); } catch (e) { throw new Error('Backup di Drive tidak terbaca'); }

        if (!Storage.isValidData(remote)) {
          this.updateDot('error');
          return toast('❌ Format backup di Drive tidak valid', 'error');
        }

        const count = remote.files.length;
        global.Stokku.App.promptConfirm({
          title: '📥 Restore Data',
          msg: 'Data di HP ini akan DIGANTI dengan data dari Drive (' + count + ' file). Lanjutkan?',
          onOk: () => {
            if (!Storage.replaceAll(remote)) { toast('❌ Restore gagal', 'error'); return; }
            const d = driveSettings();
            d.lastSync = Date.parse(file.modifiedTime) || Date.now();
            Storage.save();
            global.Stokku.App.applyTheme(Storage.getSetting('theme'));
            global.Stokku.App.closeModals();
            global.Stokku.App.navigate('#/');
            toast('✅ Restore berhasil', 'success');
            this.updateDot('synced');
            setTimeout(() => this.updateDot('none'), 3000);
          }
        });
      } catch (e) {
        this.updateDot('error');
        toast('❌ Gagal: ' + e.message, 'error');
      }
    },

    // ---------- UI ----------
    updateUI: function() {
      const out = document.querySelector('#driveLoggedOut');
      const inn = document.querySelector('#driveLoggedIn');
      const cb = document.querySelector('#driveAutoSync');
      if (!out || !inn) return;

      if (this._valid()) {
        out.style.display = 'none';
        inn.style.display = 'block';
        const emailEl = document.querySelector('#driveUserEmail');
        if (emailEl) emailEl.textContent = userEmail;
        const lastEl = document.querySelector('#driveLastSync');
        const ls = Storage.data.settings.drive?.lastSync;
        if (lastEl) lastEl.textContent = ls ? 'Sync terakhir: ' + new Date(ls).toLocaleString('id-ID') : 'Belum pernah sync';
        if (cb) cb.checked = !!Storage.data.settings.drive?.autoSync;
      } else {
        out.style.display = 'block';
        inn.style.display = 'none';
      }
    },

    updateDot: function(state) {
      const dots = document.querySelectorAll('#syncDot, #syncDotHome');
      dots.forEach(dot => {
        if (state === 'none') {
          dot.style.display = 'none';
        } else {
          dot.style.display = 'inline-block';
          dot.className = 'sync-dot ' + state;
        }
      });
    }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Drive = Drive;
})(typeof window !== 'undefined' ? window : globalThis);
