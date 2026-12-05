/**
 * Revenue Overview › Product Performance.
 *
 * Tabel pivot: baris = Branch (Cluster), kolom = produk (urutan PRODUCT_COLUMNS), isi = RETAIL revenue
 * (Payment Category selain BULK_BUYING). Sumber "[Use] Raw Txn", disaring hak akses (Auth.gs).
 * Filter: Academic Year, rentang Payment Date, Region, Bulan (kolom Month; LY = bulan yang sama tahun lalu).
 * Tiap kolom: Rev, % to Total Rev (÷ total revenue branch TERMASUK Bulk Buying), vs LY (periode sama AY lalu).
 */

/**
 * Urutan & pengelompokan kolom produk (ditentukan pengguna). Nilai New Product Type dicocokkan tanpa
 * membedakan huruf besar/kecil dengan kode kolom atau salah satu alias (nama panjang sebelum lookup Validation).
 * Nilai yang tidak dikenali tampil sebagai kolom tambahan di paling kanan agar tidak ada revenue yang hilang.
 */
var PRODUCT_COLUMNS = [
  { key: 'BAC', aliases: ['brain academy', 'brain academy center'] },
  { key: 'BAO', aliases: ['brain academy online', 'brain academy online premium', 'brain academy online regular', 'brain academy online elite'] },
  { key: 'RB', aliases: ['ruangbelajar', 'ruang belajar'] },
  { key: 'RGP', aliases: ['ruangguru private', 'ruangguru private offline', 'ruangguru private online'] },
  { key: 'EAC', aliases: ['english academy', 'english academy center'] },
  { key: 'MC', aliases: ['math champs', 'mathchamps', 'mathchamps offline'] },
  { key: 'Schoters', aliases: [] },
  { key: 'SA', aliases: ['skill academy', 'skill academy offline'] },
  { key: 'Ruanguji', aliases: ['ruang uji'] },
  { key: 'Others', aliases: ['roboguru', 'kalananti'] }   // Others + Roboguru + Kalananti
];

function productColumnOf_(name) {
  var n = String(name || '').trim().toLowerCase();
  if (!productColumnOf_.map) {
    var m = {};
    PRODUCT_COLUMNS.forEach(function (c) {
      m[c.key.toLowerCase()] = c.key;
      c.aliases.forEach(function (a) { m[a] = c.key; });
    });
    productColumnOf_.map = m;
  }
  return productColumnOf_.map[n] || null;
}

/** Dipanggil dari Dashboard.html. filters: {academicYear, from, to, region, month} */
function getProductData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  filters = filters || {};
  filters.today = todayIso_(ss);
  return buildProducts_(src.values, src.col, filters, ss.getSpreadsheetTimeZone());
}

function buildProducts_(values, col, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  var ay = filters.academicYear && norm.ayOpts[filters.academicYear] ? filters.academicYear
    : defaultAcademicYear_(filters.today, norm.ayOpts);
  var from = filters.from || '';
  var to = filters.to || '';
  var rg = filters.region || '';
  var ayMonths = monthsOfAcademicYear_(ay);
  var month = filters.month && ayMonths.indexOf(filters.month) >= 0 ? filters.month : '';
  var lyMonth = month ? addMonths_(month, -12) : ''; // AllTime.gs

  // Opsi bulan: bulan AY terpilih s/d bulan transaksi terakhir di AY tsb.
  var monthHas = {};
  norm.rows.forEach(function (x) { if (x.ay === ay && x.month) monthHas[x.month] = true; });
  var lastMonth = Object.keys(monthHas).sort().pop() || '';
  var monthOpts = ayMonths.filter(function (m) { return lastMonth && m <= lastMonth; });

  // Periode berjalan: tanggal transaksi terakhir pada pilihan ini (dipakai sebagai batas pembanding LY).
  var latest = '';
  norm.rows.forEach(function (x) {
    if (x.ay !== ay || (rg && norm.regionOf[x.branch] !== rg) || !inRange_(x.date, from, to) || (month && x.month !== month)) return;
    if (x.date && x.date > latest) latest = x.date;
  });

  // Pembanding LY: Academic Year sebelumnya, tanggal digeser 1 tahun (seperti Executive Summary).
  var prevAy = previousAcademicYear_(ay);
  // Bulan yang sudah selesai dibandingkan penuh dengan bulan yang sama tahun lalu; bulan berjalan / tanpa filter
  // bulan dipotong di tanggal transaksi terakhir (digeser 1 tahun).
  var cutoff = to || (month && month < lastMonth ? '' : latest);
  var ly = { enabled: !!(prevAy && norm.ayOpts[prevAy] && (cutoff || month)), academicYear: prevAy,
    from: from ? shiftYear_(from, -1) : '', to: cutoff ? shiftYear_(cutoff, -1) : '', month: lyMonth };

  var byBranch = {};
  function branchOf(name) {
    return byBranch[name] || (byBranch[name] = { branch: name, region: norm.regionOf[name] || '', values: {}, total: 0,
      gross: 0, lyValues: {}, lyTotal: 0, current: false });
  }
  norm.rows.forEach(function (x) {
    if (rg && norm.regionOf[x.branch] !== rg) return;
    var cur = x.ay === ay && inRange_(x.date, from, to) && (!month || x.month === month);
    var prev = !cur && ly.enabled && x.ay === prevAy && inRange_(x.date, ly.from, ly.to) && (!month || x.month === lyMonth);
    if (!cur && !prev) return;
    var b = branchOf(x.branch);
    if (cur) { b.current = true; b.gross += x.revenue; } // total revenue branch termasuk Bulk Buying
    if (x.pc === 'BULK_BUYING') return; // kolom produk = retail saja
    var p = productColumnOf_(x.pt) || x.pt || '(tanpa produk)';
    if (cur) {
      b.values[p] = (b.values[p] || 0) + x.revenue;
      b.total += x.revenue;
    } else {
      b.lyValues[p] = (b.lyValues[p] || 0) + x.revenue;
      b.lyTotal += x.revenue;
    }
  });

  // Hanya branch yang bertransaksi di periode berjalan; total LY = jumlah branch yang ditampilkan.
  var branches = Object.keys(byBranch).map(function (k) { return byBranch[k]; })
    .filter(function (b) { return b.current; })
    .sort(function (a, b) { return b.total - a.total || a.branch.localeCompare(b.branch); });
  var productTotals = {}, lyTotals = {}, grand = 0, grossGrand = 0, lyGrand = 0;
  branches.forEach(function (b) {
    delete b.current;
    Object.keys(b.values).forEach(function (p) { productTotals[p] = (productTotals[p] || 0) + b.values[p]; });
    Object.keys(b.lyValues).forEach(function (p) { lyTotals[p] = (lyTotals[p] || 0) + b.lyValues[p]; });
    grand += b.total; grossGrand += b.gross; lyGrand += b.lyTotal;
  });

  // Kolom tetap sesuai PRODUCT_COLUMNS (selalu tampil), lalu nilai tak dikenali di paling kanan.
  var fixed = PRODUCT_COLUMNS.map(function (c) { return { key: c.key, total: productTotals[c.key] || 0, ly: lyTotals[c.key] || 0 }; });
  var extra = Object.keys(productTotals)
    .filter(function (k) { return !PRODUCT_COLUMNS.some(function (c) { return c.key === k; }); })
    .map(function (k) { return { key: k, total: productTotals[k], ly: lyTotals[k] || 0, unmapped: true }; })
    .sort(function (a, b) { return b.total - a.total || a.key.localeCompare(b.key); });

  return {
    academicYear: ay,
    region: rg,
    month: month,
    period: { from: from, to: to, latest: latest },
    comparison: ly,
    products: fixed.concat(extra),
    branches: branches,
    total: grand,
    gross: grossGrand,
    lyTotal: lyGrand,
    options: { academicYears: Object.keys(norm.ayOpts).sort(), regions: Object.keys(norm.rgOpts).sort(), months: monthOpts }
  };
}
