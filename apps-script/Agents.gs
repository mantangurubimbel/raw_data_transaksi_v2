/**
 * Revenue Overview › Agent Productivity.
 *
 * Sumber: "[Use] Raw Txn" (kolom Agent Name + kolom yang sudah dipakai dashboard).
 * Definisi (per agent, dalam Academic Year / branch / bulan terpilih):
 *   - Retail Revenue  = revenue dengan Payment Category selain BULK_BUYING.
 *   - Retail New Txn  = jumlah invoice unik dengan Payment Category NEW_TXN (otomatis retail).
 *   - AOV New Txn     = revenue NEW_TXN ÷ Retail New Txn.
 *   - Productivity    = Retail New Txn ÷ jumlah hari kerja (Senin–Jumat) dalam periode,
 *                       dihitung s/d tanggal transaksi terakhir di data. Libur nasional tidak dikecualikan.
 * Nama yang juga ada di kolom Nama tab User Access (pengguna dashboard) tidak dihitung sebagai agent.
 * Bulan memakai kolom Month (minggu Senin–Minggu, bulan ditentukan hari Kamis).
 */

var AGENT_HEADER = 'Agent Name';

/** Dipanggil dari Dashboard.html. filters: {academicYear, region, branch, month} */
function getAgentData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var src = readSource_(ss);
  var sheet = ss.getSheetByName(WEB_CONFIG.SHEET);
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var agentCol = header.indexOf(AGENT_HEADER.toLowerCase());
  if (agentCol < 0) throw new Error('Kolom "' + AGENT_HEADER + '" tidak ditemukan di "' + WEB_CONFIG.SHEET + '".');
  filters = filters || {};
  filters.today = todayIso_(ss);
  filters.excludeAgents = accessNameKeys_(); // Auth.gs: pengguna dashboard (User Access) tidak dihitung sebagai agent
  return buildAgents_(src.values, src.col, agentCol, filters, ss.getSpreadsheetTimeZone());
}

/** Jumlah hari Senin–Jumat dari start s/d end (inklusif), format yyyy-mm-dd. */
function weekdaysBetween_(start, end) {
  if (!start || !end || end < start) return 0;
  var a = isoToUtc_(start), b = isoToUtc_(end);
  var days = Math.round((b - a) / DAY_MS) + 1;
  var full = Math.floor(days / 7), n = full * 5;
  var dow = new Date(a).getUTCDay();
  for (var i = 0; i < days % 7; i++) {
    var d = (dow + i) % 7;
    if (d !== 0 && d !== 6) n++;
  }
  return n;
}

function buildAgents_(values, col, agentCol, filters, timeZone) {
  var norm = normalizeRows_(values, col, timeZone);
  // Nama agent sejajar dengan baris yang dinormalisasi (baris tanpa Cluster dilewati di normalizeRows_).
  var agents = [];
  values.forEach(function (v) {
    if (String(v[col.branch]).trim()) agents.push(String(v[agentCol]).trim());
  });

  var ay = filters.academicYear && norm.ayOpts[filters.academicYear] ? filters.academicYear
    : defaultAcademicYear_(filters.today, norm.ayOpts);
  var rg = filters.region || '';
  var branch = filters.branch || '';
  var ayMonths = monthsOfAcademicYear_(ay);
  var latest = norm.maxDate;
  var latestMonth = latest ? weekInfo_(latest).month : '';
  var month = filters.month && ayMonths.indexOf(filters.month) >= 0 ? filters.month : '';

  // Opsi filter halaman
  var branchOpts = {};
  var monthHas = {};
  norm.rows.forEach(function (x) {
    if (x.ay !== ay) return;
    if (!rg || norm.regionOf[x.branch] === rg) branchOpts[x.branch] = true;
    monthHas[x.month] = true;
  });

  var byAgent = {};
  var latestSel = '';
  var totals = { retailRevenue: 0, newInvoices: {}, newRevenue: 0 };
  var exclude = filters.excludeAgents || {};
  var hidden = { agents: {}, retailRevenue: 0 };
  norm.rows.forEach(function (x, i) {
    if (x.ay !== ay) return;
    if (rg && norm.regionOf[x.branch] !== rg) return;
    if (branch && x.branch !== branch) return;
    if (month && x.month !== month) return;
    if (x.date && x.date > latestSel) latestSel = x.date;
    if (x.pc === 'BULK_BUYING') return;
    var name = agents[i] || '(tanpa agent)';
    if (agents[i] && exclude[agentKey_(agents[i])]) { // nama ada di User Access: disembunyikan
      hidden.agents[agentKey_(agents[i])] = true;
      hidden.retailRevenue += x.revenue;
      return;
    }
    var a = byAgent[name] || (byAgent[name] = { agent: name, retailRevenue: 0, newInvoices: {}, newRevenue: 0, branches: {} });
    a.retailRevenue += x.revenue;
    a.branches[x.branch] = (a.branches[x.branch] || 0) + x.revenue;
    totals.retailRevenue += x.revenue;
    if (x.pc === 'NEW_TXN') {
      var inv = x.invoice || ('row' + i);
      a.newInvoices[inv] = true;
      a.newRevenue += x.revenue;
      totals.newInvoices[inv] = true;
      totals.newRevenue += x.revenue;
    }
  });

  // Hari kerja dalam periode (dibatasi tanggal transaksi terakhir di data).
  var range = month ? monthRange_(month) : academicYearRange_(ay);
  var pStart = range ? range.start : '';
  var pEnd = range ? (latest && latest < range.end ? latest : range.end) : '';
  var workingDays = weekdaysBetween_(pStart, pEnd);

  var list = Object.keys(byAgent).map(function (k) {
    var a = byAgent[k];
    var n = Object.keys(a.newInvoices).length;
    var bs = Object.keys(a.branches).sort(function (p, q) { return a.branches[q] - a.branches[p]; });
    return {
      agent: a.agent,
      branch: bs[0] || '',
      branchCount: bs.length,
      retailRevenue: a.retailRevenue,
      retailNewTxn: n,
      aovNewTxn: n ? a.newRevenue / n : null,
      productivity: workingDays ? n / workingDays : null
    };
  }).sort(function (p, q) { return q.retailRevenue - p.retailRevenue || p.agent.localeCompare(q.agent); });

  var totalNew = Object.keys(totals.newInvoices).length;
  return {
    academicYear: ay,
    region: rg,
    branch: branch,
    month: month,
    latestSelectionDate: latestSel,
    latestDate: latest,
    period: { start: pStart, end: pEnd, workingDays: workingDays },
    options: {
      branches: Object.keys(branchOpts).sort(),
      months: ayMonths.filter(function (m) { return monthHas[m] || (latestMonth && m <= latestMonth && m >= ayMonths[0]); })
        .filter(function (m) { return !latestMonth || m <= latestMonth; })
    },
    totals: {
      agents: list.length,
      retailRevenue: totals.retailRevenue,
      retailNewTxn: totalNew,
      aovNewTxn: totalNew ? totals.newRevenue / totalNew : null,
      productivityPerAgent: workingDays && list.length ? totalNew / workingDays / list.length : null
    },
    agents: list,
    hidden: { agents: Object.keys(hidden.agents).length, retailRevenue: hidden.retailRevenue }
  };
}
