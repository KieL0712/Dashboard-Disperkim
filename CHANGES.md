# 🆕 Update — Rekap Laporan PDF + 3 Fitur Sebelumnya

> ⚠️ **WAJIB jalankan `npm install` setelah extract** — update ini menambah dependency baru (`pdfkit`).

---

## Iterasi Terbaru: 📑 Cetak Rekap Laporan ke PDF

Admin dan operator sekarang bisa **cetak rekap progress laporan ke PDF profesional**, siap untuk dilaporkan ke pimpinan.

### Akses
- Halaman **Laporan** → tombol **"📑 Cetak Rekap PDF"** di kanan atas
- Modal akan muncul untuk pilih: **Tahun**, **Bidang** (admin saja), dan opsi **sertakan daftar file**

### Isi PDF (4 bagian)

1. **Header / Cover**
   - Judul: "REKAP LAPORAN [Tahun]"
   - Bidang cakupan, tanggal cetak, dicetak oleh siapa

2. **Ringkasan Eksekutif**
   - 4 kotak stats: Total Kuota, Terupload, Belum Lengkap, % Pemenuhan
   - Banner status besar dengan warna sesuai pencapaian (hijau/kuning/merah)

3. **Tabel Detail per Bidang × Jenis**
   - Baris per (bidang, jenis laporan): kuota, terupload, kurang, persentase
   - Subtotal per bidang
   - Grand total di akhir
   - Warna persentase: hijau ≥ 100%, kuning ≥ 60%, merah < 60%

4. **Daftar File Laporan** (opsional, bisa di-uncheck untuk PDF lebih ringkas)
   - Per (bidang, jenis), list lengkap file dengan tanggal upload & uploader
   - Auto pagination kalau panjang

### Akses kontrol (server-side)
- **Operator**: dipaksa hanya bisa cetak rekap untuk bidangnya sendiri (server enforce, tidak bisa dibypass dari frontend)
- **Admin**: bisa pilih semua bidang, atau spesifik 1 bidang

### Audit
Setiap export PDF otomatis tercatat di Log Aktivitas dengan action `EXPORT_PDF`, lengkap dengan tahun & scope bidang.

---

## Iterasi Sebelumnya (masih aktif)

### 📜 Audit Log
Sidebar admin → **Log Aktivitas**. Semua aksi penting (LOGIN, UPLOAD, DELETE, RENAME, MOVE, EXPORT_PDF, USER_*, PASSWORD_CHANGE) tercatat di `data/audit.json`. Filter berdasarkan aksi/user/tanggal, plus pagination.

### 👥 Manajemen Pengguna
Sidebar admin → **Pengguna**. Tambah operator baru, ubah profil/bidang, reset password, nonaktifkan akun, hapus user — semua dari UI.

Plus tombol **🔑 Ubah Password** di sidebar untuk semua user.

### ⏰ Reminder Deadline
Banner di Beranda dengan 3 level urgensi (info/warn/urgent), otomatis muncul kalau ada laporan tahun berjalan yang belum capai kuota.

### 🌙 Default Dark Mode
Default theme dark untuk user baru. Toggle masih berfungsi.

### 📊 Beranda yang Lebih Informatif
- Aktivitas Terbaru: 10 file terakhir diupload
- Yang Perlu Diselesaikan: list bidang/jenis yang belum capai kuota (admin: aggregate per bidang, operator: per jenis)
- 4 stats card role-aware: Total Dokumen, Progress Laporan %, Upload Bulan Ini, Upload Terakhir

---

## File yang dimodifikasi (iterasi PDF)

| File | Perubahan |
|------|-----------|
| `package.json` | Tambah `pdfkit ^0.14.0` di dependencies |
| `server.js` | • Lazy-load pdfkit (defensive)<br>• Function `gatherRekapData()` untuk kumpulkan data per bidang/jenis<br>• Function `buildRekapPDF()` ~250 baris, render PDF lengkap<br>• Endpoint `GET /api/laporan/rekap-pdf?tahun=YYYY[&bidang=X][&include_files=0]`<br>• Server-side enforcement: operator hanya bidangnya |
| `public/dashboard.html` | • Tombol "📑 Cetak Rekap PDF" di header halaman Laporan<br>• Modal `#modalRekapPdf` untuk pilih tahun/bidang/include_files |
| `public/js/dashboard.js` | • `openRekapPdfModal()`, `closeRekapPdfModal()`, `downloadRekapPdf()`<br>• Tambah `EXPORT_PDF` ke `ACTION_META` audit log<br>• Loading state dengan spinner di tombol download |
| `public/css/dashboard.css` | • `.page-header-actions` (flex container untuk tombol kanan atas)<br>• `.form-checkbox-label` (styling label dengan checkbox)<br>• `.spinner-sm` (spinner inline untuk tombol)<br>• Responsive untuk mobile (page header jadi stack vertical) |

---

## Endpoint API Baru (iterasi PDF)

### `GET /api/laporan/rekap-pdf`

Query params:
- `tahun` (wajib) — tahun laporan, contoh: `2026`
- `bidang` (opsional) — nama bidang spesifik, contoh: `PERUMAHAN`. Kalau kosong & user admin → semua bidang.
- `include_files` (opsional) — `0` untuk skip daftar file, default include.

Response:
- `200 application/pdf` dengan `Content-Disposition: attachment; filename="rekap-laporan-...pdf"`
- `400` jika tahun/bidang tidak valid
- `403` jika operator coba akses bidang lain
- `503` jika modul `pdfkit` belum terinstall di server

---

## ⚠️ Catatan Deploy

**WAJIB run `npm install`** setelah extract zip ini — karena `pdfkit` adalah dependency baru.

Kalau lupa: server tetap jalan tanpa crash (lazy load), tapi tombol "Cetak Rekap PDF" akan kasih toast error: *"Modul pdfkit belum terinstall di server. Jalankan: npm install"*. Setelah install, restart server.

**Tidak ada migrasi**, tidak ada perubahan struktur data lama.

---

## Cara Deploy

```bash
unzip disperkim-sistem-dokumen.zip
cd disperkim-sistem-dokumen

npm install      # WAJIB — install pdfkit & dependencies lain
npm start
```

Buka **http://localhost:3000**, hard reload (Ctrl+Shift+R / Cmd+Shift+R), masuk → halaman Laporan → klik tombol "📑 Cetak Rekap PDF".
