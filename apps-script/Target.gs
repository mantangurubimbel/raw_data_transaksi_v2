/**
 * Menu "Target": membuat & memeriksa tabel target revenue per branch.
 *
 * Tab yang dikelola (format panjang, 1 baris = 1 branch x 1 periode):
 *   Target Annual   : Academic Year | Cluster | Target Annual
 *   Target Bulanan  : Academic Year | Bulan | Cluster | Target Bulanan
 *   Target Mingguan : Academic Year | Bulan | Week | Mulai (Senin) | Selesai (Minggu) | Cluster | Target Mingguan
 *
 * Target regional = jumlah target branch di region tersebut (dihitung di dashboard;
 * region diambil dari kolom Region di "[Use] Raw Txn").
 * Aturan minggu ada di Calendar.gs (Senin–Minggu, bulan ditentukan hari Kamis).
 */

var TARGET_CONFIG = {
  SOURCE_SHEET: '[Use] Raw Txn',
  SOURCE_BRANCH_HEADER: 'Cluster',
  ANNUAL: {
    sheet: 'Target Annual',
    headers: ['Academic Year', 'Cluster', 'Target Annual'],
    formats: ['@', '@', '#,##0']
  },
  MONTHLY: {
    sheet: 'Target Bulanan',
    headers: ['Academic Year', 'Bulan', 'Cluster', 'Target Bulanan'],
    formats: ['@', '@', '@', '#,##0']
  },
  WEEKLY: {
    sheet: 'Target Mingguan',
    headers: ['Academic Year', 'Bulan', 'Week', 'Mulai (Senin)', 'Selesai (Minggu)', 'Cluster', 'Target Mingguan'],
    formats: ['@', '@', '0', 'yyyy-mm-dd', 'yyyy-mm-dd', '@', '#,##0']
  }
};

/* ------------------------------------------------------------------ */
/* Menu actions                                                        */
/* ------------------------------------------------------------------ */

/** Buat template Target Bulanan + Target Mingguan untuk satu bulan. */
function targetTemplateMonthly() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var suggestion = weekInfo_(todayIso_(ss)).month;
  var res = ui.prompt(
    'Template Target Bulanan & Mingguan',
    'Masukkan bulan (format yyyy-mm). Contoh: ' + suggestion + '\n' +
      'Kosongkan untuk memakai bulan berjalan (' + suggestion + ').',
    ui.ButtonSet.OK_CANCEL
  );
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var month = res.getResponseText().trim() || suggestion;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    ui.alert('Format bulan harus yyyy-mm, contoh ' + suggestion + '.');
    return;
  }

  var branches = loadBranches_(ss);
  var ay = academicYearOfMonth_(month);
  var weeks = weeksOfMonth_(month);

  var monthlySheet = ensureTargetSheet_(ss, TARGET_CONFIG.MONTHLY, branches);
  var weeklySheet = ensureTargetSheet_(ss, TARGET_CONFIG.WEEKLY, branches);

  var existingM = existingKeys_(monthlySheet, function (r) { return keyOf_([r[1], r[2]]); });
  var existingW = existingKeys_(weeklySheet, function (r) { return keyOf_([r[1], r[2], r[5]]); });

  var newM = [];
  var newW = [];
  branches.forEach(function (b) {
    if (!existingM[keyOf_([month, b])]) newM.push([ay, month, b, '']);
    weeks.forEach(function (w) {
      if (!existingW[keyOf_([month, w.week, b])]) {
        newW.push([ay, month, w.week, isoToSheetDate_(w.start), isoToSheetDate_(w.end), b, '']);
      }
    });
  });
  appendRows_(monthlySheet, TARGET_CONFIG.MONTHLY, newM);
  appendRows_(weeklySheet, TARGET_CONFIG.WEEKLY, newW);

  ui.alert(
    'Template ' + month + ' (' + ay + ') siap.\n\n' +
      '• Target Bulanan: ' + newM.length + ' baris baru\n' +
      '• Target Mingguan: ' + newW.length + ' baris baru (' + weeks.length + ' minggu: ' +
      weeks.map(function (w) { return 'W' + w.week + ' ' + w.start.substring(5) + '…' + w.end.substring(5); }).join(', ') + ')\n\n' +
      'Baris yang sudah ada tidak diubah. Silakan isi kolom target.'
  );
}

/** Buat template Target Annual untuk satu Academic Year. */
function targetTemplateAnnual() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var suggestion = academicYearOfMonth_(weekInfo_(todayIso_(ss)).month);
  var res = ui.prompt(
    'Template Target Annual',
    'Masukkan Academic Year (format yy/yy). Contoh: ' + suggestion + '\n' +
      'Kosongkan untuk memakai ' + suggestion + '.',
    ui.ButtonSet.OK_CANCEL
  );
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var ay = res.getResponseText().trim() || suggestion;
  if (!/^\d{2}\/\d{2}$/.test(ay)) {
    ui.alert('Format Academic Year harus yy/yy, contoh ' + suggestion + '.');
    return;
  }

  var branches = loadBranches_(ss);
  var sheet = ensureTargetSheet_(ss, TARGET_CONFIG.ANNUAL, branches);
  var existing = existingKeys_(sheet, function (r) { return keyOf_([r[0], r[1]]); });
  var rows = branches
    .filter(function (b) { return !existing[keyOf_([ay, b])]; })
    .map(function (b) { return [ay, b, '']; });
  appendRows_(sheet, TARGET_CONFIG.ANNUAL, rows);

  ui.alert('Template Target Annual ' + ay + ' siap: ' + rows.length + ' baris baru.\n' +
    'Baris yang sudah ada tidak diubah. Silakan isi kolom Target Annual.');
}

/** Cek: jumlah target mingguan per branch per bulan = target bulanan. */
function targetCheckConsistency() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var t = readTargetTables_(ss);
  var issues = checkWeeklyVsMonthly_(t.monthly, t.weekly);
  if (!issues.length) {
    ui.alert('Semua target mingguan sudah sama dengan target bulanannya.');
    return;
  }
  var lines = issues.slice(0, 25).map(function (i) {
    return '• ' + i.month + ' – ' + i.branch + ': bulanan ' + fmtNum_(i.monthly) + ', total mingguan ' + fmtNum_(i.weekly) +
      ' (selisih ' + fmtNum_(i.weekly - i.monthly) + ')';
  });
  if (issues.length > 25) lines.push('… dan ' + (issues.length - 25) + ' lainnya.');
  ui.alert('Ditemukan ' + issues.length + ' ketidaksesuaian:\n\n' + lines.join('\n'));
}

/* ------------------------------------------------------------------ */
/* Baca tabel target (dipakai juga oleh WebApp.gs)                     */
/* ------------------------------------------------------------------ */

/**
 * @return {{annual:Array, monthly:Array, weekly:Array, missingSheets:string[]}}
 *   annual : {ay, branch, target}
 *   monthly: {ay, month, branch, target}
 *   weekly : {ay, month, week, branch, target}
 *   target bernilai null bila sel kosong.
 */
function readTargetTables_(ss) {
  var tz = ss.getSpreadsheetTimeZone();
  var out = { annual: [], monthly: [], weekly: [], missingSheets: [] };

  readTable_(ss, TARGET_CONFIG.ANNUAL, out, function (get) {
    out.annual.push({ ay: get(0), branch: get(1), target: toTarget_(get(2, true)) });
  });
  readTable_(ss, TARGET_CONFIG.MONTHLY, out, function (get) {
    out.monthly.push({ ay: get(0), month: toMonthText_(get(1, true), tz), branch: get(2), target: toTarget_(get(3, true)) });
  });
  readTable_(ss, TARGET_CONFIG.WEEKLY, out, function (get) {
    out.weekly.push({
      ay: get(0), month: toMonthText_(get(1, true), tz), week: Number(get(2, true)) || 0,
      branch: get(5), target: toTarget_(get(6, true))
    });
  });
  return out;
}

function readTable_(ss, spec, out, onRow) {
  var sheet = ss.getSheetByName(spec.sheet);
  if (!sheet) { out.missingSheets.push(spec.sheet); return; }
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var lastCol = Math.max(sheet.getLastColumn(), spec.headers.length);
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var idx = spec.headers.map(function (h) { return header.indexOf(h.toLowerCase()); });
  var missing = spec.headers.filter(function (h, i) { return idx[i] < 0; });
  if (missing.length) throw new Error('Kolom ' + missing.join(', ') + ' tidak ditemukan di sheet "' + spec.sheet + '".');

  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  values.forEach(function (row) {
    var get = function (i, raw) {
      var v = row[idx[i]];
      return raw ? v : String(v).trim();
    };
    if (!get(spec.headers.indexOf('Cluster'))) return; // baris kosong
    onRow(get);
  });
}

/** Bandingkan total mingguan vs bulanan per (bulan, branch). Hanya bila keduanya terisi. */
function checkWeeklyVsMonthly_(monthly, weekly) {
  var wsum = {};
  weekly.forEach(function (w) {
    if (w.target === null) return;
    var k = keyOf_([w.month, w.branch]);
    wsum[k] = (wsum[k] || 0) + w.target;
  });
  var issues = [];
  monthly.forEach(function (m) {
    if (m.target === null) return;
    var k = keyOf_([m.month, m.branch]);
    if (!Object.prototype.hasOwnProperty.call(wsum, k)) return;
    if (Math.abs(wsum[k] - m.target) > 0.5) {
      issues.push({ month: m.month, branch: m.branch, monthly: m.target, weekly: wsum[k] });
    }
  });
  return issues;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function todayIso_(ss) {
  return Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}

/** Daftar branch unik dari kolom Cluster di "[Use] Raw Txn", terurut. */
function loadBranches_(ss) {
  var sheet = ss.getSheetByName(TARGET_CONFIG.SOURCE_SHEET);
  if (!sheet) throw new Error('Sheet "' + TARGET_CONFIG.SOURCE_SHEET + '" tidak ditemukan.');
  var lastCol = sheet.getLastColumn();
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var c = header.indexOf(TARGET_CONFIG.SOURCE_BRANCH_HEADER.toLowerCase());
  if (c < 0) throw new Error('Kolom "' + TARGET_CONFIG.SOURCE_BRANCH_HEADER + '" tidak ditemukan di "' + TARGET_CONFIG.SOURCE_SHEET + '".');
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error('"' + TARGET_CONFIG.SOURCE_SHEET + '" belum berisi data.');
  var seen = {};
  sheet.getRange(2, c + 1, lastRow - 1, 1).getDisplayValues().forEach(function (r) {
    var b = String(r[0]).trim();
    if (b) seen[b] = true;
  });
  return Object.keys(seen).sort();
}

/** Buat sheet target bila belum ada (header, format, freeze, dropdown Cluster). */
function ensureTargetSheet_(ss, spec, branches) {
  var sheet = ss.getSheetByName(spec.sheet);
  if (!sheet) {
    sheet = ss.insertSheet(spec.sheet);
    sheet.getRange(1, 1, 1, spec.headers.length).setValues([spec.headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  // Dropdown Cluster agar nama branch selalu sama dengan data transaksi.
  var clusterCol = spec.headers.indexOf('Cluster') + 1;
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(branches, true)
    .setAllowInvalid(false)
    .setHelpText('Pilih nama branch sesuai kolom Cluster di ' + TARGET_CONFIG.SOURCE_SHEET + '.')
    .build();
  sheet.getRange(2, clusterCol, Math.max(sheet.getMaxRows() - 1, 1), 1).setDataValidation(rule);
  return sheet;
}

function existingKeys_(sheet, keyFn) {
  var keys = {};
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return keys;
  sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getDisplayValues().forEach(function (r) {
    keys[keyFn(r)] = true;
  });
  return keys;
}

function appendRows_(sheet, spec, rows) {
  if (!rows.length) return;
  var start = sheet.getLastRow() + 1;
  var needed = start + rows.length - 1;
  if (sheet.getMaxRows() < needed) sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows());
  spec.formats.forEach(function (f, i) {
    sheet.getRange(start, i + 1, rows.length, 1).setNumberFormat(f);
  });
  sheet.getRange(start, 1, rows.length, spec.headers.length).setValues(rows);
}

function keyOf_(parts) {
  return parts.map(function (p) { return String(p).trim().toLowerCase(); }).join('|');
}

/** "yyyy-mm-dd" -> serial tanggal Sheets (bebas timezone). */
function isoToSheetDate_(iso) {
  return Math.round((isoToUtc_(iso) - Date.UTC(1899, 11, 30)) / DAY_MS);
}

function toTarget_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  var s = String(v).replace(/[^\d,.-]/g, '');
  if (!s) return null;
  // Format Indonesia: titik = ribuan, koma = desimal.
  var n = Number(s.replace(/\./g, '').replace(',', '.'));
  return isNaN(n) ? null : n;
}

/** Kolom Bulan bisa teks "2026-12" atau tanggal (bila Sheets mengubahnya) -> "yyyy-mm". */
function toMonthText_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM');
  var m = String(v).trim().match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '-' + pad2_(Number(m[2])) : String(v).trim();
}

function fmtNum_(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
