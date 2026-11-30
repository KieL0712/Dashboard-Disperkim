require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const { google } = require('googleapis');
const { Readable } = require('stream');
const path = require('path');
const fs = require('fs');

// pdfkit dimuat lazy & defensive supaya server tetap jalan kalau npm install
// belum dijalankan setelah update (endpoint PDF akan kasih error jelas)
let PDFDocument = null;
try { PDFDocument = require('pdfkit'); }
catch (_) { console.warn('[pdfkit] module belum terinstall — fitur Rekap PDF nonaktif. Jalankan: npm install'); }

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

// ============================================================
// KONFIGURASI BIDANG & TAHUN
// ============================================================
let BIDANG = [
  'SEKRETARIAT',
  'CIPTA KARYA',
  'PERUMAHAN',
  'BINA KONSTRUKSI',
  'UPT PALD',
];

// TAHUN sekarang dinamis — dikelola via Pengaturan (di-load dari settings.json)
let TAHUN = Array.from({ length: 9 }, (_, i) => String(2020 + i));

// ============================================================
// KONFIGURASI PENGGUNA
// ─────────────────────────────────────────────────────────────
//  role: 'admin'    → akses penuh (upload semua bidang, hapus)
//  role: 'operator' + bidang → hanya bisa upload ke bidangnya sendiri
//                              tapi bisa view & download semua bidang
//
//  Default users di-bootstrap dari .env saat pertama kali run
//  (file users.json belum ada). Setelahnya, USERS disimpan di
//  data/users.json dan bisa di-edit dari UI Admin.
// ============================================================
const DATA_DIR    = path.join(__dirname, 'data');
const USERS_PATH  = path.join(DATA_DIR, 'users.json');
const AUDIT_PATH  = path.join(DATA_DIR, 'audit.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const AUDIT_MAX   = 5000;   // simpan max 5000 entry, sisanya di-rotate

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function defaultUsers() {
  return {
    admin: {
      password:    process.env.ADMIN_PASSWORD    || 'admin123',
      role:        'admin',
      namaLengkap: 'Administrator',
      bidang:      null,
      active:      true,
    },
    op_sekretariat: {
      password:    process.env.PASS_SEKRETARIAT  || 'sekretariat123',
      role:        'operator',
      namaLengkap: 'Operator Sekretariat',
      bidang:      'SEKRETARIAT',
      active:      true,
    },
    op_ciptakarya: {
      password:    process.env.PASS_CIPTAKARYA   || 'ciptakarya123',
      role:        'operator',
      namaLengkap: 'Operator Cipta Karya',
      bidang:      'CIPTA KARYA',
      active:      true,
    },
    op_perumahan: {
      password:    process.env.PASS_PERUMAHAN    || 'perumahan123',
      role:        'operator',
      namaLengkap: 'Operator Perumahan',
      bidang:      'PERUMAHAN',
      active:      true,
    },
    op_binakonstruksi: {
      password:    process.env.PASS_BINAKONSTRUKSI || 'binakonstruksi123',
      role:        'operator',
      namaLengkap: 'Operator Bina Konstruksi',
      bidang:      'BINA KONSTRUKSI',
      active:      true,
    },
    op_uptpald: {
      password:    process.env.PASS_UPTPALD      || 'uptpald123',
      role:        'operator',
      namaLengkap: 'Operator UPT PALD',
      bidang:      'UPT PALD',
      active:      true,
    },
  };
}

let USERS = {};

function loadUsers() {
  try {
    if (fs.existsSync(USERS_PATH)) {
      USERS = JSON.parse(fs.readFileSync(USERS_PATH, 'utf8'));
    } else {
      USERS = defaultUsers();
      saveUsers();
      console.log('[users] Initialized', USERS_PATH, 'from .env defaults');
    }
  } catch (err) {
    console.error('[users] Gagal load users.json:', err.message);
    USERS = defaultUsers();
  }
}

function saveUsers() {
  try {
    fs.writeFileSync(USERS_PATH, JSON.stringify(USERS, null, 2));
  } catch (err) {
    console.error('[users] Gagal save users.json:', err.message);
  }
}

loadUsers();

// ============================================================
// SETTINGS (Tahun Aktif, Jenis Laporan, Kuota)
// ============================================================
const ALL_TAHUN_POOL = Array.from({ length: 15 }, (_, i) => String(2018 + i)); // 2018–2032

function defaultSettings() {
  return {
    tahunAktif:  Array.from({ length: 9 }, (_, i) => String(2020 + i)),
    jenisLaporan: ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
    bidang: ['SEKRETARIAT', 'CIPTA KARYA', 'PERUMAHAN', 'BINA KONSTRUKSI', 'UPT PALD'],
    kuotaBidang: {
      'SEKRETARIAT':     24,
      'CIPTA KARYA':     19,
      'BINA KONSTRUKSI':  7,
      'PERUMAHAN':       12,
      'UPT PALD':         9,
    },
    kuotaJenis: {
      'Laporan Kinerja':    null,
      'Pakta Integritas':   null,
      'Perjanjian Kinerja': null,
    },
    jenisBidang: {
      'SEKRETARIAT':     ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
      'CIPTA KARYA':     ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
      'PERUMAHAN':       ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
      'BINA KONSTRUKSI': ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
      'UPT PALD':        ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'],
    },
    kuotaJenisBidang: {
      'SEKRETARIAT':     { 'Laporan Kinerja': 24, 'Pakta Integritas': 24, 'Perjanjian Kinerja': 24 },
      'CIPTA KARYA':     { 'Laporan Kinerja': 19, 'Pakta Integritas': 19, 'Perjanjian Kinerja': 19 },
      'PERUMAHAN':       { 'Laporan Kinerja': 12, 'Pakta Integritas': 12, 'Perjanjian Kinerja': 12 },
      'BINA KONSTRUKSI': { 'Laporan Kinerja':  7, 'Pakta Integritas':  7, 'Perjanjian Kinerja':  7 },
      'UPT PALD':        { 'Laporan Kinerja':  9, 'Pakta Integritas':  9, 'Perjanjian Kinerja':  9 },
    },
    // Konfigurasi per tahun — jika kosong, semua tahun ikut setting global di atas
    perTahun: {},
  };
}

let appSettings = defaultSettings();

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
      const def = defaultSettings();
      appSettings = {
        tahunAktif:   Array.isArray(raw.tahunAktif)   ? raw.tahunAktif   : def.tahunAktif,
        jenisLaporan: Array.isArray(raw.jenisLaporan) ? raw.jenisLaporan : def.jenisLaporan,
        bidang:       Array.isArray(raw.bidang)        ? raw.bidang        : def.bidang,
        kuotaBidang:  (raw.kuotaBidang && typeof raw.kuotaBidang === 'object')
                        ? raw.kuotaBidang : def.kuotaBidang,
        kuotaJenis:   (raw.kuotaJenis && typeof raw.kuotaJenis === 'object')
                        ? raw.kuotaJenis : def.kuotaJenis,
        jenisBidang:  (raw.jenisBidang && typeof raw.jenisBidang === 'object')
                        ? raw.jenisBidang : def.jenisBidang,
        kuotaJenisBidang: (raw.kuotaJenisBidang && typeof raw.kuotaJenisBidang === 'object')
                        ? raw.kuotaJenisBidang
                        : (() => {
                            // Migration: derive from kuotaBidang × jenisBidang
                            const kqb = {};
                            const bidangList = Array.isArray(raw.bidang) ? raw.bidang : def.bidang;
                            const jenisList  = Array.isArray(raw.jenisLaporan) ? raw.jenisLaporan : def.jenisLaporan;
                            const kuota      = (raw.kuotaBidang && typeof raw.kuotaBidang === 'object') ? raw.kuotaBidang : def.kuotaBidang;
                            const jbMap      = (raw.jenisBidang && typeof raw.jenisBidang === 'object') ? raw.jenisBidang : def.jenisBidang;
                            for (const b of bidangList) {
                              kqb[b] = {};
                              const aktif = Array.isArray(jbMap[b]) ? jbMap[b] : jenisList;
                              for (const j of aktif) { kqb[b][j] = Number(kuota[b]) || 0; }
                            }
                            return kqb;
                          })(),
        subBidang: (raw.subBidang && typeof raw.subBidang === 'object')
                        ? (() => {
                            // Deteksi format lama {bidang: [list]} → migrate ke {bidang: {tahun: [list]}}
                            const sb  = raw.subBidang;
                            const out = {};
                            const bidangList = Array.isArray(raw.bidang) ? raw.bidang : def.bidang;
                            for (const b of bidangList) {
                              if (Array.isArray(sb[b])) {
                                // Format lama: distribute ke semua tahun aktif
                                out[b] = {};
                                const tahunList = Array.isArray(raw.tahunAktif) ? raw.tahunAktif : def.tahunAktif;
                                for (const t of tahunList) out[b][t] = [...(sb[b] || [])];
                              } else {
                                out[b] = (sb[b] && typeof sb[b] === 'object') ? sb[b] : {};
                              }
                            }
                            return out;
                          })()
                        : (() => {
                            const sb = {};
                            const bidangList = Array.isArray(raw.bidang) ? raw.bidang : def.bidang;
                            for (const b of bidangList) sb[b] = {};
                            return sb;
                          })(),
        // Konfigurasi per-tahun (jenis laporan & kuota bisa berbeda tiap tahun)
        perTahun: (raw.perTahun && typeof raw.perTahun === 'object') ? raw.perTahun : {},
      };
    } else {
      appSettings = defaultSettings();
      saveSettings();
    }
    // Sync runtime variables
    TAHUN          = appSettings.tahunAktif;
    JENIS_LAPORAN  = appSettings.jenisLaporan;
    LAPORAN_QUOTA  = appSettings.kuotaBidang;
    BIDANG         = appSettings.bidang || BIDANG;
    console.log('[settings] Loaded:', SETTINGS_PATH);
  } catch (err) {
    console.error('[settings] Gagal load settings.json:', err.message);
    appSettings = defaultSettings();
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(appSettings, null, 2));
  } catch (err) {
    console.error('[settings] Gagal save settings.json:', err.message);
  }
}

/**
 * Ambil konfigurasi jenis laporan & kuota untuk tahun tertentu.
 * Jika ada override per-tahun di settings, gunakan itu; jika tidak, pakai global.
 */
function getSettingsForTahun(tahun) {
  const pt = (appSettings.perTahun && appSettings.perTahun[tahun]) || {};
  return {
    jenisLaporan:     Array.isArray(pt.jenisLaporan)           ? pt.jenisLaporan     : JENIS_LAPORAN,
    jenisBidang:      (pt.jenisBidang && typeof pt.jenisBidang === 'object')
                        ? pt.jenisBidang     : (appSettings.jenisBidang || {}),
    kuotaJenisBidang: (pt.kuotaJenisBidang && typeof pt.kuotaJenisBidang === 'object')
                        ? pt.kuotaJenisBidang : (appSettings.kuotaJenisBidang || {}),
  };
}

// ============================================================
// AUDIT LOG
// ============================================================
let auditCache = [];

function loadAudit() {
  try {
    if (fs.existsSync(AUDIT_PATH)) {
      auditCache = JSON.parse(fs.readFileSync(AUDIT_PATH, 'utf8'));
      if (!Array.isArray(auditCache)) auditCache = [];
    }
  } catch (err) {
    console.error('[audit] Gagal load audit.json:', err.message);
    auditCache = [];
  }
}

function saveAudit() {
  try {
    fs.writeFileSync(AUDIT_PATH, JSON.stringify(auditCache, null, 2));
  } catch (err) {
    console.error('[audit] Gagal save audit.json:', err.message);
  }
}

/**
 * Catat aktivitas. Aman dipanggil tanpa await.
 * @param {object} req     - Express request (untuk ambil session user + IP)
 * @param {string} action  - Jenis aksi: LOGIN, LOGOUT, UPLOAD, DELETE, RENAME, MOVE, USER_CREATE, USER_UPDATE, USER_DELETE
 * @param {object} details - Info tambahan (file name, bidang, dll)
 */
function logAudit(req, action, details = {}) {
  try {
    const user = req?.session?.user || {};
    const ip   = (req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim()) || req?.ip || '';
    const entry = {
      id:         Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      timestamp:  new Date().toISOString(),
      action,
      username:   user.username    || details.username || '-',
      namaLengkap:user.namaLengkap || '-',
      role:       user.role        || '-',
      bidang:     user.bidang      || null,
      ip,
      ...details,
    };
    auditCache.unshift(entry);   // newest first
    if (auditCache.length > AUDIT_MAX) auditCache = auditCache.slice(0, AUDIT_MAX);
    saveAudit();
  } catch (err) {
    console.error('[audit] log fail:', err.message);
  }
}

loadAudit();

// ============================================================
// GOOGLE OAUTH2 SETUP
// ============================================================
const CREDENTIALS_PATH = process.env.GOOGLE_CREDENTIALS_PATH || './credentials.json';
const TOKEN_PATH       = process.env.GOOGLE_TOKEN_PATH       || './token.json';
const REDIRECT_URL     = process.env.OAUTH_REDIRECT_URL      || 'http://localhost:3000/auth/google/callback';
const SCOPES           = ['https://www.googleapis.com/auth/drive'];

let oauthCredentials;
try {
  const raw    = fs.readFileSync(CREDENTIALS_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  oauthCredentials = parsed.web || parsed.installed;
  if (!oauthCredentials) throw new Error('Format tidak dikenali (butuh key "web" atau "installed")');
} catch (err) {
  console.error('\n[ERROR] Gagal membaca credentials.json:', err.message);
  console.error('  Pastikan credentials.json berisi OAuth2 Client (bukan Service Account)');
  console.error('  Buat di: https://console.cloud.google.com > APIs & Services > Credentials\n');
  process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(
  oauthCredentials.client_id,
  oauthCredentials.client_secret,
  REDIRECT_URL
);

function loadSavedToken() {
  try {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    oauth2Client.setCredentials(token);
    return true;
  } catch { return false; }
}

function saveToken(token) {
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));
}

oauth2Client.on('tokens', (tokens) => {
  try {
    const existing = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    saveToken({ ...existing, ...tokens });
  } catch { saveToken(tokens); }
  console.log('[OAuth2] Token diperbarui otomatis.');
});

const isTokenLoaded = loadSavedToken();
const drive = google.drive({ version: 'v3', auth: oauth2Client });

function requireGoogleAuth(req, res, next) {
  const creds = oauth2Client.credentials;
  if (!creds || !creds.access_token) {
    return res.status(503).json({
      error: 'Google Drive belum terautentikasi. Admin buka /auth/google untuk otorisasi.',
      needsGoogleAuth: true,
    });
  }
  next();
}

// ============================================================
// CACHE FOLDER
// ============================================================
const folderCache = new Map();

// Mutex map: mencegah race condition saat dua request membuat folder bersamaan
// Key = cacheKey, Value = Promise yang sedang berjalan
const folderCreating = new Map();

// Hanya MENCARI folder, tidak membuat. Return null jika tidak ditemukan.
async function getFolder(name, parentId) {
  const cacheKey = `${name}::${parentId}`;
  if (folderCache.has(cacheKey)) return folderCache.get(cacheKey);
  try {
    const safeNama = name.replace(/'/g, "\\'");
    const q = `name='${safeNama}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`;
    const res = await drive.files.list({ q, fields: 'files(id, name)', pageSize: 1 });
    if (res.data.files.length > 0) {
      folderCache.set(cacheKey, res.data.files[0].id);
      return res.data.files[0].id;
    }
    return null;
  } catch {
    return null;
  }
}

async function getOrCreateFolder(name, parentId) {
  const cacheKey = `${name}::${parentId}`;
  if (folderCache.has(cacheKey)) return folderCache.get(cacheKey);

  // Jika sudah ada proses pembuatan folder yang sama, tunggu hasilnya
  // (mencegah race condition yang menyebabkan folder duplikat)
  if (folderCreating.has(cacheKey)) return folderCreating.get(cacheKey);

  const promise = (async () => {
    try {
      const safeNama = name.replace(/'/g, "\\'");
      const q = `name='${safeNama}' and mimeType='application/vnd.google-apps.folder' and '${parentId}' in parents and trashed=false`;
      const res = await drive.files.list({ q, fields: 'files(id, name)', pageSize: 1 });
      if (res.data.files.length > 0) {
        folderCache.set(cacheKey, res.data.files[0].id);
        return res.data.files[0].id;
      }
      const folder = await drive.files.create({
        requestBody: { name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
        fields: 'id',
      });
      folderCache.set(cacheKey, folder.data.id);
      return folder.data.id;
    } catch (err) {
      throw new Error(`Gagal mendapatkan/membuat folder "${name}": ${err.message}`);
    } finally {
      folderCreating.delete(cacheKey);
    }
  })();

  folderCreating.set(cacheKey, promise);
  return promise;
}

const DATA_ROOT_NAME = 'DATA';

async function getDataRootFolderId() {
  const rootId = process.env.GDRIVE_ROOT_FOLDER_ID;
  if (!rootId || rootId === 'ISI_DENGAN_ID_FOLDER_ROOT_GDRIVE_ANDA') {
    throw new Error('GDRIVE_ROOT_FOLDER_ID belum dikonfigurasi di file .env');
  }
  return await getOrCreateFolder(DATA_ROOT_NAME, rootId);
}

async function getFolderIdForBidangTahun(bidang, tahun) {
  const dataRootId = await getDataRootFolderId();
  const bidangId   = await getOrCreateFolder(bidang, dataRootId);
  return await getOrCreateFolder(tahun, bidangId);
}

function formatBytes(bytes) {
  if (!bytes) return '-';
  if (bytes < 1024)           return bytes + ' B';
  if (bytes < 1024 * 1024)    return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ============================================================
// MIDDLEWARE
// ============================================================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'rahasia-sistem-dokumen-2024',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 8 * 60 * 60 * 1000 },
}));
app.use(express.static(path.join(__dirname, 'public')));

// Wajib login
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.path.startsWith('/api/') || req.xhr || req.headers.accept?.includes('application/json')) {
    return res.status(401).json({ error: 'Sesi berakhir, silakan login kembali' });
  }
  res.redirect('/');
}

// Khusus admin
function requireAdmin(req, res, next) {
  if (req.session?.user?.role === 'admin') return next();
  res.status(403).json({ error: 'Akses ditolak: hanya admin' });
}

// Cek izin upload ke bidang tertentu
// - admin  → boleh ke semua bidang
// - operator → hanya ke bidangnya sendiri
function requireUploadPermission(req, res, next) {
  const user   = req.session?.user;
  const bidang = req.body?.bidang;

  if (!user) return res.status(401).json({ error: 'Sesi berakhir' });
  if (user.role === 'admin') return next();

  if (!user.bidang) {
    return res.status(403).json({ error: 'Akun ini tidak memiliki izin upload' });
  }
  if (user.bidang !== bidang) {
    return res.status(403).json({
      error: `Akun Anda hanya dapat mengupload ke bidang ${user.bidang}`,
    });
  }
  next();
}

// ============================================================
// ROUTES: GOOGLE OAUTH2
// ============================================================
app.get('/auth/google', requireAuth, requireAdmin, (req, res) => {
  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt:      'consent',
    scope:       SCOPES,
  });
  res.redirect(authUrl);
});

app.get('/auth/google/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error) return res.send(`<h2>Otorisasi dibatalkan: ${error}</h2><a href="/dashboard">Kembali</a>`);
  try {
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);
    saveToken(tokens);
    folderCache.clear();
    console.log('[OAuth2] Token berhasil disimpan ke', TOKEN_PATH);
    res.send(`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><title>Berhasil</title>
      <style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f4f6fb}
      .card{background:white;padding:40px;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,.08);text-align:center;max-width:400px}
      h2{color:#1A5CDB;margin-bottom:8px}p{color:#6B7A99;margin-bottom:24px}
      a{background:#1A5CDB;color:white;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600}</style>
      </head><body><div class="card">
      <h2>✅ Google Drive Terhubung!</h2>
      <p>OAuth2 berhasil. Sistem kini dapat mengakses Google Drive Anda.</p>
      <a href="/dashboard">Kembali ke Dashboard</a>
      </div></body></html>`);
  } catch (err) {
    console.error('[OAuth2] Gagal tukar code:', err.message);
    res.status(500).send(`<h2>Gagal: ${err.message}</h2><a href="/dashboard">Kembali</a>`);
  }
});

app.get('/api/google-auth-status', requireAuth, (req, res) => {
  const creds     = oauth2Client.credentials;
  const connected = !!(creds && creds.access_token);
  res.json({
    connected,
    authUrl: connected ? null : '/auth/google',
    message: connected ? 'Google Drive terhubung' : 'Google Drive belum diotorisasi',
  });
});

// ============================================================
// ROUTES: AUTENTIKASI SISTEM
// ============================================================
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const uname = username?.toLowerCase();
  const user  = USERS[uname];
  if (user && user.password === password && user.active !== false) {
    req.session.user = {
      username:    uname,
      role:        user.role,
      namaLengkap: user.namaLengkap,
      bidang:      user.bidang,
    };
    logAudit(req, 'LOGIN', { username: uname });
    return res.json({ success: true, role: user.role, namaLengkap: user.namaLengkap, bidang: user.bidang });
  }
  if (user && user.active === false) {
    return res.status(403).json({ error: 'Akun ini telah dinonaktifkan oleh admin' });
  }
  res.status(401).json({ error: 'Username atau password salah' });
});

app.post('/api/logout', requireAuth, (req, res) => {
  logAudit(req, 'LOGOUT');
  req.session.destroy(() => res.json({ success: true }));
});

// /api/me sekarang juga menyertakan field 'bidang'
app.get('/api/me', requireAuth, (req, res) => res.json(req.session.user));

app.get('/api/config', requireAuth, (req, res) => res.json({ bidang: BIDANG, tahun: TAHUN }));

// ============================================================
// ROUTE: STATS — role-aware dashboard cards
// ============================================================
function emptyStats() {
  return {
    totalDokumen:    0,
    totalLaporan:    0,
    totalKuota:      0,
    progressPercent: 0,
    progressYear:    new Date().getFullYear().toString(),
    uploadBulanIni:  0,
    lastUpload:      null,
    scope:           'all',
  };
}

app.get('/api/stats', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const rootId = process.env.GDRIVE_ROOT_FOLDER_ID;
    if (!rootId || rootId === 'ISI_DENGAN_ID_FOLDER_ROOT_GDRIVE_ANDA') {
      return res.json(emptyStats());
    }

    const user         = req.session.user;
    const isOperator   = user.role === 'operator' && user.bidang;
    const scope        = isOperator ? user.bidang : 'all';
    const bidangScope  = isOperator ? [user.bidang] : BIDANG;
    const now          = new Date();
    const currentYear  = String(now.getFullYear());
    const currentMonth = now.getMonth(); // 0-11

    // ── DOKUMEN: hitung file di DATA/<bidang>/<tahun>/ ──
    let totalDokumen          = 0;
    let dokumenLastUpload     = null;
    let dokumenUploadBulanIni = 0;

    let dataRootId = null;
    try { dataRootId = await getDataRootFolderId(); } catch { /* belum ada */ }

    if (dataRootId) {
      // Ambil folder bidang dalam scope — hanya BACA, tidak membuat folder baru
      const bidangFolderIds = [];
      for (const b of bidangScope) {
        try {
          const bId = await getFolder(b, dataRootId);
          if (bId) bidangFolderIds.push(bId);
        } catch { /* skip */ }
      }

      // Ambil semua folder tahun di dalam scope bidang
      let tahunIds = [];
      for (const bId of bidangFolderIds) {
        try {
          const tf = await drive.files.list({
            q:        `'${bId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
            fields:   'files(id)',
            pageSize: 50,
          });
          tahunIds = tahunIds.concat(tf.data.files.map(f => f.id));
        } catch { /* skip */ }
      }

      // Hitung semua file di folder tahun (chunked)
      if (tahunIds.length > 0) {
        const chunkSize = 10;
        let allDokFiles = [];
        for (let i = 0; i < tahunIds.length; i += chunkSize) {
          const chunk  = tahunIds.slice(i, i + chunkSize);
          const qParts = chunk.map(id => `'${id}' in parents`).join(' or ');
          try {
            const r = await drive.files.list({
              q:        `(${qParts}) and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
              fields:   'files(id, createdTime, modifiedTime)',
              pageSize: 1000,
            });
            allDokFiles = allDokFiles.concat(r.data.files);
          } catch { /* skip */ }
        }

        totalDokumen = allDokFiles.length;
        for (const f of allDokFiles) {
          if (f.modifiedTime &&
              (!dokumenLastUpload || new Date(f.modifiedTime) > new Date(dokumenLastUpload))) {
            dokumenLastUpload = f.modifiedTime;
          }
          if (f.createdTime) {
            const d = new Date(f.createdTime);
            if (d.getFullYear() === now.getFullYear() && d.getMonth() === currentMonth) {
              dokumenUploadBulanIni++;
            }
          }
        }
      }
    }

    // ── LAPORAN: hanya tahun berjalan, scoped ──
    let totalLaporan          = 0;
    let laporanLastUpload     = null;
    let laporanUploadBulanIni = 0;
    let totalKuota            = 0;

    if (TAHUN.includes(currentYear)) {
      const tahunCfg = getSettingsForTahun(currentYear);
      for (const bidang of bidangScope) {
        // Gunakan kuotaJenisBidang per jenis, hanya jenis aktif untuk bidang ini (per-tahun)
        const aktifJenis = (tahunCfg.jenisBidang?.[bidang]?.length > 0)
          ? tahunCfg.jenisBidang[bidang]
          : tahunCfg.jenisLaporan;
        const kjb = tahunCfg.kuotaJenisBidang?.[bidang] || {};
        const fallbackQ = LAPORAN_QUOTA[bidang] || 0;
        totalKuota += aktifJenis.reduce((s, j) => {
          const q = (kjb[j] !== undefined && kjb[j] !== null) ? kjb[j] : fallbackQ;
          return s + (q === 0 ? 0 : q); // 0 = tidak ada target, tidak ikut total
        }, 0);

        for (const jenis of aktifJenis) {
          try {
            // Gunakan getFolder (read-only) agar tidak membuat folder baru saat cek statistik
            const laporanRootId = await getFolder(LAPORAN_ROOT_NAME, process.env.GDRIVE_ROOT_FOLDER_ID);
            if (!laporanRootId) continue;
            const bidangId = await getFolder(bidang, laporanRootId);
            if (!bidangId) continue;
            const tahunId = await getFolder(currentYear, bidangId);
            if (!tahunId) continue;
            const folderId = await getFolder(jenis, tahunId);
            if (!folderId) continue;

            const r = await drive.files.list({
              q:        `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
              fields:   'files(id, createdTime, modifiedTime)',
              pageSize: 500,
            });
            const files = r.data.files;
            totalLaporan += files.length;

            for (const f of files) {
              if (f.modifiedTime &&
                  (!laporanLastUpload || new Date(f.modifiedTime) > new Date(laporanLastUpload))) {
                laporanLastUpload = f.modifiedTime;
              }
              if (f.createdTime) {
                const d = new Date(f.createdTime);
                if (d.getFullYear() === now.getFullYear() && d.getMonth() === currentMonth) {
                  laporanUploadBulanIni++;
                }
              }
            }
          } catch { /* folder belum ada */ }
        }
      }
    }

    // ── Gabungkan ──
    const lastUpload = [dokumenLastUpload, laporanLastUpload]
      .filter(Boolean)
      .reduce((acc, t) => (!acc || new Date(t) > new Date(acc) ? t : acc), null);
    const uploadBulanIni  = dokumenUploadBulanIni + laporanUploadBulanIni;
    const progressPercent = totalKuota > 0
      ? Math.min(100, Math.round((totalLaporan / totalKuota) * 100))
      : 0;

    res.json({
      totalDokumen,
      totalLaporan,
      totalKuota,
      progressPercent,
      progressYear: currentYear,
      uploadBulanIni,
      lastUpload,
      scope,
    });
  } catch (err) {
    console.error('[GET /api/stats]', err.message);
    res.json({ ...emptyStats(), error: err.message });
  }
});

// ============================================================
// ROUTE: ACTIVITY FEED — file terbaru yang diupload
// ============================================================
// File hanya muncul jika di-upload setelah update fitur ini
// (perlu appProperties sdd_app='disperkim').
app.get('/api/activity', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 10, 30);

    const r = await drive.files.list({
      q: `appProperties has { key='sdd_app' and value='disperkim' } and trashed=false and mimeType != 'application/vnd.google-apps.folder'`,
      fields: 'files(id, name, size, mimeType, createdTime, modifiedTime, webViewLink, appProperties)',
      orderBy: 'createdTime desc',
      pageSize: limit,
    });

    const items = (r.data.files || []).map(f => {
      const ap = f.appProperties || {};
      return {
        id:           f.id,
        name:         f.name,
        size:         formatBytes(parseInt(f.size)),
        sizeRaw:      parseInt(f.size) || 0,
        mimeType:     f.mimeType,
        createdTime:  f.createdTime,
        modifiedTime: f.modifiedTime,
        webViewLink:  f.webViewLink,
        category:     ap.sdd_category || 'dokumen',  // 'dokumen' | 'laporan'
        bidang:       ap.sdd_bidang   || '—',
        tahun:        ap.sdd_tahun    || '—',
        jenis:        ap.sdd_jenis    || null,
        uploadedBy:   ap.sdd_uploaded_by_name || '—',
        uploadedRole: ap.sdd_uploaded_by_role || '',
      };
    });

    res.json({ items });
  } catch (err) {
    console.error('[GET /api/activity]', err.message);
    res.json({ items: [], error: err.message });
  }
});

// ============================================================
// ROUTE: UNGGAHAN PER BULAN — untuk grafik di laci Beranda
// ============================================================
// Sumber sama dengan feed aktivitas: hanya file yang diunggah lewat
// aplikasi (punya appProperties sdd_app='disperkim'). Hanya baca.
app.get('/api/upload-bulanan', requireAuth, requireGoogleAuth, async (req, res) => {
  const tahun = /^\d{4}$/.test(req.query.tahun || '')
    ? req.query.tahun
    : String(new Date().getFullYear());
  try {
    const y     = Number(tahun);
    const awal  = new Date(y, 0, 1).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const akhir = new Date(y + 1, 0, 1).toISOString().replace(/\.\d{3}Z$/, 'Z');

    const perBidang = {};
    BIDANG.forEach(b => { perBidang[b] = Array(12).fill(0); });
    const total = Array(12).fill(0);

    let pageToken;
    let halaman = 0;
    do {
      const r = await drive.files.list({
        q: `appProperties has { key='sdd_app' and value='disperkim' } and trashed=false`
         + ` and mimeType != 'application/vnd.google-apps.folder'`
         + ` and createdTime >= '${awal}' and createdTime < '${akhir}'`,
        fields:   'nextPageToken, files(createdTime, appProperties)',
        pageSize: 1000,
        pageToken,
      });
      for (const f of r.data.files || []) {
        const d = new Date(f.createdTime);
        if (d.getFullYear() !== y) continue;
        const m = d.getMonth();
        total[m]++;
        const b = f.appProperties?.sdd_bidang;
        if (perBidang[b]) perBidang[b][m]++;
      }
      pageToken = r.data.nextPageToken;
      halaman++;
    } while (pageToken && halaman < 20);

    res.json({ tahun, perBidang, total });
  } catch (err) {
    console.error('[GET /api/upload-bulanan]', err.message);
    res.json({ tahun, perBidang: {}, total: [], error: err.message });
  }
});

// ============================================================
// ROUTE: LAPORAN INCOMPLETE — bidang+jenis yg belum penuhi kuota
// ============================================================
app.get('/api/laporan/incomplete', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const tahun = TAHUN.includes(req.query.tahun)
      ? req.query.tahun
      : new Date().getFullYear().toString();

    if (!TAHUN.includes(tahun)) {
      return res.json({ tahun, items: [] });
    }

    const user = req.session.user;
    const bidangScope = (user.role === 'operator' && user.bidang)
      ? [user.bidang]
      : BIDANG;

    const items       = [];
    const bidangAccum = {};   // untuk admin: rollup per bidang

    for (const bidang of bidangScope) {
      const tahunCfg   = getSettingsForTahun(tahun);
      const aktifJenis = (tahunCfg.jenisBidang?.[bidang]?.length > 0)
        ? tahunCfg.jenisBidang[bidang] : tahunCfg.jenisLaporan;
      const kjb        = tahunCfg.kuotaJenisBidang?.[bidang] || {};
      const fallbackQ  = LAPORAN_QUOTA[bidang] || 0;

      // Hitung total kuota untuk tahun ini (per jenis aktif)
      const bidangQuotaTotal = aktifJenis.reduce((s, j) => {
        const q = (kjb[j] !== undefined && kjb[j] !== null) ? kjb[j] : fallbackQ;
        return s + q;
      }, 0);
      if (bidangQuotaTotal === 0) continue;

      let bidangUploaded = 0;

      for (const jenis of aktifJenis) {
        const quota = (kjb[jenis] !== undefined && kjb[jenis] !== null) ? kjb[jenis] : fallbackQ;
        if (quota === 0) continue;
        let uploaded = 0;
        try {
          const folderId = await getLaporanFolderIdReadOnly(bidang, tahun, jenis);
          if (folderId) {
            const r = await drive.files.list({
              q:        `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
              fields:   'files(id)',
              pageSize: 500,
            });
            uploaded = r.data.files.length;
          }
        } catch (_) { /* folder belum ada → 0 */ }

        bidangUploaded += uploaded;

        if (uploaded < quota) {
          items.push({
            bidang,
            jenis,
            uploaded,
            quota,
            missing: quota - uploaded,
            percent: Math.round((uploaded / quota) * 100),
          });
        }
      }

      // Hanya masukkan bidang yang belum complete
      if (bidangUploaded < bidangQuotaTotal) {
        bidangAccum[bidang] = {
          bidang,
          uploaded: bidangUploaded,
          quota:    bidangQuotaTotal,
          missing:  bidangQuotaTotal - bidangUploaded,
          percent:  Math.round((bidangUploaded / bidangQuotaTotal) * 100),
          jenisCount: JENIS_LAPORAN.length,
        };
      }
    }

    // Sortir: persentase terkecil dulu (paling tertinggal)
    items.sort((a, b) => a.percent - b.percent || b.missing - a.missing);
    const byBidang = Object.values(bidangAccum)
      .sort((a, b) => a.percent - b.percent || b.missing - a.missing);

    res.json({ tahun, items, byBidang });
  } catch (err) {
    console.error('[GET /api/laporan/incomplete]', err.message);
    res.json({ tahun: '', items: [], error: err.message });
  }
});

// ============================================================
// KONFIGURASI LAPORAN
// ── Nilai awal dari settings.json; dapat diubah via /api/settings ──
// ============================================================
let JENIS_LAPORAN = ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja'];

// Kuota berlaku PER JENIS per bidang
let LAPORAN_QUOTA = {
  'SEKRETARIAT':      24,
  'CIPTA KARYA':      19,
  'BINA KONSTRUKSI':   7,
  'PERUMAHAN':        12,
  'UPT PALD':          9,
};

// Load settings setelah deklarasi variabel (agar sync berjalan)
loadSettings();

const LAPORAN_ROOT_NAME = 'LAPORAN';

async function getLaporanRootFolderId() {
  const rootId = process.env.GDRIVE_ROOT_FOLDER_ID;
  if (!rootId || rootId === 'ISI_DENGAN_ID_FOLDER_ROOT_GDRIVE_ANDA') {
    throw new Error('GDRIVE_ROOT_FOLDER_ID belum dikonfigurasi di file .env');
  }
  return await getOrCreateFolder(LAPORAN_ROOT_NAME, rootId);
}

async function getLaporanFolderId(bidang, tahun, jenis) {
  const laporanRootId = await getLaporanRootFolderId();
  const bidangId      = await getOrCreateFolder(bidang, laporanRootId);
  const tahunId       = await getOrCreateFolder(tahun, bidangId);
  return await getOrCreateFolder(jenis, tahunId);
}

// Versi READ-ONLY — hanya mencari, tidak membuat folder baru.
// Gunakan ini di semua route GET/listing agar tidak membuat folder duplikat di Drive.
async function getLaporanFolderIdReadOnly(bidang, tahun, jenis) {
  const rootId = process.env.GDRIVE_ROOT_FOLDER_ID;
  if (!rootId || rootId === 'ISI_DENGAN_ID_FOLDER_ROOT_GDRIVE_ANDA') return null;
  const laporanRootId = await getFolder(LAPORAN_ROOT_NAME, rootId);
  if (!laporanRootId) return null;
  const bidangId = await getFolder(bidang, laporanRootId);
  if (!bidangId) return null;
  const tahunId = await getFolder(tahun, bidangId);
  if (!tahunId) return null;
  return await getFolder(jenis, tahunId);
}

// ============================================================
// ROUTES: FILE MANAGEMENT
// ============================================================


// ============================================================
// ROUTES: SUB-BIDANG
// ============================================================

// GET /api/sub-bidang?bidang=X — ambil daftar sub bidang
app.get('/api/sub-bidang', requireAuth, (req, res) => {
  const { bidang, tahun } = req.query;
  if (!bidang) return res.status(400).json({ error: 'Bidang diperlukan' });
  if (!tahun)  return res.status(400).json({ error: 'Tahun diperlukan' });
  const perTahun = appSettings.subBidang?.[bidang] || {};
  const list     = Array.isArray(perTahun[tahun]) ? perTahun[tahun] : [];
  res.json({ bidang, tahun, subBidang: list });
});

// POST /api/sub-bidang — tambah sub bidang untuk bidang+tahun tertentu
app.post('/api/sub-bidang', requireAuth, (req, res) => {
  try {
    const user   = req.session.user;
    const { bidang, nama, tahun } = req.body;

    if (!bidang || !nama)  return res.status(400).json({ error: 'Bidang dan nama diperlukan' });
    if (!tahun)            return res.status(400).json({ error: 'Tahun diperlukan' });
    if (!BIDANG.includes(bidang)) return res.status(400).json({ error: 'Bidang tidak valid' });
    if (!TAHUN.includes(tahun))   return res.status(400).json({ error: 'Tahun tidak valid' });

    if (user.role !== 'admin' && user.bidang !== bidang) {
      return res.status(403).json({ error: 'Anda hanya dapat mengelola sub bidang milik bidang Anda' });
    }

    const namaClean = nama.trim();
    if (!namaClean || namaClean.length < 2) return res.status(400).json({ error: 'Nama sub bidang minimal 2 karakter' });
    if (namaClean.length > 60) return res.status(400).json({ error: 'Nama sub bidang maksimal 60 karakter' });

    if (!appSettings.subBidang)          appSettings.subBidang = {};
    if (!appSettings.subBidang[bidang])  appSettings.subBidang[bidang] = {};
    if (!Array.isArray(appSettings.subBidang[bidang][tahun])) appSettings.subBidang[bidang][tahun] = [];

    if (appSettings.subBidang[bidang][tahun].some(s => s.toLowerCase() === namaClean.toLowerCase())) {
      return res.status(409).json({ error: `Sub bidang "${namaClean}" sudah ada di tahun ${tahun}` });
    }

    appSettings.subBidang[bidang][tahun].push(namaClean);
    saveSettings();

    logAudit(req, 'TAMBAH_SUB_BIDANG', { bidang, tahun, nama: namaClean });
    res.json({ success: true, bidang, tahun, subBidang: appSettings.subBidang[bidang][tahun] });
  } catch (err) {
    console.error('[POST /api/sub-bidang]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/sub-bidang — hapus sub bidang dari tahun tertentu
// Selalu hapus dari settings[bidang][tahun] DAN hapus folder Drive di tahun itu
app.delete('/api/sub-bidang', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const user   = req.session.user;
    const { bidang, nama, tahun } = req.body;

    if (!bidang || !nama) return res.status(400).json({ error: 'Bidang dan nama diperlukan' });
    if (!tahun)           return res.status(400).json({ error: 'Tahun diperlukan' });
    if (!BIDANG.includes(bidang)) return res.status(400).json({ error: 'Bidang tidak valid' });
    if (!TAHUN.includes(tahun))   return res.status(400).json({ error: 'Tahun tidak valid' });

    if (user.role !== 'admin' && user.bidang !== bidang) {
      return res.status(403).json({ error: 'Anda hanya dapat mengelola sub bidang milik bidang Anda' });
    }

    const perTahun = appSettings.subBidang?.[bidang];
    if (!perTahun || !Array.isArray(perTahun[tahun])) {
      return res.status(404).json({ error: `Sub bidang tidak ditemukan di tahun ${tahun}` });
    }

    const before = perTahun[tahun].length;
    perTahun[tahun] = perTahun[tahun].filter(s => s !== nama);
    if (perTahun[tahun].length === before) {
      return res.status(404).json({ error: `Sub bidang "${nama}" tidak ditemukan di tahun ${tahun}` });
    }

    // Hapus folder Drive di tahun ini
    const deletedFolders = [];
    const failedFolders  = [];
    try {
      const tahunFolderId = await getFolderIdForBidangTahun(bidang, tahun);
      const safeNama = nama.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const r2 = await drive.files.list({
        q:      `'${tahunFolderId}' in parents and name='${safeNama}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
        fields: 'files(id,name)',
        pageSize: 5,
      });
      for (const folder of r2.data.files) {
        await drive.files.delete({ fileId: folder.id });
        deletedFolders.push(`${bidang}/${tahun}/${nama}`);
      }
    } catch (err) {
      failedFolders.push(`${tahun}: ${err.message}`);
    }

    // Invalidate folder cache
    for (const [key] of folderCache) {
      if (key.includes(nama)) folderCache.delete(key);
    }

    saveSettings();
    logAudit(req, 'HAPUS_SUB_BIDANG', { bidang, nama, tahun, deletedFolders, failedFolders });
    res.json({
      success:       true,
      bidang,
      tahun,
      subBidang:     perTahun[tahun],
      deletedFolders,
      failedFolders: failedFolders.length > 0 ? failedFolders : undefined,
    });
  } catch (err) {
    console.error('[DELETE /api/sub-bidang]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/sub-bidang/rename — rename sub bidang di tahun tertentu
app.put('/api/sub-bidang/rename', requireAuth, (req, res) => {
  try {
    const user = req.session.user;
    const { bidang, namaLama, namaBaru, tahun } = req.body;

    if (!bidang || !namaLama || !namaBaru || !tahun) return res.status(400).json({ error: 'Semua field diperlukan' });
    if (!BIDANG.includes(bidang)) return res.status(400).json({ error: 'Bidang tidak valid' });
    if (!TAHUN.includes(tahun))   return res.status(400).json({ error: 'Tahun tidak valid' });
    if (user.role !== 'admin' && user.bidang !== bidang) {
      return res.status(403).json({ error: 'Akses ditolak' });
    }

    const namaBaruClean = namaBaru.trim();
    if (!namaBaruClean || namaBaruClean.length < 2) return res.status(400).json({ error: 'Nama minimal 2 karakter' });

    const perTahun = appSettings.subBidang?.[bidang];
    if (!perTahun || !Array.isArray(perTahun[tahun])) return res.status(404).json({ error: `Sub bidang tidak ditemukan di tahun ${tahun}` });

    const idx = perTahun[tahun].indexOf(namaLama);
    if (idx === -1) return res.status(404).json({ error: `Sub bidang "${namaLama}" tidak ditemukan` });

    if (perTahun[tahun].some((s, i) => i !== idx && s.toLowerCase() === namaBaruClean.toLowerCase())) {
      return res.status(409).json({ error: `Sub bidang "${namaBaruClean}" sudah ada di tahun ${tahun}` });
    }

    perTahun[tahun][idx] = namaBaruClean;
    // Invalidate folder cache
    for (const [key] of folderCache) {
      if (key.includes(namaLama)) folderCache.delete(key);
    }
    saveSettings();
    logAudit(req, 'RENAME_SUB_BIDANG', { bidang, tahun, namaLama, namaBaru: namaBaruClean });
    res.json({ success: true, bidang, tahun, subBidang: perTahun[tahun] });
  } catch (err) {
    console.error('[PUT /api/sub-bidang/rename]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/search?q=keyword — cari file di semua bidang dan tahun
app.get('/api/search', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ error: 'Query minimal 2 karakter' });
    }

    const keyword = q.trim();
    // Escape single quotes untuk query GDrive
    const safeKeyword = keyword.replace(/'/g, "\\'");
    const results = [];

    for (const bidang of BIDANG) {
      for (const tahun of TAHUN) {
        try {
          const folderId = await getFolderIdForBidangTahun(bidang, tahun);
          const response = await drive.files.list({
            q: `'${folderId}' in parents and trashed=false and name contains '${safeKeyword}'`,
            fields: 'files(id, name, size, mimeType, modifiedTime, webViewLink)',
            pageSize: 100,
          });
          for (const f of response.data.files) {
            results.push({
              id:           f.id,
              name:         f.name,
              size:         formatBytes(parseInt(f.size)),
              sizeRaw:      parseInt(f.size) || 0,
              mimeType:     f.mimeType,
              modifiedTime: f.modifiedTime,
              webViewLink:  f.webViewLink,
              bidang,
              tahun,
            });
          }
        } catch {
          // Skip folder yang belum ada (tidak error)
        }
      }
    }

    // Urutkan: nama file ascending
    results.sort((a, b) => a.name.localeCompare(b.name));
    res.json({ results, total: results.length });
  } catch (err) {
    console.error('[GET /api/search]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/files  — semua role bisa lihat file di bidang apapun
// ?subBidang=NAMA → list file dalam sub folder tertentu
// ?subBidang=__all__ → gabungan file dari semua sub bidang + root
app.get('/api/files', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { bidang, tahun, subBidang } = req.query;
    if (!BIDANG.includes(bidang)) return res.status(400).json({ error: 'Bidang tidak valid' });
    if (!TAHUN.includes(tahun))   return res.status(400).json({ error: 'Tahun tidak valid' });

    const tahunFolderId = await getFolderIdForBidangTahun(bidang, tahun);
    let files = [];

    const fetchFilesFromFolder = async (folderId, sb = null) => {
      const response = await drive.files.list({
        q:       `'${folderId}' in parents and trashed=false and mimeType != 'application/vnd.google-apps.folder'`,
        fields:  'files(id, name, size, mimeType, createdTime, modifiedTime, webViewLink)',
        orderBy: 'modifiedTime desc',
        pageSize: 200,
      });
      return response.data.files.map(f => ({
        id:           f.id,
        name:         f.name,
        size:         formatBytes(parseInt(f.size)),
        sizeRaw:      parseInt(f.size) || 0,
        mimeType:     f.mimeType,
        createdTime:  f.createdTime,
        modifiedTime: f.modifiedTime,
        webViewLink:  f.webViewLink,
        subBidang:    sb,
      }));
    };

    if (!subBidang || subBidang === '__root__') {
      // Hanya file di root tahun folder (tidak dalam sub-bidang manapun)
      files = await fetchFilesFromFolder(tahunFolderId, null);
    } else if (subBidang === '__all__') {
      // Gabungan: root + semua sub bidang yang ada di tahun ini
      const rootFiles = await fetchFilesFromFolder(tahunFolderId, null);
      files.push(...rootFiles);
      const subList = (appSettings.subBidang?.[bidang]?.[tahun]) || [];
      for (const sb of subList) {
        try {
          const sbFolderId = await getOrCreateFolder(sb, tahunFolderId);
          const sbFiles    = await fetchFilesFromFolder(sbFolderId, sb);
          files.push(...sbFiles);
        } catch { /* skip */ }
      }
    } else {
      // Specific sub bidang
      const subList = (appSettings.subBidang?.[bidang]?.[tahun]) || [];
      if (!subList.includes(subBidang)) return res.status(400).json({ error: 'Sub bidang tidak valid' });
      const sbFolderId = await getOrCreateFolder(subBidang, tahunFolderId);
      files = await fetchFilesFromFolder(sbFolderId, subBidang);
    }

    res.json({ files, folderId: tahunFolderId, subBidangList: (appSettings.subBidang?.[bidang]?.[tahun]) || [] });
  } catch (err) {
    console.error('[GET /api/files]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/upload — multer HARUS jalan dulu agar req.body.bidang tersedia
// baru kemudian cek izin bidang
app.post('/api/upload',
  requireAuth,
  upload.array('files', 20),   // ← parse form data dulu (isi req.body & req.files)
  requireUploadPermission,     // ← baru cek bidang (req.body.bidang sudah ada)
  requireGoogleAuth,
  async (req, res) => {
    try {
      const { bidang, tahun, subBidang } = req.body;
      if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'Tidak ada file' });
      if (!BIDANG.includes(bidang)) return res.status(400).json({ error: 'Bidang tidak valid' });
      if (!TAHUN.includes(tahun))   return res.status(400).json({ error: 'Tahun tidak valid' });

      const tahunFolderId = await getFolderIdForBidangTahun(bidang, tahun);
      // Jika ada subBidang, upload ke subfolder
      let folderId = tahunFolderId;
      if (subBidang && subBidang.trim()) {
        const subList = (appSettings.subBidang?.[bidang]?.[tahun]) || [];
        if (!subList.includes(subBidang.trim())) {
          return res.status(400).json({ error: `Sub bidang "${subBidang}" tidak valid di tahun ${tahun}` });
        }
        folderId = await getOrCreateFolder(subBidang.trim(), tahunFolderId);
      }

      const user     = req.session.user;
      // replaceMap: { [nama]: fileId } — dikirim frontend, lebih reliable dari Drive search
      const replaceMap = (() => {
        try { return JSON.parse(req.body.replaceMap || 'null') || {}; } catch { return {}; }
      })();
      const uploaded = [];
      const replaced = [];

      for (const file of req.files) {
        const stream = new Readable();
        stream.push(file.buffer);
        stream.push(null);

        const targetId = replaceMap[file.originalname];
        if (targetId) {
          // Gunakan ID langsung dari frontend — tidak perlu search Drive (hindari indexing delay)
          const updateStream = new Readable();
          updateStream.push(file.buffer);
          updateStream.push(null);
          const response = await drive.files.update({
            fileId: targetId,
            requestBody: {
              appProperties: {
                sdd_app:              'disperkim',
                sdd_category:         'dokumen',
                sdd_bidang:           bidang,
                sdd_tahun:            tahun,
                sdd_uploaded_by:      user.username || '',
                sdd_uploaded_by_name: user.namaLengkap || '',
                sdd_uploaded_by_role: user.role || '',
              },
            },
            media: { mimeType: file.mimetype, body: updateStream },
            fields: 'id, name',
          });
          // Hapus sisa duplikat dengan nama yang sama (selain targetId)
          const extras = await drive.files.list({
            q: `'${folderId}' in parents and name = ${JSON.stringify(file.originalname)} and trashed = false`,
            fields: 'files(id)',
            pageSize: 20,
          });
          // Filter out targetId di JS (Drive API tidak support operator !=)
          const extraIds = (extras.data.files || []).filter(f => f.id !== targetId).map(f => f.id);
          await Promise.all(extraIds.map(id => drive.files.delete({ fileId: id }).catch(() => {})));

          replaced.push(response.data);
          uploaded.push(response.data);
          continue;
        }

        // Upload baru (tidak ada file lama, atau replace=false)
        const response = await drive.files.create({
          requestBody: {
            name: file.originalname,
            parents: [folderId],
            appProperties: {
              sdd_app:                'disperkim',
              sdd_category:           'dokumen',
              sdd_bidang:             bidang,
              sdd_tahun:              tahun,
              sdd_uploaded_by:        user.username || '',
              sdd_uploaded_by_name:   user.namaLengkap || '',
              sdd_uploaded_by_role:   user.role || '',
            },
          },
          media:       { mimeType: file.mimetype, body: stream },
          fields:      'id, name',
        });
        uploaded.push(response.data);
      }

      const msg = replaced.length > 0
        ? `${uploaded.length} file diunggah (${replaced.length} diganti)`
        : `${uploaded.length} file berhasil diunggah`;
      res.json({ success: true, message: msg, files: uploaded, replaced: replaced.map(f => f.name) });
      logAudit(req, replaced.length > 0 ? 'UPLOAD_REPLACE' : 'UPLOAD', {
        category: 'dokumen',
        bidang, tahun,
        count: uploaded.length,
        replaced: replaced.map(f => f.name),
        files: uploaded.map(f => f.name),
      });
    } catch (err) {
      console.error('[POST /api/upload]', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// GET /api/download/:fileId — semua role bisa download
app.get('/api/download/:fileId', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { fileId } = req.params;
    const meta = await drive.files.get({ fileId, fields: 'name, mimeType' });
    const { name, mimeType } = meta.data;
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Content-Type', mimeType);
    const driveRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
    driveRes.data.pipe(res);
  } catch (err) {
    console.error('[GET /api/download]', err.message);
    res.status(500).json({ error: 'Gagal mengunduh file' });
  }
});

// GET /api/view/:fileId — semua role bisa view/preview
app.get('/api/view/:fileId', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { fileId } = req.params;
    const meta = await drive.files.get({ fileId, fields: 'name, mimeType' });
    const { name, mimeType } = meta.data;

    const inlineMimes = [
      'application/pdf',
      'image/jpeg','image/jpg','image/png','image/gif','image/webp','image/svg+xml',
      'text/plain','text/html','text/csv',
    ];

    if (inlineMimes.includes(mimeType)) {
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader('Content-Type', mimeType);
      const driveRes = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'stream' });
      driveRes.data.pipe(res);
    } else {
      // File tidak bisa di-inline → redirect ke download
      res.redirect(`/api/download/${fileId}`);
    }
  } catch (err) {
    console.error('[GET /api/view]', err.message);
    res.status(500).json({ error: 'Gagal membuka file' });
  }
});

// DELETE /api/files/:fileId — hanya admin
app.delete('/api/files/:fileId', requireAuth, requireAdmin, requireGoogleAuth, async (req, res) => {
  try {
    let fileName = '?', fileBidang = null, fileTahun = null;
    try {
      const meta = await drive.files.get({
        fileId: req.params.fileId,
        fields: 'name, appProperties',
      });
      fileName   = meta.data.name;
      const ap   = meta.data.appProperties || {};
      fileBidang = ap.sdd_bidang || null;
      fileTahun  = ap.sdd_tahun  || null;
    } catch (_) {}

    await drive.files.delete({ fileId: req.params.fileId });
    res.json({ success: true, message: 'File berhasil dihapus' });
    logAudit(req, 'DELETE', {
      category: 'dokumen',
      fileId:   req.params.fileId,
      fileName, bidang: fileBidang, tahun: fileTahun,
    });
  } catch (err) {
    console.error('[DELETE /api/files]', err.message);
    res.status(500).json({ error: 'Gagal menghapus file' });
  }
});

// PATCH /api/files/:fileId/rename — operator (bidangnya sendiri) & admin
app.patch('/api/files/:fileId/rename', requireAuth, requireGoogleAuth, async (req, res) => {
  const { fileId } = req.params;
  const { newName, bidang } = req.body;
  const user = req.session.user;

  if (!newName || !newName.trim()) {
    return res.status(400).json({ error: 'Nama file tidak boleh kosong' });
  }

  // Operator hanya boleh rename di bidangnya sendiri
  if (user.role !== 'admin') {
    if (!user.bidang || user.bidang !== bidang) {
      return res.status(403).json({ error: `Anda hanya dapat mengubah nama file di bidang ${user.bidang}` });
    }
  }

  try {
    let oldName = '?';
    try {
      const meta = await drive.files.get({ fileId, fields: 'name' });
      oldName = meta.data.name;
    } catch (_) {}

    await drive.files.update({
      fileId,
      requestBody: { name: newName.trim() },
      fields: 'id, name',
    });
    res.json({ success: true, message: 'Nama file berhasil diubah' });
    logAudit(req, 'RENAME', {
      category: 'dokumen',
      fileId, bidang,
      oldName, newName: newName.trim(),
    });
  } catch (err) {
    console.error('[PATCH /api/files/rename]', err.message);
    res.status(500).json({ error: 'Gagal mengubah nama file' });
  }
});

// PATCH /api/files/:fileId/move — hanya admin
app.patch('/api/files/:fileId/move', requireAuth, requireAdmin, requireGoogleAuth, async (req, res) => {
  const { fileId } = req.params;
  const { targetBidang, targetTahun } = req.body;

  if (!BIDANG.includes(targetBidang)) return res.status(400).json({ error: 'Bidang tujuan tidak valid' });
  if (!TAHUN.includes(targetTahun))   return res.status(400).json({ error: 'Tahun tujuan tidak valid' });

  try {
    let fileName = '?', fromBidang = null, fromTahun = null;
    try {
      const meta = await drive.files.get({ fileId, fields: 'name, parents, appProperties' });
      fileName   = meta.data.name;
      const ap   = meta.data.appProperties || {};
      fromBidang = ap.sdd_bidang || null;
      fromTahun  = ap.sdd_tahun  || null;
      var oldParents = (meta.data.parents || []).join(',');
    } catch (_) {
      var oldParents = '';
    }
    const targetFolderId = await getFolderIdForBidangTahun(targetBidang, targetTahun);

    await drive.files.update({
      fileId,
      addParents:    targetFolderId,
      removeParents: oldParents,
      requestBody: {
        appProperties: {
          sdd_app:      'disperkim',
          sdd_category: 'dokumen',
          sdd_bidang:   targetBidang,
          sdd_tahun:    targetTahun,
        },
      },
      fields: 'id, parents',
    });
    res.json({ success: true, message: `File berhasil dipindahkan ke ${targetBidang} / ${targetTahun}` });
    logAudit(req, 'MOVE', {
      category: 'dokumen',
      fileId, fileName,
      fromBidang, fromTahun,
      toBidang: targetBidang, toTahun: targetTahun,
    });
  } catch (err) {
    console.error('[PATCH /api/files/move]', err.message);
    res.status(500).json({ error: 'Gagal memindahkan file' });
  }
});

// ============================================================
// ROUTES: LAPORAN
// ============================================================

// GET /api/laporan/config
app.get('/api/laporan/config', requireAuth, (req, res) => {
  // Jika ada query ?tahun=, kembalikan config untuk tahun itu (per-tahun override)
  const tahun = req.query.tahun;
  if (tahun && TAHUN.includes(tahun)) {
    const cfg = getSettingsForTahun(tahun);
    return res.json({
      jenisLaporan:     cfg.jenisLaporan,
      quota:            LAPORAN_QUOTA,
      kuotaJenis:       appSettings.kuotaJenis || {},
      jenisBidang:      cfg.jenisBidang,
      kuotaJenisBidang: cfg.kuotaJenisBidang,
    });
  }
  res.json({ jenisLaporan: JENIS_LAPORAN, quota: LAPORAN_QUOTA, kuotaJenis: appSettings.kuotaJenis || {}, jenisBidang: appSettings.jenisBidang || {}, kuotaJenisBidang: appSettings.kuotaJenisBidang || {} });
});

// GET /api/laporan/search?q=keyword — cari file laporan di semua bidang, tahun, dan jenis
app.get('/api/laporan/search', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ error: 'Query minimal 2 karakter' });
    }

    const keyword    = q.trim();
    const safeKeyword = keyword.replace(/'/g, "\\'");
    const results    = [];

    for (const bidang of BIDANG) {
      for (const tahun of TAHUN) {
        const tahunCfg   = getSettingsForTahun(tahun);
        const jenisList  = tahunCfg.jenisLaporan;
        for (const jenis of jenisList) {
          try {
            const folderId = await getLaporanFolderIdReadOnly(bidang, tahun, jenis);
            if (!folderId) continue;
            const response = await drive.files.list({
              q: `'${folderId}' in parents and trashed=false and name contains '${safeKeyword}'`,
              fields: 'files(id, name, size, mimeType, modifiedTime, webViewLink)',
              pageSize: 100,
            });
            for (const f of response.data.files) {
              results.push({
                id:           f.id,
                name:         f.name,
                size:         formatBytes(parseInt(f.size)),
                sizeRaw:      parseInt(f.size) || 0,
                mimeType:     f.mimeType,
                modifiedTime: f.modifiedTime,
                webViewLink:  f.webViewLink,
                bidang,
                tahun,
                jenis,
              });
            }
          } catch {
            // Skip folder yang belum ada
          }
        }
      }
    }

    results.sort((a, b) => a.name.localeCompare(b.name));
    res.json({ results, total: results.length });
  } catch (err) {
    console.error('[GET /api/laporan/search]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/laporan/stats?tahun= — jumlah file per bidang per jenis (opsional filter tahun)
app.get('/api/laporan/stats', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const rootId = process.env.GDRIVE_ROOT_FOLDER_ID;
    if (!rootId || rootId === 'ISI_DENGAN_ID_FOLDER_ROOT_GDRIVE_ANDA') {
      return res.json({ stats: {} });
    }

    // Jika ada query ?tahun= hanya hitung tahun itu, jika tidak hitung semua tahun
    const filterTahun = req.query.tahun && TAHUN.includes(req.query.tahun)
      ? [req.query.tahun]
      : TAHUN;

    // result[bidang][jenis] = jumlah file
    const result = {};

    for (const bidang of BIDANG) {
      result[bidang] = {};
      // Kumpulkan semua jenis unik dari semua tahun yang di-filter
      const allJenisSet = new Set();
      for (const tahun of filterTahun) {
        getSettingsForTahun(tahun).jenisLaporan.forEach(j => allJenisSet.add(j));
      }
      for (const jenis of allJenisSet) {
        let total = 0;
        for (const tahun of filterTahun) {
          // Skip jika jenis tidak aktif di tahun ini
          if (!getSettingsForTahun(tahun).jenisLaporan.includes(jenis)) continue;
          try {
            const folderId = await getLaporanFolderIdReadOnly(bidang, tahun, jenis);
            if (!folderId) continue;
            const r = await drive.files.list({
              q:        `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
              fields:   'files(id)',
              pageSize: 500,
            });
            total += r.data.files.length;
          } catch (_) { /* folder belum ada → 0 */ }
        }
        result[bidang][jenis] = total;
      }
    }

    res.json({ stats: result });
  } catch (err) {
    console.error('[GET /api/laporan/stats]', err.message);
    res.json({ stats: {} });
  }
});

// GET /api/laporan/files?bidang=&tahun=&jenis=
app.get('/api/laporan/files', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { bidang, tahun, jenis } = req.query;
    if (!BIDANG.includes(bidang))                               return res.status(400).json({ error: 'Bidang tidak valid' });
    if (!TAHUN.includes(tahun))                                 return res.status(400).json({ error: 'Tahun tidak valid' });
    if (!getSettingsForTahun(tahun).jenisLaporan.includes(jenis)) return res.status(400).json({ error: 'Jenis laporan tidak valid untuk tahun ini' });

    const folderId = await getLaporanFolderId(bidang, tahun, jenis);
    const response = await drive.files.list({
      q:       `'${folderId}' in parents and trashed=false`,
      fields:  'files(id, name, size, mimeType, createdTime, modifiedTime, webViewLink)',
      orderBy: 'modifiedTime desc',
      pageSize: 200,
    });
    const files = response.data.files.map(f => ({
      id:           f.id,
      name:         f.name,
      size:         formatBytes(parseInt(f.size)),
      sizeRaw:      parseInt(f.size) || 0,
      mimeType:     f.mimeType,
      createdTime:  f.createdTime,
      modifiedTime: f.modifiedTime,
      webViewLink:  f.webViewLink,
    }));
    res.json({ files, folderId });
  } catch (err) {
    console.error('[GET /api/laporan/files]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/laporan/upload
app.post('/api/laporan/upload',
  requireAuth,
  upload.array('files', 20),
  requireUploadPermission,
  requireGoogleAuth,
  async (req, res) => {
    try {
      const { bidang, tahun, jenis } = req.body;
      if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'Tidak ada file' });
      if (!BIDANG.includes(bidang))             return res.status(400).json({ error: 'Bidang tidak valid' });
      if (!TAHUN.includes(tahun))               return res.status(400).json({ error: 'Tahun tidak valid' });
      if (!getSettingsForTahun(tahun).jenisLaporan.includes(jenis)) return res.status(400).json({ error: 'Jenis laporan tidak valid untuk tahun ini' });

      const folderId = await getLaporanFolderId(bidang, tahun, jenis);
      const user     = req.session.user;
      // replaceMap: { [nama]: fileId } — dikirim frontend, lebih reliable dari Drive search
      const replaceMap = (() => {
        try { return JSON.parse(req.body.replaceMap || 'null') || {}; } catch { return {}; }
      })();
      const uploaded = [];
      const replaced = [];

      for (const file of req.files) {
        const stream = new Readable();
        stream.push(file.buffer);
        stream.push(null);

        const targetId = replaceMap[file.originalname];
        if (targetId) {
          // Gunakan ID langsung dari frontend — tidak perlu search Drive (hindari indexing delay)
          const updateStream = new Readable();
          updateStream.push(file.buffer);
          updateStream.push(null);
          const response = await drive.files.update({
            fileId: targetId,
            requestBody: {
              appProperties: {
                sdd_app:              'disperkim',
                sdd_category:         'laporan',
                sdd_bidang:           bidang,
                sdd_tahun:            tahun,
                sdd_jenis:            jenis,
                sdd_uploaded_by:      user.username || '',
                sdd_uploaded_by_name: user.namaLengkap || '',
                sdd_uploaded_by_role: user.role || '',
              },
            },
            media: { mimeType: file.mimetype, body: updateStream },
            fields: 'id, name',
          });
          // Hapus sisa duplikat dengan nama yang sama (selain targetId)
          const extras = await drive.files.list({
            q: `'${folderId}' in parents and name = ${JSON.stringify(file.originalname)} and trashed = false`,
            fields: 'files(id)',
            pageSize: 20,
          });
          // Filter out targetId di JS (Drive API tidak support operator !=)
          const extraIds = (extras.data.files || []).filter(f => f.id !== targetId).map(f => f.id);
          await Promise.all(extraIds.map(id => drive.files.delete({ fileId: id }).catch(() => {})));

          replaced.push(response.data);
          uploaded.push(response.data);
          continue;
        }

        const response = await drive.files.create({
          requestBody: {
            name: file.originalname,
            parents: [folderId],
            appProperties: {
              sdd_app:                'disperkim',
              sdd_category:           'laporan',
              sdd_bidang:             bidang,
              sdd_tahun:              tahun,
              sdd_jenis:              jenis,
              sdd_uploaded_by:        user.username || '',
              sdd_uploaded_by_name:   user.namaLengkap || '',
              sdd_uploaded_by_role:   user.role || '',
            },
          },
          media:       { mimeType: file.mimetype, body: stream },
          fields:      'id, name',
        });
        uploaded.push(response.data);
      }

      const msg = replaced.length > 0
        ? `${uploaded.length} file diunggah (${replaced.length} diganti)`
        : `${uploaded.length} file berhasil diunggah`;
      res.json({ success: true, message: msg, files: uploaded, replaced: replaced.map(f => f.name) });
      logAudit(req, replaced.length > 0 ? 'UPLOAD_REPLACE' : 'UPLOAD', {
        category: 'laporan',
        bidang, tahun, jenis,
        count: uploaded.length,
        replaced: replaced.map(f => f.name),
        files: uploaded.map(f => f.name),
      });
    } catch (err) {
      console.error('[POST /api/laporan/upload]', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// DELETE /api/laporan/files/:fileId — hanya admin
app.delete('/api/laporan/files/:fileId', requireAuth, requireAdmin, requireGoogleAuth, async (req, res) => {
  try {
    let fileName = '?', fileBidang = null, fileTahun = null, fileJenis = null;
    try {
      const meta = await drive.files.get({
        fileId: req.params.fileId,
        fields: 'name, appProperties',
      });
      fileName   = meta.data.name;
      const ap   = meta.data.appProperties || {};
      fileBidang = ap.sdd_bidang || null;
      fileTahun  = ap.sdd_tahun  || null;
      fileJenis  = ap.sdd_jenis  || null;
    } catch (_) {}

    await drive.files.delete({ fileId: req.params.fileId });
    res.json({ success: true, message: 'File laporan berhasil dihapus' });
    logAudit(req, 'DELETE', {
      category: 'laporan',
      fileId:   req.params.fileId,
      fileName, bidang: fileBidang, tahun: fileTahun, jenis: fileJenis,
    });
  } catch (err) {
    console.error('[DELETE /api/laporan/files]', err.message);
    res.status(500).json({ error: 'Gagal menghapus file' });
  }
});

// PATCH /api/laporan/files/:fileId/rename — operator (bidangnya sendiri) & admin
app.patch('/api/laporan/files/:fileId/rename', requireAuth, requireGoogleAuth, async (req, res) => {
  const { fileId } = req.params;
  const { newName, bidang } = req.body;
  const user = req.session.user;

  if (!newName || !newName.trim()) {
    return res.status(400).json({ error: 'Nama file tidak boleh kosong' });
  }

  if (user.role !== 'admin') {
    if (!user.bidang || user.bidang !== bidang) {
      return res.status(403).json({ error: `Anda hanya dapat mengubah nama file di bidang ${user.bidang}` });
    }
  }

  try {
    let oldName = '?';
    try {
      const meta = await drive.files.get({ fileId, fields: 'name' });
      oldName = meta.data.name;
    } catch (_) {}

    await drive.files.update({
      fileId,
      requestBody: { name: newName.trim() },
      fields: 'id, name',
    });
    res.json({ success: true, message: 'Nama file laporan berhasil diubah' });
    logAudit(req, 'RENAME', {
      category: 'laporan',
      fileId, bidang,
      oldName, newName: newName.trim(),
    });
  } catch (err) {
    console.error('[PATCH /api/laporan/files/rename]', err.message);
    res.status(500).json({ error: 'Gagal mengubah nama file' });
  }
});

// PATCH /api/laporan/files/:fileId/move — hanya admin
app.patch('/api/laporan/files/:fileId/move', requireAuth, requireAdmin, requireGoogleAuth, async (req, res) => {
  const { fileId } = req.params;
  const { targetBidang, targetTahun, targetJenis } = req.body;

  if (!BIDANG.includes(targetBidang))          return res.status(400).json({ error: 'Bidang tujuan tidak valid' });
  if (!TAHUN.includes(targetTahun))            return res.status(400).json({ error: 'Tahun tujuan tidak valid' });
  if (!JENIS_LAPORAN.includes(targetJenis))    return res.status(400).json({ error: 'Jenis laporan tujuan tidak valid' });

  try {
    let fileName = '?', fromBidang = null, fromTahun = null, fromJenis = null, oldParents = '';
    try {
      const meta = await drive.files.get({ fileId, fields: 'name, parents, appProperties' });
      fileName   = meta.data.name;
      oldParents = (meta.data.parents || []).join(',');
      const ap   = meta.data.appProperties || {};
      fromBidang = ap.sdd_bidang || null;
      fromTahun  = ap.sdd_tahun  || null;
      fromJenis  = ap.sdd_jenis  || null;
    } catch (_) {}

    const targetFolderId = await getLaporanFolderId(targetBidang, targetTahun, targetJenis);

    await drive.files.update({
      fileId,
      addParents:    targetFolderId,
      removeParents: oldParents,
      requestBody: {
        appProperties: {
          sdd_app:      'disperkim',
          sdd_category: 'laporan',
          sdd_bidang:   targetBidang,
          sdd_tahun:    targetTahun,
          sdd_jenis:    targetJenis,
        },
      },
      fields: 'id, parents',
    });
    res.json({ success: true, message: `File berhasil dipindahkan ke ${targetBidang} / ${targetTahun} / ${targetJenis}` });
    logAudit(req, 'MOVE', {
      category: 'laporan',
      fileId, fileName,
      fromBidang, fromTahun, fromJenis,
      toBidang: targetBidang, toTahun: targetTahun, toJenis: targetJenis,
    });
  } catch (err) {
    console.error('[PATCH /api/laporan/files/move]', err.message);
    res.status(500).json({ error: 'Gagal memindahkan file laporan' });
  }
});
// POST /api/dedup — hapus duplikat (file dengan nama sama) di folder laporan maupun dokumen — hanya admin
app.post('/api/dedup', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const { bidang, tahun, jenis } = req.body;
    // Cek izin: admin boleh semua bidang, operator hanya bidangnya sendiri
    const user = req.session.user;
    if (user.role !== 'admin' && user.bidang !== bidang) {
      return res.status(403).json({ error: `Akun Anda hanya dapat mengelola bidang ${user.bidang}` });
    }
    // jenis ada → laporan, tidak ada → dokumen
    const folderId = jenis
      ? await getLaporanFolderId(bidang, tahun, jenis)
      : await getFolderIdForBidangTahun(bidang, tahun);

    // Ambil semua file di folder (max 500)
    const response = await drive.files.list({
      q:       `'${folderId}' in parents and trashed=false`,
      fields:  'files(id, name, modifiedTime)',
      orderBy: 'modifiedTime desc',
      pageSize: 500,
    });
    const files = response.data.files || [];

    // Group by name — keep yang paling baru (index 0 karena orderBy modifiedTime desc), hapus sisanya
    const seen = new Map();
    const toDelete = [];
    for (const f of files) {
      if (seen.has(f.name)) {
        toDelete.push(f.id);
      } else {
        seen.set(f.name, f.id);
      }
    }

    // Hapus duplikat
    await Promise.all(toDelete.map(id => drive.files.delete({ fileId: id }).catch(() => {})));

    logAudit(req, 'DEDUP', { bidang, tahun, jenis, deleted: toDelete.length });
    res.json({ success: true, deleted: toDelete.length, message: `${toDelete.length} file duplikat dihapus` });
  } catch (err) {
    console.error('[POST /api/dedup]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ROUTES: AUDIT LOG (admin only)
// ============================================================
app.get('/api/audit', requireAuth, requireAdmin, (req, res) => {
  try {
    const limit  = Math.min(parseInt(req.query.limit) || 100, 500);
    const offset = parseInt(req.query.offset) || 0;
    const action = req.query.action;       // optional filter
    const user   = req.query.user;         // optional filter username
    const from   = req.query.from;         // ISO date
    const to     = req.query.to;           // ISO date

    let filtered = auditCache;
    if (action) filtered = filtered.filter(e => e.action === action);
    if (user)   filtered = filtered.filter(e => e.username === user);
    if (from) {
      const fromTs = new Date(from).getTime();
      filtered = filtered.filter(e => new Date(e.timestamp).getTime() >= fromTs);
    }
    if (to) {
      const toTs = new Date(to).getTime() + 86400000;  // include sampai akhir hari
      filtered = filtered.filter(e => new Date(e.timestamp).getTime() <= toTs);
    }

    const total = filtered.length;
    const items = filtered.slice(offset, offset + limit);

    // List unique actions & users untuk dropdown filter
    const actions   = [...new Set(auditCache.map(e => e.action))].sort();
    const usernames = [...new Set(auditCache.map(e => e.username))].sort();

    res.json({ items, total, offset, limit, actions, usernames });
  } catch (err) {
    console.error('[GET /api/audit]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ROUTES: USER MANAGEMENT (admin only)
// ============================================================
function safeUser(username, u) {
  return {
    username,
    role:        u.role,
    namaLengkap: u.namaLengkap,
    bidang:      u.bidang,
    active:      u.active !== false,
    hasPassword: !!(u.password && u.password.length > 0),
  };
}

// GET /api/users — list semua
app.get('/api/users', requireAuth, requireAdmin, (req, res) => {
  const list = Object.entries(USERS).map(([u, data]) => safeUser(u, data));
  list.sort((a, b) => {
    if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
    return a.username.localeCompare(b.username);
  });
  res.json({ users: list });
});

// POST /api/users — buat user baru
app.post('/api/users', requireAuth, requireAdmin, (req, res) => {
  const { username, password, role, namaLengkap, bidang } = req.body;
  const uname = username?.toLowerCase()?.trim();

  if (!uname || !/^[a-z0-9_]{3,32}$/.test(uname)) {
    return res.status(400).json({ error: 'Username minimal 3 karakter, hanya huruf kecil/angka/underscore' });
  }
  if (USERS[uname]) return res.status(400).json({ error: 'Username sudah dipakai' });
  if (!password || password.length < 6) {
    return res.status(400).json({ error: 'Password minimal 6 karakter' });
  }
  if (!['admin', 'operator'].includes(role)) {
    return res.status(400).json({ error: 'Role harus admin atau operator' });
  }
  if (role === 'operator' && !BIDANG.includes(bidang)) {
    return res.status(400).json({ error: 'Bidang tidak valid untuk operator' });
  }
  if (!namaLengkap || !namaLengkap.trim()) {
    return res.status(400).json({ error: 'Nama lengkap wajib diisi' });
  }

  USERS[uname] = {
    password,
    role,
    namaLengkap: namaLengkap.trim(),
    bidang:      role === 'admin' ? null : bidang,
    active:      true,
  };
  saveUsers();
  logAudit(req, 'USER_CREATE', { targetUsername: uname, targetRole: role, targetBidang: bidang || null });
  res.json({ success: true, user: safeUser(uname, USERS[uname]) });
});

// PATCH /api/users/:username — update profil/aktivasi (bukan password)
app.patch('/api/users/:username', requireAuth, requireAdmin, (req, res) => {
  const uname = req.params.username.toLowerCase();
  const u = USERS[uname];
  if (!u) return res.status(404).json({ error: 'User tidak ditemukan' });

  const { namaLengkap, bidang, active, role } = req.body;
  const changes = {};

  if (namaLengkap !== undefined) {
    if (!namaLengkap || !namaLengkap.trim()) {
      return res.status(400).json({ error: 'Nama lengkap tidak boleh kosong' });
    }
    changes.namaLengkap = namaLengkap.trim();
    u.namaLengkap = changes.namaLengkap;
  }
  if (role !== undefined) {
    if (!['admin', 'operator'].includes(role)) {
      return res.status(400).json({ error: 'Role harus admin atau operator' });
    }
    if (uname === 'admin' && role !== 'admin') {
      return res.status(400).json({ error: 'User "admin" wajib berperan admin' });
    }
    changes.role = role;
    u.role = role;
    if (role === 'admin') u.bidang = null;
  }
  if (bidang !== undefined && u.role === 'operator') {
    if (bidang !== null && !BIDANG.includes(bidang)) {
      return res.status(400).json({ error: 'Bidang tidak valid' });
    }
    changes.bidang = bidang;
    u.bidang = bidang;
  }
  if (active !== undefined) {
    // Tidak boleh nonaktifkan diri sendiri atau user "admin"
    if (uname === req.session.user.username && active === false) {
      return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun sendiri' });
    }
    if (uname === 'admin' && active === false) {
      return res.status(400).json({ error: 'Akun "admin" default tidak dapat dinonaktifkan' });
    }
    changes.active = !!active;
    u.active = !!active;
  }

  saveUsers();
  logAudit(req, 'USER_UPDATE', { targetUsername: uname, changes });
  res.json({ success: true, user: safeUser(uname, u) });
});

// PATCH /api/users/:username/password — reset password
app.patch('/api/users/:username/password', requireAuth, requireAdmin, (req, res) => {
  const uname = req.params.username.toLowerCase();
  const u = USERS[uname];
  if (!u) return res.status(404).json({ error: 'User tidak ditemukan' });

  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
  }
  u.password = newPassword;
  saveUsers();
  logAudit(req, 'USER_PASSWORD_RESET', { targetUsername: uname });
  res.json({ success: true });
});

// DELETE /api/users/:username — hapus user
app.delete('/api/users/:username', requireAuth, requireAdmin, (req, res) => {
  const uname = req.params.username.toLowerCase();
  if (!USERS[uname]) return res.status(404).json({ error: 'User tidak ditemukan' });
  if (uname === 'admin') {
    return res.status(400).json({ error: 'Akun "admin" default tidak dapat dihapus' });
  }
  if (uname === req.session.user.username) {
    return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri' });
  }

  const removed = USERS[uname];
  delete USERS[uname];
  saveUsers();
  logAudit(req, 'USER_DELETE', { targetUsername: uname, targetRole: removed.role });
  res.json({ success: true });
});

// POST /api/me/password — user ganti password sendiri
app.post('/api/me/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const uname = req.session.user.username;
  const u = USERS[uname];
  if (!u) return res.status(404).json({ error: 'User tidak ditemukan' });
  if (u.password !== currentPassword) {
    return res.status(400).json({ error: 'Password saat ini salah' });
  }
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
  }
  u.password = newPassword;
  saveUsers();
  logAudit(req, 'PASSWORD_CHANGE');
  res.json({ success: true });
});

// ============================================================
// ROUTES: REMINDERS (deadline laporan)
// ============================================================
app.get('/api/reminders', requireAuth, requireGoogleAuth, async (req, res) => {
  try {
    const tahunNow = String(new Date().getFullYear());
    if (!TAHUN.includes(tahunNow)) return res.json({ reminders: [], summary: null });

    const user        = req.session.user;
    const isOperator  = user.role === 'operator' && user.bidang;
    const bidangScope = isOperator ? [user.bidang] : BIDANG;

    // Hitung sisa hari sampai akhir tahun
    const now      = new Date();
    const endYear  = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    const daysLeft = Math.max(0, Math.ceil((endYear - now) / 86400000));

    // Threshold: akhir tahun = 90 hari, sangat mendesak = 30 hari
    const isUrgent     = daysLeft <= 30;
    const isWarning    = daysLeft <= 90;

    const reminders   = [];
    let totalMissing  = 0;
    let totalQuota    = 0;
    let totalUploaded = 0;

    const tahunNowCfg = getSettingsForTahun(tahunNow);
    for (const bidang of bidangScope) {
      const kjb       = tahunNowCfg.kuotaJenisBidang?.[bidang] || {};
      const fallbackQ = LAPORAN_QUOTA[bidang] || 0;
      const aktifJenis = (tahunNowCfg.jenisBidang?.[bidang]?.length > 0)
        ? tahunNowCfg.jenisBidang[bidang] : tahunNowCfg.jenisLaporan;

      for (const jenis of aktifJenis) {
        const quota = (kjb[jenis] !== undefined && kjb[jenis] !== null) ? kjb[jenis] : fallbackQ;
        if (quota === 0) continue;
        let uploaded = 0;
        try {
          const folderId = await getLaporanFolderIdReadOnly(bidang, tahunNow, jenis);
          if (folderId) {
            const r = await drive.files.list({
              q:        `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
              fields:   'files(id)',
              pageSize: 500,
            });
            uploaded = r.data.files.length;
          }
        } catch (_) {}

        totalQuota    += quota;
        totalUploaded += uploaded;
        if (uploaded < quota) {
          const missing = quota - uploaded;
          totalMissing += missing;
          reminders.push({ bidang, jenis, uploaded, quota, missing });
        }
      }
    }

    reminders.sort((a, b) => b.missing - a.missing);

    let level = 'info';        // hijau / abu — ada waktu
    if (isWarning) level = 'warn';
    if (isUrgent)  level = 'urgent';
    if (totalMissing === 0) level = 'done';

    res.json({
      reminders,
      summary: {
        tahun:      tahunNow,
        daysLeft,
        level,
        totalMissing,
        totalQuota,
        totalUploaded,
        scope:      isOperator ? user.bidang : 'all',
      },
    });
  } catch (err) {
    console.error('[GET /api/reminders]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ROUTES: REKAP LAPORAN PDF
// ============================================================

/**
 * Kumpulkan data rekap laporan untuk tahun & bidang scope tertentu.
 * Return: { tahun, bidangList, rows: [{bidang, jenis, quota, uploaded, files}], summary }
 */
async function gatherRekapData(tahun, bidangScope) {
  const rows = [];
  let totalQuota = 0, totalUploaded = 0;
  const bidangSummary = {};
  const tahunCfg = getSettingsForTahun(tahun);

  for (const bidang of bidangScope) {
    const fallbackQ  = LAPORAN_QUOTA[bidang] || 0;
    const kjb        = tahunCfg.kuotaJenisBidang?.[bidang] || {};
    const aktifJenis = (tahunCfg.jenisBidang?.[bidang]?.length > 0)
      ? tahunCfg.jenisBidang[bidang] : tahunCfg.jenisLaporan;
    bidangSummary[bidang] = { quota: 0, uploaded: 0 };

    for (const jenis of aktifJenis) {
      const quota = (kjb[jenis] !== undefined && kjb[jenis] !== null) ? kjb[jenis] : fallbackQ;
      let files = [];
      try {
        const folderId = await getLaporanFolderIdReadOnly(bidang, tahun, jenis);
        if (folderId) {
          const r = await drive.files.list({
            q:        `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
            fields:   'files(id, name, size, createdTime, modifiedTime, appProperties)',
            orderBy:  'createdTime desc',
            pageSize: 500,
          });
          files = (r.data.files || []).map(f => ({
            name:        f.name,
            size:        parseInt(f.size) || 0,
            createdTime: f.createdTime,
            uploadedBy:  (f.appProperties || {}).sdd_uploaded_by_name || '—',
          }));
        }
      } catch (_) { /* folder belum ada */ }

      const uploaded = files.length;
      rows.push({
        bidang, jenis, quota,
        uploaded,
        missing: Math.max(0, quota - uploaded),
        percent: quota > 0 ? Math.round((uploaded / quota) * 100) : 0,
        files,
      });
      totalQuota                   += quota;
      totalUploaded                += uploaded;
      bidangSummary[bidang].quota  += quota;
      bidangSummary[bidang].uploaded += uploaded;
    }
  }

  return {
    tahun,
    bidangList: bidangScope,
    rows,
    bidangSummary,
    summary: {
      totalQuota,
      totalUploaded,
      totalMissing: Math.max(0, totalQuota - totalUploaded),
      percent:      totalQuota > 0 ? Math.round((totalUploaded / totalQuota) * 100) : 0,
    },
  };
}

/**
 * Bangun dokumen PDF rekap laporan dan tulis ke writable stream.
 */
function buildRekapPDF(stream, data, generator, opts = {}) {
  const includeFiles = opts.includeFiles !== false;
  const doc = new PDFDocument({
    size:    'A4',
    margins: { top: 50, bottom: 60, left: 50, right: 50 },
    info: {
      Title:    `Rekap Laporan ${data.tahun}`,
      Author:   generator?.namaLengkap || 'Sistem Dokumen Dinas',
      Subject:  'Rekap Pemenuhan Kuota Laporan',
      Creator:  'Sistem Dokumen Dinas — Disperkim',
    },
  });
  doc.pipe(stream);

  // === Color palette
  const C = {
    primary:  '#1A5CDB',
    text:     '#1A2340',
    muted:    '#6B7A99',
    border:   '#D8DFF0',
    bgSoft:   '#F4F6FB',
    green:    '#16a34a',
    yellow:   '#f59e0b',
    red:      '#dc2626',
  };

  // ── Page footer (auto pada setiap halaman baru) ─────────
  let pageNumber = 0;
  const drawFooter = () => {
    pageNumber++;
    const bot = doc.page.height - 40;
    // Simpan state
    const savedY      = doc.y;
    const savedBottom = doc.page.margins.bottom;
    // Matikan bottom margin sementara supaya doc.text() di area footer
    // tidak memicu addPage() → pageAdded → drawFooter() → infinite recursion
    doc.page.margins.bottom = 0;
    doc.save();
    doc.fontSize(8).fillColor(C.muted)
       .text(`Sistem Dokumen Dinas — Disperkim`, 50, bot,
             { width: doc.page.width - 100, align: 'left', lineBreak: false });
    doc.text(`Halaman ${pageNumber}`, 50, bot,
             { width: doc.page.width - 100, align: 'right', lineBreak: false });
    doc.restore();
    // Kembalikan state
    doc.page.margins.bottom = savedBottom;
    doc.y = savedY;
  };
  doc.on('pageAdded', drawFooter);
  drawFooter(); // footer halaman 1 (pageAdded tidak fire saat dokumen dibuat)

  // ── HEADER (cover bagian atas halaman 1) ────────────────
  doc.fillColor(C.primary).fontSize(22).font('Helvetica-Bold')
     .text('REKAP LAPORAN', { align: 'center' });
  doc.fontSize(20).fillColor(C.text)
     .text(`TAHUN ${data.tahun}`, { align: 'center' });
  doc.moveDown(0.3);
  doc.fontSize(10).fillColor(C.muted).font('Helvetica')
     .text('Sistem Manajemen Dokumen Dinas — Disperkim', { align: 'center' });

  // Garis pemisah
  doc.moveDown(0.8);
  const lineY = doc.y;
  doc.moveTo(50, lineY).lineTo(doc.page.width - 50, lineY).strokeColor(C.border).lineWidth(1).stroke();
  doc.moveDown(0.6);

  // ── METADATA BOX ───────────────────────────────────────
  const metaY = doc.y;
  doc.fontSize(9).fillColor(C.muted);
  const scopeText = data.bidangList.length === BIDANG.length
    ? 'SEMUA BIDANG'
    : data.bidangList.join(', ');
  const printedAt = new Date().toLocaleString('id-ID', {
    day: '2-digit', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

  const metaRows = [
    ['Bidang Cakupan',   scopeText],
    ['Tahun Laporan',    data.tahun],
    ['Dicetak pada',     printedAt],
    ['Dicetak oleh',     `${generator.namaLengkap} (${generator.username})`],
  ];
  metaRows.forEach(([label, val]) => {
    doc.font('Helvetica-Bold').fillColor(C.text).text(label + ':', 50, doc.y, { continued: true, width: 130 });
    doc.font('Helvetica').fillColor(C.muted).text('  ' + val);
  });
  doc.moveDown(0.8);

  // ── RINGKASAN EKSEKUTIF ─────────────────────────────────
  doc.fontSize(13).fillColor(C.primary).font('Helvetica-Bold')
     .text('RINGKASAN EKSEKUTIF', 50);
  doc.moveDown(0.3);

  const s = data.summary;
  let statusColor = C.red, statusText = 'Belum Memadai';
  if (s.percent >= 100) { statusColor = C.green;  statusText = 'Tercapai 100%'; }
  else if (s.percent >= 75) { statusColor = C.green; statusText = 'Hampir Tercapai'; }
  else if (s.percent >= 40) { statusColor = C.yellow; statusText = 'Perlu Percepatan'; }

  // 4 kotak stats sejajar
  const boxY    = doc.y + 5;
  const boxW    = (doc.page.width - 100 - 30) / 4;   // 4 kotak, 10px gap × 3
  const boxH    = 60;
  const boxes   = [
    { label: 'Total Kuota',     value: s.totalQuota.toString(),    color: C.muted },
    { label: 'Terupload',       value: s.totalUploaded.toString(), color: C.primary },
    { label: 'Belum Lengkap',   value: s.totalMissing.toString(),  color: C.red    },
    { label: 'Pemenuhan',       value: s.percent + '%',            color: statusColor },
  ];
  boxes.forEach((b, i) => {
    const x = 50 + i * (boxW + 10);
    doc.save();
    doc.roundedRect(x, boxY, boxW, boxH, 6).fillAndStroke(C.bgSoft, C.border);
    doc.fillColor(b.color).font('Helvetica-Bold').fontSize(20)
       .text(b.value, x, boxY + 12, { width: boxW, align: 'center' });
    doc.fillColor(C.muted).font('Helvetica').fontSize(8.5)
       .text(b.label, x, boxY + 40, { width: boxW, align: 'center' });
    doc.restore();
  });
  doc.y = boxY + boxH + 10;

  // Status pemenuhan kotak besar
  doc.save();
  const statusY = doc.y;
  const statusH = 26;
  doc.roundedRect(50, statusY, doc.page.width - 100, statusH, 5)
     .fillAndStroke(statusColor, statusColor);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11)
     .text(`Status: ${statusText}`, 50, statusY + 8,
           { width: doc.page.width - 100, align: 'center' });
  doc.restore();
  doc.y = statusY + statusH + 18;

  // ── TABEL DETAIL: Bidang × Jenis × Persentase ──────────
  doc.fontSize(13).fillColor(C.primary).font('Helvetica-Bold')
     .text('DETAIL PEMENUHAN PER BIDANG', 50);
  doc.moveDown(0.3);

  // Helper render baris tabel
  const TABLE_X     = 50;
  const TABLE_W     = doc.page.width - 100;
  const COL_WIDTHS  = [
    Math.round(TABLE_W * 0.27),  // Bidang
    Math.round(TABLE_W * 0.30),  // Jenis
    Math.round(TABLE_W * 0.10),  // Kuota
    Math.round(TABLE_W * 0.13),  // Terupload
    Math.round(TABLE_W * 0.10),  // Kurang
    Math.round(TABLE_W * 0.10),  // %
  ];

  const drawRow = (cells, opts = {}) => {
    const rowH = opts.height || 22;
    if (doc.y + rowH > doc.page.height - 70) doc.addPage();
    const startY = doc.y;
    if (opts.fill) {
      doc.save();
      doc.rect(TABLE_X, startY, TABLE_W, rowH).fill(opts.fill);
      doc.restore();
    }
    doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica')
       .fontSize(opts.fontSize || 9.5)
       .fillColor(opts.color || C.text);
    let x = TABLE_X;
    cells.forEach((cell, i) => {
      const w = COL_WIDTHS[i];
      const align = (i >= 2) ? 'center' : 'left';
      const text = cell?.text ?? cell ?? '';
      const cellColor = cell?.color || opts.color || C.text;
      doc.fillColor(cellColor)
         .text(String(text), x + 6, startY + 6, { width: w - 12, align });
      x += w;
    });
    // Border bawah
    doc.strokeColor(C.border).lineWidth(0.5)
       .moveTo(TABLE_X, startY + rowH).lineTo(TABLE_X + TABLE_W, startY + rowH).stroke();
    doc.y = startY + rowH;
  };

  // Header tabel
  drawRow(['Bidang', 'Jenis Laporan', 'Kuota', 'Terupload', 'Kurang', '%'],
          { fill: C.primary, color: '#FFFFFF', bold: true, height: 24 });

  // Baris data — group per bidang dengan rollup
  const byBidang = {};
  for (const r of data.rows) {
    if (!byBidang[r.bidang]) byBidang[r.bidang] = [];
    byBidang[r.bidang].push(r);
  }

  Object.entries(byBidang).forEach(([bidang, jenisRows], bIdx) => {
    const sumQuota    = jenisRows.reduce((a, r) => a + r.quota, 0);
    const sumUploaded = jenisRows.reduce((a, r) => a + r.uploaded, 0);
    const sumMissing  = Math.max(0, sumQuota - sumUploaded);
    const sumPercent  = sumQuota > 0 ? Math.round((sumUploaded / sumQuota) * 100) : 0;

    // Per jenis
    jenisRows.forEach((r, jIdx) => {
      const pctColor = r.percent >= 100 ? C.green : r.percent >= 60 ? C.yellow : C.red;
      drawRow(
        [
          jIdx === 0 ? bidang : '',
          r.jenis,
          r.quota,
          r.uploaded,
          { text: r.missing, color: r.missing > 0 ? C.red : C.muted },
          { text: r.percent + '%', color: pctColor },
        ],
        { fontSize: 9.5, height: 20 }
      );
    });

    // Subtotal per bidang
    const subPctColor = sumPercent >= 100 ? C.green : sumPercent >= 60 ? C.yellow : C.red;
    drawRow(
      [
        '↳ Subtotal',
        '',
        sumQuota,
        sumUploaded,
        sumMissing,
        sumPercent + '%',
      ],
      { fill: C.bgSoft, bold: true, fontSize: 9.5, height: 20, color: C.text }
    );
  });

  // Grand total
  drawRow(
    [
      'TOTAL KESELURUHAN',
      '',
      s.totalQuota,
      s.totalUploaded,
      s.totalMissing,
      s.percent + '%',
    ],
    { fill: C.primary, color: '#FFFFFF', bold: true, fontSize: 10, height: 22 }
  );

  // ── DAFTAR FILE PER BIDANG/JENIS ──────────────────────
  if (includeFiles) {
    doc.addPage();
    doc.fontSize(13).fillColor(C.primary).font('Helvetica-Bold')
       .text('DAFTAR FILE LAPORAN', 50);
    doc.moveDown(0.2);
    doc.fontSize(9).fillColor(C.muted).font('Helvetica')
       .text('Daftar lengkap dokumen laporan yang terdaftar di sistem untuk tahun ' + data.tahun + '.');
    doc.moveDown(0.6);

    const fileRows = data.rows.filter(r => r.files.length > 0);
    if (fileRows.length === 0) {
      doc.fontSize(11).fillColor(C.muted).font('Helvetica-Oblique')
         .text('Belum ada file yang diupload untuk tahun ini.', { align: 'center' });
    } else {
      fileRows.forEach(r => {
        if (doc.y > doc.page.height - 120) doc.addPage();

        // Section header per (bidang, jenis)
        doc.font('Helvetica-Bold').fontSize(11).fillColor(C.primary)
           .text(`${r.bidang} — ${r.jenis}`, { underline: false });
        doc.font('Helvetica').fontSize(9).fillColor(C.muted)
           .text(`${r.files.length} file • Kuota ${r.quota} • Pemenuhan ${r.percent}%`);
        doc.moveDown(0.3);

        // Tabel file kompak
        const FX = 60;
        const FW = doc.page.width - 120;
        const colName = Math.round(FW * 0.55);
        const colDate = Math.round(FW * 0.20);
        const colBy   = FW - colName - colDate;

        // Header
        const headerY = doc.y;
        doc.save();
        doc.rect(FX, headerY, FW, 18).fill(C.bgSoft);
        doc.restore();
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.text);
        doc.text('Nama File',    FX + 6,                  headerY + 5, { width: colName - 12 });
        doc.text('Tanggal',      FX + colName + 6,        headerY + 5, { width: colDate - 12 });
        doc.text('Diupload Oleh', FX + colName + colDate + 6, headerY + 5, { width: colBy - 12 });
        doc.y = headerY + 18;

        r.files.forEach((f, idx) => {
          if (doc.y + 16 > doc.page.height - 70) doc.addPage();
          const rowY = doc.y;
          if (idx % 2 === 1) {
            doc.save(); doc.rect(FX, rowY, FW, 16).fill('#FAFBFE'); doc.restore();
          }
          doc.font('Helvetica').fontSize(8.5).fillColor(C.text);
          const tgl = f.createdTime
            ? new Date(f.createdTime).toLocaleDateString('id-ID', { day:'2-digit', month:'short', year:'numeric' })
            : '—';
          // Truncate nama file kalau kepanjangan
          const maxName = 60;
          const dispName = f.name.length > maxName ? f.name.slice(0, maxName - 3) + '...' : f.name;
          doc.text(dispName, FX + 6, rowY + 4, { width: colName - 12, lineBreak: false });
          doc.fillColor(C.muted)
             .text(tgl, FX + colName + 6, rowY + 4, { width: colDate - 12, lineBreak: false });
          doc.text(f.uploadedBy || '—', FX + colName + colDate + 6, rowY + 4,
                   { width: colBy - 12, lineBreak: false });
          doc.y = rowY + 16;
        });
        doc.moveDown(0.8);
      });
    }
  }

  doc.end();
}

/**
 * GET /api/laporan/rekap-pdf?tahun=2026[&bidang=PERUMAHAN][&include_files=0]
 *  - Operator dipaksa hanya bidang sendiri
 *  - Admin: tanpa bidang = semua, dengan bidang = bidang itu saja
 *  - include_files=0 untuk skip daftar file (PDF lebih ringkas)
 */
app.get('/api/laporan/rekap-pdf', requireAuth, requireGoogleAuth, async (req, res) => {
  if (!PDFDocument) {
    return res.status(503).json({
      error: 'Modul pdfkit belum terinstall di server. Jalankan: npm install',
    });
  }

  try {
    const tahun = req.query.tahun || String(new Date().getFullYear());
    if (!TAHUN.includes(tahun)) {
      return res.status(400).json({ error: 'Tahun tidak valid' });
    }

    const user        = req.session.user;
    const isOperator  = user.role === 'operator' && user.bidang;
    let   bidangScope = isOperator ? [user.bidang] : BIDANG.slice();

    if (req.query.bidang) {
      if (!BIDANG.includes(req.query.bidang)) {
        return res.status(400).json({ error: 'Bidang tidak valid' });
      }
      // Operator tidak boleh override bidang ke bidang lain
      if (isOperator && req.query.bidang !== user.bidang) {
        return res.status(403).json({ error: 'Anda hanya dapat mencetak rekap untuk bidang Anda sendiri' });
      }
      bidangScope = [req.query.bidang];
    }

    const includeFiles = req.query.include_files !== '0';

    // Kumpulkan data
    const data = await gatherRekapData(tahun, bidangScope);

    // Set response headers untuk download PDF
    const scopeSlug = bidangScope.length === BIDANG.length
      ? 'semua-bidang'
      : bidangScope[0].toLowerCase().replace(/\s+/g, '-');
    const filename = `rekap-laporan-${scopeSlug}-${tahun}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    buildRekapPDF(res, data, user, { includeFiles });

    // Audit log (tidak menunggu PDF selesai — endpoint sudah streaming)
    logAudit(req, 'EXPORT_PDF', {
      kind:         'rekap-laporan',
      tahun,
      bidangScope:  bidangScope.length === BIDANG.length ? 'all' : bidangScope.join(','),
      includeFiles,
    });
  } catch (err) {
    console.error('[GET /api/laporan/rekap-pdf]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  }
});

// ============================================================
// ROUTE: PENGATURAN SISTEM (Admin only)
// ============================================================

// GET /api/settings — ambil pengaturan saat ini
// subBidang bisa dibaca semua role; field admin-only tetap aman di PUT
app.get('/api/settings', requireAuth, (req, res) => {
  const isAdmin = req.session?.user?.role === 'admin';
  const base = {
    subBidang:  appSettings.subBidang || {},
    bidang:     BIDANG,
    tahunAktif: TAHUN,
  };
  // Field pengaturan detail hanya untuk admin
  if (isAdmin) {
    Object.assign(base, {
      jenisLaporan:     JENIS_LAPORAN,
      kuotaBidang:      LAPORAN_QUOTA,
      kuotaJenis:       appSettings.kuotaJenis || {},
      jenisBidang:      appSettings.jenisBidang || {},
      kuotaJenisBidang: appSettings.kuotaJenisBidang || {},
      tahunPool:        ALL_TAHUN_POOL,
      perTahun:         appSettings.perTahun || {},
    });
  }
  res.json(base);
});

// PUT /api/settings — simpan pengaturan baru
app.put('/api/settings', requireAuth, requireAdmin, (req, res) => {
  try {
    const { tahunAktif, jenisLaporan, kuotaBidang, bidang, kuotaJenis, jenisBidang, kuotaJenisBidang, perTahun } = req.body;
    const errors = [];

    // ── Validasi tahunAktif ──
    if (!Array.isArray(tahunAktif) || tahunAktif.length === 0) {
      errors.push('Minimal 1 tahun harus aktif');
    } else {
      const invalid = tahunAktif.filter(t => !ALL_TAHUN_POOL.includes(String(t)));
      if (invalid.length) errors.push(`Tahun tidak valid: ${invalid.join(', ')}`);
    }

    // ── Validasi jenisLaporan ──
    if (!Array.isArray(jenisLaporan) || jenisLaporan.length === 0) {
      errors.push('Minimal 1 jenis laporan harus ada');
    } else {
      const badItems = jenisLaporan.filter(j => typeof j !== 'string' || j.trim().length < 3);
      if (badItems.length) errors.push('Jenis laporan harus berupa teks minimal 3 karakter');
      if (jenisLaporan.some(j => j.trim().length > 80)) errors.push('Jenis laporan maksimal 80 karakter');
    }

    // ── Validasi bidang ──
    const newBidang = Array.isArray(bidang) && bidang.length > 0
      ? bidang.map(b => String(b).trim().toUpperCase()).filter(b => b.length >= 2)
      : BIDANG;
    if (newBidang.length === 0) errors.push('Minimal 1 bidang harus ada');

    // ── Validasi kuotaBidang (backward compat, now optional if kuotaJenisBidang present) ──
    if (kuotaBidang && typeof kuotaBidang === 'object') {
      for (const b of newBidang) {
        const val = Number(kuotaBidang[b] ?? 0);
        if (!Number.isInteger(val) || val < 0 || val > 9999) {
          errors.push(`Kuota bidang "${b}" harus berupa angka 0–9999`);
        }
      }
    }
    // ── Validasi kuotaJenisBidang ──
    if (kuotaJenisBidang && typeof kuotaJenisBidang === 'object') {
      for (const b of newBidang) {
        if (kuotaJenisBidang[b] && typeof kuotaJenisBidang[b] === 'object') {
          for (const [j, v] of Object.entries(kuotaJenisBidang[b])) {
            const val = Number(v);
            if (!Number.isInteger(val) || val < 0 || val > 9999) {
              errors.push(`Kuota "${j}" untuk bidang "${b}" harus berupa angka 0–9999`);
            }
          }
        }
      }
    }

    // ── Validasi kuotaJenis ──
    const newKuotaJenis = {};
    if (kuotaJenis && typeof kuotaJenis === 'object') {
      for (const j of (Array.isArray(jenisLaporan) ? jenisLaporan : [])) {
        const raw = kuotaJenis[j.trim()];
        if (raw === null || raw === undefined || raw === '') {
          newKuotaJenis[j.trim()] = null; // null = pakai kuotaBidang
        } else {
          const val = Number(raw);
          if (!Number.isInteger(val) || val < 0 || val > 9999) {
            errors.push(`Kuota jenis laporan "${j}" harus berupa angka 0–9999 atau kosong`);
          } else {
            newKuotaJenis[j.trim()] = val;
          }
        }
      }
    } else {
      (Array.isArray(jenisLaporan) ? jenisLaporan : []).forEach(j => { newKuotaJenis[j.trim()] = null; });
    }

    if (errors.length) return res.status(400).json({ error: errors.join('; ') });

    // ── Terapkan perubahan ──
    const prevSnapshot = { tahunAktif: [...TAHUN], jenisLaporan: [...JENIS_LAPORAN], bidang: [...BIDANG], kuotaBidang: { ...LAPORAN_QUOTA }, kuotaJenis: { ...appSettings.kuotaJenis } };

    appSettings.tahunAktif   = tahunAktif.map(String).sort();
    appSettings.jenisLaporan = jenisLaporan.map(j => j.trim());
    appSettings.bidang       = newBidang;
    appSettings.kuotaBidang  = {};
    for (const b of newBidang) appSettings.kuotaBidang[b] = Number(kuotaBidang[b] ?? 0);
    appSettings.kuotaJenis   = newKuotaJenis;

    // ── Simpan jenisBidang ──
    const newJenisBidang = {};
    const validJenis = appSettings.jenisLaporan;
    for (const b of newBidang) {
      const arr = Array.isArray(jenisBidang?.[b]) ? jenisBidang[b] : validJenis;
      // filter hanya jenis yang valid (ada di jenisLaporan)
      newJenisBidang[b] = arr.filter(j => validJenis.includes(j));
      // minimal 1 jenis per bidang
      if (newJenisBidang[b].length === 0) newJenisBidang[b] = [...validJenis];
    }
    appSettings.jenisBidang = newJenisBidang;

    // ── Simpan kuotaJenisBidang ──
    const newKuotaJenisBidang = {};
    for (const b of newBidang) {
      newKuotaJenisBidang[b] = {};
      const prevKjb = appSettings.kuotaJenisBidang?.[b] || {};
      const defaultQ = Number(kuotaBidang?.[b] ?? appSettings.kuotaBidang?.[b] ?? 0);
      for (const j of newJenisBidang[b]) {
        const fromReq = kuotaJenisBidang?.[b]?.[j];
        if (fromReq !== undefined && fromReq !== null) {
          newKuotaJenisBidang[b][j] = Math.max(0, Math.min(9999, Number(fromReq) || 0));
        } else if (prevKjb[j] !== undefined) {
          newKuotaJenisBidang[b][j] = prevKjb[j];
        } else {
          newKuotaJenisBidang[b][j] = defaultQ;
        }
      }
    }
    appSettings.kuotaJenisBidang = newKuotaJenisBidang;

    // ── Simpan perTahun (konfigurasi per tahun) ──
    if (perTahun && typeof perTahun === 'object') {
      const newPerTahun = {};
      for (const t of Object.keys(perTahun)) {
        if (!ALL_TAHUN_POOL.includes(t)) continue; // skip tahun invalid
        const pt = perTahun[t];
        if (!pt || typeof pt !== 'object') continue;
        newPerTahun[t] = {};
        // jenisLaporan per tahun
        if (Array.isArray(pt.jenisLaporan)) {
          newPerTahun[t].jenisLaporan = pt.jenisLaporan.filter(j => typeof j === 'string' && j.trim().length > 0);
        }
        // jenisBidang per tahun
        if (pt.jenisBidang && typeof pt.jenisBidang === 'object') {
          newPerTahun[t].jenisBidang = {};
          for (const b of newBidang) {
            if (Array.isArray(pt.jenisBidang[b])) {
              newPerTahun[t].jenisBidang[b] = pt.jenisBidang[b].filter(j => typeof j === 'string');
            }
          }
        }
        // kuotaJenisBidang per tahun
        if (pt.kuotaJenisBidang && typeof pt.kuotaJenisBidang === 'object') {
          newPerTahun[t].kuotaJenisBidang = {};
          for (const b of newBidang) {
            if (pt.kuotaJenisBidang[b] && typeof pt.kuotaJenisBidang[b] === 'object') {
              newPerTahun[t].kuotaJenisBidang[b] = {};
              for (const [j, v] of Object.entries(pt.kuotaJenisBidang[b])) {
                newPerTahun[t].kuotaJenisBidang[b][j] = Math.max(0, Math.min(9999, parseInt(v) || 0));
              }
            }
          }
        }
      }
      appSettings.perTahun = newPerTahun;
    }

    // Sync runtime vars
    TAHUN         = appSettings.tahunAktif;
    JENIS_LAPORAN = appSettings.jenisLaporan;
    LAPORAN_QUOTA = appSettings.kuotaBidang;
    BIDANG        = appSettings.bidang;

    saveSettings();

    logAudit(req, 'SETTINGS_UPDATE', {
      before: prevSnapshot,
      after:  { tahunAktif: TAHUN, jenisLaporan: JENIS_LAPORAN, bidang: BIDANG, kuotaBidang: LAPORAN_QUOTA },
    });

    res.json({ success: true, settings: appSettings });
  } catch (err) {
    console.error('[PUT /api/settings]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ROUTE FALLBACK
// ============================================================
app.get('/dashboard', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============================================================
// START SERVER
// ============================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║      SISTEM DOKUMEN DINAS — SERVER AKTIF             ║');
  console.log(`║      http://localhost:${PORT}                           ║`);
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('');
  console.log('  📋 Daftar Akun:');
  console.log('  ┌────────────────────────┬──────────────────────┬──────────────────┐');
  console.log('  │ Username               │ Password (default)   │ Bidang           │');
  console.log('  ├────────────────────────┼──────────────────────┼──────────────────┤');
  console.log('  │ admin                  │ admin123             │ Semua            │');
  console.log('  │ op_sekretariat         │ sekretariat123       │ SEKRETARIAT      │');
  console.log('  │ op_ciptakarya          │ ciptakarya123        │ CIPTA KARYA      │');
  console.log('  │ op_perumahan           │ perumahan123         │ PERUMAHAN        │');
  console.log('  │ op_binakonstruksi      │ binakonstruksi123    │ BINA KONSTRUKSI  │');
  console.log('  │ op_uptpald             │ uptpald123           │ UPT PALD         │');
  console.log('  └────────────────────────┴──────────────────────┴──────────────────┘');
  console.log('');
  if (!isTokenLoaded) {
    console.log('  ⚠️  GOOGLE DRIVE BELUM DIOTORISASI!');
    console.log(`  → Login admin → buka http://localhost:${PORT}/auth/google`);
    console.log('');
  } else {
    console.log('  ✅ Google Drive: OAuth2 token aktif.');
    console.log('');
  }
  console.log('  ⚠️  Ubah semua password di .env sebelum production!');
  console.log('');
});
