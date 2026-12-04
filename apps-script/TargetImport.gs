/**
 * Menu "Target > Import Master Target (CSV)…"
 *
 * Format master (1 baris = 1 branch x 1 bulan):
 *   Branch | Bulan | Target Bulanan | Target W1 | Target W2 | Target W3 | Target W4 | Target W5
 *
 *   Branch         = nama Cluster (sama persis dengan data transaksi; besar/kecil huruf bebas)
 *   Bulan          = yyyy-mm, mis. 2026-12 (juga diterima: "Dec 2026" / "Des 2026")
 *   Target Bulanan = total target bulan itu
 *   Target W1..W5  = target per minggu (aturan minggu di Calendar.gs). Bulan dengan 4 minggu -> W5 kosong.
 *
 * Validasi dijalankan untuk SEMUA baris lebih dulu; jika ada satu error, tidak ada yang ditulis.
 * Penulisan bersifat upsert: baris (bulan, branch[, week]) yang sudah ada DITIMPA, yang belum ada ditambahkan.
 * Hasil: tab "Target Bulanan" dan "Target Mingguan" (lihat Target.gs).
 */

var MASTER_HEADERS = ['Branch', 'Bulan', 'Target Bulanan', 'Target W1', 'Target W2', 'Target W3', 'Target W4', 'Target W5'];

function showTargetImportDialog() {
  var html = HtmlService.createTemplateFromFile('TargetUpload');
  html.headers = MASTER_HEADERS;
  html.nonce = issueDialogNonce_(); // Code.gs
  SpreadsheetApp.getUi().showModalDialog(
    html.evaluate().setWidth(560).setHeight(440),
    'Import Master Target (CSV)'
  );
}

/**
 * Dipanggil dari TargetUpload.html.
 * @param {string[][]} table  isi CSV termasuk baris header
 * @param {string} fileName
 */
function importMasterTarget(table, fileName, nonce) {
  checkDialogNonce_(nonce);
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) throw new Error('Sedang ada proses lain. Coba lagi sebentar.');
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var branches = loadBranches_(ss);
    var parsed = parseMasterTarget_(table, branches);
    if (parsed.errors.length) {
      var shown = parsed.errors.slice(0, 20).join('\n');
      var more = parsed.errors.length > 20 ? '\n… dan ' + (parsed.errors.length - 20) + ' error lainnya.' : '';
      throw new Error('Import dibatalkan, tidak ada data yang diubah.\n\n' + shown + more);
    }

    var monthly = ensureTargetSheet_(ss, TARGET_CONFIG.MONTHLY, branches);
    var weekly = ensureTargetSheet_(ss, TARGET_CONFIG.WEEKLY, branches);

    var mRows = [];
    var wRows = [];
    parsed.records.forEach(function (r) {
      mRows.push({ key: keyOf_([r.month, r.branch]), values: [r.ay, r.month, r.branch, r.monthly] });
      r.weeks.forEach(function (w) {
        wRows.push({
          key: keyOf_([r.month, w.week, r.branch]),
          values: [r.ay, r.month, w.week, isoToSheetDate_(w.start), isoToSheetDate_(w.end), r.branch, w.target]
        });
      });
    });

    var mRes = upsertTargetRows_(monthly, TARGET_CONFIG.MONTHLY, mRows, function (v) { return keyOf_([v[1], v[2]]); },
      [{ column: 2, ascending: true }, { column: 3, ascending: true }]);
    var wRes = upsertTargetRows_(weekly, TARGET_CONFIG.WEEKLY, wRows, function (v) { return keyOf_([v[1], v[2], v[5]]); },
      [{ column: 2, ascending: true }, { column: 3, ascending: true }, { column: 6, ascending: true }]);

    var months = {};
    parsed.records.forEach(function (r) { months[r.month] = true; });
    recordImport_('target', { file: fileName || '', rows: parsed.records.length, months: Object.keys(months).sort() });
    return {
      fileName: fileName || '',
      records: parsed.records.length,
      months: Object.keys(months).sort(),
      monthly: mRes,
      weekly: wRes
    };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Parsing & validasi (pure, tanpa akses Spreadsheet)                  */
/* ------------------------------------------------------------------ */

/**
 * @param {string[][]} table   CSV termasuk header
 * @param {string[]} branches  daftar Cluster valid
 * @return {{records:Array, errors:string[]}}
 */
function parseMasterTarget_(table, branches) {
  var errors = [];
  var records = [];
  if (!table || table.length < 2) return { records: records, errors: ['File tidak berisi data.'] };

  var header = table[0].map(function (h) { return String(h).replace(/^﻿/, '').trim().toLowerCase(); });
  var idx = MASTER_HEADERS.map(function (h) { return header.indexOf(h.toLowerCase()); });
  var missing = MASTER_HEADERS.filter(function (h, i) { return idx[i] < 0; });
  if (missing.length) {
    return { records: records, errors: ['Kolom tidak ditemukan: ' + missing.join(', ') +
      '.\nHeader yang dibutuhkan: ' + MASTER_HEADERS.join(' | ')] };
  }

  var branchMap = {};
  branches.forEach(function (b) { branchMap[b.toLowerCase()] = b; });
  var seen = {};

  for (var r = 1; r < table.length; r++) {
    var row = table[r];
    var line = r + 1;
    var cell = function (i) { var v = row[idx[i]]; return v === undefined || v === null ? '' : String(v).trim(); };
    if (row.every(function (v) { return String(v).trim() === ''; })) continue; // baris kosong

    var rowErr = [];
    var branchIn = cell(0);
    var branch = branchMap[branchIn.toLowerCase()];
    if (!branchIn) rowErr.push('Branch kosong');
    else if (!branch) rowErr.push('Branch "' + branchIn + '" tidak ada di data transaksi');

    var month = parseMasterMonth_(cell(1));
    if (!month) rowErr.push('Bulan "' + cell(1) + '" tidak valid (pakai format yyyy-mm, mis. 2026-12)');

    var monthlyTarget = parseMasterNumber_(cell(2));
    if (monthlyTarget === null) rowErr.push('Target Bulanan "' + cell(2) + '" bukan angka');

    var weeks = [];
    if (month) {
      var cal = weeksOfMonth_(month);
      var sum = 0;
      for (var w = 1; w <= 5; w++) {
        var raw = cell(2 + w);
        if (w <= cal.length) {
          var n = parseMasterNumber_(raw);
          if (n === null) {
            rowErr.push('Target W' + w + ' ' + (raw ? '"' + raw + '" bukan angka' : 'kosong') +
              ' (' + month + ' punya ' + cal.length + ' minggu)');
          } else {
            sum += n;
            weeks.push({ week: w, start: cal[w - 1].start, end: cal[w - 1].end, target: n });
          }
        } else if (raw !== '') {
          rowErr.push('Target W' + w + ' harus kosong karena ' + month + ' hanya punya ' + cal.length + ' minggu');
        }
      }
      if (monthlyTarget !== null && weeks.length === cal.length && Math.abs(sum - monthlyTarget) > 0.5) {
        rowErr.push('Total W1–W' + cal.length + ' = ' + fmtNum_(sum) + ' tidak sama dengan Target Bulanan ' +
          fmtNum_(monthlyTarget) + ' (selisih ' + fmtNum_(sum - monthlyTarget) + ')');
      }
    }

    if (branch && month) {
      var k = keyOf_([month, branch]);
      if (seen[k]) rowErr.push('Duplikat: ' + branch + ' ' + month + ' sudah ada di baris ' + seen[k]);
      else seen[k] = line;
    }

    if (rowErr.length) {
      errors.push('Baris ' + line + (branchIn ? ' (' + branchIn + ')' : '') + ': ' + rowErr.join('; '));
    } else {
      records.push({ branch: branch, month: month, ay: academicYearOfMonth_(month), monthly: monthlyTarget, weeks: weeks });
    }
  }
  if (!records.length && !errors.length) errors.push('File tidak berisi data.');
  return { records: records, errors: errors };
}

/** "2026-12" / "2026-1" / "Dec 2026" / "Des 2026" / "December 2026" -> "2026-12", atau null. */
function parseMasterMonth_(text) {
  var t = String(text).trim();
  var m = t.match(/^(\d{4})-(\d{1,2})$/);
  if (m) {
    var mm = Number(m[2]);
    return mm >= 1 && mm <= 12 ? m[1] + '-' + pad2_(mm) : null;
  }
  m = t.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    var mi = monthNameIndex_(m[1]); // WebApp.gs (mendukung nama bulan Inggris & Indonesia)
    return mi >= 0 ? m[2] + '-' + pad2_(mi + 1) : null;
  }
  return null;
}

/** Angka polos; juga menerima "Rp 625.000.000" atau "625,000,000". Kosong/tidak valid -> null. */
function parseMasterNumber_(text) {
  var t = String(text).replace(/rp/i, '').replace(/\s/g, '');
  if (t === '') return null;
  if (/^\d+(\.\d+)?$/.test(t) && !/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t);
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
  if (/^\d{1,3}(,\d{3})+$/.test(t)) return Number(t.replace(/,/g, ''));
  return null;
}

/* ------------------------------------------------------------------ */
/* Penulisan                                                           */
/* ------------------------------------------------------------------ */

/**
 * Upsert baris ke sheet target. Kolom harus berurutan sesuai spec.headers mulai kolom A.
 * @param {Array<{key:string, values:Array}>} rows
 * @return {{inserted:number, updated:number}}
 */
function upsertTargetRows_(sheet, spec, rows, keyFn, sortSpec) {
  var n = spec.headers.length;
  var header = sheet.getRange(1, 1, 1, n).getDisplayValues()[0];
  for (var c = 0; c < n; c++) {
    if (String(header[c]).trim().toLowerCase() !== spec.headers[c].toLowerCase()) {
      throw new Error('Header sheet "' + spec.sheet + '" kolom ' + (c + 1) + ' adalah "' + header[c] +
        '", seharusnya "' + spec.headers[c] + '". Susun ulang kolom sesuai urutan: ' + spec.headers.join(', '));
    }
  }

  var lastRow = sheet.getLastRow();
  var data = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, n).getValues() : [];
  var display = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, n).getDisplayValues() : [];
  var tz = sheet.getParent().getSpreadsheetTimeZone();
  var pos = {};
  display.forEach(function (d, i) {
    // Kolom Bulan bisa berupa tanggal bila sebelumnya diubah Sheets -> normalisasi.
    var v = d.slice();
    v[1] = toMonthText_(data[i][1], tz);
    pos[keyFn(v)] = i;
  });

  var inserted = 0;
  var updated = 0;
  rows.forEach(function (r) {
    if (Object.prototype.hasOwnProperty.call(pos, r.key)) {
      data[pos[r.key]] = r.values;
      updated++;
    } else {
      pos[r.key] = data.length;
      data.push(r.values);
      inserted++;
    }
  });
  if (!data.length) return { inserted: 0, updated: 0 };

  var needed = data.length + 1;
  if (sheet.getMaxRows() < needed) sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows());

  // Format kolom dulu (teks untuk Academic Year/Bulan/Cluster agar tidak diubah jadi tanggal).
  spec.formats.forEach(function (f, i) {
    sheet.getRange(2, i + 1, data.length, 1).setNumberFormat(f);
  });
  // Kolom Bulan yang masih berupa Date dari sheet -> teks yyyy-mm.
  data.forEach(function (v) { v[1] = toMonthText_(v[1], tz); });
  sheet.getRange(2, 1, data.length, n).setValues(data);
  // Urutkan seluruh lebar baris agar kolom tambahan di kanan (jika ada) ikut berpindah.
  if (sortSpec) sheet.getRange(2, 1, data.length, Math.max(n, sheet.getLastColumn())).sort(sortSpec);
  return { inserted: inserted, updated: updated };
}
