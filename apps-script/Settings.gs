/**
 * Halaman Settings — bagian khusus Admin (Peran = Admin di tab "User Access", lihat Auth.gs).
 *
 *   getSettingsAdminData(filters)  -> status data, pemeriksaan kesehatan data, kelengkapan target.
 *   adminClearCache(filters)        -> hapus cache server (tabel User Access).
 *   (bagian activeUsers)            -> ringkasan pengguna aktif dari tab "Login Log" (Auth.gs mencatatnya).
 *
 * Pemeriksaan Admin membaca SEMUA baris (tanpa saringan hak akses branch) karena tujuannya
 * memeriksa isi spreadsheet; yang dikembalikan hanya ringkasan & daftar nama, bukan baris transaksi.
 *
 * Bentuk satu hasil pemeriksaan (checks[]):
 *   { id, group, title, status: 'ok'|'warn'|'error'|'info', summary, items: [string], more: number, hint }
 */

var SETTINGS_CONFIG = {
  ITEM_LIMIT: 40,          // daftar per pemeriksaan dipotong supaya respons tetap kecil
  ACTIVE_AGENT_DAYS: 56    // agent "aktif" = punya transaksi dalam 8 minggu terakhir
};

/** Dipanggil dari Dashboard.html (Admin). filters: {academicYear} untuk bagian kelengkapan target. */
function getSettingsAdminData(filters) {
  requireAdmin_(filters); // Auth.gs
  filters = filters || {};
  ACCESS_ = null; // pemeriksaan admin: seluruh isi spreadsheet
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var tz = ss.getSpreadsheetTimeZone();
  var today = todayIso_(ss);

  var ctx = { today: today, academicYear: filters.academicYear || '' };

  // [Use] Raw Txn
  ctx.txn = readSheetForHealth_(ss, WEB_CONFIG.SHEET);
  if (ctx.txn.exists) {
    var hdr = ctx.txn.header.map(function (h) { return String(h).trim().toLowerCase(); });
    ctx.txn.missing = Object.keys(WEB_CONFIG.HEADERS).map(function (k) { return WEB_CONFIG.HEADERS[k]; })
      .filter(function (h) { return hdr.indexOf(h.toLowerCase()) < 0; });
    ctx.txn.optionalMissing = Object.keys(WEB_CONFIG.OPTIONAL_HEADERS).map(function (k) { return WEB_CONFIG.OPTIONAL_HEADERS[k]; })
      .filter(function (h) { return hdr.indexOf(h.toLowerCase()) < 0; });
    if (!ctx.txn.missing.length) {
      var col = resolveColumns_(ctx.txn.header);
      ctx.txn.norm = normalizeRows_(ctx.txn.values, col, tz);
      ctx.txn.hasAgent = col.agent >= 0;
    }
    ctx.txn.values = null;
  }

  // Raw Txn (tujuan impor CSV): cukup header & jumlah baris.
  ctx.raw = sheetHeaderInfo_(ss, typeof CONFIG !== 'undefined' ? CONFIG.TARGET_SHEET : 'Raw Txn');
  ctx.rawExpected = typeof CONFIG !== 'undefined' ? CONFIG.TARGET_COLUMNS : null;

  // Raw User
  ctx.user = readSheetForHealth_(ss, STUDENT_CONFIG.SHEET);
  if (ctx.user.exists) {
    var uh = ctx.user.header.map(function (h) { return String(h).trim().toLowerCase(); });
    var uc = {};
    ctx.user.missing = [];
    Object.keys(STUDENT_CONFIG.HEADERS).forEach(function (k) {
      uc[k] = uh.indexOf(STUDENT_CONFIG.HEADERS[k].toLowerCase());
      if (uc[k] < 0) ctx.user.missing.push(STUDENT_CONFIG.HEADERS[k]);
    });
    ctx.user.rows = [];
    if (uc.user >= 0 && uc.branch >= 0) {
      var cache = {};
      ctx.user.values.forEach(function (v) {
        var u = String(v[uc.user]).trim();
        if (!u) return;
        ctx.user.rows.push({
          date: uc.date >= 0 ? toIsoDate_(v[uc.date], tz, cache) : '',
          ay: uc.academicYear >= 0 ? String(v[uc.academicYear]).trim() : '',
          branch: String(v[uc.branch]).trim()
        });
      });
    }
    ctx.user.values = null;
  }

  // Tabel target
  try { ctx.targets = readTargetTables_(ss); } catch (e) { ctx.targetsError = e.message; }
  ctx.agentTargets = readAgentTargetsRaw_(ss, tz);
  ctx.excludeAgents = accessNameKeys_(); // Auth.gs: pengguna dashboard tidak dihitung sebagai agent
  ctx.validationExists = !!ss.getSheetByName(typeof CONFIG !== 'undefined' ? CONFIG.VALIDATION_SHEET : 'Validation');

  // Catatan impor terakhir (Code.gs / TargetImport.gs -> recordImport_)
  var props = PropertiesService.getScriptProperties();
  ctx.imports = {};
  ['rawTxn', 'target'].forEach(function (k) {
    try { ctx.imports[k] = JSON.parse(props.getProperty('import:' + k) || 'null'); } catch (e) { ctx.imports[k] = null; }
  });

  var out = buildSettingsAdmin_(ctx);
  out.activeUsers = readActiveUsers_(ss, tz, today);
  return out;
}

/** Admin: hapus cache server supaya perubahan tab User Access langsung terbaca. */
function adminClearCache(filters) {
  requireAdmin_(filters);
  var cache = CacheService.getScriptCache();
  cache.remove('access-table');
  return { ok: true, at: new Date().toISOString() };
}

/* ------------------------------------------------------------------ */
/* Pembaca                                                             */
/* ------------------------------------------------------------------ */

function readSheetForHealth_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return { sheet: name, exists: false, header: [], values: [] };
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return { sheet: name, exists: true, header: [], values: [] };
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var values = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  return { sheet: name, exists: true, header: header, values: values };
}

function sheetHeaderInfo_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return { sheet: name, exists: false };
  var lastCol = sheet.getLastColumn();
  return {
    sheet: name, exists: true,
    rows: Math.max(sheet.getLastRow() - 1, 0),
    header: lastCol ? sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0] : []
  };
}

/** Semua baris Target Agent apa adanya (termasuk yang tidak valid) untuk pemeriksaan. */
function readAgentTargetsRaw_(ss, tz) {
  var out = { exists: !!ss.getSheetByName(AGENT_TARGET_SPEC.sheet), rows: [], error: '' };
  if (!out.exists) return out;
  try {
    readTable_(ss, AGENT_TARGET_SPEC, { missingSheets: [] }, function (get) {
      out.rows.push({
        month: toMonthText_(get(0, true), tz), weekRaw: get(1), week: Number(get(1, true)) || 0,
        agent: get(2).replace(/\s+/g, ' '), branch: get(3), target: toTarget_(get(4, true))
      });
    });
  } catch (e) { out.error = e.message; }
  return out;
}

/* ------------------------------------------------------------------ */
/* Pemeriksaan (pure)                                                  */
/* ------------------------------------------------------------------ */

function buildSettingsAdmin_(ctx) {
  var LIM = SETTINGS_CONFIG.ITEM_LIMIT;
  var checks = [];
  function add(c) {
    c.items = c.items || [];
    c.more = Math.max(c.items.length - LIM, 0);
    c.items = c.items.slice(0, LIM);
    checks.push(c);
  }
  var norm = ctx.txn.norm || null;
  var rows = norm ? norm.rows : [];
  var regionOf = norm ? norm.regionOf : {};
  var branchSet = {};
  rows.forEach(function (r) { branchSet[r.branch] = true; });
  var knownBranch = function (b) { return Object.prototype.hasOwnProperty.call(branchSet, b); };

  /* ---------- Status sumber data ---------- */
  var sources = [];
  var txnLast = '', txnRows = rows.length;
  rows.forEach(function (r) { if (r.date && r.date > txnLast) txnLast = r.date; });
  sources.push({
    sheet: ctx.txn.sheet, exists: ctx.txn.exists, rows: ctx.txn.exists ? txnRows : 0,
    lastDate: txnLast, note: 'Revenue, target, agent, sekolah'
  });
  var userLast = '';
  (ctx.user.rows || []).forEach(function (r) { if (r.date && r.date > userLast) userLast = r.date; });
  sources.push({
    sheet: ctx.user.sheet, exists: ctx.user.exists, rows: ctx.user.exists ? ctx.user.rows.length : 0,
    lastDate: userLast, note: 'Jumlah siswa BAC'
  });
  sources.push({
    sheet: ctx.raw.sheet, exists: ctx.raw.exists, rows: ctx.raw.exists ? ctx.raw.rows : 0,
    lastDate: '', note: 'Hasil impor CSV (sumber [Use] Raw Txn)'
  });
  var ageDays = function (iso) { return iso ? Math.round((isoToUtc_(ctx.today) - isoToUtc_(iso)) / DAY_MS) : null; };
  sources.forEach(function (s) { s.ageDays = ageDays(s.lastDate); });

  /* ---------- Struktur kolom ---------- */
  if (!ctx.txn.exists) {
    add({ id: 'txn-cols', group: 'Struktur', title: 'Kolom [Use] Raw Txn', status: 'error', summary: 'Sheet "' + ctx.txn.sheet + '" tidak ditemukan.' });
  } else {
    var miss = ctx.txn.missing || [], opt = ctx.txn.optionalMissing || [];
    add({
      id: 'txn-cols', group: 'Struktur', title: 'Kolom [Use] Raw Txn',
      status: miss.length ? 'error' : opt.length ? 'warn' : 'ok',
      summary: miss.length ? miss.length + ' kolom wajib tidak ditemukan — dashboard revenue tidak bisa dimuat.'
        : opt.length ? 'Kolom wajib lengkap; kolom opsional belum ada: ' + opt.join(', ') + '.'
        : 'Semua kolom wajib & opsional ditemukan.',
      items: miss.map(function (h) { return 'Wajib: ' + h; }).concat(opt.map(function (h) { return 'Opsional: ' + h; })),
      hint: 'Nama kolom dicocokkan dari header baris 1 (huruf besar/kecil tidak berpengaruh).'
    });
  }
  if (ctx.raw.exists && ctx.rawExpected) {
    var diffs = [];
    ctx.rawExpected.forEach(function (h, i) {
      var got = String(ctx.raw.header[i] || '').trim();
      if (got.toLowerCase() !== h.toLowerCase()) diffs.push('Kolom ' + colLetter_(i) + ': seharusnya "' + h + '", tertulis "' + (got || '(kosong)') + '"');
    });
    add({
      id: 'raw-cols', group: 'Struktur', title: 'Header Raw Txn (kolom A–' + colLetter_(ctx.rawExpected.length - 1) + ')',
      status: diffs.length ? 'error' : 'ok',
      summary: diffs.length ? 'Header tidak sesuai format impor — Upload CSV akan ditolak.' : 'Header sesuai format impor CSV.',
      items: diffs
    });
  } else if (!ctx.raw.exists) {
    add({ id: 'raw-cols', group: 'Struktur', title: 'Header Raw Txn', status: 'warn', summary: 'Sheet "' + ctx.raw.sheet + '" tidak ditemukan.' });
  }
  if (!ctx.user.exists) {
    add({ id: 'user-cols', group: 'Struktur', title: 'Kolom Raw User', status: 'error', summary: 'Sheet "' + ctx.user.sheet + '" tidak ditemukan — halaman siswa tidak bisa dimuat.' });
  } else {
    add({
      id: 'user-cols', group: 'Struktur', title: 'Kolom Raw User',
      status: ctx.user.missing.length ? 'error' : 'ok',
      summary: ctx.user.missing.length ? ctx.user.missing.length + ' kolom tidak ditemukan — halaman siswa tidak bisa dimuat.' : 'Semua kolom ditemukan.',
      items: ctx.user.missing
    });
  }
  if (!ctx.validationExists) {
    add({ id: 'validation', group: 'Struktur', title: 'Sheet Validation', status: 'error', summary: 'Sheet "Validation" tidak ditemukan — Upload CSV akan gagal.' });
  }

  /* ---------- Isi data transaksi ---------- */
  if (norm) {
    // Branch tanpa region
    var hasRegion = {}, cnt = {};
    rows.forEach(function (r) { cnt[r.branch] = (cnt[r.branch] || 0) + 1; if (r.region) hasRegion[r.branch] = true; });
    var noRegion = Object.keys(cnt).filter(function (b) { return !hasRegion[b]; }).sort();
    add({
      id: 'no-region', group: 'Isi data', title: 'Branch tanpa Region',
      status: noRegion.length ? 'warn' : 'ok',
      summary: noRegion.length ? noRegion.length + ' branch tidak punya Region — tidak masuk total regional & filter Region.'
        : 'Semua branch punya Region.',
      items: noRegion.map(function (b) { return b + ' (' + cnt[b] + ' baris)'; })
    });

    // Baris tanpa tanggal / Academic Year
    var noDate = 0, noAy = 0;
    rows.forEach(function (r) { if (!r.date) noDate++; if (!r.ay) noAy++; });
    add({
      id: 'blank-core', group: 'Isi data', title: 'Payment Date & Academic Year',
      status: noDate || noAy ? 'warn' : 'ok',
      summary: noDate || noAy ? 'Ada baris tanpa Payment Date (' + noDate + ') atau tanpa Academic Year (' + noAy + ') — tidak ikut grafik/periode.'
        : 'Semua baris punya Payment Date & Academic Year.'
    });

    // New Product Type tidak dikenali
    var unk = {}, blankPt = 0;
    rows.forEach(function (r) {
      if (!r.pt) { blankPt++; return; }
      if (productColumnOf_(r.pt)) return;
      var u = unk[r.pt] || (unk[r.pt] = { n: 0, rev: 0 });
      u.n++; u.rev += r.revenue;
    });
    var unkList = Object.keys(unk).sort(function (a, b) { return unk[b].rev - unk[a].rev; });
    add({
      id: 'product-type', group: 'Isi data', title: 'New Product Type tidak dikenali',
      status: unkList.length || blankPt ? 'warn' : 'ok',
      summary: unkList.length || blankPt
        ? unkList.length + ' nilai tidak dikenali' + (blankPt ? ', ' + blankPt + ' baris kosong' : '') + ' — tampil sebagai kolom tambahan di Product Performance.'
        : 'Semua New Product Type masuk kolom produk.',
      items: unkList.map(function (k) { return k + ' — ' + unk[k].n + ' baris, Rp ' + fmtNum_(unk[k].rev); }),
      hint: 'Perbaiki lewat sheet Validation (New Product Type → New Product Type Edited) lalu impor ulang.'
    });

    // Catatan impor terakhir: nilai yang tidak ada di Validation
    var imp = ctx.imports.rawTxn;
    if (imp && ((imp.unmappedProductTypes || []).length || (imp.unmappedClassNames || []).length)) {
      add({
        id: 'import-unmapped', group: 'Isi data', title: 'Tidak ada di sheet Validation (impor terakhir)',
        status: 'warn',
        summary: 'Saat impor terakhir, beberapa nilai tidak ditemukan di sheet Validation.',
        items: (imp.unmappedProductTypes || []).map(function (v) { return 'New Product Type: ' + v; })
          .concat((imp.unmappedClassNames || []).map(function (v) { return 'Class Name (Grade): ' + v; }))
      });
    }
  }

  // Raw User: branch yang tidak dikenal di transaksi
  if (ctx.user.exists && norm) {
    var ub = {};
    ctx.user.rows.forEach(function (r) { if (r.branch && !knownBranch(r.branch)) ub[r.branch] = (ub[r.branch] || 0) + 1; });
    var ubl = Object.keys(ub).sort();
    add({
      id: 'user-branch', group: 'Isi data', title: 'Branch di Raw User yang tidak ada di [Use] Raw Txn',
      status: ubl.length ? 'warn' : 'ok',
      summary: ubl.length ? ubl.length + ' branch tidak dikenali — Region tidak diketahui, tidak masuk filter Region.'
        : 'Semua branch di Raw User cocok dengan Cluster transaksi.',
      items: ubl.map(function (b) { return b + ' (' + ub[b] + ' siswa)'; }),
      hint: 'Penulisan branch harus sama persis dengan kolom Cluster.'
    });
  }

  /* ---------- Tabel target ---------- */
  var tg = ctx.targets;
  if (ctx.targetsError) {
    add({ id: 'target-read', group: 'Target', title: 'Tabel target', status: 'error', summary: ctx.targetsError });
  } else if (tg) {
    if (tg.missingSheets.length) {
      add({ id: 'target-sheets', group: 'Target', title: 'Tab target', status: 'warn', summary: 'Tab belum ada: ' + tg.missingSheets.join(', ') + '.' });
    }
    var badWeek = [], unkBranch = {};
    tg.weekly.forEach(function (w) {
      var n = /^\d{4}-\d{2}$/.test(w.month) ? weeksOfMonth_(w.month).length : 0;
      if (!n || w.week < 1 || w.week > n) badWeek.push(w.month + ' W' + (w.week || '?') + ' — ' + w.branch + (n ? ' (bulan ini hanya ' + n + ' minggu)' : ' (Bulan tidak valid)'));
    });
    ['annual', 'monthly', 'weekly'].forEach(function (k) {
      tg[k].forEach(function (t) { if (norm && !knownBranch(t.branch)) unkBranch[t.branch] = true; });
    });
    add({
      id: 'target-week', group: 'Target', title: 'Week tidak valid di Target Mingguan',
      status: badWeek.length ? 'warn' : 'ok',
      summary: badWeek.length ? badWeek.length + ' baris memakai Week yang tidak ada di bulan tersebut — tidak terhitung.' : 'Semua Week valid.',
      items: badWeek
    });
    var ukb = Object.keys(unkBranch).sort();
    add({
      id: 'target-branch', group: 'Target', title: 'Cluster target yang tidak ada di transaksi',
      status: ukb.length ? 'warn' : 'ok',
      summary: ukb.length ? ukb.length + ' nama Cluster di tab target tidak cocok dengan [Use] Raw Txn.' : 'Semua Cluster target cocok.',
      items: ukb
    });
  }

  // Target Agent
  var at = ctx.agentTargets;
  if (!at.exists) {
    add({ id: 'agent-target', group: 'Target', title: 'Target Agent', status: 'info', summary: 'Tab "' + AGENT_TARGET_SPEC.sheet + '" belum ada.' });
  } else if (at.error) {
    add({ id: 'agent-target', group: 'Target', title: 'Target Agent', status: 'error', summary: at.error });
  } else {
    var txnAgents = {};
    rows.forEach(function (r) { if (r.agent) txnAgents[agentKey_(r.agent)] = true; });
    var unkAgent = {}, badAgentWeek = [], badAgentBranch = {}, noTarget = 0;
    at.rows.forEach(function (r) {
      if (!r.agent) return;
      if (ctx.txn.hasAgent && !txnAgents[agentKey_(r.agent)]) unkAgent[r.agent] = true;
      var n = /^\d{4}-\d{2}$/.test(r.month) ? weeksOfMonth_(r.month).length : 0;
      if (!n || r.week < 1 || r.week > n) badAgentWeek.push(r.month + ' W' + (r.weekRaw || '?') + ' — ' + r.agent + (n ? ' (bulan ini hanya ' + n + ' minggu)' : ' (Bulan tidak valid)'));
      if (norm && !knownBranch(r.branch)) badAgentBranch[r.branch] = true;
      if (r.target === null) noTarget++;
    });
    var ua = Object.keys(unkAgent).sort();
    add({
      id: 'agent-name', group: 'Target', title: 'Nama di Target Agent yang tidak ada di transaksi',
      status: ua.length ? 'warn' : 'ok',
      summary: ua.length ? ua.length + ' nama agent belum pernah muncul di kolom Agent Name — periksa ejaan.' : 'Semua nama agent cocok dengan transaksi.',
      items: ua,
      hint: 'Spasi ganda & huruf besar/kecil diabaikan saat mencocokkan.'
    });
    var bab = Object.keys(badAgentBranch).sort();
    add({
      id: 'agent-week', group: 'Target', title: 'Baris Target Agent tidak valid',
      status: badAgentWeek.length || bab.length ? 'warn' : 'ok',
      summary: badAgentWeek.length || bab.length
        ? badAgentWeek.length + ' baris dengan Week tidak valid' + (bab.length ? ', ' + bab.length + ' Cluster tidak dikenal' : '') + (noTarget ? ', ' + noTarget + ' baris tanpa nilai target' : '') + '.'
        : 'Semua baris valid' + (noTarget ? ' (' + noTarget + ' baris tanpa nilai target)' : '') + '.',
      items: badAgentWeek.concat(bab.map(function (b) { return 'Cluster tidak dikenal: ' + b; }))
    });
  }

  /* ---------- Kelengkapan target (B4) ---------- */
  var completeness = buildTargetCompleteness_(ctx, rows, regionOf);

  var counts = { ok: 0, warn: 0, error: 0, info: 0 };
  checks.forEach(function (c) { counts[c.status]++; });

  return {
    today: ctx.today,
    sources: sources,
    imports: ctx.imports,
    checks: checks,
    counts: counts,
    completeness: completeness
  };
}

/** Kelengkapan target per branch untuk satu Academic Year + cakupan Target Agent bulan berjalan. */
function buildTargetCompleteness_(ctx, rows, regionOf) {
  var cur = weekInfo_(ctx.today);
  var curAy = academicYearOfMonth_(cur.month);
  var ayOpts = {};
  ayOpts[curAy] = true;
  rows.forEach(function (r) { if (r.ay && monthsOfAcademicYear_(r.ay).length) ayOpts[r.ay] = true; });
  var tg = ctx.targets || { annual: [], monthly: [], weekly: [], missingSheets: [] };
  tg.annual.forEach(function (t) { if (monthsOfAcademicYear_(t.ay).length) ayOpts[t.ay] = true; });
  var ay = ctx.academicYear && monthsOfAcademicYear_(ctx.academicYear).length ? ctx.academicYear : curAy;
  var months = monthsOfAcademicYear_(ay);
  var prevAy = previousAcademicYear_(ay);

  // Branch yang perlu target: bertransaksi di AY ini atau AY sebelumnya, atau sudah punya target di AY ini.
  var branches = {};
  rows.forEach(function (r) { if (r.ay === ay || r.ay === prevAy) branches[r.branch] = true; });
  var monthSet = {};
  months.forEach(function (m) { monthSet[m] = true; });
  var annual = {}, monthly = {}, weekly = {};
  tg.annual.forEach(function (t) { if (t.ay === ay && t.target !== null) { annual[t.branch] = (annual[t.branch] || 0) + t.target; branches[t.branch] = true; } });
  tg.monthly.forEach(function (t) { if (monthSet[t.month] && t.target !== null) { monthly[t.branch + '|' + t.month] = true; branches[t.branch] = true; } });
  tg.weekly.forEach(function (t) {
    if (!monthSet[t.month] || t.target === null) return;
    var k = t.branch + '|' + t.month;
    (weekly[k] || (weekly[k] = {}))[t.week] = true;
    branches[t.branch] = true;
  });

  var weeksIn = {};
  months.forEach(function (m) { weeksIn[m] = weeksOfMonth_(m).length; });
  var list = Object.keys(branches).sort().map(function (b) {
    var cells = months.map(function (m) {
      var k = b + '|' + m;
      var wk = weekly[k] ? Object.keys(weekly[k]).filter(function (w) { return Number(w) >= 1 && Number(w) <= weeksIn[m]; }).length : 0;
      var hasM = !!monthly[k];
      var status = hasM && wk === weeksIn[m] ? 'ok' : hasM || wk ? 'partial' : 'none';
      return { month: m, monthly: hasM, weeks: wk, weeksTotal: weeksIn[m], status: status };
    });
    var missingUpToNow = cells.filter(function (c) { return c.month <= cur.month && c.status !== 'ok'; }).length;
    return {
      branch: b, region: regionOf[b] || '', annual: Object.prototype.hasOwnProperty.call(annual, b) ? annual[b] : null,
      cells: cells, missingUpToNow: missingUpToNow
    };
  });

  var mismatches = checkWeeklyVsMonthly_(tg.monthly, tg.weekly)
    .filter(function (i) { return monthSet[i.month]; })
    .sort(function (a, b) { return a.month.localeCompare(b.month) || a.branch.localeCompare(b.branch); });

  // Agent aktif (bertransaksi 8 minggu terakhir) tanpa target lengkap di bulan berjalan.
  var since = addDays_(ctx.today, -SETTINGS_CONFIG.ACTIVE_AGENT_DAYS);
  var agents = {};
  rows.forEach(function (r) {
    if (!r.agent || !r.date || r.date < since || r.date > ctx.today) return;
    var k = agentKey_(r.agent);
    var a = agents[k] || (agents[k] = { agent: r.agent, last: '', branchCount: {} });
    if (r.date > a.last) a.last = r.date;
    a.branchCount[r.branch] = (a.branchCount[r.branch] || 0) + 1;
  });
  var at = ctx.agentTargets || { rows: [] };
  var agentWeeks = {};
  var curWeeks = weeksOfMonth_(cur.month).length;
  (at.rows || []).forEach(function (r) {
    if (r.month !== cur.month || r.target === null || r.week < 1 || r.week > curWeeks) return;
    (agentWeeks[agentKey_(r.agent)] || (agentWeeks[agentKey_(r.agent)] = {}))[r.week] = true;
  });
  var exclude = ctx.excludeAgents || {};
  var agentGaps = Object.keys(agents).filter(function (k) { return !exclude[k]; }).map(function (k) {
    var a = agents[k];
    var br = Object.keys(a.branchCount).sort(function (x, y) { return a.branchCount[y] - a.branchCount[x] || x.localeCompare(y); })[0];
    var covered = agentWeeks[k] ? Object.keys(agentWeeks[k]).length : 0;
    return { agent: a.agent, branch: br, region: regionOf[br] || '', lastTxn: a.last, covered: covered, total: curWeeks };
  }).filter(function (a) { return a.covered < a.total; })
    .sort(function (x, y) { return x.covered - y.covered || x.branch.localeCompare(y.branch) || x.agent.localeCompare(y.agent); });

  return {
    academicYear: ay,
    academicYears: Object.keys(ayOpts).sort(),
    currentMonth: cur.month,
    currentWeek: cur.week,
    months: months,
    weeksInMonth: weeksIn,
    missingSheets: tg.missingSheets || [],
    branches: list,
    mismatches: mismatches.slice(0, 200),
    mismatchCount: mismatches.length,
    agentSheetExists: !!at.exists,
    agentGaps: agentGaps.slice(0, 200),
    agentGapCount: agentGaps.length,
    activeAgents: Object.keys(agents).filter(function (k) { return !exclude[k]; }).length
  };
}

function colLetter_(i) {
  var s = '';
  i++;
  while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

/* ------------------------------------------------------------------ */
/* Pengguna aktif (tab "Login Log", dicatat oleh Auth.gs)              */
/* ------------------------------------------------------------------ */

var ACTIVE_USER_DAYS = 30; // jendela ringkasan & grafik harian

/** Baca Login Log + User Access lalu ringkas. Tidak melempar error (bagian lain Settings tetap tampil). */
function readActiveUsers_(ss, tz, today) {
  var name = AUTH_CONFIG.LOGIN_LOG_SHEET;
  try {
    var sheet = name ? ss.getSheetByName(name) : null;
    if (!sheet) return { sheet: name, exists: false };
    var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
    var log = [];
    if (lastRow >= 2 && lastCol >= 1) {
      var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
        .map(function (h) { return String(h).trim().toLowerCase(); });
      var c = {};
      ['email', 'name', 'branch', 'date', 'time', 'cara masuk'].forEach(function (k) { c[k] = header.indexOf(k); });
      if (c.email >= 0 && c.date >= 0) {
        var raw = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
        var disp = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
        var cache = {};
        raw.forEach(function (v, i) {
          var email = normalizeEmail_(v[c.email]);
          if (!email) return;
          var d = toIsoDate_(v[c.date], tz, cache); // WebApp.gs: Date / teks -> yyyy-mm-dd
          if (!d) return;
          log.push({
            email: email, date: d,
            name: c.name >= 0 ? String(disp[i][c.name]).trim() : '',
            time: c.time >= 0 ? String(disp[i][c.time]).trim() : '',
            method: c['cara masuk'] >= 0 ? String(disp[i][c['cara masuk']]).trim() : ''
          });
        });
      }
    }
    var access = [];
    try { access = accessTable_(); } catch (e) { access = []; }
    return buildActiveUsers_(log, access, today, name);
  } catch (e) {
    return { sheet: name, exists: true, error: e.message };
  }
}

/** Pure: log [{email, date, name, time, method}] + isi tab User Access -> ringkasan. */
function buildActiveUsers_(log, accessValues, today, sheetName) {
  var N = ACTIVE_USER_DAYS;
  var from7 = addDays_(today, -6), from30 = addDays_(today, -(N - 1));
  var days = [];
  for (var i = N - 1; i >= 0; i--) days.push(addDays_(today, -i));
  var perDay = {};
  days.forEach(function (d) { perDay[d] = {}; });

  // Pengguna terdaftar & aktif di User Access.
  var users = {};
  if (accessValues && accessValues.length > 1) {
    var h = accessValues[0].map(function (x) { return String(x).trim().toLowerCase(); });
    var ce = h.indexOf('email');
    if (ce >= 0) {
      var seen = {};
      for (var r = 1; r < accessValues.length; r++) {
        var em = normalizeEmail_(accessValues[r][ce]);
        if (!em || seen[em]) continue;
        seen[em] = true;
        var acc = parseAccess_(accessValues, em); // Auth.gs: null bila tidak aktif
        if (!acc) continue;
        users[em] = { email: em, name: acc.name || '', access: acc.all ? 'ALL' : acc.items.join(', '), registered: true };
      }
    }
  }
  function userOf(em) {
    return users[em] || (users[em] = { email: em, name: '', access: '', registered: false });
  }
  var set7 = {}, set30 = {}, setToday = {};
  log.forEach(function (x) {
    if (x.date > today) return;
    var u = userOf(x.email);
    if (!u.name && x.name) u.name = x.name;
    if (!u.last || x.date > u.last || (x.date === u.last && x.time > (u.lastTime || ''))) {
      u.last = x.date; u.lastTime = x.time; u.lastMethod = x.method;
    }
    u.total = (u.total || 0) + 1;
    if (x.date >= from30) { u.days30 = (u.days30 || 0) + 1; set30[x.email] = true; perDay[x.date][x.email] = true; }
    if (x.date >= from7) set7[x.email] = true;
    if (x.date === today) setToday[x.email] = true;
  });
  function n(o) { return Object.keys(o).length; }
  var list = Object.keys(users).map(function (k) {
    var u = users[k];
    return {
      email: u.email, name: u.name, access: u.access, registered: u.registered,
      last: u.last || '', lastTime: u.lastTime || '', lastMethod: u.lastMethod || '',
      days30: u.days30 || 0, total: u.total || 0
    };
  }).sort(function (a, b) {
    // Terakhir akses terbaru di atas; belum pernah akses di bawah.
    return (b.last || '').localeCompare(a.last || '') || (b.lastTime || '').localeCompare(a.lastTime || '') ||
      (a.name || a.email).localeCompare(b.name || b.email);
  });
  var registered = list.filter(function (u) { return u.registered; }).length;
  return {
    sheet: sheetName,
    exists: true,
    today: today,
    windowDays: N,
    registered: registered,
    activeToday: n(setToday),
    last7: n(set7),
    last30: n(set30),
    inactive30: list.filter(function (u) { return u.registered && (!u.last || u.last < from30); }).length,
    firstLog: log.reduce(function (m, x) { return !m || x.date < m ? x.date : m; }, ''),
    daily: days.map(function (d) { return { date: d, users: n(perDay[d]) }; }),
    users: list
  };
}
