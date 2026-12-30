/**
 * Login dashboard dengan kode email + hak akses branch per pengguna (tab "User Access").
 *
 * Alur:
 *   1. Pengguna mengetik email -> requestLoginCode(). Jika email terdaftar & aktif di "User Access",
 *      kode 6 digit dikirim ke email tsb (dari akun pemilik script, berlaku 10 menit).
 *      Jika tidak terdaftar -> "Akses ditolak" beserta email yang dipakai.
 *   2. Pengguna memasukkan kode -> verifyLoginCode() -> token sesi disimpan di browser pengguna.
 *   3. Setiap permintaan data membawa token (filters._token). Server memeriksa sesi dan membaca ulang
 *      hak akses dari "User Access" (pencabutan akses langsung berlaku), lalu menyaring data per branch.
 *
 * Sesi: sliding 30 hari tanpa batas maksimum — setiap kali dashboard dipakai masa berlaku dihitung ulang
 * 30 hari. Kedaluwarsa hanya bila tidak dipakai 30 hari berturut-turut, atau pengguna menekan Keluar.
 *
 * Tab "User Access": Email | Akses | Nama | Aktif | Peran
 *   Akses: ALL, nama Region, atau nama Branch (Cluster); satu email boleh banyak baris.
 *   Aktif: FALSE = akses dicabut (kosong dianggap aktif).
 *   Peran: Admin atau Viewer (kosong = Viewer). Admin melihat bagian admin di halaman Settings.
 *          Bila kolom Peran belum ada, pengguna dengan Akses ALL dianggap Admin.
 */

var AUTH_CONFIG = {
  ACCESS_SHEET: 'User Access',
  CODE_TTL_SECONDS: 600,        // kode berlaku 10 menit
  CODE_MAX_ATTEMPTS: 5,         // salah 5x -> kode hangus, minta kode baru
  RESEND_COOLDOWN_SECONDS: 60,  // jeda minimal kirim ulang kode
  SESSION_IDLE_DAYS: 30,        // sliding: kedaluwarsa bila tidak dipakai 30 hari
  SESSION_TOUCH_SECONDS: 3600,  // perpanjangan sesi ditulis paling sering 1x per jam
  ACCESS_CACHE_SECONDS: 60,
  LOGIN_LOG_SHEET: 'Login Log',  // akses pertama per pengguna per hari (kosongkan untuk mematikan)
  MAIL_SENDER_NAME: 'Jawa Timur Dashboard'
};

/** Akses pengguna untuk eksekusi ini (null = dijalankan langsung oleh pemilik dari editor/menu). */
var ACCESS_ = null;

/* ------------------------------------------------------------------ */
/* Fungsi yang dipanggil dari Dashboard.html                           */
/* ------------------------------------------------------------------ */

/** Langkah 1: kirim kode login ke email (bila terdaftar). */
function requestLoginCode(email) {
  email = normalizeEmail_(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, reason: 'INVALID_EMAIL', email: email };
  var access = loadAccess_(email);
  if (!access) return { ok: false, reason: 'DENIED', email: email };

  var cache = CacheService.getScriptCache();
  var coolKey = 'otp-cool:' + hash_(email);
  if (cache.get(coolKey)) return { ok: false, reason: 'COOLDOWN', email: email, wait: AUTH_CONFIG.RESEND_COOLDOWN_SECONDS };

  var code = randomCode_();
  cache.put('otp:' + hash_(email), JSON.stringify({ h: hash_(email + ':' + code), n: 0 }), AUTH_CONFIG.CODE_TTL_SECONDS);
  cache.put(coolKey, '1', AUTH_CONFIG.RESEND_COOLDOWN_SECONDS);

  MailApp.sendEmail({
    to: email,
    name: AUTH_CONFIG.MAIL_SENDER_NAME,
    subject: 'Kode login Jawa Timur Dashboard: ' + code,
    body: 'Kode login Anda: ' + code + '\nBerlaku ' + Math.round(AUTH_CONFIG.CODE_TTL_SECONDS / 60) + ' menit.\n\n' +
      'Abaikan email ini jika Anda tidak sedang masuk ke Jawa Timur Dashboard.',
    htmlBody: '<div style="font-family:Arial,sans-serif;max-width:460px;margin:auto;padding:24px;border:1px solid #e3e5e8;border-radius:12px">' +
      '<div style="font-weight:700;font-size:16px;margin-bottom:8px">Jawa Timur Dashboard</div>' +
      '<p style="color:#555;margin:0 0 16px">Gunakan kode berikut untuk masuk:</p>' +
      '<div style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f6f7f9;border-radius:8px;padding:14px;text-align:center">' + code + '</div>' +
      '<p style="color:#555;margin:16px 0 0">Kode berlaku ' + Math.round(AUTH_CONFIG.CODE_TTL_SECONDS / 60) + ' menit. ' +
      'Abaikan email ini jika Anda tidak sedang masuk ke dashboard.</p></div>'
  });
  return { ok: true, email: email, ttlMinutes: Math.round(AUTH_CONFIG.CODE_TTL_SECONDS / 60), cooldown: AUTH_CONFIG.RESEND_COOLDOWN_SECONDS };
}

/** Langkah 2: periksa kode; bila benar buat sesi dan kembalikan token. */
function verifyLoginCode(email, code) {
  email = normalizeEmail_(email);
  code = String(code || '').replace(/\D/g, '');
  var cache = CacheService.getScriptCache();
  var key = 'otp:' + hash_(email);
  var raw = cache.get(key);
  if (!raw) return { ok: false, reason: 'EXPIRED' };
  var otp = JSON.parse(raw);
  if (otp.h !== hash_(email + ':' + code)) {
    otp.n++;
    if (otp.n >= AUTH_CONFIG.CODE_MAX_ATTEMPTS) { cache.remove(key); return { ok: false, reason: 'TOO_MANY' }; }
    cache.put(key, JSON.stringify(otp), AUTH_CONFIG.CODE_TTL_SECONDS);
    return { ok: false, reason: 'WRONG', left: AUTH_CONFIG.CODE_MAX_ATTEMPTS - otp.n };
  }
  cache.remove(key);
  var access = loadAccess_(email);
  if (!access) return { ok: false, reason: 'DENIED', email: email };

  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('sess:' + hash_(token), JSON.stringify({ e: email, t: Date.now() }));
  purgeExpiredSessions_(props);
  logDailyAccess_(email, access, 'Kode OTP');
  return { ok: true, token: token, user: userInfo_(email, access) };
}

/** Cek sesi yang tersimpan di browser saat dashboard dibuka. */
function getSession(token) {
  try {
    var s = checkSession_(token);
    logDailyAccess_(s.email, s.access, 'Sesi tersimpan');
    return { ok: true, user: userInfo_(s.email, s.access) };
  } catch (e) {
    return { ok: false, reason: e.reason || 'EXPIRED', email: e.email || '' };
  }
}

/** Keluar: hapus sesi di server. */
function logout(token) {
  if (token) PropertiesService.getScriptProperties().deleteProperty('sess:' + hash_(token));
  return { ok: true };
}

/** Keluar dari semua perangkat: hapus semua sesi milik email pengguna ini (termasuk sesi sekarang). */
function logoutAll(token) {
  var s = checkSession_(token);
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var n = 0;
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess:') !== 0) return;
    try {
      if (normalizeEmail_(JSON.parse(all[k]).e) === s.email) { props.deleteProperty(k); n++; }
    } catch (e) { /* abaikan entri rusak */ }
  });
  return { ok: true, sessions: n };
}

/** Untuk fungsi khusus Admin: cek sesi lalu tolak bila pengguna bukan Admin. */
function requireAdmin_(filters) {
  var access = requireSession_(filters);
  if (!access.admin) throw new Error('Hanya Admin yang dapat membuka bagian ini. Minta pemilik dashboard mengisi kolom Peran = Admin di tab "' + AUTH_CONFIG.ACCESS_SHEET + '".');
  return access;
}

/* ------------------------------------------------------------------ */
/* Pemeriksaan sesi & hak akses (dipakai fungsi data)                  */
/* ------------------------------------------------------------------ */

/** Wajib dipanggil di awal setiap fungsi data. Mengisi ACCESS_ untuk eksekusi ini. */
function requireSession_(filters) {
  var s = checkSession_(filters && filters._token);
  if (filters) delete filters._token;
  ACCESS_ = s.access;
  logDailyAccess_(s.email, s.access, 'Sesi tersimpan'); // dashboard dibiarkan terbuka melewati tengah malam
  return s.access;
}

function checkSession_(token) {
  if (!token) throw authError_('EXPIRED', 'Silakan masuk terlebih dahulu.');
  var props = PropertiesService.getScriptProperties();
  var key = 'sess:' + hash_(token);
  var raw = props.getProperty(key);
  if (!raw) throw authError_('EXPIRED', 'Sesi berakhir. Silakan masuk kembali.');
  var sess = JSON.parse(raw);
  var idleMs = AUTH_CONFIG.SESSION_IDLE_DAYS * 86400000;
  var now = Date.now();
  if (now - sess.t > idleMs) {
    props.deleteProperty(key);
    throw authError_('EXPIRED', 'Sesi berakhir karena tidak dipakai ' + AUTH_CONFIG.SESSION_IDLE_DAYS + ' hari. Silakan masuk kembali.');
  }
  var access = loadAccess_(sess.e);
  if (!access) {
    props.deleteProperty(key);
    throw authError_('DENIED', 'Akses ditolak untuk ' + sess.e + '.', sess.e);
  }
  // Sliding: perpanjang masa berlaku (ditulis paling sering 1x per jam).
  if (now - sess.t > AUTH_CONFIG.SESSION_TOUCH_SECONDS * 1000) {
    sess.t = now;
    props.setProperty(key, JSON.stringify(sess));
  }
  return { email: sess.e, access: access };
}

/* ------------------------------------------------------------------ */
/* Login Log: akses pertama setiap pengguna per hari                   */
/* ------------------------------------------------------------------ */
/*
 * Tab "Login Log": Email | Name | Branch | Date | Time | Cara Masuk (header dicari berdasarkan nama;
 * kolom "Cara Masuk" ditambahkan otomatis di header bila belum ada).
 * - Dicatat sekali per email per hari (zona waktu spreadsheet), baik masuk lewat Kode OTP maupun
 *   membuka dashboard dengan sesi tersimpan.
 * - Penanda "sudah dicatat hari ini" disimpan di Script Properties (llog:<hash email> = yyyy-mm-dd),
 *   dengan cache agar pemanggilan berikutnya di hari yang sama tidak membaca/menulis apa pun.
 * - Gagal mencatat (tab tidak ada, sedang terkunci, dll.) tidak mengganggu dashboard.
 */
function logDailyAccess_(email, access, method) {
  if (!AUTH_CONFIG.LOGIN_LOG_SHEET || !email) return;
  try {
    var cache = CacheService.getScriptCache();
    var tz = cache.get('ss-tz');
    var ss = null;
    if (!tz) {
      ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
      tz = ss.getSpreadsheetTimeZone();
      cache.put('ss-tz', tz, 21600);
    }
    var now = new Date();
    var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    var key = 'llog:' + hash_(email);
    if (cache.get(key) === today) return; // jalur cepat: sudah dicatat hari ini
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty(key) === today) { cache.put(key, today, 21600); return; }

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return;
    try {
      if (props.getProperty(key) === today) { cache.put(key, today, 21600); return; } // dicatat permintaan lain
      ss = ss || SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
      var sheet = ss.getSheetByName(AUTH_CONFIG.LOGIN_LOG_SHEET);
      if (!sheet) return;
      var lastCol = Math.max(sheet.getLastColumn(), 1);
      var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
        .map(function (h) { return String(h).trim().toLowerCase(); });
      var cols = ['email', 'name', 'branch', 'date', 'time', 'cara masuk'];
      var idx = cols.map(function (c) { return header.indexOf(c); });
      if (idx[5] < 0) { // tambahkan header "Cara Masuk" di kolom kosong pertama setelah header terakhir
        var at = header.length;
        while (at > 0 && !header[at - 1]) at--;
        sheet.getRange(1, at + 1).setValue('Cara Masuk');
        header[at] = 'cara masuk';
        idx[5] = at;
      }
      var vals = [email, access.name || '', access.all ? 'ALL' : (access.items || []).join(', '),
                  today, Utilities.formatDate(now, tz, 'HH:mm:ss'), method];
      var width = Math.max.apply(null, idx) + 1;
      var row = [];
      for (var i = 0; i < width; i++) row.push('');
      idx.forEach(function (c, i) { if (c >= 0) row[c] = vals[i]; });
      sheet.getRange(nextLogRow_(sheet, idx[0] >= 0 ? idx[0] + 1 : 1), 1, 1, width).setValues([row]);
      props.setProperty(key, today);
      cache.put(key, today, 21600);
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    // abaikan: pencatatan tidak boleh mengganggu akses dashboard
  }
}

/** Baris kosong berikutnya berdasarkan kolom Email (tabel yang sudah berformat/bergaris tidak dianggap terisi). */
function nextLogRow_(sheet, col) {
  var last = sheet.getLastRow();
  if (last < 2) return 2;
  var v = sheet.getRange(2, col, last - 1, 1).getDisplayValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]).trim()) return i + 3;
  return 2;
}

/** Pesan error diawali "AUTH:<alasan>|" agar dashboard bisa menampilkan layar login / akses ditolak. */
function authError_(reason, msg, email) {
  var e = new Error('AUTH:' + reason + '|' + (email || '') + '|' + msg);
  e.reason = reason;
  e.email = email || '';
  return e;
}

function purgeExpiredSessions_(props) {
  var idleMs = AUTH_CONFIG.SESSION_IDLE_DAYS * 86400000;
  var now = Date.now();
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess:') !== 0) return;
    try { if (now - JSON.parse(all[k]).t > idleMs) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}

/** Baca tab "User Access" (cache singkat) dan kembalikan akses untuk email, atau null. */
function loadAccess_(email) {
  return parseAccess_(accessTable_(), email);
}

/** Isi tab "User Access" (cache 60 detik). */
function accessTable_() {
  var cache = CacheService.getScriptCache();
  var raw = cache.get('access-table');
  if (raw) return JSON.parse(raw);
  var sheet = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID).getSheetByName(AUTH_CONFIG.ACCESS_SHEET);
  if (!sheet) throw new Error('Tab "' + AUTH_CONFIG.ACCESS_SHEET + '" tidak ditemukan.');
  var values = sheet.getDataRange().getDisplayValues();
  try { cache.put('access-table', JSON.stringify(values), AUTH_CONFIG.ACCESS_CACHE_SECONDS); } catch (e) { /* terlalu besar: tanpa cache */ }
  return values;
}

/**
 * Nama pengguna dashboard (kolom Nama di User Access, semua baris termasuk yang tidak aktif) sebagai kunci agentKey_.
 * Dipakai untuk menyembunyikan pengguna dashboard (mis. manajer/leader) dari daftar agent.
 */
function accessNameKeys_() {
  var out = {};
  var values;
  try { values = accessTable_(); } catch (e) { return out; }
  if (!values || values.length < 2) return out;
  var cn = values[0].map(function (h) { return String(h).trim().toLowerCase(); }).indexOf('nama');
  if (cn < 0) return out;
  for (var i = 1; i < values.length; i++) {
    var k = agentKey_(values[i][cn]); // AllTime.gs
    if (k) out[k] = true;
  }
  return out;
}

/**
 * Pure: isi tab User Access -> akses untuk satu email.
 * @return {{all:boolean, keys:Object, name:string, label:string}|null}
 */
function parseAccess_(values, email) {
  if (!values || values.length < 2) return null;
  var header = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var ce = header.indexOf('email'), ca = header.indexOf('akses'), cn = header.indexOf('nama'), cx = header.indexOf('aktif');
  var cp = header.indexOf('peran');
  if (ce < 0 || ca < 0) throw new Error('Tab "' + AUTH_CONFIG.ACCESS_SHEET + '" harus punya kolom Email dan Akses.');
  var target = normalizeEmail_(email);
  var acc = { all: false, keys: {}, name: '', items: [] };
  var found = false;
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (normalizeEmail_(r[ce]) !== target) continue;
    var active = cx < 0 ? '' : String(r[cx]).trim().toLowerCase();
    if (active === 'false' || active === 'tidak' || active === 'no' || active === '0') continue;
    var a = String(r[ca]).trim();
    if (!a) continue;
    found = true;
    if (!acc.name && cn >= 0) acc.name = String(r[cn]).trim();
    if (cp >= 0 && String(r[cp]).trim().toLowerCase() === 'admin') acc.admin = true;
    if (a.toLowerCase() === 'all') acc.all = true;
    acc.keys[a.toLowerCase()] = true;
    acc.items.push(a);
  }
  if (!found) return null;
  acc.label = acc.all ? 'Semua branch' : acc.items.join(', ');
  if (cp < 0) acc.admin = acc.all; // kolom Peran belum ada: Akses ALL = Admin
  acc.admin = !!acc.admin;
  acc.roleFromColumn = cp >= 0;
  return acc;
}

/** Apakah branch (dengan region-nya) boleh dilihat pada eksekusi ini. */
function allowsBranch_(branch, region) {
  if (!ACCESS_ || ACCESS_.all) return true;
  return !!(ACCESS_.keys[String(branch || '').trim().toLowerCase()] ||
            ACCESS_.keys[String(region || '').trim().toLowerCase()]);
}

/** Saring tabel target sesuai akses (region target dari peta Cluster -> Region). */
function filterTargetsByAccess_(targets, regionMap) {
  if (!targets || !ACCESS_ || ACCESS_.all) return targets;
  function ok(t) { return allowsBranch_(t.branch, regionMap[t.branch]); }
  return {
    annual: targets.annual.filter(ok),
    monthly: targets.monthly.filter(ok),
    weekly: targets.weekly.filter(ok),
    missingSheets: targets.missingSheets
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function normalizeEmail_(v) { return String(v || '').trim().toLowerCase(); }

function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s)));
}

function randomCode_() {
  // 6 digit dari UUID acak (crypto-secure di sisi Google).
  var hex = Utilities.getUuid().replace(/-/g, '').substring(0, 12);
  var n = parseInt(hex, 16) % 1000000;
  return ('000000' + n).slice(-6);
}

function userInfo_(email, access) {
  return { email: email, name: access.name || '', label: access.label || '', role: access.admin ? 'Admin' : 'Viewer', admin: !!access.admin };
}

/** Jalankan sekali dari editor untuk memberi izin kirim email (MailApp) ke script. */
function authorizeOnce() {
  Logger.log('Sisa kuota email hari ini: ' + MailApp.getRemainingDailyQuota());
}
