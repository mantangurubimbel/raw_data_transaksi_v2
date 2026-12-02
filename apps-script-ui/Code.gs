/**
 * Web app TAMPILAN Jawa Timur Dashboard (project Apps Script terpisah, berdiri sendiri).
 *
 * Deploy: Web app · Execute as: User accessing the web app · Who has access: Anyone with Google account.
 * - Pengguna login dengan akun Google apa pun (ruangguru.com, ruangguru.id, brainacademy.id, gmail.com, ...).
 * - Project ini TIDAK membaca spreadsheet. Setiap permintaan data diteruskan ke web app DATA
 *   (project spreadsheet, Api.gs) bersama token login pengguna; di sana email diverifikasi ke Google dan
 *   dicocokkan dengan tab "User Access" sehingga pengguna hanya menerima data branch yang diizinkan.
 * - Izin yang diminta ke pengguna hanya: melihat alamat email & menghubungi layanan eksternal (web app data).
 */

var UI_CONFIG = {
  // URL deployment web app DATA (project spreadsheet), diakhiri /exec.
  DATA_API_URL: 'PASTE_URL_WEB_APP_DATA_DI_SINI'
};

function doGet() {
  // Pastikan pengguna sudah memberi semua izin (lihat email + hubungi web app data).
  // Bila belum, tampilkan tombol menuju layar persetujuan Google, bukan pesan error.
  var auth = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
  if (auth.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) {
    return authPage_(auth.getAuthorizationUrl());
  }
  var who;
  try {
    who = callApi_('whoami', {});
  } catch (e) {
    var msg = String((e && e.message) || e);
    if (/permission|izin|authoriz/i.test(msg)) return authPage_(auth.getAuthorizationUrl(), msg);
    return messagePage_('Tidak dapat terhubung ke layanan data', msg);
  }
  if (!who.allowed) {
    var t = HtmlService.createTemplateFromFile('AccessDenied');
    t.email = who.email || currentEmail_();
    t.switchUrl = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(ScriptApp.getService().getUrl());
    return t.evaluate().setTitle('Akses ditolak · Jawa Timur Dashboard')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  var page = HtmlService.createTemplateFromFile('Dashboard');
  page.user = { email: who.email, name: who.name || '', label: who.label || '' };
  page.switchUrl = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(ScriptApp.getService().getUrl());
  return page.evaluate().setTitle('Jawa Timur Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---- Dipanggil dari Dashboard.html lewat google.script.run (nama sama seperti sebelumnya) ---- */
function getDashboardData(filters) { return callApi_('getDashboardData', filters || {}); }
function getTargetData(filters) { return callApi_('getTargetData', filters || {}); }
function getStudentData(filters) { return callApi_('getStudentData', filters || {}); }
function getAgentData(filters) { return callApi_('getAgentData', filters || {}); }

/** Teruskan permintaan ke web app data dengan token login pengguna. */
function callApi_(fn, args) {
  if (!/^https:\/\/script\.google\.com\//.test(UI_CONFIG.DATA_API_URL)) {
    throw new Error('UI_CONFIG.DATA_API_URL belum diisi dengan URL web app data.');
  }
  var res = UrlFetchApp.fetch(UI_CONFIG.DATA_API_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ token: ScriptApp.getOAuthToken(), fn: fn, args: args }),
    muteHttpExceptions: true,
    followRedirects: true
  });
  var text = res.getContentText();
  var json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error('Respons layanan data tidak valid (HTTP ' + res.getResponseCode() + '). Periksa pengaturan deployment web app data.');
  }
  if (!json.ok) throw new Error(json.error || 'Permintaan data gagal.');
  return json.data;
}

/** Halaman permintaan izin: tombol membuka layar persetujuan Google, lalu pengguna memuat ulang. */
function authPage_(authUrl, detail) {
  var t = HtmlService.createTemplateFromFile('Authorize');
  t.authUrl = authUrl || '';
  t.appUrl = ScriptApp.getService().getUrl();
  t.detail = detail || '';
  return t.evaluate().setTitle('Izin diperlukan · Jawa Timur Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function currentEmail_() {
  try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}

function messagePage_(title, msg) {
  var safe = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  return HtmlService.createHtmlOutput(
    '<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:60px auto;padding:0 16px;line-height:1.6">' +
    '<h2>' + safe(title) + '</h2><p>' + safe(msg) + '</p></div>').setTitle('Jawa Timur Dashboard');
}
