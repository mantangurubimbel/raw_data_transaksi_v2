/**
 * All Time Performance › Branch.
 *
 * Performa mingguan satu branch sepanjang rentang bulan yang dipilih:
 * Target Mingguan (tab "Target Mingguan") vs Revenue (semua transaksi: Retail + Bulk Buying) vs Revenue LY.
 * - Minggu = Senin–Minggu, bulan ditentukan hari Kamis (Calendar.gs). Revenue dikelompokkan menurut Payment Date.
 * - Revenue LY = minggu dengan nomor yang sama di bulan yang sama tahun lalu (mis. W4 Sep 2026 vs W4 Sep 2025);
 *   kosong bila minggu tersebut tidak ada tahun lalu (mis. W5).
 * - Default rentang: Juli Academic Year berjalan s/d bulan terakhir yang punya data/target.
 */

/** Dipanggil dari Dashboard.html. filters: {branch, fromMonth, toMonth} (bulan "yyyy-mm") */
function getBranchAllTimeData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  var targets = null;
  try {
    targets = filterTargetsByAccess_(readTargetTables_(ss), readRegionMap_(ss));
  } catch (e) {
    targets = null; // tabel target bermasalah: tetap tampilkan revenue
  }
  filters = filters || {};
  filters.today = todayIso_(ss);
  return buildBranchAllTime_(src.values, src.col, targets, filters, ss.getSpreadsheetTimeZone());
}

/** "2026-12" + n bulan -> "yyyy-mm". */
function addMonths_(monthKey, n) {
  var y = Number(monthKey.substring(0, 4));
  var m = Number(monthKey.substring(5, 7)) - 1 + n;
  y += Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return y + '-' + pad2_(m + 1);
}

function buildBranchAllTime_(values, col, targets, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  var branch = String(filters.branch || '').trim();

  var branchOpts = {};
  var monthSet = {};
  var weekCache = {};
  function wi(iso) { return weekCache[iso] || (weekCache[iso] = weekInfo_(iso)); }

  var rev = {};      // "yyyy-mm|w" -> revenue branch terpilih
  var revDate = {};  // "yyyy-mm|w" -> tanggal transaksi terakhir
  norm.rows.forEach(function (x) {
    branchOpts[x.branch] = true;
    if (!x.date) return;
    var w = wi(x.date);
    monthSet[w.month] = true;
    if (x.branch !== branch) return;
    var k = w.month + '|' + w.week;
    rev[k] = (rev[k] || 0) + x.revenue;
    if (!revDate[k] || x.date > revDate[k]) revDate[k] = x.date;
  });

  var tgt = {};
  var tgtMonths = {};
  ((targets && targets.weekly) || []).forEach(function (t) {
    if (!/^\d{4}-\d{2}$/.test(t.month) || !t.week) return;
    if (t.branch === branch && t.target !== null && t.target !== undefined) {
      var k = t.month + '|' + t.week;
      tgt[k] = (tgt[k] || 0) + t.target;
      tgtMonths[t.month] = true;
    }
  });

  // Pilihan bulan: dari bulan data paling awal s/d bulan terakhir data/target (berurutan tanpa lubang).
  var allMonths = Object.keys(monthSet).concat(Object.keys(tgtMonths)).sort();
  var months = [];
  if (allMonths.length) {
    for (var m = allMonths[0]; m <= allMonths[allMonths.length - 1]; m = addMonths_(m, 1)) months.push(m);
  }
  var todayMonth = filters.today ? wi(filters.today).month : (months[months.length - 1] || '');
  var ayStart = todayMonth ? (Number(todayMonth.substring(5, 7)) >= 7 ? todayMonth.substring(0, 4) : String(Number(todayMonth.substring(0, 4)) - 1)) + '-07' : '';
  var lastWithData = branch
    ? Object.keys(rev).concat(Object.keys(tgt)).map(function (k) { return k.split('|')[0]; }).sort().pop() || ''
    : '';
  var from = months.indexOf(filters.fromMonth) >= 0 ? filters.fromMonth : ayStart;
  var to = months.indexOf(filters.toMonth) >= 0 ? filters.toMonth : (lastWithData || months[months.length - 1] || '');
  if (months.length) {
    if (from < months[0]) from = months[0];
    if (to > months[months.length - 1]) to = months[months.length - 1];
  }
  if (from && to && to < from) { var tmp = from; from = to; to = tmp; }

  var out = {
    branch: branch,
    fromMonth: from,
    toMonth: to,
    defaultFrom: ayStart,
    options: { branches: Object.keys(branchOpts).sort(), months: months },
    hasTargets: !!(targets && targets.weekly && targets.weekly.length)
  };
  if (!branch || !branchOpts[branch] || !from || !to) {
    out.branch = branchOpts[branch] ? branch : '';
    out.weeks = [];
    return out;
  }

  var weeks = [];
  var totals = { target: 0, revenue: 0, revenueLy: 0, weeksWithTarget: 0 };
  var latest = '';
  for (var mk = from; mk <= to; mk = addMonths_(mk, 1)) {
    var lyMonth = addMonths_(mk, -12);
    var lyWeeks = weeksOfMonth_(lyMonth).length;
    weeksOfMonth_(mk).forEach(function (w) {
      var k = mk + '|' + w.week;
      var target = Object.prototype.hasOwnProperty.call(tgt, k) ? tgt[k] : null;
      var revenue = rev[k] || 0;
      var ly = w.week <= lyWeeks ? (rev[lyMonth + '|' + w.week] || 0) : null;
      if (revDate[k] && revDate[k] > latest) latest = revDate[k];
      weeks.push({
        month: mk, week: w.week, start: w.start, end: w.end, ay: academicYearOfMonth_(mk),
        target: target, revenue: revenue, revenueLy: ly,
        achievement: target ? revenue / target : null,
        future: !!filters.today && w.start > filters.today
      });
      if (target !== null) { totals.target += target; totals.weeksWithTarget++; }
      totals.revenue += revenue;
      if (ly !== null) totals.revenueLy += ly;
    });
  }
  totals.achievement = totals.target ? totals.revenue / totals.target : null;
  out.weeks = weeks;
  out.totals = totals;
  out.latest = latest;
  out.region = norm.regionOf[branch] || '';
  return out;
}
