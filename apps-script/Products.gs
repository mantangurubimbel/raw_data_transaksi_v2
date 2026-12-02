/**
 * Revenue Overview › Product Performance.
 *
 * Tabel pivot: baris = Branch (Cluster), kolom = produk (urutan PRODUCT_COLUMNS), isi = RETAIL revenue
 * (Payment Category selain BULK_BUYING). Sumber "[Use] Raw Txn", disaring hak akses (Auth.gs).
 * Filter: Academic Year, rentang Payment Date, Region.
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

/** Dipanggil dari Dashboard.html. filters: {academicYear, from, to, region} */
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

  var byBranch = {};
  var productTotals = {};
  var grand = 0;
  var latest = '';
  norm.rows.forEach(function (x) {
    if (x.ay !== ay) return;
    if (rg && norm.regionOf[x.branch] !== rg) return;
    if (!inRange_(x.date, from, to)) return;
    if (x.pc === 'BULK_BUYING') return; // retail saja
    if (x.date && x.date > latest) latest = x.date;
    var p = productColumnOf_(x.pt) || x.pt || '(tanpa produk)';
    var b = byBranch[x.branch] || (byBranch[x.branch] = { branch: x.branch, region: norm.regionOf[x.branch] || '', values: {}, total: 0 });
    b.values[p] = (b.values[p] || 0) + x.revenue;
    b.total += x.revenue;
    productTotals[p] = (productTotals[p] || 0) + x.revenue;
    grand += x.revenue;
  });

  // Kolom tetap sesuai PRODUCT_COLUMNS (selalu tampil), lalu nilai tak dikenali di paling kanan.
  var fixed = PRODUCT_COLUMNS.map(function (c) { return { key: c.key, total: productTotals[c.key] || 0 }; });
  var extra = Object.keys(productTotals)
    .filter(function (k) { return !PRODUCT_COLUMNS.some(function (c) { return c.key === k; }); })
    .map(function (k) { return { key: k, total: productTotals[k], unmapped: true }; })
    .sort(function (a, b) { return b.total - a.total || a.key.localeCompare(b.key); });
  var products = fixed.concat(extra);
  var branches = Object.keys(byBranch)
    .map(function (k) { return byBranch[k]; })
    .sort(function (a, b) { return b.total - a.total || a.branch.localeCompare(b.branch); });

  return {
    academicYear: ay,
    region: rg,
    period: { from: from, to: to, latest: latest },
    products: products,
    branches: branches,
    total: grand,
    options: { academicYears: Object.keys(norm.ayOpts).sort(), regions: Object.keys(norm.rgOpts).sort() }
  };
}
