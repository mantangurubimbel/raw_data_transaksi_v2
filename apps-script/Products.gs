/**
 * Revenue Overview › Product Performance.
 *
 * Tabel pivot: baris = Branch (Cluster), kolom = setiap New Product Type, isi = RETAIL revenue
 * (Payment Category selain BULK_BUYING). Sumber "[Use] Raw Txn", disaring hak akses (Auth.gs).
 * Filter: Academic Year, rentang Payment Date, Region.
 */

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
    var p = x.pt || '(tanpa produk)';
    var b = byBranch[x.branch] || (byBranch[x.branch] = { branch: x.branch, region: norm.regionOf[x.branch] || '', values: {}, total: 0 });
    b.values[p] = (b.values[p] || 0) + x.revenue;
    b.total += x.revenue;
    productTotals[p] = (productTotals[p] || 0) + x.revenue;
    grand += x.revenue;
  });

  var products = Object.keys(productTotals)
    .map(function (k) { return { key: k, total: productTotals[k] }; })
    .sort(function (a, b) { return b.total - a.total || a.key.localeCompare(b.key); });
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
