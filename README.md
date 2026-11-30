# Sistem Dokumen Dinas Disperkim

[![Demo](https://github.com/KieL0712/Dashboard-Disperkim/actions/workflows/pages.yml/badge.svg)](https://github.com/KieL0712/Dashboard-Disperkim/actions/workflows/pages.yml)

Aplikasi web untuk mengelola arsip dokumen dan laporan wajib setiap bidang di Dinas Perumahan dan Kawasan Permukiman (Disperkim) Kota Batu, dengan penyimpanan di Google Drive. Dibuat selama magang MBKM di Disperkim Kota Batu.

**Demo:** https://kiel0712.github.io/Dashboard-Disperkim/

Demo berjalan sepenuhnya di browser dengan data contoh. Demo tidak terhubung ke Google Drive atau data dinas, dan nama berkasnya memakai kode pegawai (P01, P02) sebagai pengganti nama orang. Masuk sebagai **Admin** atau **Operator Perumahan** lewat tombol di halaman login (sandi `demo123`). Unggahan, perubahan nama, dan penghapusan di demo hanya tersimpan di tab browser itu.

![Beranda Sistem Dokumen Dinas](docs/screenshot.png)

## Fitur

**Beranda**
- Satu kalimat status di bagian atas: sisa hari menuju tenggat laporan tahun berjalan, jumlah laporan yang sudah masuk, isi arsip, dan unggahan terakhir.
- Satu laci per bidang yang berisi:
  - jumlah laporan yang sudah masuk dan kekurangannya, dirinci per jenis laporan;
  - tiga unggahan terakhir bidang itu;
  - grafik unggahan per bulan, dengan skala yang sama untuk semua bidang supaya bisa dibandingkan.
- Klik baris jenis laporan untuk langsung membuka laporan bidang itu.
- Operator melihat semua bidang, tetapi tombol unggah hanya muncul di bidangnya sendiri.

**Arsip dokumen**
- Dokumen tersimpan di Google Drive dengan folder yang dibuat otomatis per bidang, sub-bidang, dan tahun.
- Unggah, pratinjau, unduh, ganti nama, pindah folder, dan hapus dokumen. Hapus dan pindah hanya bisa dilakukan admin.
- Pencarian di semua folder, dan pembersihan file ganda dalam satu folder.

**Laporan wajib**
- Jenis laporan dan kuota per bidang dan per jenis diatur admin, bisa berbeda tiap tahun. Bawaannya Laporan Kinerja, Pakta Integritas, dan Perjanjian Kinerja; kuota 0 berarti tanpa target.
- Progres pemenuhan kuota per bidang dan per jenis.
- Cetak rekap laporan ke PDF: ringkasan, tabel per bidang dan jenis laporan, serta daftar file.

**Pengguna dan keamanan akses**
- Dua peran: admin (semua bidang) dan operator (satu bidang). Batas akses operator diperiksa di server, bukan hanya di tampilan.
- Manajemen pengguna dari antarmuka: tambah, ubah bidang, nonaktifkan, reset kata sandi.
- Log aktivitas untuk login, unggah, hapus, ganti nama, pindah, ekspor PDF, dan perubahan pengguna, dengan filter dan halaman.
- Sesi berakhir otomatis setelah 8 jam. Tersedia tema gelap dan terang.

## Teknologi

| Bagian | Teknologi |
|---|---|
| Server | Node.js, Express, express-session, Multer (unggah file), PDFKit (rekap PDF) |
| Penyimpanan dokumen | Google Drive API (googleapis) dengan OAuth2 |
| Data aplikasi | File JSON lokal di `data/`: pengguna, pengaturan, log aktivitas |
| Antarmuka | HTML, CSS, dan JavaScript tanpa framework |
| Demo | Halaman statis di GitHub Pages; permintaan `fetch` ke `/api` dijawab oleh data contoh di browser |
| Pengujian | Black box testing API: equivalence partitioning, boundary value analysis, decision table |

## Struktur

```
server.js                     Server Express: autentikasi, API dokumen, laporan, pengguna, rekap PDF
public/index.html             Halaman login
public/dashboard.html         Dashboard
public/js/dashboard.js        Logika antarmuka
public/css/dashboard.css      Gaya tampilan
demo/                         Mode demo: data contoh, pencegat fetch, panel akun demo
scripts/build-demo.mjs        Merakit demo statis ke _site/ dari public/ + demo/
.github/workflows/pages.yml   Menerbitkan demo ke GitHub Pages setiap push ke main
blackbox.test.js              Uji black box API
credentials.example.json      Contoh format kredensial OAuth2 Google
data/                         Dibuat otomatis saat pertama dijalankan (tidak di-commit)
```

## Menjalankan di komputer

**1. Pasang dependensi** (butuh Node.js 18 atau lebih baru)
```bash
npm install
```

**2. Siapkan Google Drive API**
1. Buka [Google Cloud Console](https://console.cloud.google.com), buat project, lalu aktifkan **Google Drive API**.
2. Di **APIs & Services → Credentials**, buat **OAuth client ID** bertipe *Web application* dengan redirect URI `http://localhost:3000/auth/google/callback`.
3. Unduh file JSON-nya dan simpan sebagai `credentials.json` di folder proyek. Formatnya sama dengan `credentials.example.json`.
4. Buat satu folder di Google Drive sebagai folder utama, lalu salin ID-nya dari URL folder.

**3. Buat file `.env`**

| Variabel | Isi |
|---|---|
| `PORT` | Port server, misalnya `3000` |
| `SESSION_SECRET` | String acak yang panjang |
| `ADMIN_PASSWORD` | Kata sandi awal akun admin |
| `PASS_SEKRETARIAT`, `PASS_CIPTAKARYA`, `PASS_PERUMAHAN`, `PASS_BINAKONSTRUKSI`, `PASS_UPTPALD` | Kata sandi awal akun operator tiap bidang |
| `GOOGLE_CREDENTIALS_PATH` | `./credentials.json` |
| `GOOGLE_TOKEN_PATH` | `./token.json` |
| `OAUTH_REDIRECT_URL` | `http://localhost:3000/auth/google/callback` |
| `GDRIVE_ROOT_FOLDER_ID` | ID folder utama di Google Drive |

Kata sandi dari `.env` hanya dipakai saat pertama kali dijalankan. Setelah itu akun dikelola lewat menu **Pengguna**.

**4. Jalankan**
```bash
npm start          # atau: npm run dev (otomatis restart saat file berubah)
```
Buka http://localhost:3000, masuk sebagai admin, lalu hubungkan Google Drive saat diminta. Token akses disimpan di `token.json`.

**Menjalankan demo tanpa Google Drive**
```bash
npm run build:demo
python3 -m http.server 8080 -d _site     # lalu buka http://localhost:8080
```

## Pengujian

```bash
PORT=4123 node blackbox.test.js
```
Skrip menyalakan server, menguji endpoint API dengan data valid dan tidak valid, lalu mematikan server. Uji ini menulis ke `data/` yang sedang dipakai, termasuk membuat akun uji `usertest2`. Jadi jalankan di salinan proyek atau hapus akun itu sesudahnya.

## Rencana pengembangan

- Menyimpan kata sandi dalam bentuk hash (misalnya scrypt atau bcrypt). Saat ini kata sandi di `data/users.json` belum di-hash.
- Menolak server berjalan bila kata sandi di `.env` kosong. Saat ini server memakai kata sandi bawaan bila variabelnya tidak diisi.
- Mengganti penyimpanan JSON lokal dengan basis data agar aman untuk banyak pengguna bersamaan.
- Memisahkan folder data untuk pengujian supaya uji tidak menyentuh data yang sedang dipakai.

## Keamanan konfigurasi

File `.env`, `credentials.json`, `token.json`, dan folder `data/` berisi rahasia dan data pengguna, sehingga tidak di-commit ke repo ini.
