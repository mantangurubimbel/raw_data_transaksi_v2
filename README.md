# Import CSV ke "Raw Txn" (Google Apps Script)

Menambahkan menu **Import Transaksi → Upload CSV ke Raw Txn** di Google Sheet.

## Pemasangan
1. Buka spreadsheet → **Extensions → Apps Script**.
2. Salin isi `apps-script/Code.gs` ke file `Code.gs`.
3. Buat file HTML baru bernama **`Upload`** (tanpa `.html`), salin isi `apps-script/Upload.html`.
4. Simpan, lalu muat ulang spreadsheet. Menu **Import Transaksi** akan muncul.
5. Saat pertama kali dipakai, setujui izin (authorize) script.

## Yang dilakukan script
- Mengambil 18 kolom dari CSV berdasarkan **nama header** (case-insensitive), kolom lain (termasuk `Region`) diabaikan.
- Menulis 19 kolom ke `Raw Txn` (A–S), urutan: Payment Date, Month, Invoice, User ID, User Email, Class Name,
  Package Category, New Product Type, Agent Name, Product Cluster, Cluster, Payment Category, Payment Option,
  Academic Year, Renewal Status, school_npsn, Revenue, **Grade** (lookup), **School Name** (kolom paling kanan).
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
- `school_npsn`, `School Name` dan kolom teks lain ditulis sebagai teks (angka 0 di depan NPSN tidak hilang);
  `null` → sel kosong. CSV wajib punya kolom `school_npsn` dan `School Name`.
- Header kolom S1 tab `Raw Txn` harus `School Name`; tab `[Use] Raw Txn` juga perlu kolom berheader `School Name`
  (dipakai School Partner › By Revenue).
- Urutan baris mengikuti CSV (tidak diurutkan ulang).

## Keamanan data
- Header baris 1 `Raw Txn` (kolom A–S) dicek harus sama dengan 19 kolom target (lihat `CONFIG.TARGET_COLUMNS`).
- Semua validasi dilakukan **sebelum** `Raw Txn` dibersihkan; jika ada error, sheet tidak diubah.
- Yang dibersihkan hanya kolom A–S baris 2 ke bawah. Kolom formula di sebelah kanan tidak disentuh.
- Konfigurasi (nama sheet, daftar kolom) ada di objek `CONFIG` di awal `Code.gs`.

---

# Web App: Jawa Timur Dashboard

## Navigasi (multi-page)
- **Side menu** di kiri otomatis ciut (ikon saja) dan melebar saat kursor diarahkan ke menu, lalu ciut lagi saat kursor
  keluar (menu melebar di atas konten, chart tidak bergeser). Grup menu bersifat *accordion*: semua tertutup secara
  default, sub menu hanya muncul untuk main menu yang terakhir diklik; grup halaman aktif otomatis terbuka. Saat menu
  ciut, grup yang terbuka tetap terbuka (ikon sub menunya tetap tampil di posisi yang sama). Di ponsel/layar sempit
  menu dibuka lewat tombol ☰.
- Pindah halaman **tanpa memuat ulang**; tiap halaman punya alamat sendiri (mis. `…/exec#branch-performance`)
  sehingga bisa di-bookmark dan tombol Back browser berfungsi.
- Konten memakai **seluruh lebar layar**.

| Menu | Isi |
|---|---|
| Executive Summary | Banner periode, KPI (+ tile Capaian Target), tren revenue bulanan, Bulk Buying vs Retail, Revenue per Region (tooltip: Bulk, Retail, Total, Porsi Bulk, **Rataan Rev per branch** = Total ÷ branch region yang bertransaksi pada periode & filter aktif), Siswa BAC per region (Raw User) |
| Revenue Overview › Branch Performance | Revenue vs Target Tahunan (KPI, grafik branch vs target, revenue kumulatif) + Pencapaian Target (Tahunan/Bulanan/Mingguan) + tabel revenue per branch |
| Revenue Overview › Product Performance | Tabel pivot: baris Branch, kolom produk berurutan BAC, BAO, RB, RGP, EAC, MC, Schoters, SA, Ruanguji, Others (= Others + Roboguru + Kalananti) (+ Total Retail), isi retail revenue (selain BULK_BUYING); tiap kolom punya 3 sub-kolom: **Rev**, **% to Total Rev** (÷ total revenue branch/region/total **termasuk Bulk Buying**), **vs LY** (rasio terhadap periode yang sama AY lalu, tanggal digeser 1 tahun s/d "Sampai tanggal" atau transaksi terakhir); filter AY, tanggal, Region, **Bulan** (kolom Month; vs LY = bulan yang sama tahun lalu — sebulan penuh untuk bulan yang sudah selesai, dipotong di tanggal yang sama untuk bulan berjalan) |
| Revenue Overview › Agent Productivity | Filter Branch & Bulan, tabel agent yang bisa diurutkan per kolom: Retail Revenue, Retail New Txn, AOV New Txn, Productivity |
| Students Overview › Student Growth | KPI siswa/baru/loyal/Renewal Rate + YoY, grafik pendaftaran mulai Desember (kumulatif / per bulan) vs AY lalu, grafik **Students by Grade** (per kelas, 12 SMA + Gapyear digabung, urut kelas tertinggi) & **Students by Level** (jenjang dari kolom grade; kosong → diambil dari nama kelas) dengan tooltip Student Count, Students LY, Students L2Y, vs LY SP, vs L2Y SP (periode sama), tabel **Forecast Pertumbuhan Siswa Mingguan** (8 minggu Senin–Minggu, minggu berjalan paling kanan), card tabel per branch: Students, vs LY (SP), vs L2Y (SP), Students LY/L2Y (SP & EOAY) |
| Students Overview › Loyal Students | KPI loyal/baru/% loyal/Renewal Rate, pie Loyal vs Baru, stacked bar per region, tabel **Renewal** per branch, riwayat Renewal (AY terakhir di data + 3 AY sebelumnya) |
| School Partner › By BAC Students | KPI sekolah/siswa/porsi 10 teratas, tabel ranking sekolah (NPSN, level, students, vs LY, vs L2Y) dengan filter Branch & School level; tooltip NPSN = siswa per kelas 4 AY |
| School Partner › By Revenue | KPI sekolah, revenue sekolah, porsi Bulk Buying, porsi 10 teratas; tabel ranking sekolah (revenue, retail, bulk, invoice, vs LY, vs L2Y) dengan filter Branch & pencarian; tooltip nama sekolah = rincian per branch |
| All Time Performance › Branch | Pilih branch + rentang bulan; KPI Total Target, Total Revenue, Capaian, jumlah Minggu; grafik mingguan Revenue vs Revenue LY vs Target Mingguan; tabel Performa Mingguan |
| All Time Performance › Agent Career History | Pilih agent + rentang bulan; KPI Total Target, Total Revenue, Capaian, New Transaction (+ New Txn BAC), jumlah Branch; grafik mingguan Revenue vs Target; tabel Performa Mingguan (berhalaman); Ringkasan per Branch |
| Settings | Pengaturan pribadi (tema, ukuran teks, format angka, halaman awal, filter Region bawaan), info akun + **Keluar dari semua perangkat**; khusus **Admin**: Status data, Kesehatan data, Kelengkapan target |
| Other Links | Data Bayar, Bedah chat Agent (tab baru) |

**Branch Performance › Revenue vs Target Tahunan** (data dari `getTargetData`, field `overview`):
- Mengikuti filter Academic Year & Region saja (target per branch). Halaman Branch Performance tidak menampilkan filter New Product Type; bila filter itu terisi dari halaman lain, otomatis dikosongkan saat membuka Branch Performance. Revenue = semua transaksi (retail + bulk) dengan kolom Academic Year = AY terpilih; bulan = kolom Month.
- KPI: Actual Revenue (+ jumlah transaksi), Annual Target (tab Target Annual), Achievement (+ variance), Growth vs LY, Growth vs L2Y.
- AY berjalan: LY/L2Y dihitung untuk periode yang sama (bulan berjalan dipotong s/d tanggal data terakhir yang digeser 1/2 tahun). AY yang sudah selesai dibandingkan penuh. Jika data AY pembanding tidak ada, KPI menampilkan "–".
- Filter **Branch** di dalam kartu: KPI & grafik kumulatif hanya untuk branch itu; di grafik batang branch terpilih ditonjolkan (klik batang = pilih branch, klik lagi = semua branch). Diolah di browser tanpa memuat ulang data.
- Grafik batang: revenue per branch (biru) di atas target tahunan (abu-abu), urut Achievement tertinggi (Z-A), branch tanpa target di belakang; tooltip berisi target, achievement, transaksi.
- Grafik kumulatif Jul–Jun: AY terpilih (berhenti di bulan berjalan), LY, L2Y, dan garis target tahunan; tooltip berisi revenue, growth vs LY/L2Y, achievement.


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
1. Di editor Apps Script tambahkan file script **`WebApp`** (isi dari `WebApp.gs`) dan file HTML **`Dashboard`** (isi dari `Dashboard.html`).
2. **Deploy → New deployment → Select type: Web app**.
   - *Execute as*: **Me**
   - *Who has access*: **Anyone within ruangguru** (atau sesuai kebutuhan)
3. Salin URL `/exec` yang muncul. Setelah mengubah kode, gunakan **Manage deployments → Edit → New version** agar URL tetap sama.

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
- Kelas `12 SMA` dan Gapyear (kolom `class` mengandung "gap") digabung jadi satu kelas **12 SMA + Gapyear** di semua
  perhitungan kelas.
- **Renewal Leads** = siswa AY lalu selain kelas 12 SMA + Gapyear,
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

## Tabel panjang (15 baris)
Tabel berbaris banyak menampilkan 15 baris lalu bisa di-scroll vertikal; header tetap di atas. Tinggi dihitung
dari tinggi baris sebenarnya (tetap 15 baris walau teks turun ke 2 baris di mobile / ukuran teks Besar).
Berlaku di: Pencapaian Target per branch, Branch Performance, Product Performance, Agent Productivity, Student Growth
(tabel branch & Forecast Mingguan), Loyal Students (Renewal per branch), School Partner (By BAC Students & By Revenue),
All Time › Branch (Performa Mingguan), All Time › Agent (Ringkasan per Branch), Settings (Kelengkapan target,
Cek Mingguan vs Bulanan, Target Agent). Performa Mingguan di All Time › Agent tetap memakai halaman (15 baris/halaman).

## Pengelompokan per regional
Semua tabel yang menampilkan daftar branch (Pencapaian Target per branch, tabel Branch Performance, Product Performance,
Student Growth per branch & mingguan, Loyal Students per branch) dikelompokkan per region: baris region (berwarna,
berisi subtotal region) lalu branch-branch di bawahnya. Region diurutkan dengan metrik utama tabel (revenue, capaian,
jumlah siswa, Renewal Rate); urutan branch di dalam region tetap seperti sebelumnya, nomor # dihitung ulang per region.

## All Time Performance › Branch
- Pilih branch (sesuai hak akses), **Dari bulan** (default Juli AY berjalan) dan **Sampai bulan** (default bulan terakhir
  yang punya data/target branch tersebut). File server: `apps-script/AllTime.gs`.
- Minggu Senin–Minggu, bulan mengikuti hari Kamis (sama seperti tabel target). Revenue = semua transaksi (Retail + Bulk
  Buying) menurut Payment Date. Target = tab **Target Mingguan**.
- **Revenue LY** = minggu bernomor sama di bulan yang sama tahun lalu (W4 Sep 2026 vs W4 Sep 2025); `–` bila minggu itu
  tidak ada tahun lalu (mis. W5). Capaian = Revenue ÷ Target Mingguan.

**Grafik Pertumbuhan Revenue Setahun** (di atas grafik mingguan): revenue branch Jul–Jun AY terpilih (pilihan AY di
kartu, default AY berjalan) vs AY sebelumnya, tampilan **Kumulatif** (default) atau **Per bulan**. Bulan mengikuti
aturan minggu (hari Kamis), revenue = semua transaksi. Garis AY terpilih berhenti di bulan berjalan. Tooltip: revenue
bulan tsb. & agregat Jul–bulan tsb. untuk kedua AY, serta growth bulan & agregat. Untuk bulan berjalan, pembanding
tahun lalu dihitung s/d tanggal yang sama (tanggal data terakhir digeser 1 tahun). Bila branch tidak punya data di AY
sebelumnya, garis pembanding tidak ditampilkan.

## All Time Performance › Agent Career History
- Target dari tab **`Target Agent`** (diisi langsung di sheet), header baris 1:
  `Bulan | Week | Agent Name | Cluster | Target Mingguan` (urutan bebas, kolom lain diabaikan).
  - `Bulan` = `yyyy-mm`, `Week` = 1–5 mengikuti aturan minggu yang sama (Senin–Minggu, bulan mengikuti hari Kamis).
    Week yang tidak ada di bulan itu (mis. W5 pada bulan 4 minggu) diabaikan dan diberi peringatan di halaman.
  - `Agent Name` dicocokkan tanpa membedakan huruf besar/kecil & spasi berlebih. Baris ganda dijumlahkan.
  - `Cluster` dipakai untuk hak akses dan sebagai branch agent minggu itu.
- Minggu yang tampil = minggu dengan transaksi agent **atau** baris target, dalam rentang bulan terpilih
  (minggu bertarget tanpa transaksi tampil dengan Revenue 0).
- Minggu tanpa target = `–` dan tidak dihitung di Capaian (Capaian = revenue minggu bertarget ÷ total target).
- Branch minggu tanpa target = branch tempat agent paling banyak bertransaksi minggu itu.
- **Revenue** = selain Bulk Buying. **New Transaction** = invoice unik NEW_TXN; New Txn BAC = produk BAC.
- Fungsi server: `apps-script/AllTime.gs` (`getAgentAllTimeData`).

- Daftar agent hanya berisi nama yang pernah muncul di kolom Agent Name `[Use] Raw Txn`; nama yang hanya ada di tab
  Target Agent tidak ditampilkan (cek ejaannya di Settings › Kesehatan data).
- Nama yang juga ada di kolom **Nama** tab User Access (pengguna dashboard, mis. leader/manajer) tidak ditampilkan
  sebagai agent, termasuk di Settings › Kelengkapan target (spasi ganda & huruf besar/kecil diabaikan).
- Aturan User Access yang sama berlaku di **Agent Productivity**: baris agent tsb. tidak tampil dan tidak ikut total
  (jumlah & retail revenue yang disembunyikan disebut di keterangan bawah tabel).

## Sumber data: revenue vs siswa
- Semua angka **revenue** (Executive Summary, Branch/Product Performance, Agent Productivity, School Partner › By Revenue)
  dari tab **[Use] Raw Txn**.
- Semua angka **jumlah siswa** (Siswa BAC per region, Student Growth, Loyal Students, School Partner › By BAC Students)
  dari tab **Raw User** (`npsn`, `school_name` hanya dipakai di sini). Kedua sumber tidak dicocokkan satu sama lain.

## School Partner › By Revenue
- Sekolah = kolom **School Name** di [Use] Raw Txn. Transaksi tanpa School Name (kosong/`null`) **tidak dihitung**.
- Nama digabung tanpa membedakan huruf besar/kecil & spasi berlebih; nama yang tampil = ejaan yang paling sering muncul.
- Revenue = Retail + Bulk Buying (keduanya juga ditampilkan terpisah); Invoice = jumlah invoice unik.
- Sekolah di beberapa branch digabung jadi satu baris; hover/ketuk **nama sekolah** untuk rincian per branch
  (10 branch teratas + sisanya digabung).
- **vs LY / vs L2Y** = revenue dibandingkan 1 / 2 Academic Year sebelumnya, `periode sama / setahun penuh`.
  Tanpa filter "Sampai tanggal", periode berjalan s/d transaksi terakhir AY terpilih.
- Filter: Academic Year, Dari/Sampai tanggal, Region, Branch (di kartu tabel). File server: `apps-script/Schools.gs`.

## School Partner › By BAC Students
- **Students** = siswa BAC (User ID unik) yang berasal dari sekolah tersebut, di branch mana pun ia terdaftar
  (dibatasi filter Region dan filter **Branch** bila dipilih).
- **vs LY / vs L2Y** = dibandingkan 1 / 2 Academic Year sebelumnya, ditulis `periode sama / setahun penuh`.
- **Level** = jenjang (kolom `grade`) terbanyak di sekolah tersebut; bisa difilter lewat *School level*.
- Hover/ketuk **NPSN**: rincian siswa per kelas (10 SMA, 11 SMA, 12 SMA + Gapyear, 7/8/9 SMP, …) untuk AY terpilih + 3 AY
  sebelumnya. Kelas di luar jenjang sekolah tetap ditampilkan sebagai kolom tambahan.

---

# Login & Hak Akses Pengguna (kode email)

Tetap **satu web app** (project spreadsheet, *Execute as: Me*). Pengguna masuk dengan **kode 6 digit yang dikirim ke
email**-nya, jadi semua domain bisa dipakai (ruangguru.com, ruangguru.id, brainacademy.id, gmail.com, …) tanpa layar izin
Google dan tanpa akses ke spreadsheet. File: `apps-script/Auth.gs`.

## Alur
1. Pengguna membuka dashboard → mengetik email.
2. Email terdaftar & aktif di tab **User Access** → kode 6 digit dikirim (berlaku 10 menit, maks. 5 kali salah,
   kirim ulang setelah 60 detik). Email tidak terdaftar → layar **Akses ditolak** + email yang dipakai.
3. Kode benar → dashboard terbuka; login diingat di browser itu.
4. **Sesi sliding 30 hari tanpa batas maksimum**: setiap kali dashboard dipakai, masa berlaku dihitung ulang 30 hari.
   Kode baru hanya diminta bila tidak dipakai 30 hari berturut-turut, menekan **Keluar**, atau ganti browser/perangkat.
5. Setiap permintaan data memeriksa ulang tab **User Access** → mencabut akses (Aktif = FALSE / hapus baris) atau
   mengubah branch berlaku ≤ 1 menit, walaupun sesi masih berlaku.

## Tab `User Access`
| Email | Akses | Nama | Aktif | Peran |
|---|---|---|---|---|
| budi@ruangguru.com | ALL | Budi | TRUE | Admin |
| sari@brainacademy.id | Regional - Malang Raya | Sari | TRUE | Viewer |
| andi@gmail.com | Malang - Klojen | Andi | TRUE | |
| andi@gmail.com | Batu - Agus Salim | Andi | TRUE | |

- **Akses**: `ALL`, nama **Region**, atau nama **Branch** (Cluster); satu email boleh banyak baris; tidak peka huruf besar/kecil.
- **Aktif** `FALSE` = akses dicabut (kosong dianggap aktif).
- **Peran** (opsional): `Admin` atau `Viewer` (kosong = Viewer). Admin melihat bagian admin di halaman Settings.
  Bila kolom **Peran** belum ada, pengguna dengan Akses `ALL` otomatis dianggap Admin. Peran tidak mengubah hak akses
  branch — tetap mengikuti kolom Akses.
- Semua data (revenue, target, siswa, agent, sekolah) disaring **di server** sesuai akses.

## Settings
**Pengaturan pribadi** (tersimpan di browser masing-masing, tidak memengaruhi pengguna lain):
- **Tema** Otomatis/Terang/Gelap, **Ukuran teks** Normal/Besar (±10%).
- **Format angka** Ringkas (Rp 1,25 M) / Lengkap (Rp 1.250.000.000) untuk tabel & kartu; sumbu grafik tetap ringkas.
- **Halaman awal** setelah dashboard dibuka (bila alamat tidak menunjuk halaman tertentu) dan **Filter Region bawaan**
  (terpilih saat dibuka & saat Reset).
- **Akun**: nama, email, akses, peran; **Keluar** dan **Keluar dari semua perangkat** (menghapus semua sesi email tsb.).

**Admin** (`Settings.gs`, membaca seluruh isi spreadsheet tanpa saringan branch):
- **Status data**: jumlah baris & tanggal transaksi terakhir `[Use] Raw Txn` dan `Raw User` (merah bila > 3 hari),
  jumlah baris `Raw Txn`, serta **impor terakhir** (waktu, oleh siapa, file, jumlah baris) untuk Upload CSV dan
  Import Master Target. Impor mulai tercatat setelah `Code.gs` & `TargetImport.gs` versi ini dipasang
  ("oleh" hanya terisi bila Google mengizinkan membaca email pengimpor).
- **Kesehatan data**: kolom wajib/opsional `[Use] Raw Txn`, header `Raw Txn` A–S, kolom `Raw User`, sheet Validation;
  branch tanpa Region; baris tanpa Payment Date/Academic Year; New Product Type yang tidak masuk kolom produk;
  nilai yang tidak ada di Validation saat impor terakhir; branch `Raw User` yang tidak ada di transaksi;
  Week tidak valid & Cluster tak dikenal di tab target; nama Target Agent yang tidak ada di transaksi dan baris
  Target Agent yang tidak valid.
- **Kelengkapan target** per Academic Year: matriks branch × bulan (✓ = Target Bulanan + semua minggu terisi,
  `M 3/5` = sebagian, – = belum ada), Target Annual, hasil **Cek Target Mingguan vs Bulanan**, dan agent aktif
  (bertransaksi 8 minggu terakhir) yang belum punya Target Agent lengkap untuk bulan berjalan.
- **Muat ulang cache**: membersihkan cache server (tab User Access) dan memuat ulang data semua halaman.

## Login Log (akses pertama per hari)
- Tab **`Login Log`** dengan header baris 1: `Email | Name | Branch | Date | Time | Cara Masuk`
  (dicari berdasarkan nama; kolom `Cara Masuk` ditambahkan otomatis bila belum ada).
- Setiap pengguna dicatat **sekali per hari** (zona waktu spreadsheet) saat pertama kali mengakses dashboard hari itu:
  - `Cara Masuk` = **Kode OTP** (login dengan kode email) atau **Sesi tersimpan** (membuka dashboard dengan sesi yang masih berlaku,
    termasuk dashboard yang dibiarkan terbuka melewati tengah malam).
  - `Name` dari kolom Nama, `Branch` dari kolom Akses di User Access (`ALL` atau daftar branch/region dipisah koma).
- Penanda "sudah dicatat hari ini" disimpan di Script Properties (`llog:<hash email>`) + cache, jadi akses berikutnya di hari
  yang sama tidak membaca/menulis sheet. Baris kosong yang sudah diberi format/garis di tab tetap dipakai berurutan.
- Bila tab tidak ada atau penulisan gagal, dashboard tetap berjalan (pencatatan dilewati).
  Matikan dengan mengosongkan `AUTH_CONFIG.LOGIN_LOG_SHEET` di `Auth.gs`.
- **Settings › Pengguna aktif** (khusus Admin, dari tab Login Log + User Access): jumlah pengguna aktif hari ini,
  7 hari & 30 hari terakhir (dari total pengguna terdaftar & aktif di User Access), pengguna tidak aktif 30 hari, grafik
  pengguna per hari 30 hari terakhir, dan daftar pengguna (Nama, Email, Akses, Terakhir akses, Cara masuk, Hari aktif 30 hari).
  Filter "Tidak aktif 30 hari" menampilkan pengguna terdaftar yang belum membuka dashboard 30 hari terakhir (termasuk yang
  belum pernah). Email yang ada di log tetapi sudah tidak aktif di User Access diberi label "tidak lagi terdaftar".

## Keamanan tambahan
- Fungsi impor (`importRawTxn`, `importMasterTarget`) hanya bisa dijalankan dari dialog yang dibuka lewat **menu
  spreadsheet** (kunci sekali pakai), sehingga tidak bisa dipanggil dari web app.

## Pemasangan
1. Tambahkan file script **`Auth`** (`apps-script/Auth.gs`) dan **`Products`** (`apps-script/Products.gs`). Salin ulang: `WebApp.gs`, `Students.gs`, `Agents.gs`,
   `Code.gs`, `TargetImport.gs`, serta file HTML `Dashboard`, `Upload`, `TargetUpload`.
2. Di editor pilih fungsi **`authorizeOnce`** → **Run** → setujui izin (kirim email atas nama Anda).
3. **Deploy → Manage deployments → Edit** → *Execute as*: **Me**, *Who has access*: **Anyone**
   (login sudah ditangani kode email; pilih *Anyone with Google account* bila pengguna juga harus login Google) →
   **New version** → Deploy.
4. Kuota kirim email Google Workspace ± 1.500/hari (kode hanya dikirim saat login).
