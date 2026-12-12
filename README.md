# Sistem Dokumen Dinas Disperkim

## Bidang mana yang perlu ditindaklanjuti?

Data demo memuat 147 dari 210 laporan wajib. Kekurangan terbesar ada di Cipta Karya, sedangkan persentase pemenuhan terendah ada di Bina Konstruksi. Keduanya memerlukan tindak lanjut berbeda.

![Beban pelaporan](insights/figure.svg)

[Studi interaktif](https://kiel0712.github.io/disperkim.html?lang=id) · [Tabel hasil](insights/results.csv) · [Kode Python](insights/report.py)

Saya menghitung pemenuhan sampai batas kuota tiap jenis, lalu menjumlahkannya. Kelebihan satu jenis tidak menutup kekurangan jenis lain. Dokumen SOP tidak memiliki target.

Angka berasal dari kondisi awal demo publik. Data ini tidak mengukur kinerja pegawai atau menggambarkan isi arsip dinas yang sebenarnya.

Jalankan `python insights/report.py` dari akar repositori untuk menghitung ulang tabel hasil. 

[![Demo](https://github.com/KieL0712/Dashboard-Disperkim/actions/workflows/pages.yml/badge.svg)](https://github.com/KieL0712/Dashboard-Disperkim/actions/workflows/pages.yml)

Selama magang MBKM di Dinas Perumahan dan Kawasan Permukiman (Disperkim) Kota Batu, saya membuat aplikasi untuk memantau laporan dari lima bidang. Sebelumnya, staf perlu membuka folder Google Drive satu per satu untuk mengetahui laporan yang masih kurang. Sekarang jumlah laporan yang sudah masuk, sisa kuota, dan tenggatnya bisa dilihat di beranda.

**Demo:** https://kiel0712.github.io/Dashboard-Disperkim/

Di halaman masuk, pilih **Admin** untuk melihat pengaturan kuota atau **Operator Perumahan** untuk mencoba unggah laporan. Demo memakai arsip contoh. Perubahan hanya tersimpan di tab browser yang sedang dibuka.

![Beranda Sistem Dokumen Dinas](docs/screenshot.png)

<!-- detail -->
### Dokumen apa yang masih kurang?

Cipta Karya kekurangan 13 perjanjian kinerja dan Perumahan kekurangan sembilan. Melengkapi dua kelompok ini akan mengurangi 22 dari 63 laporan yang kurang di demo.

![Kekurangan per jenis · demo](insights/detail.svg)

LK berarti laporan kinerja, PI pakta integritas, dan PK perjanjian kinerja. Setiap sel menunjukkan kekurangan terhadap target per bidang dan jenis. Warna menggambarkan jumlah berkas yang kurang.

[Data grafik](insights/detail.csv) · [Skrip Python](insights/detail.py) · [Buka visualisasi](https://kiel0712.github.io/disperkim.html?lang=id#detail-study)

Jalankan `python insights/detail.py` dari akar repositori untuk menghasilkan kembali tabel ini dari data yang disertakan.

<!-- /detail -->

## Fitur

**Beranda**
- Bagian atas beranda menunjukkan berapa hari tersisa sebelum tenggat, berapa laporan yang sudah masuk, dan berkas apa yang terakhir diunggah.
- Buka nama bidang untuk melihat tiga rincian berikut.
  - jumlah laporan yang sudah masuk dan kekurangannya, dirinci per jenis laporan;
  - tiga unggahan terakhir bidang itu;
  - grafik unggahan per bulan, dengan skala yang sama untuk semua bidang supaya bisa dibandingkan.
- Klik baris jenis laporan untuk langsung membuka laporan bidang itu.
- Operator melihat semua bidang, tetapi tombol unggah hanya muncul di bidangnya sendiri.

**Arsip dokumen**
- Dokumen tersimpan di Google Drive dengan folder yang dibuat otomatis per bidang, sub-bidang, dan tahun.
- Unggah, pratinjau, unduh, ganti nama, pindah folder, dan hapus dokumen. Hapus dan pindah hanya bisa dilakukan admin.
- Staf bisa mencari dokumen lintas folder dan memeriksa berkas ganda di dalam satu folder.

**Laporan wajib**
- Jenis laporan dan kuota per bidang dan per jenis diatur admin, bisa berbeda tiap tahun. Bawaannya Laporan Kinerja, Pakta Integritas, dan Perjanjian Kinerja; kuota 0 berarti tanpa target.
- Setiap bidang bisa melihat berapa laporan yang sudah masuk dan berapa lagi yang dibutuhkan untuk tiap jenis laporan.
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
data/                         Dibuat otomatis saat pertama dijalankan (tidak di-commit)
```

## Menjalankan di komputer

Proyek memakai Node.js 18 atau lebih baru. Jalankan `npm install` dari folder proyek untuk memasang dependensi. Versi dinas memerlukan konfigurasi server dan koneksi ke folder Google Drive yang digunakan untuk menyimpan laporan. Setelah konfigurasi siap, jalankan `npm start` dan buka `http://localhost:3000`.

**Mencoba demo dengan data contoh**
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

- Memperbaiki penyimpanan kata sandi dan memeriksa kelengkapan konfigurasi akun saat server mulai berjalan.
- Mengganti penyimpanan JSON lokal dengan basis data agar aman untuk banyak pengguna bersamaan.
- Memisahkan folder data untuk pengujian supaya uji tidak menyentuh data yang sedang dipakai.
