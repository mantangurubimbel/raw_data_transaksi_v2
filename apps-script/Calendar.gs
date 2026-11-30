/**
 * Kalender minggu & Academic Year (dipakai bersama oleh Target.gs dan WebApp.gs).
 *
 * Aturan minggu:
 *   - Satu minggu = Senin s/d Minggu.
 *   - Minggu masuk ke bulan tempat hari KAMIS-nya berada
 *     (= bulan yang memiliki minimal 4 hari dari minggu tersebut).
 *   - Week 1 = minggu pertama yang hari Kamisnya jatuh di bulan itu.
 *   Contoh: 30 Nov – 6 Des 2026 (Kamis 3 Des) = Desember Week 1.
 *
 * Academic Year: Juli s/d Juni berdasarkan bulan minggu tersebut.
 *   Contoh: bulan 2026-12 -> "26/27", bulan 2026-06 -> "25/26".
 *
 * Semua tanggal berupa string "yyyy-mm-dd", bulan berupa "yyyy-mm".
 */

var DAY_MS = 86400000;

function isoToUtc_(iso) {
  return Date.UTC(Number(iso.substring(0, 4)), Number(iso.substring(5, 7)) - 1, Number(iso.substring(8, 10)));
}

function utcToIso_(ms) {
  return new Date(ms).toISOString().substring(0, 10);
}

function addDays_(iso, n) {
  return utcToIso_(isoToUtc_(iso) + n * DAY_MS);
}

/** Senin dari minggu yang memuat tanggal iso. */
function weekMonday_(iso) {
  var ms = isoToUtc_(iso);
  var dow = new Date(ms).getUTCDay(); // 0 = Minggu
  var back = (dow + 6) % 7;           // jumlah hari sejak Senin
  return utcToIso_(ms - back * DAY_MS);
}

/** Senin dari Week 1 sebuah bulan "yyyy-mm". */
function firstMondayOfMonth_(monthKey) {
  var first = monthKey + '-01';
  var dow = new Date(isoToUtc_(first)).getUTCDay();
  var toThursday = (4 - dow + 7) % 7;      // Kamis pertama di bulan itu
  return addDays_(first, toThursday - 3);  // Senin di minggu Kamis tersebut
}

/** Info minggu untuk sebuah tanggal: { month, week, start, end }. */
function weekInfo_(iso) {
  var start = weekMonday_(iso);
  var month = addDays_(start, 3).substring(0, 7);
  var week = Math.round((isoToUtc_(start) - isoToUtc_(firstMondayOfMonth_(month))) / (7 * DAY_MS)) + 1;
  return { month: month, week: week, start: start, end: addDays_(start, 6) };
}

/** Semua minggu dalam bulan "yyyy-mm": [{ week, start, end }] (4 atau 5 minggu). */
function weeksOfMonth_(monthKey) {
  var weeks = [];
  var start = firstMondayOfMonth_(monthKey);
  while (addDays_(start, 3).substring(0, 7) === monthKey) {
    weeks.push({ week: weeks.length + 1, start: start, end: addDays_(start, 6) });
    start = addDays_(start, 7);
  }
  return weeks;
}

/** Rentang tanggal sebuah bulan berbasis minggu: { start, end }. */
function monthRange_(monthKey) {
  var w = weeksOfMonth_(monthKey);
  return { start: w[0].start, end: w[w.length - 1].end };
}

/** "2026-12" -> "26/27"; "2026-06" -> "25/26". */
function academicYearOfMonth_(monthKey) {
  var y = Number(monthKey.substring(0, 4));
  var m = Number(monthKey.substring(5, 7));
  var start = m >= 7 ? y : y - 1;
  return pad2_(start % 100) + '/' + pad2_((start + 1) % 100);
}

/** "26/27" -> ["2026-07", ..., "2027-06"]; format tidak dikenal -> []. */
function monthsOfAcademicYear_(ay) {
  var m = String(ay).trim().match(/^(\d{2}|\d{4})\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return [];
  var start = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  var out = [];
  for (var i = 0; i < 12; i++) {
    var mm = 7 + i;
    var y = start + (mm > 12 ? 1 : 0);
    if (mm > 12) mm -= 12;
    out.push(y + '-' + pad2_(mm));
  }
  return out;
}

/** Rentang tanggal sebuah Academic Year berbasis minggu: { start, end }. */
function academicYearRange_(ay) {
  var months = monthsOfAcademicYear_(ay);
  if (!months.length) return null;
  return { start: monthRange_(months[0]).start, end: monthRange_(months[11]).end };
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}
