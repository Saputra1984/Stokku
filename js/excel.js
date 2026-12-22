(function(global) {
  'use strict';

  // Ambil App secara dinamis karena excel.js dimuat sebelum app.js
  const getApp = () => (global.Stokku && global.Stokku.App) || {};
  const getStorage = () => global.Stokku.Storage;
  const getFormula = () => global.Stokku.Formula;
  const toast = (msg, type) => { const A = getApp(); if (A.toast) A.toast(msg, type); };

  // Angka "bersih" saja yang diubah jadi angka Excel. Kode seperti 007 tetap teks (tidak jadi 7).
  const NUM_RE = /^-?((0|[1-9]\d*)(\.\d+)?|\.\d+)$/;
  const PX_TO_PT = 0.75;                 // 1 px = 0,75 poin
  const DEFAULT_ROW_PT = 15.75;          // tinggi baris bawaan Excel; di bawah/sama dengan ini dianggap otomatis

  // Konversi "rgba(230,237,243,1)" atau "#e6edf3" -> "FFE6EDF3" (ARGB ExcelJS)
  function toArgb(color) {
    if (!color || color === 'transparent') return null;
    if (color.startsWith('#')) {
      let hex = color.slice(1);
      if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
      if (hex.length === 6) return ('FF' + hex).toUpperCase();
      if (hex.length === 8) return hex.toUpperCase();
      return null;
    }
    const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    const r = parseInt(m[1], 10).toString(16).padStart(2, '0');
    const g = parseInt(m[2], 10).toString(16).padStart(2, '0');
    const b = parseInt(m[3], 10).toString(16).padStart(2, '0');
    const a = m[4] !== undefined ? Math.round(parseFloat(m[4]) * 255) : 255;
    const aHex = a.toString(16).padStart(2, '0');
    return (aHex + r + g + b).toUpperCase();
  }

  // Konversi "FFE6EDF3" -> "rgba(230,237,243,1)"
  function fromArgb(argb) {
    if (!argb || argb.length !== 8) return null;
    const a = parseInt(argb.slice(0, 2), 16) / 255;
    const r = parseInt(argb.slice(2, 4), 16);
    const g = parseInt(argb.slice(4, 6), 16);
    const b = parseInt(argb.slice(6, 8), 16);
    return `rgba(${r},${g},${b},${Number(a.toFixed(3))})`;
  }

  // Warna garis StokKu -> ARGB Excel. null (otomatis) dianggap hitam; warna tema aksen dianggap hijau aksen.
  function borderArgb(c) {
    if (!c) return 'FF000000';
    if (/var\(--accent\)/.test(c)) return 'FF0A8F6A';
    return toArgb(c) || 'FF000000';
  }

  // Konversi nilai sel StokKu -> nilai ExcelJS (number/string/date)
  function toExcelValue(val) {
    if (val === null || val === undefined) return '';
    if (typeof val === 'number') return val;
    if (typeof val === 'boolean') return val;
    const s = String(val);
    const trimmed = s.trim();
    if (trimmed === '') return '';
    if (NUM_RE.test(trimmed)) return Number(trimmed);
    return s;
  }

  // Konversi nilai ExcelJS -> string StokKu
  function fromExcelValue(val) {
    if (val === null || val === undefined) return '';
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    if (typeof val === 'object') {
      if (val.richText) return val.richText.map(t => t.text || '').join('');
      if (val.text !== undefined) return String(val.text);
      if (val.result !== undefined) return fromExcelValue(val.result);
      return '';
    }
    return String(val);
  }

  // Format efektif di grid: sel berisi baris baru (dan bungkus teks belum diatur manual) dianggap membungkus
  function effFormat(format, val) {
    const G = global.Stokku && global.Stokku.Grid;
    if (G && typeof G._effFmt === 'function') return G._effFmt(format || {}, val);
    return format || {};
  }

  function shiftRows(f, d) {
    return global.Stokku.Grid.mapRefs(f, (d1, col, d2, n) => {
      const r = Number(n) + d;
      return r < 1 ? '#REF!' : d1 + col + d2 + r;
    });
  }

  const Excel = {
    applyStyle(cell, format) {
      if (!format) return;

      // Font
      if (format.bold || format.italic || format.underline || format.color || format.fontSize || format.fontFamily) {
        cell.font = cell.font || {};
        if (format.bold) cell.font.bold = true;
        if (format.italic) cell.font.italic = true;
        if (format.underline) cell.font.underline = true;
        if (format.fontSize) cell.font.size = parseInt(format.fontSize, 10) || 11;
        if (format.fontFamily) cell.font.name = String(format.fontFamily).split(',')[0].replace(/['"]/g, '').trim();
        const argb = toArgb(format.color);
        if (argb) cell.font.color = { argb };
      }

      // Fill (background)
      const bgArgb = toArgb(format.bgColor);
      if (bgArgb) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
      }

      // Alignment
      if (format.align || format.alignVertical || format.wrapText) {
        cell.alignment = cell.alignment || {};
        if (format.align) cell.alignment.horizontal = format.align;
        if (format.alignVertical === 'top') cell.alignment.vertical = 'top';
        else if (format.alignVertical === 'middle') cell.alignment.vertical = 'middle';
        else if (format.alignVertical === 'bottom') cell.alignment.vertical = 'bottom';
        if (format.wrapText) cell.alignment.wrapText = true;
      }

      // Number format
      if (format.numFormat) {
        if (format.numFormat === 'rupiah') cell.numFmt = '"Rp"#,##0';
        else if (format.numFormat === 'number') cell.numFmt = '#,##0';
        else if (format.numFormat === 'percent') cell.numFmt = '0.00%';
      }

      // Border
      if (format.border === 'all') {
        cell.border = {
          top: { style: 'thin' }, left: { style: 'thin' },
          bottom: { style: 'thin' }, right: { style: 'thin' }
        };
      } else if (format.border === 'thick') {
        cell.border = {
          top: { style: 'thick' }, left: { style: 'thick' },
          bottom: { style: 'thick' }, right: { style: 'thick' }
        };
      } else if (format.border === 'bottom') {
        cell.border = Object.assign({}, cell.border, { bottom: { style: 'medium' } });
      }

      // Garis per sisi (format.bd): tebal 1/2/3 px -> thin/medium/thick, lengkap dengan warna
      if (format.bd) {
        const sideMap = { t: 'top', r: 'right', b: 'bottom', l: 'left' };
        const border = {};
        Object.keys(sideMap).forEach(k => {
          const e = format.bd[k];
          if (!e) return;
          const w = parseInt(e.w, 10) || 1;
          let style;
          if (e.s === 'double') style = 'double';
          else if (e.s === 'dashed') style = w >= 2 ? 'mediumDashed' : 'dashed';
          else style = w >= 3 ? 'thick' : (w === 2 ? 'medium' : 'thin');
          border[sideMap[k]] = { style, color: { argb: borderArgb(e.c) } };
        });
        if (Object.keys(border).length) cell.border = Object.assign({}, cell.border, border);
      }
    },

    async exportExcel(fileId) {
      const Storage = getStorage();
      const Formula = getFormula();

      const file = Storage.getFile(fileId);
      if (!file) return toast('File tidak ditemukan', 'error');
      if (typeof ExcelJS === 'undefined') return toast('❌ Library Excel belum siap', 'error');

      try {
        toast('⏳ Menyiapkan file Excel...');
        const workbook = new ExcelJS.Workbook();

        file.sheets.forEach(sheet => {
          if (!sheet.kolom || sheet.kolom.length === 0) return; // skip sheet kosong

          const view = sheet.view || {};
          const hiddenCols = new Set(view.hiddenCols || []);
          const filterHidden = new Set(view.filterHidden || []);
          const rowHeights = view.rowHeights || {};
          const freeze = view.freeze || {};

          const worksheet = workbook.addWorksheet((sheet.name || 'Sheet').substring(0, 31));

          // Header dari kolom
          worksheet.columns = sheet.kolom.map((k, i) => ({
            header: k.label || global.Stokku.Grid.colLetter(i),
            key: k.id,
            width: Math.max(8, Math.round((k.width || 120) / 7))
          }));

          // Kolom yang disembunyikan di StokKu ikut tersembunyi di Excel
          sheet.kolom.forEach((k, i) => {
            if (hiddenCols.has(k.id)) worksheet.getColumn(i + 1).hidden = true;
          });

          // Set of sel "slave" yang tidak perlu ditulis nilainya (karena merge)
          const mergeSlave = new Set();
          if (sheet.merges) {
            sheet.merges.forEach(m => {
              for (let r = m.s.r; r <= m.e.r; r++) {
                for (let c = m.s.c; c <= m.e.c; c++) {
                  if (r === m.s.r && c === m.s.c) continue;
                  mergeSlave.add(r + ',' + c);
                }
              }
            });
          }

          // Baris data
          sheet.baris.forEach((row, rIdx) => {
            const rowData = {};
            sheet.kolom.forEach((col, cIdx) => {
              if (mergeSlave.has(rIdx + ',' + cIdx)) {
                rowData[col.id] = '';
                return;
              }
              const cell = row.cells[col.id] || {};
              let displayVal = cell.v;
              if (cell.formula) {
                const res = Formula.evaluate(cell.formula, rIdx, cIdx, sheet);
                displayVal = res.val;
              }
              rowData[col.id] = toExcelValue(displayVal);
            });

            const excelRow = worksheet.addRow(rowData);

            // Baris yang tersaring filter tersembunyi; tinggi manual dibawa (px -> poin)
            if (filterHidden.has(row.id)) excelRow.hidden = true;
            const rh = rowHeights[row.id];
            if (rh) excelRow.height = Math.round(rh * PX_TO_PT * 100) / 100;

            // Style + formula
            sheet.kolom.forEach((col, cIdx) => {
              if (mergeSlave.has(rIdx + ',' + cIdx)) return;
              const cell = row.cells[col.id];
              const excelCell = excelRow.getCell(cIdx + 1);
              const shown = cell ? (cell.formula ? Formula.evaluate(cell.formula, rIdx, cIdx, sheet).val : cell.v) : '';
              // Sel berisi baris baru otomatis membungkus teks (seperti di StokKu)
              let fmt = effFormat(cell && cell.format, shown);
              // Sel gabungan: tepi kanan/bawah disimpan di sel ujung area gabungan; gabungkan untuk sel utamanya
              const mg = (sheet.merges || []).find(m => m.s.r === rIdx && m.s.c === cIdx);
              const G = global.Stokku && global.Stokku.Grid;
              if (mg && G && typeof G._cellBorders === 'function') {
                const mbd = G._cellBorders(sheet, rIdx, cIdx, mg);
                if (mbd && Object.keys(mbd).length) fmt = Object.assign({}, fmt, { bd: mbd });
              }
              if (fmt && Object.keys(fmt).length) Excel.applyStyle(excelCell, fmt);

              if (cell && cell.formula && cell.formula.startsWith('=')) {
                excelCell.value = {
                  formula: shiftRows(cell.formula, 1).slice(1)
                    .replace(/"[^"]*"|\bAVG(?=\s*\()/gi, m => m[0] === '"' ? m : 'AVERAGE'),
                  result: (shown !== '' && !isNaN(Number(shown))) ? Number(shown) : shown
                };
              }
            });
          });

          // Merge (setelah semua data ditulis)
          if (sheet.merges && sheet.merges.length > 0) {
            sheet.merges.forEach(m => {
              try {
                const start = worksheet.getCell(m.s.r + 2, m.s.c + 1).address;
                const end = worksheet.getCell(m.e.r + 2, m.e.c + 1).address;
                worksheet.mergeCells(`${start}:${end}`);
              } catch (e) { /* skip merge invalid */ }
            });
          }

          // Bekukan: baris judul selalu ikut beku (judul kolom StokKu selalu menempel), ditambah baris/kolom beku
          const sv = { state: 'frozen', ySplit: 1 + Math.max(0, freeze.rows || 0) };
          if ((freeze.cols || 0) > 0) sv.xSplit = freeze.cols;
          worksheet.views = [sv];

          // Filter menyala: tombol filter Excel muncul di baris judul
          if (view.filterOn) {
            worksheet.autoFilter = {
              from: { row: 1, column: 1 },
              to: { row: sheet.baris.length + 1, column: sheet.kolom.length }
            };
          }
        });

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${file.nama || 'export'}.xlsx`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
        toast('✅ File Excel terunduh', 'success');
      } catch (e) {
        console.error(e);
        toast('❌ Gagal ekspor Excel: ' + e.message, 'error');
      }
    },

    async importExcel(fileData) {
      const Storage = getStorage();
      if (/\.xls$/i.test(fileData.name || '')) return toast('Simpan ulang sebagai .xlsx dulu', 'error');
      let newFile;
      if (typeof ExcelJS === 'undefined') return toast('❌ Library Excel belum siap', 'error');

      try {
        toast('⏳ Membaca file Excel...');
        const workbook = new ExcelJS.Workbook();
        const arrayBuffer = await fileData.arrayBuffer();
        await workbook.xlsx.load(arrayBuffer);

        const baseName = (fileData.name || 'import').replace(/\.(xlsx|xls)$/i, '');
        newFile = Storage.createFile(baseName, 'excel');
        if (!newFile) return;

        const newSheets = [];

        workbook.eachSheet((worksheet) => {
          const colCount = worksheet.columnCount || 0;
          if (colCount === 0) return;

          const kolom = [];
          const baris = [];
          const merges = [];
          const hiddenColIdx = [];
          const hiddenRowIds = [];
          const rowHeights = {};

          // HEADER: loop berdasarkan nomor kolom (bukan eachCell), agar kolom kosong tetap terhitung
          const headerRow = worksheet.getRow(1);
          for (let i = 1; i <= colCount; i++) {
            const cell = headerRow.getCell(i);
            const colObj = worksheet.getColumn(i);
            const w = (colObj && colObj.width) ? colObj.width : 15;
            kolom.push({
              id: Storage.uid('c'),
              label: cell.value ? fromExcelValue(cell.value) : '',
              width: Math.max(80, Math.round(w * 7))
            });
            if (colObj && colObj.hidden) hiddenColIdx.push(i - 1);
          }

          // DATA: mulai baris 2. includeEmpty: baris kosong tetap dihitung supaya nomor baris
          // (gabungan, tinggi, baris tersembunyi) tidak bergeser.
          worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
            if (rowNumber === 1) return;
            const cells = {};
            kolom.forEach((k, i) => {
              const cell = row.getCell(i + 1);
              const val = cell.value;
              let formula = null;
              let rawVal = val;

              if (val && typeof val === 'object' && (val.formula || val.sharedFormula)) {
                const f = cell.formula;
                if (f) formula = shiftRows('=' + f, -1);
                rawVal = val.result;
              }

              const cellObj = { v: fromExcelValue(rawVal) };
              if (formula) cellObj.formula = formula;

              // Style
              if (cell.font || cell.fill || cell.border || cell.alignment || cell.numFmt) {
                const fmt = {};
                const nf = cell.numFmt || '';
                if (nf.includes('%')) fmt.numFormat = 'percent';
                else if (/Rp/i.test(nf)) fmt.numFormat = 'rupiah';
                else if (nf.includes('#,##0')) fmt.numFormat = 'number';
                if (cell.font?.bold) fmt.bold = true;
                if (cell.font?.italic) fmt.italic = true;
                if (cell.font?.underline) fmt.underline = true;
                if (cell.font?.size) fmt.fontSize = cell.font.size;
                if (cell.font?.name) fmt.fontFamily = cell.font.name;
                if (cell.font?.color?.argb) {
                  const rgba = fromArgb(cell.font.color.argb);
                  if (rgba) fmt.color = rgba;
                }
                if (cell.fill?.fgColor?.argb) {
                  const rgba = fromArgb(cell.fill.fgColor.argb);
                  if (rgba) fmt.bgColor = rgba;
                }
                if (cell.alignment?.horizontal) fmt.align = cell.alignment.horizontal;
                if (cell.alignment?.vertical === 'top') fmt.alignVertical = 'top';
                else if (cell.alignment?.vertical === 'middle') fmt.alignVertical = 'middle';
                else if (cell.alignment?.vertical === 'bottom') fmt.alignVertical = 'bottom';
                if (cell.alignment?.wrapText) fmt.wrapText = true;
                if (cell.border) {
                  const sideMap = { top: 't', right: 'r', bottom: 'b', left: 'l' };
                  const bd = {};
                  Object.keys(sideMap).forEach(nm => {
                    const e = cell.border[nm];
                    if (!e || !e.style) return;
                    const st = e.style;
                    let w = 1, sty = null;
                    if (st === 'double') { w = 3; sty = 'double'; }
                    else if (st === 'thick') w = 3;
                    else if (st === 'medium') w = 2;
                    else if (st === 'mediumDashed' || st === 'mediumDashDot' || st === 'mediumDashDotDot') { w = 2; sty = 'dashed'; }
                    else if (st === 'dashed' || st === 'dotted' || st === 'hair' || st === 'dashDot' || st === 'dashDotDot' || st === 'slantDashDot') { w = 1; sty = 'dashed'; }
                    let c = null;
                    if (e.color && e.color.argb) {
                      const rgba = fromArgb(e.color.argb);
                      if (rgba && rgba !== 'rgba(0,0,0,1)') c = rgba;     // hitam = otomatis (ikut warna teks tema)
                    }
                    const edge = { w, c };
                    if (sty) edge.s = sty;
                    bd[sideMap[nm]] = edge;
                  });
                  if (Object.keys(bd).length) fmt.bd = bd;
                }
                if (Object.keys(fmt).length > 0) cellObj.format = fmt;
              }

              cells[k.id] = cellObj;
            });
            const rowId = Storage.uid('r');
            baris.push({ id: rowId, cells });

            // Baris tersembunyi (hasil filter) dan tinggi baris manual
            if (row.hidden) hiddenRowIds.push(rowId);
            const hPt = row.height;
            if (hPt && hPt > DEFAULT_ROW_PT) {
              rowHeights[rowId] = Math.max(18, Math.min(500, Math.round(hPt / PX_TO_PT)));
            }
          });

          // MERGE: skip yang melibatkan baris header (row 1)
          if (worksheet.model && worksheet.model.merges) {
            worksheet.model.merges.forEach(mergeStr => {
              const parts = String(mergeStr).split(':');
              if (parts.length !== 2) return;
              const s = worksheet.getCell(parts[0]);
              const e = worksheet.getCell(parts[1]);
              const sr = s.row - 2, er = e.row - 2;
              const sc = s.col - 1, ec = e.col - 1;
              if (sr >= 0 && er >= 0 && sc >= 0 && ec >= 0 && (sr !== er || sc !== ec)) {
                merges.push({ s: { r: sr, c: sc }, e: { r: er, c: ec } });
              }
            });
          }

          // VIEW: kolom tersembunyi (kecuali yang berisi sel gabungan atau semua kolom), bekukan, filter
          const view = { freeze: { cols: 0 } };
          const hiddenCols = hiddenColIdx
            .filter(c => !merges.some(m => c >= m.s.c && c <= m.e.c))
            .map(c => kolom[c].id);
          if (hiddenCols.length && hiddenCols.length < kolom.length) view.hiddenCols = hiddenCols;

          const vw = worksheet.views && worksheet.views[0];
          if (vw && vw.state === 'frozen') {
            const fc = vw.xSplit || 0;
            const fr = Math.max(0, (vw.ySplit || 0) - 1);        // baris 1 (judul) sudah selalu menempel
            view.freeze = {
              cols: fc > 0 && fc <= kolom.length - 1 ? fc : 0,
              rows: fr > 0 && fr <= baris.length - 1 ? fr : 0
            };
          }
          if (Object.keys(rowHeights).length) view.rowHeights = rowHeights;
          if (worksheet.autoFilter || hiddenRowIds.length) {
            view.filterOn = true;
            view.filters = {};
            view.filterHidden = hiddenRowIds;
          }

          newSheets.push({
            id: Storage.uid('sheet'),
            name: worksheet.name || 'Sheet',
            kolom: kolom,
            baris: baris.length ? baris : [{ id: Storage.uid('r'), cells: (() => { const c = {}; kolom.forEach(k => c[k.id] = { v: '' }); return c; })() }],
            merges: merges,
            view: view
          });
        });

        if (newSheets.length === 0) {
          Storage.deleteFile(newFile.id);
          return toast('❌ File Excel kosong / tidak valid', 'error');
        }

        newFile.sheets = newSheets;
        newFile.activeSheetId = newSheets[0].id;
        Storage.save();

        toast('✅ Excel berhasil diimpor', 'success');
        const A = getApp();
        if (A.navigate) A.navigate(`#/file/${newFile.id}`);
      } catch (e) {
        console.error(e);
        toast('❌ Format Excel tidak valid: ' + e.message, 'error');
        if (newFile) Storage.deleteFile(newFile.id);
      }
    }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Excel = Excel;
})(typeof window !== 'undefined' ? window : globalThis);
