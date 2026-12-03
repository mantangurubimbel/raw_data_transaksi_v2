/**
 * School Partner › By Revenue.
 *
 * Sumber: "[Use] Raw Txn" kolom School Name (bukan Raw User). Revenue = Retail + Bulk Buying.
 * - Transaksi tanpa School Name (kosong / "null") tidak dihitung.
 * - Nama sekolah digabung tanpa membedakan huruf besar/kecil & spasi berlebih; nama yang ditampilkan
 *   = ejaan yang paling sering muncul.
 * - Sekolah yang muncul di beberapa branch digabung jadi satu baris; rincian per branch untuk tooltip.
 * - Pembanding: LY = AY lalu, L2Y = 2 AY lalu, masing-masing periode sama (tanggal digeser 1/2 tahun)
 *   dan setahun penuh. Tanpa filter "Sampai tanggal", batas = transaksi terakhir AY terpilih.
 * Filter: Academic Year, rentang Payment Date, Region, Branch (srBranch).
 */

/** Dipanggil dari Dashboard.html. filters: {academicYear, from, to, region, branch} */
function getSchoolRevenueData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  if (src.col.school < 0) {
    throw new Error('Kolom "' + WEB_CONFIG.OPTIONAL_HEADERS.school + '" tidak ditemukan di "' + WEB_CONFIG.SHEET + '".');
  }
  filters = filters || {};
  filters.today = todayIso_(ss);
  return buildSchoolRevenue_(src.values, src.col, filters, ss.getSpreadsheetTimeZone());
}

/** Kunci penggabungan nama sekolah: huruf kecil, spasi dirapikan. */
function schoolKey_(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function buildSchoolRevenue_(values, col, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  var ay = filters.academicYear && norm.ayOpts[filters.academicYear] ? filters.academicYear
    : defaultAcademicYear_(filters.today, norm.ayOpts);
  var prevAy = previousAcademicYear_(ay);
  var prevPrevAy = previousAcademicYear_(prevAy);
  var rg = filters.region || '';
  var br = filters.branch || '';
  var from = filters.from || '';

  var ayMax = {};
  norm.rows.forEach(function (x) {
    if (x.date && (!ayMax[x.ay] || x.date > ayMax[x.ay])) ayMax[x.ay] = x.date;
  });
  var cutoff = filters.to || ayMax[ay] || norm.maxDate;
  var lyFrom = from ? shiftYear_(from, -1) : '', lyTo = cutoff ? shiftYear_(cutoff, -1) : '';
  var l2From = from ? shiftYear_(from, -2) : '', l2To = cutoff ? shiftYear_(cutoff, -2) : '';

  var inRegion = function (x) { return !rg || norm.regionOf[x.branch] === rg; };
  var branchOpts = {};
  var sch = {};
  var latest = '';
  // Cakupan data periode berjalan: untuk pesan bila kolom School Name masih kosong.
  var coverage = { rows: 0, withSchool: 0, revenue: 0, schoolRevenue: 0 };
  norm.rows.forEach(function (x) {
    if (!inRegion(x)) return;
    if (x.ay === ay || x.ay === prevAy || x.ay === prevPrevAy) branchOpts[x.branch] = true;
    if (br && x.branch !== br) return;
    var isCur = x.ay === ay && inRange_(x.date, from, cutoff);
    if (isCur) { coverage.rows++; coverage.revenue += x.revenue; }
    if (!x.school) return; // tanpa School Name: tidak dihitung
    if (isCur) { coverage.withSchool++; coverage.schoolRevenue += x.revenue; }
    var isLy = x.ay === prevAy, isL2y = x.ay === prevPrevAy;
    if (!isCur && !isLy && !isL2y) return;
    var k = schoolKey_(x.school);
    var s = sch[k] || (sch[k] = { names: {}, revenue: 0, retail: 0, bulk: 0, invoices: {}, branches: {},
      ly: 0, lyFull: 0, l2y: 0, l2yFull: 0 });
    var disp = x.school.replace(/\s+/g, ' ');
    s.names[disp] = (s.names[disp] || 0) + 1;
    if (isCur) {
      var bulk = x.pc === 'BULK_BUYING';
      if (x.date && x.date > latest) latest = x.date;
      s.revenue += x.revenue;
      if (bulk) s.bulk += x.revenue; else s.retail += x.revenue;
      if (x.invoice) s.invoices[x.invoice] = true;
      var b = s.branches[x.branch] || (s.branches[x.branch] = { branch: x.branch, revenue: 0, retail: 0, bulk: 0, invoices: {} });
      b.revenue += x.revenue;
      if (bulk) b.bulk += x.revenue; else b.retail += x.revenue;
      if (x.invoice) b.invoices[x.invoice] = true;
    }
    if (isLy) {
      s.lyFull += x.revenue;
      if (inRange_(x.date, lyFrom, lyTo)) s.ly += x.revenue;
    }
    if (isL2y) {
      s.l2yFull += x.revenue;
      if (inRange_(x.date, l2From, l2To)) s.l2y += x.revenue;
    }
  });

  var schools = Object.keys(sch).map(function (k) {
    var s = sch[k];
    var name = Object.keys(s.names).sort(function (a, b) { return s.names[b] - s.names[a] || a.localeCompare(b); })[0];
    var branches = Object.keys(s.branches).map(function (bk) {
      var b = s.branches[bk];
      return { branch: b.branch, revenue: b.revenue, retail: b.retail, bulk: b.bulk, invoices: Object.keys(b.invoices).length };
    }).sort(function (a, b) { return b.revenue - a.revenue || a.branch.localeCompare(b.branch); });
    return {
      school: name, revenue: s.revenue, retail: s.retail, bulk: s.bulk,
      invoices: Object.keys(s.invoices).length, branches: branches,
      ly: s.ly, lyFull: s.lyFull, l2y: s.l2y, l2yFull: s.l2yFull
    };
  }).filter(function (s) { return s.revenue || s.ly || s.lyFull || s.l2yFull; })
    .sort(function (a, b) { return b.revenue - a.revenue || b.lyFull - a.lyFull || a.school.localeCompare(b.school); });

  return {
    academicYear: ay,
    prevAcademicYear: prevAy,
    prevPrevAcademicYear: prevPrevAy,
    hasPrev: !!norm.ayOpts[prevAy],
    hasPrevPrev: !!norm.ayOpts[prevPrevAy],
    region: rg,
    branch: br,
    period: { from: from, to: cutoff, filteredTo: !!filters.to, latest: latest },
    schools: schools,
    coverage: coverage,
    options: {
      academicYears: Object.keys(norm.ayOpts).sort(),
      regions: Object.keys(norm.rgOpts).sort(),
      branches: Object.keys(branchOpts).sort()
    }
  };
}
