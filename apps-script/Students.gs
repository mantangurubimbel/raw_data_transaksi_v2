/**
 * Data siswa (Students Overview & School Partner › By BAC Students).
 *
 * Sumber: tab "Raw User" — 1 baris = 1 siswa BAC per Academic Year.
 *   Kolom (dicari berdasarkan nama header): nis, payment_date, academic_year, User ID,
 *   branch, class, grade, npsn, school_name.
 * Region diambil dari pasangan Cluster -> Region di "[Use] Raw Txn" (branch = Cluster).
 *
 * Definisi:
 *   - Siswa      = User ID unik dalam satu Academic Year.
 *   - Loyal      = User ID juga terdaftar di Academic Year sebelumnya (di branch mana pun).
 *   - Baru       = selain Loyal.
 *   - Retensi    = siswa AY lalu yang terdaftar lagi di AY ini ÷ siswa AY lalu.
 *   - Kelas "12 SMA" dan Gapyear (kolom class mengandung "gap") digabung jadi satu kelas: "12 SMA + Gapyear".
 *   - Renewal Leads = siswa AY lalu SELAIN kelas "12 SMA + Gapyear".
 *   - Renew         = Renewal Leads yang terdaftar lagi di AY ini (di branch mana pun).
 *   - Renewal Rate  = Renew ÷ Renewal Leads. Dikelompokkan menurut branch siswa di AY lalu.
 *   - Periode sama tahun lalu: payment_date digeser 1 tahun (seperti perbandingan revenue).
 */

var STUDENT_CONFIG = {
  SHEET: 'Raw User',
  HEADERS: {
    date: 'payment_date',
    academicYear: 'academic_year',
    user: 'User ID',
    branch: 'branch',
    cls: 'class',
    grade: 'grade',
    npsn: 'npsn',
    school: 'school_name'
  }
};

/** Kelas gabungan untuk perhitungan: "12 SMA" dan Gapyear dihitung sebagai satu kelas. */
var CLASS_12_GAP = '12 SMA + Gapyear';
function classOf_(cls) {
  var c = String(cls || '').replace(/\s+/g, ' ').trim();
  var k = c.toLowerCase();
  return k === '12 sma' || k.indexOf('gap') >= 0 ? CLASS_12_GAP : c;
}

/** Dipanggil dari Dashboard.html. filters: {academicYear, region, from, to, schoolBranch} */
function getStudentData(filters) {
  requireSession_(filters); // Auth.gs
  var ss = SpreadsheetApp.openById(WEB_CONFIG.SPREADSHEET_ID);
  var tz = ss.getSpreadsheetTimeZone();
  var sheet = ss.getSheetByName(STUDENT_CONFIG.SHEET);
  if (!sheet) throw new Error('Sheet "' + STUDENT_CONFIG.SHEET + '" tidak ditemukan.');
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var col = {};
  var missing = [];
  Object.keys(STUDENT_CONFIG.HEADERS).forEach(function (k) {
    col[k] = header.indexOf(STUDENT_CONFIG.HEADERS[k].toLowerCase());
    if (col[k] < 0) missing.push(STUDENT_CONFIG.HEADERS[k]);
  });
  if (missing.length) throw new Error('Kolom tidak ditemukan di "' + STUDENT_CONFIG.SHEET + '": ' + missing.join(', '));
  var values = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];

  var cache = {};
  var rows = [];
  values.forEach(function (v) {
    var user = String(v[col.user]).trim();
    var ay = String(v[col.academicYear]).trim();
    if (!user || !ay) return;
    rows.push({
      user: user,
      ay: ay,
      date: toIsoDate_(v[col.date], tz, cache),
      branch: String(v[col.branch]).trim(),
      cls: String(v[col.cls]).trim(),
      grade: String(v[col.grade]).trim(),
      npsn: String(v[col.npsn]).trim(),
      school: String(v[col.school]).trim()
    });
  });

  filters = filters || {};
  filters.today = todayIso_(ss);
  var regionMap = readRegionMap_(ss);
  // Hak akses (Api.gs): hitungan hanya untuk branch yang diizinkan. Daftar lengkap tetap dipakai sebagai
  // acuan "terdaftar di AY lalu / terdaftar lagi" (siswa yang pindah branch tetap terhitung loyal/renew).
  var visible = rows.filter(function (r) { return allowsBranch_(r.branch, regionMap[r.branch]); });
  return buildStudents_(visible, regionMap, filters, rows);
}

/** Peta Cluster -> Region dari "[Use] Raw Txn" (hanya 2 kolom yang dibaca). */
function readRegionMap_(ss) {
  var sheet = ss.getSheetByName(WEB_CONFIG.SHEET);
  if (!sheet || sheet.getLastRow() < 2) return {};
  var lastCol = sheet.getLastColumn();
  var header = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(function (h) { return String(h).trim().toLowerCase(); });
  var cb = header.indexOf(WEB_CONFIG.HEADERS.branch.toLowerCase());
  var cr = header.indexOf(WEB_CONFIG.HEADERS.region.toLowerCase());
  if (cb < 0 || cr < 0) return {};
  var n = sheet.getLastRow() - 1;
  var b = sheet.getRange(2, cb + 1, n, 1).getDisplayValues();
  var r = sheet.getRange(2, cr + 1, n, 1).getDisplayValues();
  var map = {};
  for (var i = 0; i < n; i++) {
    var k = String(b[i][0]).trim(), v = String(r[i][0]).trim();
    if (k && v) map[k] = v;
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Agregasi (pure, tanpa akses Spreadsheet)                            */
/* ------------------------------------------------------------------ */

function buildStudents_(rows, regionOf, filters, refRows) {
  refRows = refRows || rows;
  var ayOpts = {};
  var ayMax = {}; // tanggal pendaftaran terakhir per AY
  var maxDate = '';
  var fullSet = {}; // AY -> { user: true } (semua branch, tanpa batas tanggal)
  rows.forEach(function (r) {
    r.region = regionOf[r.branch] || '';
    ayOpts[r.ay] = true;
    if (r.date && r.date > maxDate) maxDate = r.date;
    if (r.date && (!ayMax[r.ay] || r.date > ayMax[r.ay])) ayMax[r.ay] = r.date;
  });
  refRows.forEach(function (r) { (fullSet[r.ay] || (fullSet[r.ay] = {}))[r.user] = true; });
  var ayList = Object.keys(ayOpts).sort();
  var regionOpts = {};
  rows.forEach(function (r) { if (r.region) regionOpts[r.region] = true; });

  var ay = filters.academicYear && ayOpts[filters.academicYear] ? filters.academicYear
    : defaultAcademicYear_(filters.today, ayOpts);
  var ayFallback = !!filters.academicYear && !ayOpts[filters.academicYear];
  var prevAy = previousAcademicYear_(ay);
  var prevPrevAy = previousAcademicYear_(prevAy);
  var rg = filters.region || '';
  var from = filters.from || '';
  // Tanpa filter "Sampai tanggal": batas = pendaftaran terakhir AY tersebut
  // (AY yang sudah selesai dihitung setahun penuh; AY berjalan s/d data terakhir).
  var cutoff = filters.to || ayMax[ay] || maxDate;
  var complete = !filters.to && !!ayMax[ay] && ayMax[ay] < maxDate;
  var prevFrom = from ? shiftYear_(from, -1) : '';
  var prevCutoff = cutoff ? shiftYear_(cutoff, -1) : '';
  var hasPrev = !!ayOpts[prevAy];

  var inRegion = function (r) { return !rg || r.region === rg; };
  var cur = {}, prev = {};
  rows.forEach(function (r) {
    if (!inRegion(r)) return;
    if (r.ay === ay && inRange_(r.date, from, cutoff)) { if (!cur[r.user]) cur[r.user] = r; }
    else if (hasPrev && r.ay === prevAy && inRange_(r.date, prevFrom, prevCutoff)) { if (!prev[r.user]) prev[r.user] = r; }
  });

  var prevFull = fullSet[prevAy] || {};
  var prevPrevFull = fullSet[prevPrevAy] || {};
  function isLoyal(user, refSet) { return Object.prototype.hasOwnProperty.call(refSet, user); }

  // Siswa AY lalu (setahun penuh, region terfilter) untuk retensi.
  var prevFullRegion = {};
  rows.forEach(function (r) { if (r.ay === prevAy && inRegion(r)) prevFullRegion[r.user] = true; });

  var curUsers = Object.keys(cur), prevUsers = Object.keys(prev);
  var curLoyal = curUsers.filter(function (u) { return isLoyal(u, prevFull); }).length;
  var prevLoyal = prevUsers.filter(function (u) { return isLoyal(u, prevPrevFull); }).length;
  var prevFullCount = Object.keys(prevFullRegion).length;
  var returning = Object.keys(prevFullRegion).filter(function (u) { return Object.prototype.hasOwnProperty.call(cur, u); }).length;

  var kpi = {
    students: curUsers.length,
    prevStudents: hasPrev ? prevUsers.length : null,
    loyal: curLoyal,
    newStudents: curUsers.length - curLoyal,
    loyalShare: curUsers.length ? curLoyal / curUsers.length : null,
    prevLoyal: hasPrev ? prevLoyal : null,
    prevNew: hasPrev ? prevUsers.length - prevLoyal : null,
    prevLoyalShare: hasPrev && prevUsers.length ? prevLoyal / prevUsers.length : null,
    retention: prevFullCount ? returning / prevFullCount : null,
    returning: returning,
    prevFullStudents: prevFullCount,
    prevHasHistory: !!ayOpts[prevPrevAy]
  };

  // Pendaftaran per bulan (payment_date), disejajarkan terhadap Juli awal AY.
  var startCur = academicYearStart_(ay), startPrev = academicYearStart_(prevAy);
  function offset(r, start) {
    if (!r.date || start === null) return null;
    return (Number(r.date.substring(0, 4)) - start) * 12 + (Number(r.date.substring(5, 7)) - 1) - 6;
  }
  var mCur = {}, mPrev = {};
  curUsers.forEach(function (u) { var o = offset(cur[u], startCur); if (o !== null) mCur[o] = (mCur[o] || 0) + 1; });
  prevUsers.forEach(function (u) { var o = offset(prev[u], startPrev); if (o !== null) mPrev[o] = (mPrev[o] || 0) + 1; });
  var offs = Object.keys(mCur).concat(Object.keys(mPrev)).map(Number);
  var monthly = { labels: [], prevLabels: [], current: [], previous: [], cumCurrent: [], cumPrevious: [] };
  if (offs.length && startCur !== null) {
    var lo = Math.min.apply(null, offs), hi = Math.max.apply(null, offs);
    var cutOff = cutoff ? (Number(cutoff.substring(0, 4)) - startCur) * 12 + Number(cutoff.substring(5, 7)) - 1 - 6 : hi;
    var cc = 0, cp = 0;
    // Grafik dimulai dari Desember sebelum awal AY (offset -7). Pendaftaran yang lebih awal
    // tetap dijumlahkan ke titik pertama tampilan kumulatif.
    var FIRST = -7;
    if (lo < FIRST) {
      for (var e = lo; e < FIRST; e++) { cc += mCur[e] || 0; cp += mPrev[e] || 0; }
      lo = FIRST;
    }
    if (hi < lo) hi = lo;
    for (var o = lo; o <= hi; o++) {
      var m = ((o + 6) % 12 + 12) % 12;
      var y = startCur + Math.floor((o + 6) / 12);
      monthly.labels.push(WEB_MONTHS[m] + ' ' + String(y).substring(2));
      monthly.prevLabels.push(WEB_MONTHS[m] + ' ' + String(y - 1).substring(2));
      var future = o > cutOff;
      cc += mCur[o] || 0;
      cp += mPrev[o] || 0;
      monthly.current.push(future ? null : (mCur[o] || 0));
      monthly.cumCurrent.push(future ? null : cc);
      monthly.previous.push(hasPrev ? (mPrev[o] || 0) : null);
      monthly.cumPrevious.push(hasPrev ? cp : null);
    }
  }

  // Per branch & region. Pembanding: LY/L2Y "periode sama" (SP, payment_date digeser 1/2 tahun)
  // dan "akhir AY" (EOAY, setahun penuh). Siswa dikelompokkan menurut branch-nya di AY tersebut.
  var grpL2From = from ? shiftYear_(from, -2) : '', grpL2To = cutoff ? shiftYear_(cutoff, -2) : '';
  var hasPrevPrevAy = !!ayOpts[prevPrevAy];
  function group(keyFn) {
    var g = {};
    function slot(k) {
      return g[k] || (g[k] = { key: k, students: 0, prevStudents: 0, loyal: 0, newStudents: 0,
        lyFull: {}, l2y: {}, l2yFull: {} });
    }
    curUsers.forEach(function (u) {
      var s = slot(keyFn(cur[u]));
      s.students++;
      if (isLoyal(u, prevFull)) s.loyal++; else s.newStudents++;
    });
    prevUsers.forEach(function (u) { slot(keyFn(prev[u])).prevStudents++; });
    rows.forEach(function (r) {
      if (!inRegion(r)) return;
      if (r.ay === prevAy) slot(keyFn(r)).lyFull[r.user] = true;
      else if (r.ay === prevPrevAy) {
        var s = slot(keyFn(r));
        s.l2yFull[r.user] = true;
        if (inRange_(r.date, grpL2From, grpL2To)) s.l2y[r.user] = true;
      }
    });
    return Object.keys(g).map(function (k) {
      var s = g[k];
      s.loyalShare = s.students ? s.loyal / s.students : null;
      s.lyFull = hasPrev ? Object.keys(s.lyFull).length : null;
      s.l2yStudents = hasPrevPrevAy ? Object.keys(s.l2y).length : null;
      s.l2yFull = hasPrevPrevAy ? Object.keys(s.l2yFull).length : null;
      delete s.l2y;
      if (!hasPrev) s.prevStudents = null;
      return s;
    }).filter(function (s) { return s.students || s.prevStudents || s.lyFull; })
      .sort(function (a, b) { return b.students - a.students || a.key.localeCompare(b.key); });
  }
  // Siswa per kelas & per jenjang (Student Growth): AY terpilih vs LY & L2Y periode sama (SP).
  // Kelas = kolom class (12 SMA + Gapyear digabung); jenjang = kolom grade (kosong -> dari nama kelas).
  var l2ySp = {};
  if (hasPrevPrevAy) rows.forEach(function (r) {
    if (r.ay === prevPrevAy && inRegion(r) && inRange_(r.date, grpL2From, grpL2To) && !l2ySp[r.user]) l2ySp[r.user] = r;
  });
  function levelOf(r) {
    var g = String(r.grade || '').trim().toUpperCase();
    if (g) return g;
    var m = String(r.cls || '').toUpperCase().match(/\b(SD|SMP|SMA|SMK|MA|MTS)\b/);
    return m ? m[1] : (classOf_(r.cls) === CLASS_12_GAP ? 'SMA' : 'Lainnya');
  }
  function tally(keyFn) {
    var g = {};
    function slot(k) { return g[k] || (g[k] = { key: k, students: 0, ly: 0, l2y: 0 }); }
    curUsers.forEach(function (u) { slot(keyFn(cur[u])).students++; });
    prevUsers.forEach(function (u) { slot(keyFn(prev[u])).ly++; });
    Object.keys(l2ySp).forEach(function (u) { slot(keyFn(l2ySp[u])).l2y++; });
    return Object.keys(g).map(function (k) {
      var x = g[k];
      if (!hasPrev) x.ly = null;
      if (!hasPrevPrevAy) x.l2y = null;
      return x;
    });
  }
  var LEVEL_ORDER = ['SMA', 'SMK', 'MA', 'SMP', 'MTS', 'SD'];
  function levelRank(k) { var i = LEVEL_ORDER.indexOf(k); return i < 0 ? 99 : i; }
  function classNum(k) { var m = String(k).match(/^(\d+)/); return m ? Number(m[1]) : -1; }
  var byGrade = {
    classes: tally(function (r) { return classOf_(r.cls) || 'Lainnya'; }).sort(function (a, b) {
      // Kelas tertinggi di kiri (12 SMA + Gapyear, 11 SMA, ...), kelas tanpa angka di belakang.
      return classNum(b.key) - classNum(a.key) || a.key.localeCompare(b.key);
    }),
    levels: tally(levelOf).sort(function (a, b) { return levelRank(a.key) - levelRank(b.key) || a.key.localeCompare(b.key); })
  };

  var branches = group(function (r) { return r.branch || '(tanpa branch)'; });
  branches.forEach(function (b) { b.region = regionOf[b.key] || ''; });
  var regions = group(function (r) { return r.region || '(tanpa region)'; });

  // Renewal: leads = siswa AY lalu non kelas 12 SMA & non Gapyear; renew = leads yang terdaftar di AY ini.
  function isRenewalLead(r) {
    return classOf_(r.cls) !== CLASS_12_GAP;
  }
  function renewalOf(targetAy, curSet) {
    var pAy = previousAcademicYear_(targetAy);
    var seen = {}, byBranch = {}, leads = 0, renew = 0;
    rows.forEach(function (r) {
      if (r.ay !== pAy || seen[r.user] || !inRegion(r)) return;
      seen[r.user] = true;
      if (!isRenewalLead(r)) return;
      var k = r.branch || '(tanpa branch)';
      var b = byBranch[k] || (byBranch[k] = { key: k, region: r.region, leads: 0, renew: 0 });
      b.leads++; leads++;
      if (Object.prototype.hasOwnProperty.call(curSet, r.user)) { b.renew++; renew++; }
    });
    var list = Object.keys(byBranch).map(function (k) {
      var b = byBranch[k];
      b.rate = b.leads ? b.renew / b.leads : null;
      return b;
    }).sort(function (a, b) { return (b.rate || 0) - (a.rate || 0) || b.leads - a.leads || a.key.localeCompare(b.key); });
    return { leads: leads, renew: renew, rate: leads ? renew / leads : null, branches: list, hasPrev: !!fullSet[pAy] };
  }
  // AY terpilih: renew dihitung dari pendaftaran AY ini dalam periode filter (semua region).
  var curAll = {};
  refRows.forEach(function (r) { if (r.ay === ay && inRange_(r.date, from, cutoff)) curAll[r.user] = true; });
  var renewal = renewalOf(ay, curAll);

  // Riwayat semua AY (setahun penuh, region terfilter).
  var history = ayList.map(function (a) {
    var set = {};
    rows.forEach(function (r) { if (r.ay === a && inRegion(r)) set[r.user] = true; });
    var users = Object.keys(set);
    var pAy = previousAcademicYear_(a);
    var pSet = fullSet[pAy];
    var loyal = pSet ? users.filter(function (u) { return isLoyal(u, pSet); }).length : null;
    var pRegion = {};
    if (pSet) rows.forEach(function (r) { if (r.ay === pAy && inRegion(r)) pRegion[r.user] = true; });
    var pCount = Object.keys(pRegion).length;
    var back = pCount ? Object.keys(pRegion).filter(function (u) { return Object.prototype.hasOwnProperty.call(set, u); }).length : 0;
    var rn = renewalOf(a, fullSet[a] || {});
    return {
      ay: a, students: users.length,
      renewalLeads: rn.hasPrev ? rn.leads : null, renew: rn.hasPrev ? rn.renew : null, renewalRate: rn.hasPrev ? rn.rate : null,
      loyal: loyal, newStudents: loyal === null ? null : users.length - loyal,
      loyalShare: loyal === null || !users.length ? null : loyal / users.length,
      retention: pCount ? back / pCount : null,
      hasPrev: !!pSet
    };
  });

  // Sekolah (School Partner › By BAC Students): siswa dihitung menurut sekolah asalnya, di branch mana pun
  // ia terdaftar (opsional dibatasi filter Branch & Region). Perbandingan: LY = AY lalu, L2Y = 2 AY lalu,
  // masing-masing "periode sama" (payment_date digeser 1/2 tahun) dan "setahun penuh".
  var sb = filters.schoolBranch || '';
  var inScope = function (r) { return inRegion(r) && (!sb || r.branch === sb); };
  var l2From = from ? shiftYear_(from, -2) : '', l2To = cutoff ? shiftYear_(cutoff, -2) : '';
  var histAys = [ay, prevAy, prevPrevAy, previousAcademicYear_(prevPrevAy)].filter(function (a) { return ayOpts[a]; });
  var sch = {};
  function schoolKey(r) { return r.npsn || ('nama:' + (r.school || '')); }
  function add(set, u) { set[u] = true; }
  rows.forEach(function (r) {
    if (!inScope(r)) return;
    var k = schoolKey(r);
    var s = sch[k] || (sch[k] = {
      npsn: r.npsn, school: r.school || '(tanpa sekolah)', grades: {},
      cur: {}, ly: {}, lyFull: {}, l2y: {}, l2yFull: {}, hist: {}
    });
    if (r.school && s.school === '(tanpa sekolah)') s.school = r.school;
    if (r.grade) s.grades[r.grade] = (s.grades[r.grade] || 0) + 1;
    if (r.ay === ay && inRange_(r.date, from, cutoff)) add(s.cur, r.user);
    if (r.ay === prevAy) {
      add(s.lyFull, r.user);
      if (inRange_(r.date, prevFrom, prevCutoff)) add(s.ly, r.user);
    }
    if (r.ay === prevPrevAy) {
      add(s.l2yFull, r.user);
      if (inRange_(r.date, l2From, l2To)) add(s.l2y, r.user);
    }
    if (histAys.indexOf(r.ay) >= 0) {
      var h = s.hist[r.ay] || (s.hist[r.ay] = {});
      var c = classOf_(r.cls) || 'Lainnya';
      (h[c] || (h[c] = {}))[r.user] = true;
    }
  });
  function n(o) { return Object.keys(o).length; }
  var schools = Object.keys(sch).map(function (k) {
    var s = sch[k];
    var level = Object.keys(s.grades).sort(function (a, b) { return s.grades[b] - s.grades[a]; })[0] || '';
    var curUsersS = Object.keys(s.cur);
    return {
      npsn: s.npsn, school: s.school, level: level,
      students: curUsersS.length,
      loyal: curUsersS.filter(function (u) { return isLoyal(u, prevFull); }).length,
      prevStudents: n(s.ly), lyFull: n(s.lyFull), l2y: n(s.l2y), l2yFull: n(s.l2yFull),
      history: histAys.map(function (a) {
        var h = s.hist[a] || {};
        var classes = {}, all = {};
        Object.keys(h).forEach(function (c) {
          classes[c] = n(h[c]);
          Object.keys(h[c]).forEach(function (u) { all[u] = true; });
        });
        return { ay: a, classes: classes, total: n(all) };
      })
    };
  }).filter(function (s) { return s.students || s.prevStudents || s.lyFull || s.l2yFull; })
    .sort(function (a, b) { return b.students - a.students || b.lyFull - a.lyFull || a.school.localeCompare(b.school); });

  // Pertumbuhan siswa mingguan: pendaftaran AY terpilih (User ID unik) per branch per minggu Senin–Minggu,
  // 8 minggu. AY berjalan: berakhir di minggu berjalan (minggu yang memuat hari ini). AY lain: berakhir di
  // minggu pendaftaran terakhir AY tersebut.
  var WEEKS = 8;
  var todayIso = filters.today || maxDate;
  var runningAy = todayIso ? academicYearOfMonth_(weekInfo_(todayIso).month) : '';
  var anchor = ay === runningAy ? todayIso : (ayMax[ay] || todayIso);
  var thisMonday = weekMonday_(anchor);
  var weeks = [];
  for (var w = WEEKS - 1; w >= 0; w--) {
    var ws = addDays_(thisMonday, -7 * w);
    weeks.push({ start: ws, end: addDays_(ws, 6) });
  }
  var wkBranch = {};
  var wkBranchSet = {};
  rows.forEach(function (r) {
    if (!inRegion(r) || !r.branch) return;
    if (r.ay === ay || r.ay === prevAy) wkBranchSet[r.branch] = true;
    if (r.ay !== ay || !r.date || r.date < weeks[0].start || r.date > weeks[WEEKS - 1].end) return;
    var i = Math.floor((isoToUtc_(r.date) - isoToUtc_(weeks[0].start)) / (7 * DAY_MS));
    var b = wkBranch[r.branch] || (wkBranch[r.branch] = []);
    (b[i] || (b[i] = {}))[r.user] = true;
    wkBranchSet[r.branch] = true;
  });
  var weekly = {
    weeks: weeks,
    currentWeekStart: thisMonday,
    isRunning: ay === runningAy,
    branches: Object.keys(wkBranchSet).sort().map(function (k) {
      var b = wkBranch[k] || [];
      return { key: k, region: regionOf[k] || '', counts: weeks.map(function (x, i) { return b[i] ? Object.keys(b[i]).length : 0; }) };
    })
  };

  var schoolBranchOpts = {};
  rows.forEach(function (r) { if (r.branch && inRegion(r)) schoolBranchOpts[r.branch] = true; });

  return {
    academicYear: ay,
    ayFallback: ayFallback,
    prevAcademicYear: prevAy,
    hasPrev: hasPrev,
    region: rg,
    period: { from: from, to: cutoff, toIsLatestData: !filters.to && !complete, complete: complete, prevFrom: prevFrom, prevTo: prevCutoff },
    latestDate: maxDate,
    options: { academicYears: ayList, regions: Object.keys(regionOpts).sort(), branches: Object.keys(schoolBranchOpts).sort() },
    schoolBranch: sb,
    prevPrevAcademicYear: prevPrevAy,
    hasPrevPrev: !!ayOpts[prevPrevAy],
    kpi: kpi,
    monthly: monthly,
    branches: branches,
    regions: regions,
    history: history,
    renewal: renewal,
    weekly: weekly,
    byGrade: byGrade,
    schools: schools
  };
}
