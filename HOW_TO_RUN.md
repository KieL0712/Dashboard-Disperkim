# 🚀 Cara Menjalankan

## ⚠️ PENTING: Jalankan `npm install` setelah extract!

Update terbaru ini menambahkan dependency baru (`pdfkit` untuk fitur Rekap PDF). Pastikan jalankan `npm install` sebelum start server, agar tidak ada error.

## Langkah cepat

```bash
# 1. Install dependencies (WAJIB setelah update)
npm install

# 2. Jalankan server
npm start

# (atau dev mode dengan auto-restart)
npm run dev
```

Buka browser: **http://localhost:3000**

> Hard reload browser (Ctrl+Shift+R / Cmd+Shift+R) supaya CSS & JS yang baru ke-load — kalau sebelumnya sudah pernah buka aplikasi ini.

---

## Kalau lupa `npm install`

Server tetap akan jalan, tapi akan tampil warning di console:
```
[pdfkit] module belum terinstall — fitur Rekap PDF nonaktif. Jalankan: npm install
```

Fitur lain akan berfungsi normal — hanya **tombol "Cetak Rekap PDF"** di halaman Laporan yang akan kasih error toast saat diklik. Setelah `npm install`, restart server dan fitur akan aktif.

---

## Akun yang tersedia

| Username | Password (default) | Bidang |
|----------|--------------------|--------|
| `admin` | `admin123` | Semua |
| `op_sekretariat` | `sekretariat123` | SEKRETARIAT |
| `op_ciptakarya` | `ciptakarya123` | CIPTA KARYA |
| `op_perumahan` | `perumahan123` | PERUMAHAN |
| `op_binakonstruksi` | `binakonstruksi123` | BINA KONSTRUKSI |
| `op_uptpald` | `uptpald123` | UPT PALD |

**Catatan:** setelah pertama kali run, password di-store di `data/users.json`. Edit `.env` setelah itu **tidak akan** mengubah password — gunakan UI Admin (menu **Pengguna**) untuk mengelola akun.

---

## Apa yang baru?

Lihat **`CHANGES.md`** untuk detail. Rangkuman pembaruan:

- 📑 **Cetak Rekap Laporan ke PDF** (baru)
- 📜 **Audit Log** — riwayat semua aksi sistem
- 👥 **Manajemen Pengguna** dari UI (tanpa edit `.env`)
- ⏰ **Reminder Deadline** laporan tahun berjalan
- 🌙 **Default Dark Mode**
- 📊 **Beranda** dengan Aktivitas Terbaru & Yang Perlu Diselesaikan
- 4 stats card di Beranda jadi role-aware

---

## Setup pertama kali (kalau ini deployment baru)

Lihat `README.md` untuk panduan lengkap konfigurasi Google Drive API + OAuth2.
