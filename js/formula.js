// formula.js  (v2: $ absolut, pangkat ^, persen %, hapus ujung range; tanpa new Function)
(function(global) {
  'use strict';

  const MAX_RANGE_CELLS = 20000;
  const MAX_DEPTH = 200;

  function colLetter(i) {
    let s = '';
    while (i >= 0) { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; }
    return s;
  }
  function colIndex(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  const fail = (code) => { throw { code: code || '#ERROR!' }; };
  const isNum = (s) => typeof s === 'string' && s.trim() !== '' && isFinite(Number(s));

  // Konversi nilai (null = sel kosong)
  const num = (x) => {
    if (Array.isArray(x)) fail('#VALUE!');
    if (x === null) return 0;
    if (typeof x === 'number' || typeof x === 'boolean') return Number(x);
    return isNum(x) ? Number(x) : fail('#VALUE!');
  };
  const text = (x) => {
    if (Array.isArray(x)) fail('#VALUE!');
    if (x === null) return '';
    return typeof x === 'boolean' ? String(x).toUpperCase() : String(x);
  };
  const flat = (args) => args.flat(Infinity).filter(x => x !== null && x !== '');
  const nums = (args) => flat(args).filter(x => typeof x !== 'boolean' && !isNaN(Number(x))).map(Number);
  const sum = (n) => n.reduce((a, b) => a + b, 0);

  const FUNCS = {
    SUM: a => sum(nums(a)),
    MIN: a => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
    MAX: a => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
    AVG: a => { const n = nums(a); return n.length ? sum(n) / n.length : 0; },
    COUNT: a => flat(a).length,
    AND: a => a.flat(Infinity).every(x => !!x),
    OR: a => a.flat(Infinity).some(x => !!x),
    NOT: a => !a[0]
  };
  FUNCS.AVERAGE = FUNCS.AVG;

  const bulat = (a, cara) => {
    const v = num(a[0]), f = Math.pow(10, a.length > 1 ? num(a[1]) : 0);
    return Math.sign(v) * cara(Math.abs(v) * f) / f;
  };
  FUNCS.ROUNDUP = a => bulat(a, x => Math.ceil(x - 1e-9));
  FUNCS.ROUNDDOWN = a => bulat(a, x => Math.floor(x + 1e-9));
  FUNCS.INT = a => Math.floor(num(a[0]));
  FUNCS.ABS = a => Math.abs(num(a[0]));
  FUNCS.MOD = a => {
    const x = num(a[0]), y = num(a[1]);
    if (y === 0) fail('#DIV/0!');
    return x - y * Math.floor(x / y);
  };
  FUNCS.COUNTA = a => flat(a).length;
  FUNCS.SUMPRODUCT = a => {
    const daftar = a.map(x => [].concat(x));
    if (!daftar.length || daftar.some(d => d.length !== daftar[0].length)) fail('#VALUE!');
    return daftar[0].reduce((total, _, i) =>
      total + daftar.reduce((kali, d) => kali * (typeof d[i] === 'number' ? d[i] : 0), 1), 0);
  };

  const cocok = (x, krit) => {
    const m = String(krit ?? '').match(/^(<>|<=|>=|=|<|>)?([\s\S]*)$/);
    const op = m[1] || '=', t = m[2], isi = x === null ? '' : String(x);
    if (isNum(t) && isNum(isi)) return compare(op, Number(isi), Number(t));
    const sama = isi.toLowerCase() === t.toLowerCase();
    return op === '=' ? sama : op === '<>' ? !sama : false;
  };
  FUNCS.COUNTIF = a => [].concat(a[0]).filter(x => cocok(x, a[1])).length;
  FUNCS.SUMIF = a => {
    const jumlah = [].concat(a.length > 2 ? a[2] : a[0]);
    return [].concat(a[0]).reduce((t, x, i) =>
      cocok(x, a[1]) && typeof jumlah[i] === 'number' ? t + jumlah[i] : t, 0);
  };
  FUNCS.ROUND = a => {
    const v = num(a[0]), f = Math.pow(10, a.length > 1 ? num(a[1]) : 0);
    return Math.sign(v) * Math.round(Math.abs(v) * f + 1e-9) / f;
  };
  FUNCS.VLOOKUP = a => {
    const [kunci, tabel, kolom, rentang] = a;
    const w = tabel && tabel.w, k = Math.trunc(num(kolom));
    if (!w) fail('#VALUE!');
    if (k < 1 || k > w) fail('#REF!');
    if (kunci === null || kunci === '') fail('#N/A');

    const banding = (x, y) => isNum(String(x)) && isNum(String(y))
      ? Number(x) - Number(y)
      : String(x).toLowerCase().localeCompare(String(y).toLowerCase());

    let cocok = -1;
    for (let i = 0; i < tabel.length; i += w) {
      if (tabel[i] === null) continue;
      const d = banding(tabel[i], kunci);
      if (!rentang) { if (d === 0) { cocok = i; break; } }
      else if (d <= 0) cocok = i;      // batas terakhir yang belum terlewati
      else break;
    }
    if (cocok < 0) fail('#N/A');
    return tabel[cocok + k - 1];
  };

  function compare(op, a, b) {
    if (Array.isArray(a) || Array.isArray(b)) fail('#VALUE!');
    if (a === null) a = typeof b === 'string' ? '' : 0;
    if (b === null) b = typeof a === 'string' ? '' : 0;
    switch (op) {
      case '=': case '==': return a == b;
      case '<>': case '!=': return a != b;
      case '<': return a < b;
      case '>': return a > b;
      case '<=': return a <= b;
      default: return a >= b;
    }
  }

  // ---------- Parser: hasilnya fungsi (ctx) => nilai ----------
  const TOKEN = /\s*(?:("[^"]*")|(\$?[A-Za-z]+\$?\d+)|(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_]\w*)|(<>|<=|>=|!=|==|[-+*\/^&=<>%(),:]))/y;

  function parse(src) {
    const tokens = [];
    TOKEN.lastIndex = 0;
    const end = src.trimEnd().length;
    while (TOKEN.lastIndex < end) {
      const m = TOKEN.exec(src);
      if (!m) fail();
      if (m[1] !== undefined) tokens.push({ t: 'str', v: m[1].slice(1, -1) });
      else if (m[2]) tokens.push({ t: 'ref', v: m[2].replace(/\$/g, '').toUpperCase() });
      else if (m[3]) tokens.push({ t: 'num', v: Number(m[3]) });
      else if (m[4]) tokens.push({ t: 'name', v: m[4].toUpperCase() });
      else tokens.push({ t: 'op', v: m[5] });
    }

    let p = 0;
    const peek = () => (tokens[p] && tokens[p].t === 'op') ? tokens[p].v : null;
    const take = (op) => peek() === op ? (p++, true) : false;
    const need = (op) => { if (!take(op)) fail(); };

    function level(ops, next, apply) {
      let left = next();
      while (ops.indexOf(peek()) !== -1) {
        const op = tokens[p++].v, a = left, b = next();
        left = (ctx) => apply(op, a(ctx), b(ctx));
      }
      return left;
    }
    const expr = () => level(['=', '==', '<>', '!=', '<', '>', '<=', '>='], concat, compare);
    const concat = () => level(['&'], add, (o, a, b) => text(a) + text(b));
    const add = () => level(['+', '-'], mul, (o, a, b) => o === '+' ? num(a) + num(b) : num(a) - num(b));
    const mul = () => level(['*', '/'], power, (o, a, b) => {
      if (o === '*') return num(a) * num(b);
      const d = num(b);
      return d === 0 ? fail('#DIV/0!') : num(a) / d;
    });
    const power = () => level(['^'], percent, (o, a, b) => Math.pow(num(a), num(b)));

    function percent() {
      let v = unary();
      while (take('%')) { const a = v; v = (ctx) => num(a(ctx)) / 100; }
      return v;
    }
    function unary() {
      if (take('-')) { const a = unary(); return (ctx) => -num(a(ctx)); }
      if (take('+')) return unary();
      return primary();
    }
    function primary() {
      if (take('(')) { const v = expr(); need(')'); return v; }
      const tk = tokens[p++];
      if (!tk) fail();
      if (tk.t === 'num' || tk.t === 'str') return () => tk.v;
      if (tk.t === 'ref') {
        if (take(':')) {
          const to = tokens[p++];
          if (!to || to.t !== 'ref') fail();
          return (ctx) => ctx.range(tk.v, to.v);
        }
        return (ctx) => ctx.cell(tk.v);
      }
      if (tk.t !== 'name') fail();
      if (tk.v === 'TRUE' || tk.v === 'FALSE') return () => tk.v === 'TRUE';
      if (tk.v === 'IFERROR') {
        need('(');
        const a = expr(); need(',');
        const b = expr(); need(')');
        return (ctx) => {
          try { return a(ctx); }
          catch (e) { if (e && e.code) return b(ctx); throw e; }
        };
      }
      const isIf = tk.v === 'IF';
      if (!isIf && !Object.prototype.hasOwnProperty.call(FUNCS, tk.v)) fail();
      need('(');
      const args = [];
      if (!take(')')) {
        do { args.push(expr()); } while (take(','));
        need(')');
      }
      if (isIf) {
        if (args.length < 2) fail();
        return (ctx) => args[0](ctx) ? args[1](ctx) : (args[2] ? args[2](ctx) : false);
      }
      return (ctx) => FUNCS[tk.v](args.map(a => a(ctx)));
    }

    const root = expr();
    if (p !== tokens.length) fail();
    return root;
  }

  const cache = new Map();
  function compile(src) {
    let fn = cache.get(src);
    if (!fn) {
      fn = parse(src);
      if (cache.size > 500) cache.clear();
      cache.set(src, fn);
    }
    return fn;
  }

  const position = (ref) => {
    const m = ref.match(/^([A-Z]+)(\d+)$/);
    return { r: Number(m[2]) - 1, c: colIndex(m[1]) };
  };

  const Formula = {
    evaluate(rawFormula, rowIdx, colIdx, sheet, evalStack = []) {
      if (typeof rawFormula !== 'string' || !rawFormula.startsWith('=')) return { val: rawFormula, err: null };
      try {
        const id = (rowIdx >= 0 && colIdx >= 0) ? colLetter(colIdx) + (rowIdx + 1) : null;
        if ((id && evalStack.includes(id)) || evalStack.length > MAX_DEPTH) return { val: '#CIRC!', err: true };
        const stack = id ? [...evalStack, id] : evalStack;

        const src = rawFormula.slice(1).trim();
        if (!src) return { val: '', err: null };
        if (src.replace(/"[^"]*"/g, '').indexOf('#REF!') !== -1) return { val: '#REF!', err: true };

        const value = (r, c) => this.getCellValue(r, c, sheet, stack);
        let res = compile(src)({
          cell: (ref) => { const a = position(ref); return value(a.r, a.c); },
          range: (from, to) => {
            const a = position(from), b = position(to);
            if ((Math.abs(b.r - a.r) + 1) * (Math.abs(b.c - a.c) + 1) > MAX_RANGE_CELLS) fail('#VALUE!');
            const out = [];
            for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
              for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) out.push(value(r, c));
            }
            out.w = Math.abs(b.c - a.c) + 1;
            return out;
          }
        });

        if (res === null) res = 0;
        if (Array.isArray(res)) return { val: '#VALUE!', err: true };
        if (typeof res === 'boolean') return { val: res ? 'TRUE' : 'FALSE', err: null };
        if (typeof res === 'string') return { val: res, err: null };
        if (Number.isNaN(res)) return { val: '#VALUE!', err: true };
        if (!isFinite(res)) return { val: '#DIV/0!', err: true };
        return { val: Number(res.toFixed(6)), err: null };
      } catch (e) {
        if (e && e.code) return { val: e.code, err: true };
        console.error('Formula Error:', e);
        return { val: '#ERROR!', err: true };
      }
    },

    // Nilai sel: null = kosong, teks angka = angka
    getCellValue(r, c, sheet, stack) {
      if (r < 0 || r >= sheet.baris.length || c < 0 || c >= sheet.kolom.length) fail('#REF!');
      const cell = sheet.baris[r].cells[sheet.kolom[c].id];
      if (!cell) return null;
      if (cell.formula && cell.formula.startsWith('=')) {
        const res = this.evaluate(cell.formula, r, c, sheet, stack);
        if (res.err) fail(res.val);
        return res.val === '' ? null : res.val;
      }
      const v = cell.v;
      if (v === null || v === undefined || String(v).trim() === '') return null;
      return isFinite(Number(v)) ? Number(v) : String(v);
    },

    // Sesuaikan referensi saat baris/kolom disisipkan atau dihapus
    adjustRefs(formula, type, index) {
      if (!formula || !formula.startsWith('=')) return formula;
      const isRow = type === 'insertRow' || type === 'deleteRow';
      const isDel = type === 'deleteRow' || type === 'deleteCol';
      const RE = /"[^"]*"|(\$?)\b([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?\b(?!\()/g;

      return formula.replace(RE, (m, d1, c1, e1, r1, d2, c2, e2, r2) => {
        if (m.charAt(0) === '"') return m;
        const a = { r: Number(r1) - 1, c: colIndex(c1.toUpperCase()) };
        const b = c2 ? { r: Number(r2) - 1, c: colIndex(c2.toUpperCase()) } : null;
        const k = isRow ? 'r' : 'c';

        if (!b) {
          if (isDel && a[k] === index) return '#REF!';
          if (isDel ? a[k] > index : a[k] >= index) a[k] += isDel ? -1 : 1;
        } else {
          const lo = a[k] <= b[k] ? a : b, hi = lo === a ? b : a;
          if (!isDel) {
            if (lo[k] >= index) lo[k]++;
            if (hi[k] >= index) hi[k]++;
          } else {
            if (lo[k] === index && hi[k] === index) return '#REF!';
            if (lo[k] > index) lo[k]--;
            if (hi[k] >= index) hi[k]--;
          }
        }
        const out = (p, d, e) => d + colLetter(p.c) + e + (p.r + 1);
        return out(a, d1, e1) + (b ? ':' + out(b, d2, e2) : '');
      });
    },

    adjustFile(sheet, type, index) {
      if (!sheet || !sheet.baris) return;
      sheet.baris.forEach(row => Object.values(row.cells).forEach(cell => {
        if (cell && cell.formula) cell.formula = this.adjustRefs(cell.formula, type, index);
      }));
    }
  };

  global.Stokku = global.Stokku || {};
  global.Stokku.Formula = Formula;
})(typeof window !== 'undefined' ? window : globalThis);
