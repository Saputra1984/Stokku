(function(global) {
  'use strict';

  const Search = {
    term: '',

    setTerm(val) {
      this.term = (val || '').toLowerCase().trim();
    },

    // Mengembalikan true jika baris cocok dengan pencarian.
    // rIdx (opsional): indeks baris asli; kalau tidak diberikan dicari lewat indexOf saat dibutuhkan.
    matchRow: function(row, file, rIdx) {
      if (!this.term) return true; // Tampilkan semua jika kosong

      const Formula = global.Stokku.Formula;
      const Grid = global.Stokku.Grid;
      let ri = rIdx;

      for (let i = 0; i < file.kolom.length; i++) {
        const col = file.kolom[i];
        const cell = row.cells[col.id];
        if (!cell) continue;

        let val = cell.v;
        // Jika ada rumus, evaluasi dulu untuk mencari hasilnya
        if (cell.formula && Formula) {
          if (ri === undefined) ri = file.baris.indexOf(row);
          val = Formula.evaluate(cell.formula, ri, i, file).val;
        }

        if (val === undefined || val === null || val === '') continue;

        // Cocokkan nilai mentah
        if (String(val).toLowerCase().includes(this.term)) return true;

        // Cocokkan juga tampilan berformat (mis. "Rp 5.000", "1.500", "7%")
        const numFormat = cell.format && cell.format.numFormat;
        if (numFormat && Grid && Grid.formatValue && !isNaN(val)) {
          if (String(Grid.formatValue(val, numFormat)).toLowerCase().includes(this.term)) return true;
        }
      }
      return false;
    }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Search = Search;
})(typeof window !== 'undefined' ? window : globalThis);
