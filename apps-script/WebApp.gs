/**
 * Web App: dashboard Revenue per Branch.
 *
 * Sumber data: sheet "[Use] Raw Txn" (WEB_CONFIG.SHEET). Kolom dicari berdasarkan nama header di baris 1,
 * jadi urutan kolom / kolom formula tambahan tidak berpengaruh.
 *
 * Perbandingan YoY: jika Academic Year dipilih (mis. 26/27) dan Academic Year sebelumnya
 * (25/26) ada di data, capaian dibandingkan pada periode tanggal yang sama digeser 1 tahun.
 * Tanggal akhir = filter "Sampai tanggal", atau tanggal Payment Date terakhir di tabel.
 *
 * Deploy: Deploy > New deployment > Web app
 *   - Execute as: Me
 *   - Who has access: Anyone within <domain> (atau sesuai kebutuhan)
 */

var WEB_CONFIG = {
  SPREADSHEET_ID: '1dr_R9sRCCFkTBZv7CIyDlu5UfEOWOCQa7kZ-ofbEur8',
  SHEET: '[Use] Raw Txn',
  HEADERS: {
    date: 'Payment Date',
    month: 'Month',
    branch: 'Cluster',
    region: 'Region',
    revenue: 'Revenue',
    academicYear: 'Academic Year',
    productType: 'New Product Type',
    invoice: 'Invoice',
    paymentCategory: 'Payment Category',
    paymentOption: 'Payment Option'
  },
  // Kolom opsional: jika tidak ada, halaman lain tetap jalan (index -1).
  OPTIONAL_HEADERS: {
    school: 'School Name',
    agent: 'Agent Name'
  }
};

var WEB_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function doGet() {
  return HtmlService.createTemplateFromFile('Dashboard')
    .evaluate()
    .setTitle('Jawa Timur Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Dipanggil dari Dashboard.html.
 * @param {{from?:string, to?:string, academicYear?:string, productType?:string, region?:string}} filters
 *        from/to format yyyy-mm-dd (inklusif). String kosong = semua.
 */
function getDashboardData(filters) {
  requireSession_(filters); // Auth.gs: login + hak akses branch
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  var targets = null;
  try {
    targets = filterTargetsByAccess_(readTargetTables_(ss), readRegionMap_(ss));
  } catch (e) {
    targets = null; // tabel target bermasalah: dashboard tetap jalan tanpa garis target
  }
  filters = filters || {};
  filters.today = todayIso_(ss); // Target.gs
  return buildDashboard_(src.values, src.col, filters, ss.getSpreadsheetTimeZone(), targets);
}

/**
 * Dipanggil dari Dashboard.html untuk kartu "Pencapaian Target".
 * @param {{academicYear?:string, region?:string, mode?:string, month?:string, week?:(string|number)}} filters
 *        mode: 'annual' | 'month' | 'week'. Nilai kosong = default (periode berjalan).
 */
function getTargetData(filters) {
  requireSession_(filters);
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  var norm = normalizeRows_(src.values, src.col, ss.getSpreadsheetTimeZone());
  filters = filters || {};
  filters.today = todayIso_(ss);
  return buildTargetSection_(norm, filterTargetsByAccess_(readTargetTables_(ss), readRegionMap_(ss)), filters);
}

function readSource_(ss) {
  var sheet = ss.getSheetByName(WEB_CONFIG.SHEET);
  if (!sheet) throw new Error('Sheet "' + WEB_CONFIG.SHEET + '" tidak ditemukan.');
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var col = resolveColumns_(header);
  var values = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  // Hak akses pengguna (Api.gs): hanya baris branch yang diizinkan.
  if (typeof ACCESS_ !== 'undefined' && ACCESS_ && !ACCESS_.all) {
    values = values.filter(function (v) { return allowsBranch_(String(v[col.branch]).trim(), String(v[col.region]).trim()); });
  }
  return { col: col, values: values };
}

/** Cari index kolom berdasarkan nama header (case-insensitive). */
function resolveColumns_(header) {
  var norm = header.map(function (h) { return String(h).trim().toLowerCase(); });
  var col = {};
  var missing = [];
  Object.keys(WEB_CONFIG.HEADERS).forEach(function (key) {
    var i = norm.indexOf(WEB_CONFIG.HEADERS[key].toLowerCase());
    if (i < 0) missing.push(WEB_CONFIG.HEADERS[key]);
    col[key] = i;
  });
  if (missing.length) {
    throw new Error('Kolom tidak ditemukan di "' + WEB_CONFIG.SHEET + '": ' + missing.join(', '));
  }
  Object.keys(WEB_CONFIG.OPTIONAL_HEADERS || {}).forEach(function (key) {
    if (col[key] === undefined) col[key] = norm.indexOf(WEB_CONFIG.OPTIONAL_HEADERS[key].toLowerCase());
  });
  return col;
}

/* ------------------------------------------------------------------ */
/* Agregasi (pure, tanpa akses Spreadsheet, supaya mudah diuji)        */
/* ------------------------------------------------------------------ */

/** Normalisasi baris sumber + kumpulkan opsi filter & peta branch -> region. */
function normalizeRows_(values, col, timeZone) {
  var dateCache = {};
  var rows = [];
  var ayOpts = {};
  var ptOpts = {};
  var rgOpts = {};
  var regionOf = {};
  var regionDate = {};
  var minDate = '';
  var maxDate = '';
  for (var r = 0; r < values.length; r++) {
    var v = values[r];
    var branch = String(v[col.branch]).trim();
    if (!branch) continue; // baris kosong
    var date = toIsoDate_(v[col.date], timeZone, dateCache);
    var row = {
      branch: branch,
      date: date,
      month: toMonthKey_(v[col.month], date, timeZone),
      ay: String(v[col.academicYear]).trim(),
      pt: String(v[col.productType]).trim(),
      invoice: String(v[col.invoice]).trim(),
      pc: String(v[col.paymentCategory]).trim().toUpperCase() || '(kosong)',
      // Raw Txn sudah FULL_PAYMENT/INSTALLMENT; dinormalkan lagi untuk berjaga-jaga.
      po: String(v[col.paymentOption]).trim().toUpperCase() === 'FULL_PAYMENT' ? 'FULL_PAYMENT' : 'INSTALLMENT',
      region: String(v[col.region]).trim(),
      revenue: Number(v[col.revenue]) || 0,
      school: col.school >= 0 ? cleanText_(v[col.school]) : '',
      agent: col.agent >= 0 ? cleanText_(v[col.agent]) : ''
    };
    rows.push(row);
    if (row.ay) ayOpts[row.ay] = true;
    if (row.pt) ptOpts[row.pt] = true;
    if (row.region) rgOpts[row.region] = true;
    if (row.date) {
      if (!minDate || row.date < minDate) minDate = row.date;
      if (!maxDate || row.date > maxDate) maxDate = row.date;
    }
    // Region branch = region pada transaksi terbaru branch tersebut.
    if (row.region && (!regionDate[branch] || row.date >= regionDate[branch])) {
      regionOf[branch] = row.region;
      regionDate[branch] = row.date;
    }
  }
  return {
    rows: rows, ayOpts: ayOpts, ptOpts: ptOpts, rgOpts: rgOpts,
    minDate: minDate, maxDate: maxDate, regionOf: regionOf
  };
}

function buildDashboard_(values, col, filters, timeZone, targets) {
  var from = filters.from || '';
  var to = filters.to || '';
  var ay = filters.academicYear || '';
  var pt = filters.productType || '';
  var rg = filters.region || '';

  var norm = normalizeRows_(values, col, timeZone);
  var rows = norm.rows;
  var ayOpts = norm.ayOpts;
  var ptOpts = norm.ptOpts;
  var rgOpts = norm.rgOpts;
  var minDate = norm.minDate;
  var maxDate = norm.maxDate;

  // Muat pertama: pakai Academic Year default (berdasarkan tanggal hari ini).
  var defaultAy = defaultAcademicYear_(filters.today, ayOpts);
  if (filters.initial) ay = defaultAy;

  // Tentukan periode pembanding.
  var prevAy = ay ? previousAcademicYear_(ay) : '';
  var comparison = { enabled: false, academicYear: ay, prevAcademicYear: prevAy };
  if (!ay) {
    comparison.reason = 'Pilih Academic Year untuk melihat perbandingan dengan tahun sebelumnya.';
  } else if (!prevAy || !ayOpts[prevAy]) {
    comparison.reason = 'Data Academic Year ' + (prevAy || 'sebelumnya') + ' tidak tersedia, perbandingan tidak ditampilkan.';
  } else {
    var cutoff = to || maxDate;
    comparison.enabled = true;
    comparison.from = from;
    comparison.to = cutoff;
    comparison.toIsLatestData = !to;
    comparison.prevFrom = from ? shiftYear_(from, -1) : '';
    comparison.prevTo = shiftYear_(cutoff, -1);
  }

  // Pass 2: agregasi.
  var byBranch = {};
  var totals = { revenue: 0, txn: 0, prevRevenue: 0, prevTxn: 0 };
  var trendCur = {};
  var trendPrev = {};
  var pay = newPaymentAgg_();

  function branchOf(name) {
    return byBranch[name] || (byBranch[name] = { branch: name, revenue: 0, txn: 0, prevRevenue: 0, prevTxn: 0 });
  }

  for (var i = 0; i < rows.length; i++) {
    var x = rows[i];
    if (pt && x.pt !== pt) continue;
    if (rg && x.region !== rg) continue;

    // Periode berjalan (filter apa adanya; jika perbandingan aktif, dibatasi s/d cutoff).
    var curTo = comparison.enabled ? comparison.to : to;
    if ((!ay || x.ay === ay) && inRange_(x.date, from, curTo)) {
      var b = branchOf(x.branch);
      b.revenue += x.revenue;
      b.txn += 1;
      totals.revenue += x.revenue;
      totals.txn += 1;
      addTrend_(trendCur, x, ay);
      addPayment_(pay, x, 'cur', trendKey_(x, ay));
    } else if (comparison.enabled && x.ay === prevAy && inRange_(x.date, comparison.prevFrom, comparison.prevTo)) {
      var p = branchOf(x.branch);
      p.prevRevenue += x.revenue;
      p.prevTxn += 1;
      totals.prevRevenue += x.revenue;
      totals.prevTxn += 1;
      addTrend_(trendPrev, x, prevAy);
      addPayment_(pay, x, 'prev', null);
    }
  }

  var branches = Object.keys(byBranch).map(function (k) {
    byBranch[k].region = norm.regionOf[k] || '';
    return byBranch[k];
  });
  branches.sort(function (a, b) {
    return b.revenue - a.revenue || b.prevRevenue - a.prevRevenue || a.branch.localeCompare(b.branch);
  });
  totals.branches = branches.filter(function (b) { return b.txn > 0; }).length;

  var trend = buildTrend_(trendCur, comparison.enabled ? trendPrev : null, ay,
    (ay && !pt && targets) ? monthlyTargetsByMonth_(targets, rg, norm.regionOf) : null);

  return {
    branches: branches,
    totals: totals,
    comparison: comparison,
    trend: trend,
    payment: buildPayment_(pay, trend, comparison.enabled),
    appliedAcademicYear: ay,
    options: {
      defaultAcademicYear: defaultAy,
      academicYears: Object.keys(ayOpts).sort(),
      productTypes: Object.keys(ptOpts).sort(),
      regions: Object.keys(rgOpts).sort(),
      minDate: minDate,
      maxDate: maxDate
    },
    generatedAt: new Date().toISOString()
  };
}

/** Teks sel; "null" dianggap kosong. */
function cleanText_(val) {
  var t = String(val === null || val === undefined ? '' : val).trim();
  return t.toLowerCase() === 'null' ? '' : t;
}

function inRange_(date, from, to) {
  if (!from && !to) return true;
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

/**
 * Kumpulkan revenue per bulan berdasarkan kolom Month (row.month = "yyyy-mm").
 * Jika Academic Year diketahui, kunci = offset bulan dari Juli tahun awal AY
 * (Jul = 0), sehingga tahun ini & tahun lalu sejajar per bulan.
 * Jika tidak, kunci = "yyyy-mm" kronologis.
 */
function addTrend_(bucket, row, ay) {
  var key = trendKey_(row, ay);
  if (key === null) return;
  bucket[key] = (bucket[key] || 0) + row.revenue;
}

/** Kunci bulan untuk grafik tren: offset dari Juli AY (jika AY dipilih) atau "yyyy-mm". */
function trendKey_(row, ay) {
  if (!row.month) return null;
  var start = ay ? academicYearStart_(ay) : null;
  if (start === null) return row.month;
  var y = Number(row.month.substring(0, 4));
  var m = Number(row.month.substring(5, 7)) - 1;
  return (y - start) * 12 + (m - 6);
}

function buildTrend_(cur, prev, ay, targetByMonth) {
  var start = ay ? academicYearStart_(ay) : null;
  if (start === null) {
    var keys = Object.keys(cur).sort();
    return {
      labels: keys.map(function (k) { return WEB_MONTHS[Number(k.substring(5, 7)) - 1] + ' ' + k.substring(2, 4); }),
      keys: keys,
      current: keys.map(function (k) { return cur[k]; }),
      previous: null
    };
  }
  var offsets = Object.keys(cur).concat(prev ? Object.keys(prev) : []).map(Number);
  // Bulan yang sudah punya target ikut ditampilkan walau belum ada transaksi.
  var months = monthsOfAcademicYear_(ay);
  var hasTarget = false;
  if (targetByMonth) {
    months.forEach(function (mk, i) {
      if (Object.prototype.hasOwnProperty.call(targetByMonth, mk)) { offsets.push(i); hasTarget = true; }
    });
  }
  if (!offsets.length) return { labels: [], keys: [], current: [], previous: prev ? [] : null, target: null };
  var lo = Math.min.apply(null, offsets);
  var hi = Math.max.apply(null, offsets);
  var labels = [];
  var c = [];
  var p = [];
  var t = [];
  var keyList = [];
  for (var o = lo; o <= hi; o++) {
    keyList.push(o);
    labels.push(WEB_MONTHS[(((o + 6) % 12) + 12) % 12]);
    c.push(Object.prototype.hasOwnProperty.call(cur, o) ? cur[o] : null);
    p.push(prev && Object.prototype.hasOwnProperty.call(prev, o) ? prev[o] : null);
    var mk = o >= 0 && o < 12 ? months[o] : null;
    t.push(mk && targetByMonth && Object.prototype.hasOwnProperty.call(targetByMonth, mk) ? targetByMonth[mk] : null);
  }
  return { labels: labels, keys: keyList, current: c, previous: prev ? p : null, target: hasTarget ? t : null };
}

/* ------------------------------------------------------------------ */
/* Pencapaian target                                                   */
/* ------------------------------------------------------------------ */

/** Total target bulanan per "yyyy-mm" (opsional difilter region). */
function monthlyTargetsByMonth_(targets, region, regionOf) {
  var out = {};
  targets.monthly.forEach(function (t) {
    if (t.target === null) return;
    if (region && regionOf[t.branch] !== region) return;
    out[t.month] = (out[t.month] || 0) + t.target;
  });
  return out;
}

/**
 * Hitung revenue vs target per branch & per region untuk satu periode.
 * Periode: annual (kolom Academic Year), month (kolom Month), week (Payment Date Senin–Minggu).
 * Filter New Product Type & rentang tanggal sengaja tidak dipakai karena target per branch.
 */
function buildTargetSection_(norm, targets, filters) {
  var latest = norm.maxDate;
  if (!latest) return { empty: true };
  var latestWeek = weekInfo_(latest);
  var ay = filters.academicYear || defaultAcademicYear_(filters.today, norm.ayOpts) || academicYearOfMonth_(latestWeek.month);
  var rg = filters.region || '';
  var mode = ['annual', 'month', 'week'].indexOf(filters.mode) >= 0 ? filters.mode : 'month';

  // Opsi bulan: bulan AY yang sudah berjalan atau sudah punya target.
  var ayMonths = monthsOfAcademicYear_(ay);
  var targetMonths = {};
  targets.monthly.concat(targets.weekly).forEach(function (t) { targetMonths[t.month] = true; });
  var monthOpts = ayMonths.filter(function (mk) { return mk <= latestWeek.month || targetMonths[mk]; });
  if (!monthOpts.length && ayMonths.length) monthOpts = [ayMonths[0]];

  var month = filters.month && monthOpts.indexOf(filters.month) >= 0 ? filters.month
    : (monthOpts.indexOf(latestWeek.month) >= 0 ? latestWeek.month : monthOpts[monthOpts.length - 1]);
  var weeks = month ? weeksOfMonth_(month) : [];
  var weekNo = Number(filters.week) || (month === latestWeek.month ? latestWeek.week : 1);
  if (weekNo > weeks.length) weekNo = weeks.length;
  var week = weeks[weekNo - 1];

  // Periode terpilih.
  var period;
  if (mode === 'annual') {
    var r = academicYearRange_(ay);
    period = { label: 'Academic Year ' + ay, start: r ? r.start : '', end: r ? r.end : '' };
  } else if (mode === 'month') {
    var mr = monthRange_(month);
    period = { label: WEB_MONTHS[Number(month.substring(5, 7)) - 1] + ' ' + month.substring(0, 4), start: mr.start, end: mr.end };
  } else {
    period = {
      label: 'Week ' + week.week + ' ' + WEB_MONTHS[Number(month.substring(5, 7)) - 1] + ' ' + month.substring(0, 4),
      start: week.start, end: week.end
    };
  }
  // Porsi waktu yang sudah berjalan (berdasarkan tanggal data terakhir).
  var elapsed = null;
  if (period.start && period.end) {
    var total = (isoToUtc_(period.end) - isoToUtc_(period.start)) / DAY_MS + 1;
    var done = (isoToUtc_(latest) - isoToUtc_(period.start)) / DAY_MS + 1;
    elapsed = Math.max(0, Math.min(1, done / total));
  }

  // Revenue per branch dalam periode.
  var byBranch = {};
  function branchOf(name) {
    return byBranch[name] || (byBranch[name] = { branch: name, region: norm.regionOf[name] || '', revenue: 0, target: null });
  }
  norm.rows.forEach(function (x) {
    if (rg && norm.regionOf[x.branch] !== rg) return;
    var hit = mode === 'annual' ? x.ay === ay
      : mode === 'month' ? x.month === month
      : (x.date && x.date >= week.start && x.date <= week.end);
    if (hit) branchOf(x.branch).revenue += x.revenue;
  });

  // Target per branch dalam periode.
  var list = mode === 'annual'
    ? targets.annual.filter(function (t) { return t.ay === ay; })
    : mode === 'month'
      ? targets.monthly.filter(function (t) { return t.month === month; })
      : targets.weekly.filter(function (t) { return t.month === month && t.week === weekNo; });
  list.forEach(function (t) {
    if (t.target === null) return;
    if (rg && norm.regionOf[t.branch] !== rg) return;
    var b = branchOf(t.branch);
    b.target = (b.target || 0) + t.target;
  });

  var branches = Object.keys(byBranch).map(function (k) { return byBranch[k]; });
  branches.forEach(function (b) { b.achievement = b.target ? b.revenue / b.target : null; });
  branches.sort(function (a, b) {
    var aa = a.achievement === null ? -1 : a.achievement;
    var bb = b.achievement === null ? -1 : b.achievement;
    return bb - aa || b.revenue - a.revenue || a.branch.localeCompare(b.branch);
  });

  // Agregasi region = jumlah branch.
  var byRegion = {};
  var totals = { revenue: 0, target: 0, withoutTarget: 0 };
  branches.forEach(function (b) {
    var key = b.region || '(tanpa region)';
    var r = byRegion[key] || (byRegion[key] = { region: key, revenue: 0, target: 0, branches: 0, withoutTarget: 0 });
    r.revenue += b.revenue;
    r.branches += 1;
    totals.revenue += b.revenue;
    if (b.target === null) { r.withoutTarget += 1; totals.withoutTarget += 1; }
    else { r.target += b.target; totals.target += b.target; }
  });
  var regions = Object.keys(byRegion).map(function (k) {
    var r = byRegion[k];
    r.achievement = r.target ? r.revenue / r.target : null;
    return r;
  }).sort(function (a, b) {
    // Capaian tertinggi di atas (Z-A); region tanpa target di paling bawah.
    var aa = a.achievement === null ? -1 : a.achievement;
    var bb = b.achievement === null ? -1 : b.achievement;
    return bb - aa || b.revenue - a.revenue || a.region.localeCompare(b.region);
  });
  totals.achievement = totals.target ? totals.revenue / totals.target : null;

  // Konsistensi target mingguan vs bulanan untuk bulan terpilih.
  var issues = mode === 'annual' ? [] : checkWeeklyVsMonthly_(
    targets.monthly.filter(function (t) { return t.month === month && (!rg || norm.regionOf[t.branch] === rg); }),
    targets.weekly.filter(function (t) { return t.month === month; })
  );

  // Seri grafik: Tahunan -> per bulan (kolom Month) dalam AY; Bulanan/Mingguan -> W1..W5 bulan terpilih.
  var chart = buildTargetChart_(norm, targets, mode, ay, ayMonths, month, weeks, weekNo, rg, latest, latestWeek);

  return {
    overview: buildRevenueOverview_(norm, targets, ay, rg, latest, latestWeek.month),
    academicYear: ay,
    region: rg,
    mode: mode,
    month: month,
    week: weekNo,
    period: period,
    chart: chart,
    latestDate: latest,
    elapsed: elapsed,
    options: {
      months: monthOpts,
      weeks: weeks
    },
    totals: totals,
    regions: regions,
    branches: branches,
    weeklyIssues: issues,
    missingSheets: targets.missingSheets
  };
}

/**
 * Ringkasan revenue AY terpilih vs target tahunan, LY & L2Y (Branch Performance).
 * - Revenue = semua transaksi (retail + bulk) dengan kolom Academic Year = AY, bulan = kolom Month.
 * - Mengikuti filter Region saja (target per branch, jadi filter produk/tanggal tidak dipakai).
 * - AY berjalan: LY/L2Y dihitung untuk periode yang sama (bulan berjalan dipotong
 *   s/d tanggal data terakhir yang digeser 1/2 tahun). AY yang sudah selesai: penuh.
 */
function buildRevenueOverview_(norm, targets, ay, rg, latest, latestMonth) {
  var months = monthsOfAcademicYear_(ay);
  if (!months.length) return null;
  var ly = previousAcademicYear_(ay);
  var l2y = ly ? previousAcademicYear_(ly) : '';
  var running = months.indexOf(latestMonth) >= 0;
  var lastMonth = running ? latestMonth : months[11];
  var idxLast = months.indexOf(lastMonth);
  var cuts = {
    ly: running ? { month: addMonths_(lastMonth, -12), date: shiftYear_(latest, -1) } : null,
    l2y: running ? { month: addMonths_(lastMonth, -24), date: shiftYear_(latest, -2) } : null
  };
  function zeros() { return months.map(function () { return 0; }); }
  var series = { cur: zeros(), ly: zeros(), l2y: zeros() };
  var same = { ly: 0, l2y: 0 };          // revenue periode yang sama (untuk growth)
  var runSame = { ly: 0, l2y: 0 };       // bulan berjalan s/d tanggal yang sama
  var has = { ly: false, l2y: false };
  var totals = { revenue: 0, txn: 0, retail: 0, bulk: 0, target: 0, branchesWithTarget: 0 };
  var byBranch = {};
  function branchOf(name) {
    return byBranch[name] || (byBranch[name] = { branch: name, region: norm.regionOf[name] || '', revenue: 0, txn: 0, target: null });
  }
  var offset = { cur: 0, ly: 12, l2y: 24 };
  norm.rows.forEach(function (x) {
    if (rg && norm.regionOf[x.branch] !== rg) return;
    var k = x.ay === ay ? 'cur' : x.ay === ly ? 'ly' : x.ay === l2y ? 'l2y' : '';
    if (!k || !x.month) return;
    var i = months.indexOf(addMonths_(x.month, offset[k]));
    if (k === 'cur') {
      var b = branchOf(x.branch);
      b.revenue += x.revenue; b.txn += 1;
      totals.revenue += x.revenue; totals.txn += 1;
      if (x.pc === 'BULK_BUYING') totals.bulk += x.revenue; else totals.retail += x.revenue;
      if (i >= 0) series.cur[i] += x.revenue;
      return;
    }
    has[k] = true;
    if (i >= 0) series[k][i] += x.revenue;
    var c = cuts[k];
    if (!c || i < idxLast) same[k] += x.revenue;
    else if (i === idxLast && x.date && x.date <= c.date) { same[k] += x.revenue; runSame[k] += x.revenue; }
  });
  targets.annual.forEach(function (t) {
    if (t.ay !== ay || t.target === null) return;
    if (rg && norm.regionOf[t.branch] !== rg) return;
    var b = branchOf(t.branch);
    if (b.target === null) totals.branchesWithTarget += 1;
    b.target = (b.target || 0) + t.target;
    totals.target += t.target;
  });
  var branches = Object.keys(byBranch).map(function (k) {
    var b = byBranch[k];
    b.achievement = b.target ? b.revenue / b.target : null;
    return b;
  }).sort(function (a, b) { return b.revenue - a.revenue || (b.target || 0) - (a.target || 0) || a.branch.localeCompare(b.branch); });
  totals.achievement = totals.target ? totals.revenue / totals.target : null;
  totals.variance = totals.target ? totals.revenue - totals.target : null;
  totals.ly = has.ly ? same.ly : null;
  totals.l2y = has.l2y ? same.l2y : null;
  return {
    academicYear: ay,
    ly: ly,
    l2y: l2y,
    runningMonth: running ? lastMonth : '',
    cutoff: running ? latest : '',
    lyCutoff: cuts.ly ? cuts.ly.date : '',
    l2yCutoff: cuts.l2y ? cuts.l2y.date : '',
    totals: totals,
    branches: branches,
    months: months.map(function (m, i) {
      return {
        month: m,
        current: i <= idxLast ? series.cur[i] : null,
        ly: has.ly ? series.ly[i] : null,
        l2y: has.l2y ? series.l2y[i] : null,
        lySame: has.ly && running && i === idxLast ? runSame.ly : null,
        l2ySame: has.l2y && running && i === idxLast ? runSame.l2y : null
      };
    })
  };
}

/**
 * Revenue vs target per sub-periode untuk grafik di kartu Pencapaian Target.
 * Sub-periode yang belum dimulai (setelah tanggal data terakhir) -> revenue null.
 */
function buildTargetChart_(norm, targets, mode, ay, ayMonths, month, weeks, weekNo, rg, latest, latestWeek) {
  var inRegion = function (branch) { return !rg || norm.regionOf[branch] === rg; };
  var labels = [];
  var sublabels = [];
  var revenue = [];
  var target = [];
  var highlight = -1;

  if (mode === 'annual') {
    var idx = {};
    ayMonths.forEach(function (mk, i) {
      idx[mk] = i;
      labels.push(WEB_MONTHS[Number(mk.substring(5, 7)) - 1]);
      sublabels.push(WEB_MONTHS[Number(mk.substring(5, 7)) - 1] + ' ' + mk.substring(0, 4));
      revenue.push(mk <= latestWeek.month ? 0 : null);
      target.push(null);
    });
    norm.rows.forEach(function (x) {
      if (!inRegion(x.branch) || !Object.prototype.hasOwnProperty.call(idx, x.month)) return;
      var i = idx[x.month];
      if (revenue[i] !== null) revenue[i] += x.revenue;
    });
    targets.monthly.forEach(function (t) {
      if (t.target === null || !inRegion(t.branch) || !Object.prototype.hasOwnProperty.call(idx, t.month)) return;
      target[idx[t.month]] = (target[idx[t.month]] || 0) + t.target;
    });
  } else {
    weeks.forEach(function (w) {
      labels.push('W' + w.week);
      sublabels.push('Week ' + w.week + ' · ' + w.start + ' – ' + w.end);
      revenue.push(w.start <= latest ? 0 : null);
      target.push(null);
    });
    norm.rows.forEach(function (x) {
      if (!x.date || !inRegion(x.branch)) return;
      for (var i = 0; i < weeks.length; i++) {
        if (x.date >= weeks[i].start && x.date <= weeks[i].end) {
          if (revenue[i] !== null) revenue[i] += x.revenue;
          return;
        }
      }
    });
    targets.weekly.forEach(function (t) {
      if (t.target === null || t.month !== month || !inRegion(t.branch)) return;
      var i = t.week - 1;
      if (i >= 0 && i < weeks.length) target[i] = (target[i] || 0) + t.target;
    });
    if (mode === 'week') highlight = weekNo - 1;
  }
  return { labels: labels, sublabels: sublabels, revenue: revenue, target: target, highlight: highlight, unit: mode === 'annual' ? 'Bulan' : 'Minggu' };
}

/**
 * Academic Year default = AY yang memuat tanggal hari ini
 * (hari ini -> minggu Senin–Minggu -> bulan menurut aturan Kamis -> AY Juli–Juni).
 * Contoh: 30 Nov 2026 -> Desember W1 -> "26/27".
 * Jika AY tersebut belum ada di data, dipakai AY terbaru yang ada di data.
 */
function defaultAcademicYear_(todayIso, ayOpts) {
  var list = Object.keys(ayOpts || {}).sort();
  if (todayIso) {
    var ay = academicYearOfMonth_(weekInfo_(todayIso).month);
    if (!list.length || ayOpts[ay]) return ay;
  }
  return list.length ? list[list.length - 1] : '';
}

/* ------------------------------------------------------------------ */
/* Analisis Payment Category & Payment Option                          */
/* ------------------------------------------------------------------ */

// Urutan tetap: warna segmen mengikuti urutan ini, bukan peringkat revenue.
var PAYMENT_CATEGORY_ORDER = ['NEW_TXN', 'INSTALLMENT', 'DOWN_PAYMENT', 'BULK_BUYING'];
var PAYMENT_OPTION_ORDER = ['FULL_PAYMENT', 'INSTALLMENT'];

function newPaymentAgg_() {
  return { cur: {}, prev: {}, trend: {}, branches: {}, regions: {} };
}

/** Akumulasi revenue & invoice unik per segmen. period: 'cur' | 'prev'. */
function addPayment_(pay, x, period, trendKey) {
  var segs = [
    ['category', x.pc],
    ['option', x.po],
    ['combo', x.pc + ' · ' + x.po],
    ['total', 'ALL']
  ];
  segs.forEach(function (sg) {
    var id = sg[0] + '|' + sg[1];
    var a = pay[period][id] || (pay[period][id] = { revenue: 0, invoices: {} });
    a.revenue += x.revenue;
    a.invoices[x.invoice || ('row' + Math.random())] = true;
    if (period === 'cur' && trendKey !== null && sg[0] !== 'total') {
      var t = pay.trend[id] || (pay.trend[id] = {});
      t[trendKey] = (t[trendKey] || 0) + x.revenue;
    }
  });
  if (period === 'cur') {
    var b = pay.branches[x.branch] || (pay.branches[x.branch] = { branch: x.branch, revenue: 0, installment: 0, bulk: 0, downPayment: 0 });
    b.revenue += x.revenue;
    if (x.po === 'INSTALLMENT') b.installment += x.revenue;
    if (x.pc === 'BULK_BUYING') b.bulk += x.revenue;
    if (x.pc === 'DOWN_PAYMENT') b.downPayment += x.revenue;
    // Bulk Buying vs Retail (= selain BULK_BUYING) per region.
    var rk = x.region || '(tanpa region)';
    var rg = pay.regions[rk] || (pay.regions[rk] = { region: rk, bulk: 0, retail: 0 });
    if (x.pc === 'BULK_BUYING') rg.bulk += x.revenue; else rg.retail += x.revenue;
  }
}

function buildPayment_(pay, trend, withPrev) {
  function count(o) { return o ? Object.keys(o.invoices).length : 0; }
  function seg(kind, key, extra) {
    var id = kind + '|' + key;
    var c = pay.cur[id], p = pay.prev[id];
    var out = {
      key: key,
      revenue: c ? c.revenue : 0,
      invoices: count(c),
      prevRevenue: withPrev && p ? p.revenue : 0,
      prevInvoices: withPrev ? count(p) : 0
    };
    // Seri tren sejajar dengan label grafik tren utama; bulan tanpa data -> null.
    var t = pay.trend[id] || {};
    out.trend = (trend.keys || []).map(function (k, i) {
      if (trend.current[i] === null || trend.current[i] === undefined) return null;
      return Object.prototype.hasOwnProperty.call(t, k) ? t[k] : 0;
    });
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  function keysOf(kind) {
    var seen = {};
    [pay.cur, pay.prev].forEach(function (src) {
      Object.keys(src).forEach(function (id) {
        if (id.indexOf(kind + '|') === 0) seen[id.substring(kind.length + 1)] = true;
      });
    });
    return Object.keys(seen);
  }
  function ordered(keys, order) {
    return keys.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
  }
  var comboOrder = [];
  PAYMENT_CATEGORY_ORDER.forEach(function (c) {
    PAYMENT_OPTION_ORDER.forEach(function (o) { comboOrder.push(c + ' · ' + o); });
  });

  var total = pay.cur['total|ALL'], totalPrev = pay.prev['total|ALL'];
  var branches = Object.keys(pay.branches).map(function (k) {
    var b = pay.branches[k];
    var r = b.revenue || 0;
    return {
      branch: b.branch, revenue: r,
      installmentShare: r ? b.installment / r : 0,
      bulkShare: r ? b.bulk / r : 0,
      downPaymentShare: r ? b.downPayment / r : 0
    };
  }).sort(function (a, b) { return b.installmentShare - a.installmentShare || b.revenue - a.revenue; });

  return {
    totals: {
      revenue: total ? total.revenue : 0,
      invoices: count(total),
      prevRevenue: withPrev && totalPrev ? totalPrev.revenue : 0,
      prevInvoices: withPrev ? count(totalPrev) : 0
    },
    category: ordered(keysOf('category'), PAYMENT_CATEGORY_ORDER).map(function (k) { return seg('category', k); }),
    option: ordered(keysOf('option'), PAYMENT_OPTION_ORDER).map(function (k) { return seg('option', k); }),
    combo: ordered(keysOf('combo'), comboOrder).map(function (k) {
      var parts = k.split(' · ');
      return seg('combo', k, { category: parts[0], option: parts[1] });
    }),
    branches: branches,
    regions: Object.keys(pay.regions).map(function (k) { return pay.regions[k]; })
      .sort(function (a, b) { return (b.bulk + b.retail) - (a.bulk + a.retail); })
  };
}

/** "26/27" -> 2026, "2026/2027" -> 2026, selain itu null. */
function academicYearStart_(ay) {
  var m = String(ay).trim().match(/^(\d{2}|\d{4})\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return null;
  var y = Number(m[1]);
  return m[1].length === 2 ? 2000 + y : y;
}

/** "26/27" -> "25/26", "2026/2027" -> "2025/2026", selain itu ''. */
function previousAcademicYear_(ay) {
  var m = String(ay).trim().match(/^(\d{2}|\d{4})\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return '';
  var len1 = m[1].length;
  var len2 = m[2].length;
  var mod1 = len1 === 2 ? 100 : 10000;
  var mod2 = len2 === 2 ? 100 : 10000;
  var a = (Number(m[1]) - 1 + mod1) % mod1;
  var b = (Number(m[2]) - 1 + mod2) % mod2;
  return pad_(a, len1) + '/' + pad_(b, len2);
}

function pad_(n, len) {
  var s = String(n);
  while (s.length < len) s = '0' + s;
  return s;
}

/** Geser "yyyy-mm-dd" sebanyak n tahun; 29 Feb -> 28 Feb bila perlu. */
function shiftYear_(iso, n) {
  var y = Number(iso.substring(0, 4)) + n;
  var m = Number(iso.substring(5, 7));
  var d = Number(iso.substring(8, 10));
  var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return y + '-' + pad_(m, 2) + '-' + pad_(Math.min(d, last), 2);
}

/**
 * Kolom Month -> "yyyy-mm".
 * Month berisi nama bulan 3 huruf tanpa tahun (mis. "Nov"), jadi tahunnya diambil dari
 * Payment Date: dipilih tahun yang membuat bulan Month paling dekat dengan Payment Date
 * (mis. Payment Date 29 Dec 2025 + Month "Jan" -> 2026-01).
 * Jika Month berupa tanggal, bulan & tahunnya dipakai langsung.
 * Jika Month kosong / tidak dikenali, dipakai bulan Payment Date.
 */
function toMonthKey_(v, isoDate, timeZone) {
  if (v instanceof Date) return Utilities.formatDate(v, timeZone, 'yyyy-MM');
  var mi = monthNameIndex_(v);
  if (mi < 0 || !isoDate) return isoDate ? isoDate.substring(0, 7) : '';
  var py = Number(isoDate.substring(0, 4));
  var pm = Number(isoDate.substring(5, 7)) - 1;
  var best = py;
  var bestDiff = Infinity;
  for (var y = py - 1; y <= py + 1; y++) {
    var diff = Math.abs((y * 12 + mi) - (py * 12 + pm));
    if (diff < bestDiff) { bestDiff = diff; best = y; }
  }
  return best + '-' + pad_(mi + 1, 2);
}

/** "Nov" / "Sept" / "1 Nov 2026" / "Agu" / "Okt" / "Des" / "Mei" -> 0..11, atau -1. */
function monthNameIndex_(v) {
  var aliases = { mei: 4, agu: 7, agt: 7, okt: 9, des: 11 };
  var parts = String(v).trim().toLowerCase().split(/\s+/);
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i];
    if (!/^[a-z]{3,}$/.test(t)) continue;
    var k = t.substring(0, 3);
    for (var j = 0; j < WEB_MONTHS.length; j++) if (WEB_MONTHS[j].toLowerCase() === k) return j;
    if (Object.prototype.hasOwnProperty.call(aliases, k)) return aliases[k];
  }
  return -1;
}

/** Date object / serial / string "yyyy-mm-dd" -> "yyyy-mm-dd" (atau '' jika tidak valid). */
function toIsoDate_(v, timeZone, cache) {
  if (v instanceof Date) {
    var key = v.getTime();
    if (!cache.hasOwnProperty(key)) cache[key] = Utilities.formatDate(v, timeZone, 'yyyy-MM-dd');
    return cache[key];
  }
  if (typeof v === 'number') {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10);
  }
  var m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
}
