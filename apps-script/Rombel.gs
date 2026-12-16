/**
 * Rombel Berjalan (Student Growth).
 *
 * Sumber: tab "Rombel <AY>" (mis. "Rombel 26/27"), dicari menurut Academic Year terpilih.
 *   Kolom (dicari berdasarkan nama header): Branch | Rombel | Status Rombel | Rombel Serial | Grade | Siswa Aktual | Regional
 * - Hanya rombel dengan Status Rombel = OPENED (jika kolom itu ada).
 * - Disaring hak akses (Auth.gs) dan filter Region.
 * - Status prioritas: P0 = Siswa Aktual < 10, P1 = 10–14, selain itu kosong.
 */

var ROMBEL_CONFIG = {
  SHEET_PREFIX: 'Rombel ',
  OPEN_STATUS: 'OPENED',
  P0_BELOW: 10, // P0: siswa < 10
  P1_BELOW: 15, // P1: 10 <= siswa < 15
  HEADERS: {
    branch: 'Branch',
    rombel: 'Rombel',
    status: 'Status Rombel',
    serial: 'Rombel Serial',
    grade: 'Grade',
    students: 'Siswa Aktual',
    region: 'Regional'
  },
  REQUIRED: ['branch', 'rombel', 'grade', 'students']
};

/** Dipanggil dari Dashboard.html. filters: {academicYear, region} */
function getRombelData(filters) {
  requireSession_(filters); // Auth.gs
  filters = filters || {};
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var ay = String(filters.academicYear || '').trim();
  if (!ay) ay = defaultAcademicYear_(todayIso_(ss), {});
  var name = ROMBEL_CONFIG.SHEET_PREFIX + ay;
  var sheet = ss.getSheetByName(name);
  if (!sheet) return { academicYear: ay, sheet: name, missing: true, rows: [] };
  var lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  if (lastRow < 2) return { academicYear: ay, sheet: name, rows: [] };
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var col = {};
  Object.keys(ROMBEL_CONFIG.HEADERS).forEach(function (k) { col[k] = header.indexOf(ROMBEL_CONFIG.HEADERS[k].toLowerCase()); });
  var missing = ROMBEL_CONFIG.REQUIRED.filter(function (k) { return col[k] < 0; })
    .map(function (k) { return ROMBEL_CONFIG.HEADERS[k]; });
  if (missing.length) throw new Error('Kolom tidak ditemukan di "' + name + '": ' + missing.join(', '));
  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  return buildRombel_(values, col, readRegionMap_(ss), filters.region || '', ay, name);
}

function buildRombel_(values, col, regionOf, rg, ay, sheetName) {
  var rows = [], closed = 0;
  values.forEach(function (v) {
    var branch = String(v[col.branch] || '').trim();
    var rombel = String(v[col.rombel] || '').trim();
    if (!branch || !rombel) return;
    if (col.status >= 0 && String(v[col.status] || '').trim().toUpperCase() !== ROMBEL_CONFIG.OPEN_STATUS) { closed++; return; }
    var region = regionOf[branch] || (col.region >= 0 ? String(v[col.region] || '').trim() : '');
    if (!allowsBranch_(branch, region)) return;
    if (rg && region !== rg) return;
    var n = Number(v[col.students]);
    if (!isFinite(n)) n = 0;
    rows.push({
      branch: branch,
      region: region,
      rombel: rombel,
      grade: String(v[col.grade] || '').trim(),
      serial: col.serial >= 0 ? String(v[col.serial] || '').trim() : '',
      students: n,
      priority: n < ROMBEL_CONFIG.P0_BELOW ? 'P0' : n < ROMBEL_CONFIG.P1_BELOW ? 'P1' : ''
    });
  });
  return {
    academicYear: ay,
    sheet: sheetName,
    region: rg,
    thresholds: { p0Below: ROMBEL_CONFIG.P0_BELOW, p1Below: ROMBEL_CONFIG.P1_BELOW },
    skippedNotOpened: closed,
    rows: rows
  };
}
