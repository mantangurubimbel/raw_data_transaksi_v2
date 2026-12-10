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

/** Dipanggil dari Dashboard.html. filters: {branch, fromMonth, toMonth, chartAy} (bulan "yyyy-mm"; chartAy = AY grafik tahunan) */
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
  out.annual = buildBranchAnnual_(norm, branch, filters.chartAy, todayMonth, wi);
  return out;
}

/**
 * Grafik pertumbuhan revenue setahun (Jul–Jun): AY terpilih vs AY sebelumnya untuk satu branch.
 * Bulan mengikuti aturan minggu (hari Kamis), sama dengan tabel mingguan. Revenue = semua transaksi.
 * Bulan berjalan: garis AY terpilih berhenti di bulan ini; pembanding LY bulan ini juga dihitung s/d tanggal yang sama
 * (tanggal data terakhir digeser 1 tahun) agar growth adil.
 */
function buildBranchAnnual_(norm, branch, chartAy, todayMonth, wi) {
  var ayOpts = {};
  var curAy = todayMonth ? academicYearOfMonth_(todayMonth) : '';
  var rows = [];
  norm.rows.forEach(function (x) {
    if (x.branch !== branch || !x.date) return;
    var m = wi(x.date).month;
    rows.push({ date: x.date, month: m, revenue: x.revenue });
    ayOpts[academicYearOfMonth_(m)] = true;
  });
  if (curAy) ayOpts[curAy] = true;
  var ay = chartAy && ayOpts[chartAy] ? chartAy : (curAy || Object.keys(ayOpts).sort().pop() || '');
  var months = monthsOfAcademicYear_(ay);
  if (!months.length) return null;
  var prevAy = previousAcademicYear_(ay);
  var hasPrev = !!ayOpts[prevAy]; // branch punya data di AY sebelumnya
  var cutoff = norm.maxDate || '';               // tanggal data terakhir (semua branch)
  var lastMonth = todayMonth && months.indexOf(todayMonth) >= 0 ? todayMonth : months[11];
  var running = lastMonth === todayMonth;
  var lyCut = running && cutoff ? shiftYear_(cutoff, -1) : '';
  var lyRunning = running ? addMonths_(lastMonth, -12) : '';

  var byMonth = {}, prevSame = 0;
  rows.forEach(function (r) {
    byMonth[r.month] = (byMonth[r.month] || 0) + r.revenue;
    if (lyRunning && r.month === lyRunning && r.date <= lyCut) prevSame += r.revenue;
  });
  return {
    academicYear: ay,
    prevAcademicYear: prevAy,
    hasPrevious: hasPrev,
    academicYears: Object.keys(ayOpts).filter(function (a) { return monthsOfAcademicYear_(a).length; }).sort().reverse(),
    runningMonth: running ? lastMonth : '',
    cutoff: running ? cutoff : '',
    lyCutoff: lyCut,
    months: months.map(function (m) {
      var lm = addMonths_(m, -12);
      return {
        month: m,
        current: m <= lastMonth ? (byMonth[m] || 0) : null,
        previous: hasPrev ? (byMonth[lm] || 0) : null,
        previousSamePeriod: hasPrev && m === lastMonth && running ? prevSame : null
      };
    })
  };
}

/* ------------------------------------------------------------------ */
/* All Time Performance › Agent (Agent Career History)                 */
/* ------------------------------------------------------------------ */
/*
 * Target dari tab "Target Agent" (1 baris = 1 agent x 1 minggu):
 *   Bulan (yyyy-mm) | Week | Agent Name | Cluster | Target Mingguan   (kolom lain diabaikan)
 * Minggu = Senin–Minggu, bulan mengikuti hari Kamis (Calendar.gs), sama dengan pengelompokan [Use] Raw Txn.
 * Minggu yang ditampilkan = minggu dengan transaksi agent ATAU baris target agent, dalam rentang bulan terpilih.
 * - Branch minggu itu = Cluster di tab Target Agent; bila tidak ada target, branch tempat agent paling banyak bertransaksi.
 * - Target tidak ada untuk minggu itu -> "–" (tidak dihitung di Capaian).
 * - Revenue = revenue agent selain BULK_BUYING. New Transaction = invoice unik NEW_TXN; New Txn BAC = produk BAC.
 */

var AGENT_TARGET_SPEC = {
  sheet: 'Target Agent',
  headers: ['Bulan', 'Week', 'Agent Name', 'Cluster', 'Target Mingguan']
};

/** Nama agent untuk pencocokan: huruf kecil, spasi dirapikan. */
function agentKey_(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Baca tab Target Agent: [{month, week, agent, branch, target}], disaring hak akses. */
function readAgentTargets_(ss) {
  var out = { rows: [], missing: false };
  var holder = { missingSheets: [] };
  var tz = ss.getSpreadsheetTimeZone();
  var regionMap = readRegionMap_(ss); // Students.gs (peta lengkap, tanpa saringan akses)
  readTable_(ss, AGENT_TARGET_SPEC, holder, function (get) {
    var branch = get(3);
    if (!allowsBranch_(branch, regionMap[branch])) return;
    var target = toTarget_(get(4, true));
    var agent = get(2).replace(/\s+/g, ' ');
    if (!agent || target === null || target === undefined) return;
    out.rows.push({ month: toMonthText_(get(0, true), tz), week: Number(get(1, true)) || 0, agent: agent, branch: branch, target: target });
  });
  out.missing = holder.missingSheets.length > 0;
  return out;
}

/** Dipanggil dari Dashboard.html. filters: {agent, fromMonth, toMonth} */
function getAgentAllTimeData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  if (src.col.agent < 0) throw new Error('Kolom "Agent Name" tidak ditemukan di "' + WEB_CONFIG.SHEET + '".');
  var agentTargets = readAgentTargets_(ss);
  filters = filters || {};
  filters.today = todayIso_(ss);
  filters.excludeAgents = accessNameKeys_(); // Auth.gs: nama pengguna dashboard tidak ditampilkan sebagai agent
  return buildAgentAllTime_(src.values, src.col, agentTargets, filters, ss.getSpreadsheetTimeZone());
}

function buildAgentAllTime_(values, col, agentTargets, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  var selKey = agentKey_(filters.agent);
  var weekCache = {};
  function wi(iso) { return weekCache[iso] || (weekCache[iso] = weekInfo_(iso)); }

  var agentName = {};  // key -> nama tampilan
  var monthSet = {};
  var aw = {};         // "yyyy-mm|w" -> data minggu agent terpilih
  function slot(month, week) {
    var k = month + '|' + week;
    if (!aw[k]) {
      var ws = weeksOfMonth_(month)[week - 1];
      if (!ws) return null; // nomor minggu tidak ada di bulan itu
      aw[k] = { month: month, week: week, start: ws.start, end: ws.end, branches: {}, revenue: 0, newInv: {}, bacInv: {},
        latest: '', target: null, targetBranches: {} };
    }
    return aw[k];
  }

  norm.rows.forEach(function (x) {
    if (!x.date) return;
    var w = wi(x.date);
    monthSet[w.month] = true;
    if (!x.agent) return;
    var key = agentKey_(x.agent);
    if (!agentName[key]) agentName[key] = x.agent;
    if (key !== selKey || !selKey) return;
    var a = slot(w.month, w.week);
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

  var invalidTargets = 0;
  (agentTargets.rows || []).forEach(function (t) {
    var key = agentKey_(t.agent); // agent yang hanya ada di Target Agent (belum pernah bertransaksi) tidak masuk daftar
    if (!/^\d{4}-\d{2}$/.test(t.month) || !t.week) { if (key === selKey) invalidTargets++; return; }
    monthSet[t.month] = true;
    if (key !== selKey || !selKey) return;
    var a = slot(t.month, t.week);
    if (!a) { invalidTargets++; return; }
    a.target = (a.target || 0) + t.target;
    a.targetBranches[t.branch] = (a.targetBranches[t.branch] || 0) + t.target;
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
    agent: agentName[selKey] || '',
    fromMonth: from,
    toMonth: to,
    targetSheet: AGENT_TARGET_SPEC.sheet,
    targetSheetMissing: !!agentTargets.missing,
    options: {
      agents: Object.keys(agentName).filter(function (k) { return !(filters.excludeAgents || {})[k]; })
        .map(function (k) { return agentName[k]; }).sort(function (a, b) { return a.localeCompare(b); }),
      months: months
    },
    weeks: []
  };
  if (!out.agent || !from || !to) return out;

  var weeks = Object.keys(aw).map(function (k) { return aw[k]; })
    .filter(function (a) { return a.month >= from && a.month <= to; })
    .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });

  var totals = { target: 0, revenue: 0, newTxn: 0, newTxnBac: 0, weeksWithTarget: 0, weeksWithoutTarget: 0 };
  var allNew = {}, allBac = {}, latest = '';
  var byBranch = {};
  var rows = weeks.map(function (a) {
    var tb = Object.keys(a.targetBranches);
    var branch = tb.length
      ? tb.sort(function (x, y) { return a.targetBranches[y] - a.targetBranches[x] || x.localeCompare(y); })[0]
      : Object.keys(a.branches).sort(function (x, y) {
          return a.branches[y].n - a.branches[x].n || a.branches[y].rev - a.branches[x].rev || x.localeCompare(y);
        })[0];
    Object.keys(a.newInv).forEach(function (i) { allNew[i] = true; });
    Object.keys(a.bacInv).forEach(function (i) { allBac[i] = true; });
    if (a.latest > latest) latest = a.latest;
    if (a.target !== null) { totals.target += a.target; totals.weeksWithTarget++; } else totals.weeksWithoutTarget++;
    totals.revenue += a.revenue;
    var s = byBranch[branch] || (byBranch[branch] = { branch: branch, region: norm.regionOf[branch] || '', weeks: 0, first: a.start, last: a.start, target: 0, hasTarget: false, revenue: 0 });
    s.weeks++;
    if (a.start < s.first) s.first = a.start;
    if (a.start > s.last) s.last = a.start;
    if (a.target !== null) { s.target += a.target; s.hasTarget = true; }
    s.revenue += a.revenue;
    return {
      month: a.month, week: a.week, start: a.start, end: a.end, ay: academicYearOfMonth_(a.month),
      branch: branch, target: a.target, revenue: a.revenue,
      achievement: a.target ? a.revenue / a.target : null,
      newTxn: Object.keys(a.newInv).length,
      noTxn: !a.latest,
      future: !!filters.today && a.start > filters.today
    };
  });
  totals.newTxn = Object.keys(allNew).length;
  totals.newTxnBac = Object.keys(allBac).length;
  // Capaian hanya dari minggu yang punya target.
  var revWithTarget = rows.reduce(function (acc, w) { return acc + (w.target !== null ? w.revenue : 0); }, 0);
  totals.revenueWithTarget = revWithTarget;
  totals.achievement = totals.target ? revWithTarget / totals.target : null;
  totals.branches = Object.keys(byBranch).length;
  totals.invalidTargets = invalidTargets;

  out.weeks = rows;
  out.totals = totals;
  out.latest = latest;
  out.branches = Object.keys(byBranch).map(function (b) {
    var s = byBranch[b];
    var revT = rows.reduce(function (acc, w) { return acc + (w.branch === b && w.target !== null ? w.revenue : 0); }, 0);
    s.target = s.hasTarget ? s.target : null;
    s.achievement = s.target ? revT / s.target : null;
    delete s.hasTarget;
    return s;
  }).sort(function (a, b) { return a.first < b.first ? -1 : a.first > b.first ? 1 : 0; });
  return out;
}
