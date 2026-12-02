# Import CSV ke "Raw Txn" (Google Apps Script)

Menambahkan menu **Import Transaksi → Upload CSV ke Raw Txn** di Google Sheet.

## Pemasangan
1. Buka spreadsheet → **Extensions → Apps Script**.
2. Salin isi `apps-script/Code.gs` ke file `Code.gs`.
3. Buat file HTML baru bernama **`Upload`** (tanpa `.html`), salin isi `apps-script/Upload.html`.
4. Simpan, lalu muat ulang spreadsheet. Menu **Import Transaksi** akan muncul.
5. Saat pertama kali dipakai, setujui izin (authorize) script.

## Yang dilakukan script
- Mengambil 17 kolom dari CSV berdasarkan **nama header** (case-insensitive), kolom lain (termasuk `Region`) diabaikan.
- Menulis 18 kolom ke `Raw Txn` (A–R): 17 kolom di atas + `Grade` di kolom paling kanan.
- `Payment Date` → tanggal asli, format `yyyy-mm-dd`.
- `Month` → nama bulan 3 huruf dari kolom Month CSV (`1 Sept 2025` → `Sep`).
- `Payment Option` → `FULL_PAYMENT`, selain itu `INSTALLMENT`.
- `New Product Type` → lookup case-insensitive ke sheet **Validation**
  (header baris 1: `New Product Type` → `New Product Type Edited`). Jika tidak ditemukan, nilai asli dipertahankan
  dan daftarnya ditampilkan setelah upload.
- `Grade` → lookup `Class Name` ke sheet **Validation** (header `Kelas` → `Grade`), case-insensitive.
  Jika tidak ditemukan, Grade dikosongkan dan daftar Class Name tersebut ditampilkan setelah upload.
- Semua sel berisi `null` dikosongkan (khusus `Revenue` diisi 0).
- `Renewal Status` → boolean TRUE/FALSE (bukan teks; kolom diformat Automatic). `null` → sel kosong.
- `Revenue` → angka, `null` → 0.
- `school_npsn` dan kolom teks lain ditulis sebagai teks (angka 0 di depan tidak hilang).
- Urutan baris mengikuti CSV (tidak diurutkan ulang).

## Keamanan data
- Header baris 1 `Raw Txn` (kolom A–R) dicek harus sama dengan 18 kolom target (lihat `CONFIG.TARGET_COLUMNS`).
- Semua validasi dilakukan **sebelum** `Raw Txn` dibersihkan; jika ada error, sheet tidak diubah.
- Yang dibersihkan hanya kolom A–R baris 2 ke bawah. Kolom formula di sebelah kanan tidak disentuh.
- Konfigurasi (nama sheet, daftar kolom) ada di objek `CONFIG` di awal `Code.gs`.

---

# Web App: Jawa Timur Dashboard

## Navigasi (multi-page)
- **Side menu** di kiri dengan grup yang bisa dibuka/tutup; tombol di bawah untuk menciutkan menu menjadi ikon saja
  (status disimpan per browser). Di ponsel/tablet menu dibuka lewat tombol ☰.
- Pindah halaman **tanpa memuat ulang**; tiap halaman punya alamat sendiri (mis. `…/exec#branch-performance`)
  sehingga bisa di-bookmark dan tombol Back browser berfungsi.
- Konten memakai **seluruh lebar layar**.

| Menu | Isi |
|---|---|
| Executive Summary | Banner periode, KPI (+ tile Capaian Target), tren revenue bulanan, Bulk Buying vs Retail, Revenue per Region, Siswa BAC per region (Raw User) |
| Revenue Overview › Branch Performance | Pencapaian Target (Tahunan/Bulanan/Mingguan) + tabel revenue per branch |
| Revenue Overview › Agent Productivity | Filter Branch & Bulan, tabel agent yang bisa diurutkan per kolom: Retail Revenue, Retail New Txn, AOV New Txn, Productivity |
| Students Overview › Student Growth | KPI siswa/baru/loyal/Renewal Rate + YoY, grafik pendaftaran mulai Desember (kumulatif / per bulan) vs AY lalu, tabel **Forecast Pertumbuhan Siswa Mingguan** (8 minggu Senin–Minggu, minggu berjalan paling kanan), card tabel per branch: Students, vs LY (SP), vs L2Y (SP), Students LY/L2Y (SP & EOAY) |
| Students Overview › Loyal Students | KPI loyal/baru/% loyal/Renewal Rate, pie Loyal vs Baru, stacked bar per region, tabel **Renewal** per branch, riwayat Renewal (AY terakhir di data + 3 AY sebelumnya) |
| School Partner › By BAC Students | KPI sekolah/siswa/porsi 10 teratas, tabel ranking sekolah (NPSN, level, students, vs LY, vs L2Y) dengan filter Branch & School level; tooltip NPSN = siswa per kelas 4 AY |
| Product Performance, School Partner › By Revenue, All Time Performance, Settings | *Segera hadir* |
| Other Links | Data Bayar, Bedah chat Agent (tab baru) |


File: `apps-script/WebApp.gs` + `apps-script/Dashboard.html` (di project Apps Script yang sama).

- Sumber data: sheet **`[Use] Raw Txn`**, kolom dicari berdasarkan nama header baris 1
  (`Payment Date`, `Month`, `Cluster`, `Region`, `Revenue`, `Academic Year`, `New Product Type`).
- Agregasi dilakukan di server; browser hanya menerima ringkasan per branch.
- Filter: Academic Year, rentang Payment Date, Region, New Product Type.
- **Academic Year default** saat halaman dibuka (dan saat Reset) = AY yang memuat tanggal hari ini:
  hari ini → minggu Senin–Minggu → bulan menurut aturan Kamis → AY Juli–Juni
  (mis. 30 Nov 2026 → Desember W1 → `26/27`; 29 Jun 2026 → Juli W1 → `26/27`).
  Jika AY itu belum ada di data, dipakai AY terbaru yang ada. Pengguna tetap bisa memilih "Semua".
- Grafik memakai **Chart.js 4.4.1** (dimuat dari cdnjs): garis melengkung dengan area gradasi, target putus-putus,
  tooltip kartu + crosshair, dan animasi perubahan data saat filter diganti (chart tidak digambar ulang dari nol).
- Tren revenue bulanan berdasarkan kolom **Month** (tahun ditentukan dari Payment Date terdekat,
  mis. Payment Date 29 Dec 2025 + Month `Jan` → Jan 2026). Batas periode YoY tetap memakai Payment Date.
- **Perbandingan YoY**: jika Academic Year dipilih (mis. `26/27`) dan Academic Year sebelumnya (`25/26`) ada di data,
  capaian dibandingkan pada periode yang sama digeser 1 tahun. Tanggal akhir = filter *Sampai tanggal*, atau
  Payment Date terakhir di tabel bila kosong (mis. s/d 26 Nov 2026 vs s/d 26 Nov 2025). Filter *Dari tanggal* dan
  *Region* serta *New Product Type* berlaku untuk kedua periode.
- **Growth** ditulis sebagai rasio terhadap tahun lalu dengan 2 desimal: turun 20% → `▼ 0.80x` (merah),
  naik 25% → `▲ 1.25x` (hijau), sama → `● 1.00x`; tahun lalu 0 → `▲ Baru`.

- **Spinner "Memuat data…"** di atas layar selama ada proses loading (termasuk saat pertama dibuka), plus spinner kecil di kartu Pencapaian Target.
- Tombol tema **Otomatis / Terang / Gelap** di kanan atas (pilihan disimpan di browser masing-masing pengguna).
- Animasi halus: skeleton saat memuat, angka KPI menghitung naik, garis grafik tergambar, bar tumbuh,
  tooltip/crosshair bergeser halus. Otomatis nonaktif bila perangkat memakai *reduce motion*.

- Dua card berdampingan (rasio 1:2) sebelum Analisis Pembayaran, mengikuti semua filter:
  - **Bulk Buying vs Retail** (pie). Label: *Bulk Buying* = Payment Category `BULK_BUYING`,
    *Retail* = semua Payment Category selain `BULK_BUYING`.
  - **Revenue per Region** (stacked bar): Retail di bawah, Bulk Buying ditumpuk di atasnya.
## Deploy
Lihat bagian **Hak Akses Pengguna & Deploy (2 web app)** di bawah.

---

# Target Revenue

File: `apps-script/Target.gs` (menu **Target**) + `apps-script/Calendar.gs` (aturan minggu, dipakai bersama).

## Aturan minggu
- Satu minggu = **Senin – Minggu**.
- Minggu masuk ke bulan tempat **hari Kamis**-nya berada (bulan yang punya ≥ 4 hari dari minggu itu).
  Contoh: 30 Nov – 6 Des 2026 = **Desember Week 1**; 26 Okt – 1 Nov 2026 = **Oktober Week 5**.
- Satu bulan berisi 4 atau 5 minggu. Aturan ini sama dengan kolom **Month** di data transaksi.
- Academic Year = Juli – Juni (mis. bulan 2026-12 → `26/27`).

## Tabel target (format panjang, 1 baris = 1 branch × 1 periode)
| Tab | Kolom |
|---|---|
| `Target Annual` | Academic Year · Cluster · Target Annual |
| `Target Bulanan` | Academic Year · Bulan (`yyyy-mm`) · Cluster · Target Bulanan |
| `Target Mingguan` | Academic Year · Bulan · Week · Mulai (Senin) · Selesai (Minggu) · Cluster · Target Mingguan |

- Target **regional** = jumlah target branch di region tersebut (region dari kolom `Region` di `[Use] Raw Txn`).
- Jumlah target mingguan harus sama dengan target bulanan; target annual berdiri sendiri.

## Menu Target
- **Import Master Target (CSV)…** — format master (1 baris = 1 branch × 1 bulan):

  `Branch | Bulan | Target Bulanan | Target W1 | Target W2 | Target W3 | Target W4 | Target W5`

  - `Branch` = nama Cluster; `Bulan` = `yyyy-mm` (mis. `2026-12`); angka polos tanpa titik/Rp (titik ribuan & "Rp" tetap diterima).
  - Bulan dengan 4 minggu → `Target W5` dikosongkan; bulan 5 minggu → W5 wajib diisi.
  - Total W1–W5 harus sama dengan Target Bulanan. CSV dengan pemisah `;` (Excel Indonesia) juga diterima.
  - Semua baris divalidasi dulu; satu error → tidak ada yang ditulis. Data branch + bulan yang sudah ada **ditimpa**.
  - Hasil ditulis ke tab **Target Bulanan** dan **Target Mingguan** (tanggal minggu dihitung otomatis), lalu diurutkan.
- **Buat Template Bulanan & Mingguan…** — isi bulan (`yyyy-mm`, default bulan berjalan). Membuat tab bila belum ada,
  lalu menambah baris untuk semua branch (dan Week 1–4/5 dengan tanggal Senin–Minggu). Baris yang sudah ada tidak diubah.
- **Buat Template Annual…** — isi Academic Year (`yy/yy`).
- **Cek Target Mingguan vs Bulanan** — menampilkan branch yang total target mingguannya ≠ target bulanan.

## Di dashboard
- Kartu **Pencapaian Target** (Tahunan / Bulanan / Mingguan): % capaian, progress bar + penanda waktu berjalan,
  gap, tabel per region dan per branch (keduanya diurutkan dari % capaian tertinggi).
  - Tahunan: revenue kolom Academic Year. Bulanan: kolom Month. Mingguan: Payment Date Senin–Minggu.
  - Mengikuti filter Academic Year & Region; filter tanggal & New Product Type tidak berlaku (target per branch).
- Grafik di kartu target: revenue vs target **per minggu** (mode Bulanan/Mingguan; minggu terpilih ditebalkan)
  atau **per bulan** (mode Tahunan).
- Grafik tren menampilkan garis **Target bulanan** (putus-putus) saat Academic Year dipilih.

---

# Data Siswa (tab `Raw User`)

File: `apps-script/Students.gs`. 1 baris = 1 siswa BAC per Academic Year.
Header yang dibaca: `payment_date`, `academic_year`, `User ID`, `branch`, `class`, `grade`, `npsn`, `school_name`.
Region diambil dari pasangan Cluster → Region di `[Use] Raw Txn` (nama `branch` = `Cluster`).

- **Siswa** = User ID unik per Academic Year (kolom `academic_year`; pendaftaran bisa dimulai sebelum Juli).
- **Loyal** = User ID juga terdaftar di Academic Year sebelumnya (di branch mana pun). **Baru** = selain itu.
- **Retensi** = siswa AY lalu yang terdaftar lagi di AY ini ÷ siswa AY lalu.
- **Renewal Leads** = siswa AY lalu selain kelas `12 SMA` dan Gapyear (kolom `class` mengandung "gap"),
  dikelompokkan menurut branch-nya di AY lalu. **Renew** = Renewal Leads yang terdaftar lagi di AY ini.
  **Renewal Rate** = Renew ÷ Renewal Leads. Dipakai di tabel per branch dan riwayat halaman Loyal Students.
- Perbandingan **periode sama**: `payment_date` digeser 1 tahun. Tanpa filter *Sampai tanggal*, AY berjalan dihitung
  s/d data terakhir dan AY yang sudah selesai dihitung setahun penuh.
- **SP** = periode sama (payment_date digeser 1/2 tahun); **EOAY** = akhir Academic Year (setahun penuh).
- **Forecast Pertumbuhan Siswa Mingguan** = pendaftaran AY terpilih (User ID unik) per branch per minggu Senin–Minggu,
  8 minggu. AY berjalan: berakhir di minggu berjalan; AY lain: berakhir di minggu pendaftaran terakhir AY tersebut.
  Mengikuti filter Academic Year & Region.
  Di ponsel tampil 4 kolom minggu (geser horizontal, kolom branch tetap).
- Filter yang berlaku: Academic Year, rentang tanggal, Region.

---

# Agent Productivity

File: `apps-script/Agents.gs`. Sumber `[Use] Raw Txn` (butuh kolom `Agent Name`).

- **Retail Revenue** = revenue dengan Payment Category selain `BULK_BUYING`.
- **Retail New Txn** = jumlah invoice unik dengan Payment Category `NEW_TXN`.
- **AOV New Txn** = revenue `NEW_TXN` ÷ Retail New Txn.
- **Productivity** = Retail New Txn ÷ jumlah hari kerja (Senin–Jumat) dalam periode, s/d tanggal transaksi terakhir
  di data. Periode = seluruh Academic Year (mulai Senin W1 Juli) atau bulan terpilih (kolom Month, minggu Senin–Minggu).
  Libur nasional tidak dikecualikan.
- Branch agent = branch dengan retail revenue terbesar (`+n` bila agent bertransaksi di beberapa branch).
- Filter: Academic Year & Region (bar atas), Branch & Bulan (Agent Filters).

## School Partner › By BAC Students
- **Students** = siswa BAC (User ID unik) yang berasal dari sekolah tersebut, di branch mana pun ia terdaftar
  (dibatasi filter Region dan filter **Branch** bila dipilih).
- **vs LY / vs L2Y** = dibandingkan 1 / 2 Academic Year sebelumnya, ditulis `periode sama / setahun penuh`.
- **Level** = jenjang (kolom `grade`) terbanyak di sekolah tersebut; bisa difilter lewat *School level*.
- Hover/ketuk **NPSN**: rincian siswa per kelas (10/11/12 SMA + Gapyear, 7/8/9 SMP, …) untuk AY terpilih + 3 AY
  sebelumnya. Kelas di luar jenjang sekolah tetap ditampilkan sebagai kolom tambahan.

---

# Hak Akses Pengguna & Deploy (2 web app)

Pengguna bisa memakai akun Google domain apa pun (ruangguru.com, ruangguru.id, brainacademy.id, gmail.com, …)
dan hanya melihat data branch yang diizinkan. Pengguna **tidak** diberi akses ke spreadsheet.

| Project | Folder | Deploy web app | Fungsi |
|---|---|---|---|
| **Data** (project yang terikat ke spreadsheet) | `apps-script/` | Execute as **Me** · Who has access **Anyone** | `doPost` (Api.gs): verifikasi token login ke Google, cocokkan email dengan tab `User Access`, kirim data yang sudah disaring |
| **Tampilan** (project Apps Script baru, berdiri sendiri) | `apps-script-ui/` | Execute as **User accessing the web app** · Who has access **Anyone with Google account** | Menampilkan dashboard; meneruskan permintaan data + token pengguna ke project Data |

## Tab `User Access`
| Email | Akses | Nama | Aktif |
|---|---|---|---|
| budi@ruangguru.com | ALL | Budi | TRUE |
| sari@brainacademy.id | Regional - Malang Raya | Sari | TRUE |
| andi@gmail.com | Malang - Klojen | Andi | TRUE |
| andi@gmail.com | Batu - Agus Salim | Andi | TRUE |

- **Akses**: `ALL`, nama **Region**, atau nama **Branch** (Cluster). Satu email boleh banyak baris. Tidak peka huruf besar/kecil.
- **Aktif** `FALSE` = akses dicabut (kosong dianggap aktif). Perubahan berlaku ≤ 1 menit (cache).
- Email yang tidak terdaftar melihat halaman **Akses ditolak** beserta email yang dipakainya.
- Semua data (revenue, target, siswa, agent, sekolah) disaring di server sesuai akses.
  Untuk status Loyal/Renew, pendaftaran di branch lain tetap dipakai sebagai acuan (siswa pindah branch tetap terhitung).

## Langkah pemasangan
**A. Project Data (spreadsheet)**
1. Tambahkan file script **`Api`** (isi `apps-script/Api.gs`); salin ulang `WebApp.gs` dan `Students.gs`.
2. Hapus file HTML **`Dashboard`** dari project ini (sekarang ada di project Tampilan).
3. Di editor, pilih fungsi `doGet` → **Run** sekali untuk memberi izin baru (akses layanan eksternal, dipakai untuk verifikasi token).
4. **Deploy → Manage deployments → Edit** deployment web app yang sudah ada → *Execute as*: **Me**,
   *Who has access*: **Anyone** → *Version*: **New version** → Deploy. Salin URL `/exec`.
   (URL lama kini hanya menampilkan pesan bahwa dashboard dibuka lewat aplikasi Tampilan.)

**B. Project Tampilan (baru)**
1. Buka script.google.com → **New project**, beri nama mis. *Jawa Timur Dashboard*.
2. **Project Settings** → centang *Show "appsscript.json" manifest file* → isi `appsscript.json` dengan `apps-script-ui/appsscript.json`.
3. Isi `Code.gs` dengan `apps-script-ui/Code.gs`, lalu ganti `DATA_API_URL` dengan URL `/exec` dari langkah A.4.
4. Tambahkan file HTML **`Dashboard`**, **`AccessDenied`**, dan **`Authorize`** (dari folder `apps-script-ui/`).
   Lalu pilih fungsi `doGet` → **Run** sekali dan setujui izin (agar akun pemilik juga sudah memberi izin).
5. **Deploy → New deployment → Web app** → *Execute as*: **User accessing the web app**,
   *Who has access*: **Anyone with Google account** → Deploy. **Bagikan URL ini ke pengguna.**
6. Saat pertama membuka, pengguna diminta mengizinkan aplikasi melihat alamat email dan menghubungi layanan
   eksternal (web app Data). Ini hanya sekali per pengguna.

Setelah mengubah kode: project yang berubah → **Manage deployments → Edit → New version** (URL tetap).

## Mengatasi "You do not have permission to call UrlFetchApp.fetch"
Artinya akun yang membuka web app Tampilan belum memberi izin *menghubungi layanan eksternal*.
1. Pastikan `appsscript.json` project Tampilan berisi kedua scope (`userinfo.email` dan `script.external_request`).
2. Pastikan deployment Tampilan memakai *Execute as*: **User accessing the web app**, lalu **New version**.
3. Di editor project Tampilan, pilih `doGet` → **Run** → setujui izin.
4. Buka ulang web app. Bila izin belum lengkap, halaman **Izin akses diperlukan** muncul dengan tombol *Berikan izin*.
5. Bila tetap gagal, buka di jendela samaran yang hanya login ke **satu** akun Google
   (login banyak akun sekaligus sering membuat layar izin Apps Script tidak muncul).
