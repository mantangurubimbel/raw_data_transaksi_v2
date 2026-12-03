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

/* ------------------------------------------------------------------ */
/* All Time Performance › Agent (Agent Career History)                 */
/* ------------------------------------------------------------------ */
/*
 * Per minggu (Senin–Minggu, bulan mengikuti hari Kamis) selama agent punya transaksi:
 * - Branch minggu itu = branch tempat agent paling banyak bertransaksi minggu itu (seri: revenue terbesar).
 * - Revenue = revenue retail agent (Payment Category selain BULK_BUYING).
 * - Target = Target Mingguan branch tersebut ÷ jumlah agent yang bertransaksi di branch itu pada minggu yang sama.
 * - New Transaction = invoice unik NEW_TXN; New Txn BAC = yang produknya BAC.
 */

/** Dipanggil dari Dashboard.html. filters: {agent, fromMonth, toMonth} */
function getAgentAllTimeData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  if (src.col.agent < 0) throw new Error('Kolom "Agent Name" tidak ditemukan di "' + WEB_CONFIG.SHEET + '".');
  var targets = null;
  try {
    targets = filterTargetsByAccess_(readTargetTables_(ss), readRegionMap_(ss));
  } catch (e) {
    targets = null;
  }
  filters = filters || {};
  filters.today = todayIso_(ss);
  return buildAgentAllTime_(src.values, src.col, targets, filters, ss.getSpreadsheetTimeZone());
}

function buildAgentAllTime_(values, col, targets, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  var agent = String(filters.agent || '').trim();
  var weekCache = {};
  function wi(iso) { return weekCache[iso] || (weekCache[iso] = weekInfo_(iso)); }

  var agentOpts = {};
  var monthSet = {};
  var agentsAt = {};   // "yyyy-mm|w|branch" -> { agent: true } (semua agent, untuk pembagi target)
  var aw = {};         // minggu agent terpilih: "yyyy-mm|w" -> { branches: {b: {n, rev}}, revenue, newInv, bacInv, latest }
  norm.rows.forEach(function (x) {
    if (x.agent) agentOpts[x.agent] = true;
    if (!x.date) return;
    var w = wi(x.date);
    monthSet[w.month] = true;
    var wk = w.month + '|' + w.week;
    if (x.agent) {
      var bk = wk + '|' + x.branch;
      (agentsAt[bk] || (agentsAt[bk] = {}))[x.agent] = true;
    }
    if (x.agent !== agent || !agent) return;
    var a = aw[wk] || (aw[wk] = { month: w.month, week: w.week, start: w.start, end: w.end, branches: {}, revenue: 0, newInv: {}, bacInv: {}, latest: '' });
    var b = a.branches[x.branch] || (a.branches[x.branch] = { n: 0, rev: 0 });
    b.n++;
    b.rev += x.revenue;
    if (x.date > a.latest) a.latest = x.date;
    if (x.pc === 'BULK_BUYING') return;
    a.revenue += x.revenue;
    if (x.pc === 'NEW_TXN' && x.invoice) {
      a.newInv[x.invoice] = true;
      if (productColumnOf_(x.pt) === 'BAC') a.bacInv[x.invoice] = true;
    }
  });

  var tgt = {};
  var tgtMonths = {};
  ((targets && targets.weekly) || []).forEach(function (t) {
    if (!/^\d{4}-\d{2}$/.test(t.month) || !t.week || t.target === null || t.target === undefined) return;
    var k = t.month + '|' + t.week + '|' + t.branch;
    tgt[k] = (tgt[k] || 0) + t.target;
    tgtMonths[t.month] = true;
  });

  var allMonths = Object.keys(monthSet).sort();
  var months = [];
  if (allMonths.length) {
    for (var m = allMonths[0]; m <= allMonths[allMonths.length - 1]; m = addMonths_(m, 1)) months.push(m);
  }
  var todayMonth = filters.today ? wi(filters.today).month : (months[months.length - 1] || '');
  var ayStart = todayMonth ? (Number(todayMonth.substring(5, 7)) >= 7 ? todayMonth.substring(0, 4) : String(Number(todayMonth.substring(0, 4)) - 1)) + '-07' : '';
  var agentLast = Object.keys(aw).map(function (k) { return k.split('|')[0]; }).sort().pop() || '';
  var from = months.indexOf(filters.fromMonth) >= 0 ? filters.fromMonth : ayStart;
  var to = months.indexOf(filters.toMonth) >= 0 ? filters.toMonth : (agentLast || months[months.length - 1] || '');
  if (months.length) {
    if (from < months[0]) from = months[0];
    if (to > months[months.length - 1]) to = months[months.length - 1];
  }
  if (from && to && to < from) { var tmp = from; from = to; to = tmp; }

  var out = {
    agent: agentOpts[agent] ? agent : '',
    fromMonth: from,
    toMonth: to,
    options: { agents: Object.keys(agentOpts).sort(function (a, b) { return a.localeCompare(b); }), months: months },
    weeks: []
  };
  if (!out.agent || !from || !to) return out;

  var weeks = Object.keys(aw).map(function (k) { return aw[k]; })
    .filter(function (a) { return a.month >= from && a.month <= to; })
    .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });

  var totals = { target: 0, revenue: 0, newTxn: 0, newTxnBac: 0, weeksWithTarget: 0 };
  var allNew = {}, allBac = {}, latest = '';
  var byBranch = {};
  var rows = weeks.map(function (a) {
    var branch = Object.keys(a.branches).sort(function (x, y) {
      return a.branches[y].n - a.branches[x].n || a.branches[y].rev - a.branches[x].rev || x.localeCompare(y);
    })[0];
    var k = a.month + '|' + a.week + '|' + branch;
    var nAgents = Object.keys(agentsAt[k] || {}).length || 1;
    var target = Object.prototype.hasOwnProperty.call(tgt, k) ? tgt[k] / nAgents : null;
    Object.keys(a.newInv).forEach(function (i) { allNew[i] = true; });
    Object.keys(a.bacInv).forEach(function (i) { allBac[i] = true; });
    if (a.latest > latest) latest = a.latest;
    if (target !== null) { totals.target += target; totals.weeksWithTarget++; }
    totals.revenue += a.revenue;
    var s = byBranch[branch] || (byBranch[branch] = { branch: branch, region: norm.regionOf[branch] || '', weeks: 0, first: a.start, last: a.start, target: 0, hasTarget: false, revenue: 0 });
    s.weeks++;
    if (a.start < s.first) s.first = a.start;
    if (a.start > s.last) s.last = a.start;
    if (target !== null) { s.target += target; s.hasTarget = true; }
    s.revenue += a.revenue;
    return {
      month: a.month, week: a.week, start: a.start, end: a.end, ay: academicYearOfMonth_(a.month),
      branch: branch, agentsInBranch: nAgents, branchTarget: target === null ? null : tgt[k],
      target: target, revenue: a.revenue, achievement: target ? a.revenue / target : null,
      newTxn: Object.keys(a.newInv).length
    };
  });
  totals.newTxn = Object.keys(allNew).length;
  totals.newTxnBac = Object.keys(allBac).length;
  totals.achievement = totals.target ? totals.revenue / totals.target : null;
  totals.branches = Object.keys(byBranch).length;

  out.weeks = rows;
  out.totals = totals;
  out.latest = latest;
  out.branches = Object.keys(byBranch).map(function (b) {
    var s = byBranch[b];
    s.target = s.hasTarget ? s.target : null;
    s.achievement = s.target ? s.revenue / s.target : null;
    delete s.hasTarget;
    return s;
  }).sort(function (a, b) { return a.first < b.first ? -1 : a.first > b.first ? 1 : 0; });
  return out;
}
