/**
 * API data untuk web app dashboard (project terpisah "apps-script-ui").
 *
 * Arsitektur:
 *   - Web app TAMPILAN (apps-script-ui, Execute as: User accessing) mengenali email pengguna dari akun
 *     Google mana pun dan meneruskan setiap permintaan data ke sini bersama token login pengguna.
 *   - Web app DATA ini (project spreadsheet, Execute as: Me, Who has access: Anyone) memverifikasi token
 *     itu ke Google (email tidak bisa dipalsukan), mencocokkannya dengan tab "User Access", lalu hanya
 *     mengembalikan data branch yang diizinkan. Pengguna tidak perlu (dan tidak boleh) diberi akses ke
 *     spreadsheet.
 *
 * Tab "User Access": Email | Akses | Nama | Aktif
 *   - Akses: ALL (semua branch), nama Region (semua branch di region tsb), atau nama Branch (Cluster).
 *     Satu email boleh punya banyak baris.
 *   - Aktif: FALSE = akses dicabut. Kosong dianggap aktif.
 */

var API_CONFIG = {
  ACCESS_SHEET: 'User Access',
  TOKEN_CACHE_SECONDS: 300,
  ACCESS_CACHE_SECONDS: 60
};

/** Akses pengguna untuk permintaan yang sedang diproses (null = pemanggilan langsung oleh pemilik). */
var ACCESS_ = null;

var API_FUNCTIONS = {
  getDashboardData: function (a) { return getDashboardData(a); },
  getTargetData: function (a) { return getTargetData(a); },
  getStudentData: function (a) { return getStudentData(a); },
  getAgentData: function (a) { return getAgentData(a); }
};

function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var email = verifyToken_(req.token);
    var access = loadAccess_(email);
    if (req.fn === 'whoami') {
      out = { ok: true, data: {
        email: email,
        allowed: !!access,
        name: access ? access.name : '',
        label: access ? access.label : ''
      } };
    } else {
      if (!access) throw accessError_('Akses ditolak untuk ' + email + '.');
      var fn = API_FUNCTIONS[req.fn];
      if (!fn) throw new Error('Fungsi tidak dikenal: ' + req.fn);
      ACCESS_ = access;
      out = { ok: true, data: fn(req.args || {}) };
    }
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err), code: (err && err.code) || '' };
  } finally {
    ACCESS_ = null;
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function accessError_(msg) {
  var e = new Error(msg);
  e.code = 'ACCESS_DENIED';
  return e;
}

/** Verifikasi token OAuth pengguna ke Google; kembalikan email terverifikasi. */
function verifyToken_(token) {
  if (!token) throw accessError_('Sesi login tidak ditemukan. Muat ulang halaman.');
  var key = 'tok:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var cache = CacheService.getScriptCache();
  var cached = cache.get(key);
  if (cached) return cached;
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw accessError_('Sesi login tidak valid atau kedaluwarsa. Muat ulang halaman.');
  var info = JSON.parse(res.getContentText());
  var email = String(info.email || '').trim().toLowerCase();
  var verified = info.email_verified === true || info.email_verified === 'true';
  if (!email || !verified) throw accessError_('Email akun Google tidak dapat diverifikasi.');
  var ttl = Math.min(API_CONFIG.TOKEN_CACHE_SECONDS, Math.max(1, Number(info.expires_in) || 0));
  cache.put(key, email, ttl);
  return email;
}

/** Baca tab "User Access" (di-cache singkat) dan kembalikan akses untuk email, atau null. */
function loadAccess_(email) {
  var cache = CacheService.getScriptCache();
  var raw = cache.get('access-table');
  var values;
  if (raw) {
    values = JSON.parse(raw);
  } else {
    var sheet = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID).getSheetByName(API_CONFIG.ACCESS_SHEET);
    if (!sheet) throw new Error('Tab "' + API_CONFIG.ACCESS_SHEET + '" tidak ditemukan.');
    values = sheet.getDataRange().getDisplayValues();
    try { cache.put('access-table', JSON.stringify(values), API_CONFIG.ACCESS_CACHE_SECONDS); } catch (e) { /* terlalu besar: abaikan cache */ }
  }
  return parseAccess_(values, email);
}

/**
 * Pure: ubah isi tab User Access menjadi akses untuk satu email.
 * @return {{all:boolean, keys:Object, name:string, label:string}|null}
 */
function parseAccess_(values, email) {
  if (!values || values.length < 2) return null;
  var header = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var ce = header.indexOf('email'), ca = header.indexOf('akses'), cn = header.indexOf('nama'), cx = header.indexOf('aktif');
  if (ce < 0 || ca < 0) throw new Error('Tab "' + API_CONFIG.ACCESS_SHEET + '" harus punya kolom Email dan Akses.');
  var target = String(email || '').trim().toLowerCase();
  var acc = { all: false, keys: {}, name: '', items: [] };
  var found = false;
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (String(r[ce]).trim().toLowerCase() !== target) continue;
    var active = cx < 0 ? '' : String(r[cx]).trim().toLowerCase();
    if (active === 'false' || active === 'tidak' || active === 'no' || active === '0') continue;
    var a = String(r[ca]).trim();
    if (!a) continue;
    found = true;
    if (!acc.name && cn >= 0) acc.name = String(r[cn]).trim();
    if (a.toLowerCase() === 'all') acc.all = true;
    acc.keys[a.toLowerCase()] = true;
    acc.items.push(a);
  }
  if (!found) return null;
  acc.label = acc.all ? 'Semua branch' : acc.items.join(', ');
  return acc;
}

/** Apakah branch (dengan region-nya) boleh dilihat pada permintaan ini. */
function allowsBranch_(branch, region) {
  if (!ACCESS_ || ACCESS_.all) return true;
  return !!(ACCESS_.keys[String(branch || '').trim().toLowerCase()] ||
            ACCESS_.keys[String(region || '').trim().toLowerCase()]);
}

/** Saring tabel target sesuai akses (region target diambil dari peta Cluster -> Region). */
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
