(function(global) {
  'use strict';

  // Nilai mentah sel (hasil rumus jika ada). Angka 0 tidak hilang.
  function rawValue(cell, file) {
    if (!cell) return '';
    if (cell.formula) {
      const F = global.Stokku && global.Stokku.Formula;
      if (F && F.evaluate) return F.evaluate(cell.formula, -1, -1, file).val;
      return '';
    }
    return (cell.v === undefined || cell.v === null) ? '' : cell.v;
  }

  function isNum(v) {
    if (typeof v === 'number') return isFinite(v);
    const s = String(v).trim();
    return s !== '' && isFinite(Number(s));
  }

  function formatNum(val, nf) {
    const n = Number(val);
    if (nf === 'rupiah') return 'Rp ' + n.toLocaleString('id-ID');
    if (nf === 'number') return n.toLocaleString('id-ID');
    if (nf === 'percent') return (Math.round(n * 10000) / 100) + '%';
    return String(val);
  }

  // Teks untuk dibaca manusia: format angka dibaca dari sel (cell.format.numFormat)
  function displayValue(cell, file) {
    const val = rawValue(cell, file);
    if (val === '') return '';
    const nf = cell && cell.format && cell.format.numFormat;
    if (nf && isNum(val)) return formatNum(val, nf);
    return String(val);
  }

  // Sel CSV: escape tanda kutip + cegah "formula injection" saat dibuka di Excel/Sheets
  function csvCell(val) {
    let s = String(val);
    if (s !== '' && !isNum(s) && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function truncate(str, maxLen) {
    const s = String(str ?? '');
    if (s.length <= maxLen) return s;
    return s.slice(0, Math.max(1, maxLen - 1)) + '…';
  }

  function getSelectedCols(file, selectedColIds) {
    if (!file || !Array.isArray(file.kolom)) return [];
    return file.kolom.filter(k => selectedColIds.includes(k.id));
  }

  function buildRowsMatrix(file, selectedRows, cols) {
    const headers = cols.map(c => c.label || 'Kolom');
    const rows = selectedRows.map(row =>
      cols.map(col => displayValue(row && row.cells ? row.cells[col.id] : null, file))
    );
    return { headers, rows };
  }

  function drawRoundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  const Share = {
    buildText: function(file, selectedRows, selectedColIds, format) {
      if (!selectedRows || selectedRows.length === 0) return '(Tidak ada data yang dipilih)';

      const cols = getSelectedCols(file, selectedColIds);
      if (cols.length === 0) return '(Belum ada kolom yang dipilih)';

      const dateStr = new Date().toLocaleDateString('id-ID');

      if (format === 'csv') {
        let csv = cols.map(c => csvCell(c.label || 'Kolom')).join(',') + '\n';
        selectedRows.forEach(row => {
          const rowData = cols.map(col => csvCell(rawValue(row && row.cells ? row.cells[col.id] : null, file)));
          csv += rowData.join(',') + '\n';
        });
        return csv;
      }

      if (format === 'monospace') {
        const { headers, rows } = buildRowsMatrix(file, selectedRows, cols);
        const maxCellLen = cols.length >= 5 ? 10 : 14;

        const hShort = headers.map(h => truncate(h, maxCellLen));
        const rShort = rows.map(r => r.map(v => truncate(v, maxCellLen)));

        const widths = hShort.map((h, cIdx) => {
          const maxRow = rShort.reduce((m, r) => Math.max(m, String(r[cIdx] || '').length), 0);
          return Math.max(h.length, maxRow, 1);
        });

        const fmtLine = cells => cells.map((v, i) => String(v || '').padEnd(widths[i])).join(' | ');
        const sep = widths.map(w => '-'.repeat(w)).join('-+-');

        return [
          `Daftar Data (${dateStr})`,
          '```',
          fmtLine(hShort),
          sep,
          ...rShort.map(fmtLine),
          '```'
        ].join('\n');
      }

      // Default: Chat WA (Teks) — juga dipakai jika format 'checklist'/'png' meminta fallback teks
      let text = `📋 *Daftar Data* (${dateStr})\n`;
      text += `━━━━━━━━━━━━━━━\n`;
      let no = 0;
      selectedRows.forEach((row, idx) => {
        const parts = [];
        cols.forEach(col => {
          const val = displayValue(row && row.cells ? row.cells[col.id] : null, file);
          if (val !== '') {
            const label = col.label || 'Kolom';
            parts.push(`*${label}:* ${val}`);
          }
        });
        if (parts.length) text += `${++no}. ` + parts.join(' | ') + '\n';
      });
      return text;
    },

    // Menggantikan mode ceklis menjadi gambar PNG ringan berbasis Canvas
    buildPngBlob: function(file, selectedRows, selectedColIds, opts) {
      return new Promise((resolve, reject) => {
        if (!selectedRows || selectedRows.length === 0) {
          return reject(new Error('Tidak ada data yang dipilih'));
        }
        const cols = getSelectedCols(file, selectedColIds);
        if (cols.length === 0) {
          return reject(new Error('Belum ada kolom yang dipilih'));
        }

        const options = opts || {};
        const scale = Math.min(global.devicePixelRatio || 1, options.maxScale || 1.5);
        const pad = 16;
        const headerH = 44;
        const colHeadH = 34;
        const rowH = 32;
        const colCount = cols.length;
        const width = Math.max(480, Math.min(900, colCount * 160 + pad * 2));
        const height = pad * 2 + headerH + colHeadH + selectedRows.length * rowH;

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);

        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas tidak tersedia'));

        ctx.scale(scale, scale);

        // Latar belakang
        ctx.fillStyle = options.bg || '#ffffff';
        ctx.fillRect(0, 0, width, height);

        // Judul & tanggal
        const title = options.title || (file && file.nama) || 'Daftar Data';
        const dateStr = new Date().toLocaleDateString('id-ID');
        ctx.fillStyle = '#111827';
        ctx.font = '700 15px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, pad, pad + 14);

        ctx.fillStyle = '#6b7280';
        ctx.font = '400 12px system-ui, -apple-system, sans-serif';
        ctx.fillText(dateStr, pad, pad + 32);

        const tableX = pad;
        const tableY = pad + headerH;
        const tableW = width - pad * 2;
        const colW = tableW / colCount;

        // Header kolom
        ctx.fillStyle = '#f3f4f6';
        ctx.fillRect(tableX, tableY, tableW, colHeadH);

        ctx.font = '700 12px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = '#111827';
        cols.forEach((col, cIdx) => {
          const x = tableX + cIdx * colW;
          const label = truncate(col.label || 'Kolom', 22);
          ctx.fillText(label, x + 8, tableY + colHeadH / 2);
        });

        // Baris data
        const withCheckbox = options.checkbox !== false;
        ctx.font = '400 12px system-ui, -apple-system, sans-serif';

        selectedRows.forEach((row, rIdx) => {
          const y = tableY + colHeadH + rIdx * rowH;
          if (rIdx % 2 === 1) {
            ctx.fillStyle = '#fafafa';
            ctx.fillRect(tableX, y, tableW, rowH);
          }

          cols.forEach((col, cIdx) => {
            const x = tableX + cIdx * colW;
            const rawVal = displayValue(row && row.cells ? row.cells[col.id] : null, file);
            const prefix = (withCheckbox && cIdx === 0) ? '☐ ' : '';
            const text = truncate(prefix + rawVal, 24);

            ctx.fillStyle = isNum(rawVal) ? '#0f172a' : '#1f2937';
            ctx.textAlign = (cIdx > 0 && isNum(rawVal)) ? 'right' : 'left';
            const tx = (ctx.textAlign === 'right') ? (x + colW - 8) : (x + 8);
            ctx.fillText(text, tx, y + rowH / 2);
          });
          ctx.textAlign = 'left';
        });

        // Garis grid tipis
        ctx.strokeStyle = '#d1d5db';
        ctx.lineWidth = 1;
        drawRoundRect(ctx, tableX, tableY, tableW, colHeadH + selectedRows.length * rowH, 4);
        ctx.stroke();

        // Garis horizontal
        ctx.beginPath();
        ctx.moveTo(tableX, tableY + colHeadH);
        ctx.lineTo(tableX + tableW, tableY + colHeadH);
        for (let r = 1; r < selectedRows.length; r++) {
          const y = tableY + colHeadH + r * rowH;
          ctx.moveTo(tableX, y);
          ctx.lineTo(tableX + tableW, y);
        }
        // Garis vertikal
        for (let c = 1; c < colCount; c++) {
          const x = tableX + c * colW;
          ctx.moveTo(x, tableY);
          ctx.lineTo(x, tableY + colHeadH + selectedRows.length * rowH);
        }
        ctx.stroke();

        canvas.toBlob(blob => {
          // Lepas buffer canvas agar RAM HP tetap lega
          canvas.width = 0;
          canvas.height = 0;
          if (!blob) return reject(new Error('Gagal membuat PNG'));
          resolve(blob);
        }, 'image/png');
      });
    },

    sharePng: async function(file, selectedRows, selectedColIds, opts) {
      const blob = await this.buildPngBlob(file, selectedRows, selectedColIds, opts);
      const filename = (opts && opts.filename) || 'stokku-tabel.png';
      const pngFile = new File([blob], filename, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [pngFile] })) {
        await navigator.share({
          files: [pngFile],
          title: (opts && opts.title) || 'Daftar Data'
        });
        return { shared: true, blob };
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { shared: false, downloaded: true, blob };
    }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Share = Share;

  // ===== SEL GABUNGAN SAAT SHARE =====
  function layout(file, rows, cols) {
    const ci = cols.map(c => file.kolom.indexOf(c));
    const ri = file.rowIdx || rows.map(r => file.baris.indexOf(r));
    return rows.map((row, i) => cols.map((col, j) => {
      const r = ri[i], c = ci[j];
      const m = (file.merges || []).find(m => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
      if (!m) return { cell: row.cells[col.id], rs: 1, cs: 1, first: true, top: true };
      const left = j === 0 || ci[j - 1] < m.s.c;          // kolom pertama gabungan yang dipilih
      const top = i === 0 || ri[i - 1] < m.s.r;           // baris pertama gabungan yang dipilih
      return {
        cell: file.baris[m.s.r].cells[file.kolom[m.s.c].id], first: left, top: top && left,
        rs: ri.filter(x => x >= m.s.r && x <= m.e.r).length,
        cs: ci.filter(x => x >= m.s.c && x <= m.e.c).length
      };
    }));
  }

  const baseText = Share.buildText;
  Share.buildText = function(file, rows, colIds, format) {
    const cols = getSelectedCols(file, colIds);
    if (rows && rows.length && cols.length) {
      rows = layout(file, rows, cols).map(line => {
        const cells = {};
        line.forEach((x, j) => { cells[cols[j].id] = x.first ? x.cell : { v: '' }; });
        return { cells };
      });
    }
    return baseText.call(this, file, rows, colIds, format);
  };

  Share.buildPngBlob = function(file, rows, colIds, opts) {
    return new Promise((resolve, reject) => {
      const cols = getSelectedCols(file, colIds);
      if (!rows || !rows.length || !cols.length) return reject(new Error('Tidak ada data yang dipilih'));
      const o = opts || {};
      const scale = Math.min(global.devicePixelRatio || 1, 1.5);
      const pad = 16, titleH = 44, rowH = 32;
      const headH = cols.some(c => c.label) ? 34 : 0;
      const width = Math.max(cols.length === 1 ? 260 : 480, Math.min(900, cols.length * 160 + pad * 2));
      const height = pad * 2 + titleH + headH + rows.length * rowH;
      const colW = (width - pad * 2) / cols.length;

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#d1d5db';

      const box = (text, x, y, w, h, align, bold, bg) => {
        ctx.fillStyle = bg || '#ffffff';
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.font = (bold ? '700' : '400') + ' 12px system-ui, sans-serif';
        let s = String(text).replace(/\n/g, ' ');
        if (ctx.measureText(s).width > w - 16) {
          while (s && ctx.measureText(s + '…').width > w - 16) s = s.slice(0, -1);
          s += '…';
        }
        ctx.fillStyle = '#111827';
        ctx.textAlign = align;
        ctx.fillText(s, align === 'center' ? x + w / 2 : align === 'right' ? x + w - 8 : x + 8, y + h / 2);
        ctx.textAlign = 'left';
      };

      ctx.fillStyle = '#111827';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(o.title || file.nama || 'Daftar Data', pad, pad + 14);
      ctx.fillStyle = '#6b7280';
      ctx.font = '400 12px system-ui, sans-serif';
      ctx.fillText(new Date().toLocaleDateString('id-ID'), pad, pad + 32);

      const y0 = pad + titleH;
      if (headH) cols.forEach((c, j) => box(c.label || '', pad + j * colW, y0, colW, headH, 'left', true, '#f3f4f6'));

      layout(file, rows, cols).forEach((line, i) => line.forEach((x, j) => {
        if (!x.top) return;                       // tertutup gabungan
        const fmt = (x.cell && x.cell.format) || {};
        const val = displayValue(x.cell, file);
        const tick = (o.checkbox !== false && j === 0) ? '☐ ' : '';
        box(tick + val, pad + j * colW, y0 + headH + i * rowH, colW * x.cs, rowH * x.rs,
            fmt.align || (isNum(val) ? 'right' : 'left'), fmt.bold);
      }));

      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gagal membuat PNG')), 'image/png');
    });
  };

  // ===== Chat WA tanpa nama kolom: [nilai] [nilai] =====
  const chatLama = Share.buildText;
  Share.buildText = function(file, rows, colIds, format) {
    const cek = global.document && document.getElementById('shareColNames');
    const cols = getSelectedCols(file, colIds);
    if (format !== 'chat' || !cek || cek.checked || !rows || !rows.length || !cols.length) {
      return chatLama.call(this, file, rows, colIds, format);
    }
    let text = `📋 *Daftar Data* (${new Date().toLocaleDateString('id-ID')})\n━━━━━━━━━━━━━━━\n`;
    let no = 0;
    layout(file, rows, cols).forEach(line => {
      const vals = line.filter(x => x.first).map(x => String(displayValue(x.cell, file)));
      if (vals.some(v => v !== '')) text += `${++no}. ` + vals.map(v => `[${v || '-'}]`).join(' ') + '\n';
    });
    return text;
  };
})(typeof window !== 'undefined' ? window : globalThis);
