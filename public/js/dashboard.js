/* ============================================================
   DASHBOARD JS — SISTEM DOKUMEN DINAS
   ============================================================ */


// ── Dark Mode ─────────────────────────────────────────────
const DARK_KEY = 'sdd-theme';

function initDarkMode() {
  const saved = localStorage.getItem(DARK_KEY) || 'light';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(DARK_KEY, theme);
  const thumb = document.getElementById('toggleThumb');
  if (thumb) thumb.textContent = theme === 'dark' ? '🌙' : '☀️';
}

function toggleDarkMode() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

// ── State Global ──────────────────────────────────────────
let currentUser  = null;
let bidangList   = [];
let tahunList    = [];
let selectedFiles = [];
let deleteTargetId   = null;
let deleteTargetName = null;

// ── Rename & Move State ───────────────────────────────────
let renameTargetId    = null;
let renameTargetName  = null;
let renameTargetMode  = '';    // 'dok' | 'lap'
let renameTargetBidang = null;

let moveTargetId     = null;
let moveTargetName   = null;

// ── Multi-Select State ────────────────────────────────────
// Map: fileId → {id, name} untuk tracking file terpilih
let dokSelection = new Map();   // halaman Dokumen
let lapSelection = new Map();   // halaman Laporan
let bulkDeleteMode = '';        // 'dok' | 'lap'

// ── Filter & Sort State ───────────────────────────────────
let allDokFiles    = [];   // cache semua file dokumen (sebelum filter)
let currentSubBidangList = [];  // sub-bidang yang tersedia untuk bidang aktif
let appSettings = {};           // mirror of server settings (populated after login)
let activeSubBidang = '__root__'; // tab sub-bidang aktif (__root__ = Umum)
let allLapFiles    = [];   // cache semua file laporan
let dokFilterType  = 'all';
let lapFilterType  = 'all';

// ext → filter category
function getFilterCat(name) {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'pdf')                                     return 'pdf';
  if (['doc','docx'].includes(ext))                      return 'doc';
  if (['xls','xlsx','csv'].includes(ext))                return 'xls';
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return 'img';
  return 'other';
}

function sortFiles(files, sortVal) {
  const [field, dir] = sortVal.split('-');
  return [...files].sort((a, b) => {
    let va, vb;
    if (field === 'name') {
      va = a.name.toLowerCase(); vb = b.name.toLowerCase();
      return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    if (field === 'modifiedTime') {
      va = new Date(a.modifiedTime); vb = new Date(b.modifiedTime);
    }
    if (field === 'size') {
      va = a.sizeRaw || 0; vb = b.sizeRaw || 0;
    }
    return dir === 'asc' ? va - vb : vb - va;
  });
}

function filterFiles(files, type) {
  if (type === 'all') return files;
  return files.filter(f => getFilterCat(f.name) === type);
}

// Update badge jumlah per chip
function updateChipCounts(files, prefix) {
  const cats = { all: files.length, pdf:0, doc:0, xls:0, img:0, other:0 };
  files.forEach(f => { const c = getFilterCat(f.name); if (cats[c] !== undefined) cats[c]++; });
  Object.entries(cats).forEach(([cat, n]) => {
    const btn = document.querySelector(`#${prefix} [data-filter="${cat}"]`);
    if (btn) {
      const label = { all:'Semua', pdf:'PDF', doc:'Word', xls:'Excel', img:'Gambar', other:'Lainnya' }[cat];
      btn.textContent = n > 0 ? `${label} (${n})` : label;
      btn.style.opacity = n === 0 && cat !== 'all' ? '0.45' : '1';
    }
  });
}

// Laporan state
let laporanJenisList   = [];
let laporanQuota       = {};
let laporanKuotaJenis  = {}; // kuota khusus per jenis (override kuotaBidang)
let laporanKuotaJenisBidang = {}; // kuota per jenis per bidang (granular)
let laporanJenisBidang = {}; // jenis laporan aktif per bidang
let laporanUploadMode  = false;   // true = modal upload dipakai untuk laporan
let _pendingUploadReplace = null;  // 'replace' | 'keep' | null — pending action setelah konfirmasi duplikat
let deleteLaporanTargetId   = null;
let deleteLaporanTargetName = null;

const BIDANG_ICONS = {
  'SEKRETARIAT':     '🗂️',
  'CIPTA KARYA':     '🏗️',
  'PERUMAHAN':       '🏘️',
  'BINA KONSTRUKSI': '⚙️',
  'UPT PALD':        '💧',
};

// ── Init ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  initDarkMode();   // ← init tema sebelum render apa pun
  await initApp();
});

async function initApp() {
  try {
    const [meRes, cfgRes, laporanCfgRes] = await Promise.all([
      fetch('/api/me'),
      fetch('/api/config'),
      fetch('/api/laporan/config'),
    ]);

    if (!meRes.ok) { window.location.href = '/'; return; }

    currentUser    = await meRes.json();
    // Load settings for subBidang access
    try { const sr = await fetch('/api/settings'); if (sr.ok) appSettings = await sr.json(); } catch {}
    const cfg      = await cfgRes.json();
    const lCfg     = await laporanCfgRes.json();
    bidangList     = cfg.bidang;
    tahunList      = cfg.tahun;
    laporanJenisList  = lCfg.jenisLaporan;
    laporanQuota      = lCfg.quota;
    laporanKuotaJenis = lCfg.kuotaJenis || {};
    laporanJenisBidang = lCfg.jenisBidang || {};
    laporanKuotaJenisBidang = lCfg.kuotaJenisBidang || {};

    renderUser();
    populateSelects();
    populateLaporanSelects();
    renderBidangCards();

    // Set tahun default ke tahun sekarang jika tersedia
    const now = new Date().getFullYear().toString();
    const sel = document.getElementById('selTahun');
    if (tahunList.includes(now)) sel.value = now;

    // Jika operator, otomatis set bidangnya sendiri di dropdown
    if (currentUser.role === 'operator' && currentUser.bidang) {
      const selB = document.getElementById('selBidang');
      selB.value = currentUser.bidang;
      const selLB = document.getElementById('selLaporanBidang');
      if (selLB) selLB.value = currentUser.bidang;
    }

    // Set default tahun laporan ke tahun sekarang
    const selLT = document.getElementById('selLaporanTahun');
    if (selLT && tahunList.includes(new Date().getFullYear().toString())) {
      selLT.value = new Date().getFullYear().toString();
    }

    populateIncompleteYears();

    loadDashboardStats();
    loadActivity();
    loadIncompleteReports();
    loadReminders();
  } catch (err) {
    showToast('Gagal memuat aplikasi: ' + err.message, 'error');
    setTimeout(() => window.location.href = '/', 2000);
  }
}

// ── Dashboard Stats ───────────────────────────────────────
// Angka arsip dan unggahan untuk kalimat ringkasan di kepala Beranda.
async function loadDashboardStats() {
  try {
    const res = await fetch('/api/stats');
    if (!res.ok) throw new Error('stats fetch failed');
    beranda.stats = await res.json();
  } catch {
    beranda.stats = null;
  }
  renderBerandaHeader();
}

// ── Render User ───────────────────────────────────────────
function renderUser() {
  const initial = currentUser.namaLengkap?.[0]?.toUpperCase() || 'U';
  document.getElementById('userAvatar').textContent       = initial;
  document.getElementById('userAvatarTop').textContent    = initial;
  document.getElementById('userNameSidebar').textContent  = currentUser.namaLengkap;
  document.getElementById('userRoleSidebar').textContent  = currentUser.role;

  const roleBadge = document.getElementById('roleBadge');
  roleBadge.textContent = currentUser.role.toUpperCase();
  if (currentUser.role === 'admin') roleBadge.classList.add('admin');

  // Show menu admin-only di sidebar (Pengguna, Audit Log)
  const adminMenuItems = document.querySelectorAll('.nav-admin-only');
  adminMenuItems.forEach(el => {
    el.style.display = currentUser.role === 'admin' ? '' : 'none';
  });
  // Show tombol admin-only di UI
  document.querySelectorAll('.admin-only').forEach(el => {
    el.style.display = currentUser.role === 'admin' ? '' : 'none';
  });
  // Dedup button: tampil jika punya izin upload (admin atau operator bidangnya)
  const dedupBtn = document.getElementById('btnDedupLaporan');
  if (dedupBtn) dedupBtn.style.display = currentUser.role === 'admin' || currentUser.bidang ? '' : 'none';
}

// ── Populate Selects ──────────────────────────────────────
function populateSelects() {
  const selB = document.getElementById('selBidang');
  const selT = document.getElementById('selTahun');

  bidangList.forEach(b => {
    const o = document.createElement('option');
    o.value = b; o.textContent = b;
    selB.appendChild(o);
  });

  tahunList.forEach(t => {
    const o = document.createElement('option');
    o.value = t; o.textContent = t;
    selT.appendChild(o);
  });
}

// ── Beranda: lemari arsip ─────────────────────────────────
// Satu laci per bidang: progres laporan per jenis, tiga unggahan
// terakhir bidang itu, dan tombol aksi. Semua pengguna melihat
// semua bidang; tombol unggah hanya muncul di bidang yang boleh
// diunggah (canUploadToBidang). Server tetap menolak unggahan
// lintas bidang.
const beranda = {
  stats:         null,
  reminder:      null,
  activity:      null,
  activityError: false,
  progress:      null,
  progressError: false,
  progressTahun: '',
  bulanan:       null,   // { perBidang: {bidang: [12]}, total: [12] }
  bulananError:  false,
  seq:           0,
  seqBulanan:    0,
};

const BX_BULAN   = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
                    'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const BX_INISIAL = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

const BX_AKRONIM = new Set(['UPT', 'PALD']);

function bxLabel(bidang) {
  return String(bidang || '')
    .split(' ')
    .map(w => BX_AKRONIM.has(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

function bxTahunDipilih() {
  return document.getElementById('selIncompleteTahun')?.value
    || new Date().getFullYear().toString();
}

function bxUrutanBidang() {
  const mine = currentUser?.role === 'operator' ? currentUser?.bidang : null;
  if (!mine || !bidangList.includes(mine)) return [...bidangList];
  return [mine, ...bidangList.filter(b => b !== mine)];
}

// Kuota efektif, aturan sama dengan renderProgressGrid:
// kuotaJenisBidang[b][j] → kuotaJenis[j] → quota[b]. Kuota 0 = tanpa target.
function bxBangunProgres(cfg, stats) {
  const out = { total: { uploaded: 0, quota: 0, kurang: 0 } };
  bidangList.forEach(b => {
    const jenisList = (cfg.jenisBidang?.[b]?.length > 0) ? cfg.jenisBidang[b] : (cfg.jenisLaporan || []);
    const kuota = j => {
      const kjb = cfg.kuotaJenisBidang?.[b]?.[j];
      if (kjb !== undefined && kjb !== null) return kjb;
      const kj = cfg.kuotaJenis?.[j];
      if (kj !== undefined && kj !== null) return kj;
      return cfg.quota?.[b] ?? 1;
    };
    const rows = jenisList.map(j => {
      const quota    = kuota(j);
      const uploaded = stats?.[b]?.[j] || 0;
      return { jenis: j, quota, uploaded, noTarget: quota === 0 };
    });
    const bertarget = rows.filter(r => !r.noTarget);
    // Sama dengan /api/reminders: jumlah masuk dihitung dari jenis bertarget,
    // kekurangan dihitung per jenis agar kelebihan satu jenis tidak menutupi jenis lain.
    const quota    = bertarget.reduce((s, r) => s + r.quota, 0);
    const uploaded = bertarget.reduce((s, r) => s + r.uploaded, 0);
    const kurang   = bertarget.reduce((s, r) => s + Math.max(0, r.quota - r.uploaded), 0);
    const semua    = rows.reduce((s, r) => s + r.uploaded, 0);
    out[b] = { rows, quota, uploaded, kurang, semua };
    out.total.quota    += quota;
    out.total.uploaded += uploaded;
    out.total.kurang   += kurang;
  });
  return out;
}

async function loadIncompleteReports() {
  const tahun = bxTahunDipilih();
  const seq   = ++beranda.seq;
  beranda.progress      = null;
  beranda.progressError = false;
  beranda.progressTahun = tahun;
  renderLemari();
  renderBerandaHeader();
  loadUploadBulanan(tahun);

  try {
    const q = encodeURIComponent(tahun);
    const [cRes, sRes] = await Promise.all([
      fetch(`/api/laporan/config?tahun=${q}`),
      fetch(`/api/laporan/stats?tahun=${q}`),
    ]);
    if (!cRes.ok || !sRes.ok) throw new Error('gagal');
    const cfg  = await cRes.json();
    const data = await sRes.json();
    if (seq !== beranda.seq) return;   // tahun sudah diganti lagi
    beranda.progress = bxBangunProgres(cfg, data.stats || {});
  } catch {
    if (seq !== beranda.seq) return;
    beranda.progressError = true;
  }
  renderLemari();
  renderBerandaHeader();
}

async function loadUploadBulanan(tahun = bxTahunDipilih()) {
  const seq = ++beranda.seqBulanan;
  beranda.bulanan      = null;
  beranda.bulananError = false;
  renderLemari();
  try {
    const res  = await fetch(`/api/upload-bulanan?tahun=${encodeURIComponent(tahun)}`);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'gagal');
    if (seq !== beranda.seqBulanan) return;
    beranda.bulanan = data;
  } catch {
    if (seq !== beranda.seqBulanan) return;
    beranda.bulananError = true;
  }
  renderLemari();
}

async function loadActivity() {
  beranda.activity      = null;
  beranda.activityError = false;
  renderLemari();
  try {
    const res  = await fetch('/api/activity?limit=30');
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || 'gagal');
    beranda.activity = data.items || [];
  } catch {
    beranda.activityError = true;
  }
  renderLemari();
}

function bxSisaHari() {
  const now = new Date();
  const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
  return Math.max(0, Math.ceil((end - now) / 86400000));
}

function renderBerandaHeader() {
  const dateEl  = document.getElementById('bxDate');
  const titleEl = document.getElementById('bxTitle');
  const subEl   = document.getElementById('bxSub');
  if (!titleEl || !subEl) return;

  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
  }

  const tahun   = bxTahunDipilih();
  const kini    = new Date().getFullYear().toString();
  const p       = beranda.progress;
  const kurang  = p ? p.total.kurang : null;
  const r       = beranda.reminder;
  const sisa    = (r && r.tahun === kini) ? r.daysLeft : bxSisaHari();
  const mendesak = r ? r.level === 'urgent' : sisa <= 30;

  if (tahun === kini) {
    if (p && p.total.quota > 0 && kurang === 0) {
      titleEl.textContent = `Laporan wajib ${tahun} sudah lengkap`;
    } else if (sisa === 0) {
      titleEl.innerHTML = `Hari ini <em class="bx-hl bx-hl-bad">batas akhir</em> laporan wajib ${escHtml(tahun)}`;
    } else {
      titleEl.innerHTML = `Laporan wajib ${escHtml(tahun)} ditutup dalam `
        + `<em class="bx-hl ${mendesak ? 'bx-hl-bad' : ''}">${sisa} hari</em>`;
    }
  } else if (tahun < kini) {
    titleEl.textContent = `Laporan wajib ${tahun} sudah ditutup`;
  } else {
    titleEl.textContent = `Laporan wajib ${tahun}`;
  }

  const kal = [];
  if (beranda.progressError) {
    kal.push(`Status laporan ${tahun} gagal dimuat.`);
  } else if (!p) {
    kal.push(`Menghitung laporan ${tahun}.`);
  } else if (p.total.quota === 0) {
    kal.push(`Belum ada target laporan untuk ${tahun}.`);
  } else {
    kal.push(`${p.total.uploaded} dari ${p.total.quota} dokumen laporan ${tahun} sudah masuk.`);
  }

  const mine = currentUser?.role === 'operator' ? currentUser?.bidang : null;
  if (mine && p?.[mine] && p[mine].quota > 0) {
    kal.push(`Bidang Anda, ${bxLabel(mine)}: ${p[mine].uploaded} dari ${p[mine].quota}.`);
  }

  const s = beranda.stats;
  if (s) {
    const arsip = s.scope && s.scope !== 'all' ? `Arsip dokumen ${bxLabel(s.scope)}` : 'Arsip dokumen';
    kal.push(`${arsip} berisi ${s.totalDokumen ?? 0} berkas.`);
    const bulanIni = s.uploadBulanIni
      ? `${s.uploadBulanIni} unggahan bulan ini`
      : 'Belum ada unggahan bulan ini';
    const terakhir = s.lastUpload
      ? `, unggahan terakhir ${timeAgo(s.lastUpload).toLowerCase()} (${formatDate(s.lastUpload)})`
      : '';
    kal.push(`${bulanIni}${terakhir}.`);
  }
  subEl.textContent = kal.join(' ');
}

function bxProgresHtml(b, tahun) {
  if (beranda.progressError) {
    return `<p class="bx-msg">Progres gagal dimuat.
      <button type="button" class="bx-link" data-act="ulang-progres">Coba lagi</button></p>`;
  }
  const p = beranda.progress?.[b];
  if (!p) {
    return `<div class="bx-skel bx-skel-lg"></div>
      <div class="bx-skel"></div><div class="bx-skel"></div><div class="bx-skel"></div>`;
  }

  const kurang = p.kurang;
  const filled = p.quota - kurang;
  const pctFilled = p.quota ? Math.round(1000 * filled / p.quota) / 10 : 0;
  const pending = p.rows.filter(r => !r.noTarget && r.quota > r.uploaded)
    .sort((a,b) => (b.quota-b.uploaded) - (a.quota-a.uploaded));
  const focus = pending[0];
  const meter = p.quota ? `<div style="margin:8px 0 14px;font-size:13px">
    <div aria-hidden="true" style="height:6px;border-radius:4px;background:linear-gradient(to right,#21b49e ${pctFilled}%,#f2b657 ${pctFilled}%)"></div>
    ${pctFilled.toLocaleString('id-ID')}% terpenuhi${focus ? ` · ${escHtml(focus.jenis)} kurang ${focus.quota-focus.uploaded}` : ''}
    </div>` : '';
  const total = p.quota > 0
    ? `<div class="bx-tot"><b>${filled}</b><span>dari ${p.quota} laporan</span></div>
       <p class="bx-status ${kurang ? 'bx-kurang' : 'bx-lengkap'}">${kurang ? `kurang ${kurang}` : 'lengkap'}</p>`
    : `<div class="bx-tot"><b>${p.semua}</b><span>laporan</span></div>
       <p class="bx-status">tanpa target</p>`;

  const rows = p.rows.map(r => {
    const pct = r.noTarget ? 0 : Math.min(100, Math.round((r.uploaded / r.quota) * 100));
    const angka = r.noTarget
      ? (r.uploaded ? `${r.uploaded}, tanpa target` : 'tanpa target')
      : `${r.uploaded} / ${r.quota}`;
    return `
      <li><button type="button" class="bx-row" data-act="jenis"
            data-bidang="${escHtml(b)}" data-jenis="${escHtml(r.jenis)}"
            title="Buka ${escHtml(r.jenis)} ${escHtml(bxLabel(b))} ${escHtml(tahun)}">
        <span class="bx-row-top"><span>${escHtml(r.jenis)}</span>
          <span class="${r.noTarget ? 'bx-mu' : 'bx-num'}">${angka}</span></span>
        ${r.noTarget ? '' : `<span class="bx-bar"><i class="${pct >= 100 ? 'bx-full' : ''}" style="width:${pct}%"></i></span>`}
      </button></li>`;
  }).join('');

  return `${total}${meter}<ul class="bx-jenis">${rows}</ul>`;
}

function bxTerakhirHtml(b) {
  if (beranda.activityError) {
    return `<p class="bx-msg">Gagal memuat.
      <button type="button" class="bx-link" data-act="ulang-aktivitas">Coba lagi</button></p>`;
  }
  if (!beranda.activity) return '<div class="bx-skel"></div><div class="bx-skel"></div>';

  const items = beranda.activity.filter(it => it.bidang === b).slice(0, 3);
  if (!items.length) return '<p class="bx-msg">Belum ada unggahan.</p>';

  return '<ul class="bx-files">' + items.map(it => {
    const ext   = it.name.split('.').pop()?.toUpperCase()?.slice(0, 4) || '';
    const jenis = it.category === 'laporan' ? (it.jenis || 'Laporan') : 'Dokumen';
    const tahun = it.tahun && it.tahun !== '—' ? ` ${it.tahun}` : '';
    const oleh  = it.uploadedBy && it.uploadedBy !== '—' ? ` oleh ${escHtml(it.uploadedBy)}` : '';
    const nama  = `<span class="file-ext ${getExtClass(it.name)}">${escHtml(ext)}</span>`
                + `<span class="bx-fname">${escHtml(it.name)}</span>`;
    const link  = it.webViewLink
      ? `<a class="bx-file" href="${escHtml(it.webViewLink)}" target="_blank" rel="noopener noreferrer" title="${escHtml(it.name)}">${nama}</a>`
      : `<span class="bx-file" title="${escHtml(it.name)}">${nama}</span>`;
    return `<li>${link}
      <span class="bx-meta">${escHtml(jenis)}${escHtml(tahun)}</span>
      <span class="bx-meta">${timeAgo(it.createdTime)}${oleh}</span></li>`;
  }).join('') + '</ul>';
}

// Grafik 12 bulan per bidang. Skala sama untuk semua laci supaya
// tinggi batang bisa dibandingkan antarbidang.
function bxGrafikHtml(b, tahun) {
  const judul = `<div class="bx-chart-h"><span>Unggahan ${escHtml(tahun)}</span>`;
  if (beranda.bulananError) {
    return `<div class="bx-chart">${judul}</div>
      <p class="bx-msg">Grafik gagal dimuat.
        <button type="button" class="bx-link" data-act="ulang-grafik">Coba lagi</button></p></div>`;
  }
  if (!beranda.bulanan) {
    return `<div class="bx-chart">${judul}</div><div class="bx-skel bx-skel-chart"></div></div>`;
  }

  const data  = beranda.bulanan.perBidang?.[b] || Array(12).fill(0);
  const semua = Object.values(beranda.bulanan.perBidang || {}).flat();
  const maks  = Math.max(1, ...semua);
  const jumlah = data.reduce((a, v) => a + v, 0);

  const kini      = new Date();
  const thnKini   = kini.getFullYear();
  const thn       = Number(tahun);
  const bulanKini = thn === thnKini ? kini.getMonth() : -1;
  const belum     = m => thn > thnKini || (thn === thnKini && m > kini.getMonth());

  const kolom = data.map((v, m) => {
    const tip = belum(m)
      ? `${BX_BULAN[m]} ${tahun}: belum berjalan`
      : `${BX_BULAN[m]} ${tahun}: ${v} berkas`;
    const tinggi = v ? Math.max(4, Math.round((v / maks) * 100)) : 0;
    const sisi = m < 3 ? 'bx-tip-l' : (m > 8 ? 'bx-tip-r' : '');
    return `<span class="bx-col ${belum(m) ? 'bx-col-belum' : ''} ${sisi}" data-tip="${tip}">`
         + (tinggi ? `<i style="height:${tinggi}%"></i>` : '') + '</span>';
  }).join('');

  const isiBulan = data.map((v, m) => v ? `${BX_BULAN[m]} ${v}` : null).filter(Boolean);
  const label = `Unggahan ${bxLabel(b)} selama ${tahun}: `
    + (isiBulan.length ? isiBulan.join(', ') + ', bulan lain 0' : 'belum ada');
  const huruf = BX_INISIAL.map((h, m) => `<span class="${m === bulanKini ? 'bx-now' : ''}">${h}</span>`).join('');

  return `<div class="bx-chart">${judul}<span class="bx-num">${jumlah} berkas</span></div>
    <div class="bx-cols" role="img" aria-label="${escHtml(label)}">${kolom}</div>
    <div class="bx-months" aria-hidden="true">${huruf}</div></div>`;
}

function renderLemari() {
  const wrap = document.getElementById('bxLemari');
  if (!wrap) return;
  const tahun = bxTahunDipilih();
  const mine  = currentUser?.role === 'operator' ? currentUser?.bidang : null;

  wrap.setAttribute('aria-busy', (!beranda.progress && !beranda.progressError) ? 'true' : 'false');
  wrap.innerHTML = bxUrutanBidang().map((b, i) => {
    const bolehUnggah = canUploadToBidang(b);
    const id = `bxTab${i}`;
    return `
      <section class="bx-laci ${b === mine ? 'bx-laci-mine' : ''}" aria-labelledby="${id}">
        <h2 class="bx-tab" id="${id}">${escHtml(bxLabel(b))}${b === mine ? '<span class="bx-mine">Bidang Anda</span>' : ''}</h2>
        <div class="bx-prog">${bxProgresHtml(b, tahun)}</div>
        <div class="bx-last">
          <h3>Terakhir masuk</h3>
          ${bxTerakhirHtml(b)}
        </div>
        ${bxGrafikHtml(b, tahun)}
        <div class="bx-acts">
          <button type="button" class="bx-btn" data-act="arsip" data-bidang="${escHtml(b)}">Buka arsip</button>
          ${bolehUnggah
            ? `<button type="button" class="bx-btn" data-act="unggah" data-bidang="${escHtml(b)}" title="Unggah laporan ${escHtml(bxLabel(b))}">Unggah</button>`
            : '<span class="bx-ro" title="Akun operator hanya dapat mengunggah ke bidangnya sendiri">Hanya lihat</span>'}
        </div>
      </section>`;
  }).join('');

  bxAturKolom(wrap);

  const foot = document.getElementById('bxFoot');
  if (foot) {
    foot.innerHTML = currentUser?.role === 'admin'
      ? 'Tiap laci menampilkan tiga unggahan terakhir bidang itu. Riwayat lengkap ada di '
        + '<button type="button" class="bx-link" data-act="audit">Log aktivitas</button>.'
      : `Tiap laci menampilkan tiga unggahan terakhir bidang itu. Anda dapat melihat semua bidang, `
        + `tetapi hanya dapat mengunggah ke ${escHtml(bxLabel(currentUser?.bidang || ''))}.`;
  }
}

function bxOnClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act    = el.dataset.act;
  const bidang = el.dataset.bidang;
  const tahun  = bxTahunDipilih();

  if (act === 'jenis') {
    goToLaporanBidangJenisFromHome(bidang, el.dataset.jenis, tahun);
  } else if (act === 'unggah') {
    if (!canUploadToBidang(bidang)) {
      showToast(`Anda tidak punya izin upload ke ${bidang}`, 'error');
      return;
    }
    goToLaporanBidangFromHome(bidang, tahun);
  } else if (act === 'arsip') {
    document.getElementById('selBidang').value = bidang;
    setPage('dokumen', document.querySelector('[data-page="dokumen"]'));
    loadFiles();
  } else if (act === 'audit') {
    setPage('audit', document.querySelector('[data-page="audit"]'));
  } else if (act === 'ulang-progres') {
    loadIncompleteReports();
  } else if (act === 'ulang-aktivitas') {
    loadActivity();
  } else if (act === 'ulang-grafik') {
    loadUploadBulanan();
  }
}

// Navigasi dari beranda → halaman laporan, hanya set bidang + tahun (admin)
function goToLaporanBidangFromHome(bidang, tahun) {
  setPage('laporan', document.querySelector('[data-page="laporan"]'));
  setTimeout(() => {
    const selB = document.getElementById('selLaporanBidang');
    const selT = document.getElementById('selLaporanTahun');
    const selJ = document.getElementById('selLaporanJenis');
    const selPT = document.getElementById('selProgressTahun');
    if (selB) selB.value = bidang;
    if (selT && tahun && tahunList.includes(tahun)) selT.value = tahun;
    if (selPT && tahun && tahunList.includes(tahun)) {
      selPT.value = tahun;
      loadLaporanProgress();
    }
    if (selJ) selJ.value = '';   // biarkan user pilih jenis dari progress overview
    onLaporanBidangChange();
    document.querySelector('#page-laporan .filter-bar')
      ?.scrollIntoView({ behavior: 'smooth' });
  }, 100);
}

function populateIncompleteYears() {
  const sel = document.getElementById('selIncompleteTahun');
  if (!sel || sel.options.length > 0) return;

  tahunList.forEach(t => {
    const o = document.createElement('option');
    o.value = t; o.textContent = t;
    sel.appendChild(o);
  });

  // Default: tahun sekarang
  const now = new Date().getFullYear().toString();
  if (tahunList.includes(now)) sel.value = now;
}

// Helper: navigasi dari beranda → halaman laporan dengan filter pre-set
function goToLaporanBidangJenisFromHome(bidang, jenis, tahun) {
  setPage('laporan', document.querySelector('[data-page="laporan"]'));
  setTimeout(() => {
    const selB = document.getElementById('selLaporanBidang');
    const selT = document.getElementById('selLaporanTahun');
    const selJ = document.getElementById('selLaporanJenis');
    if (selB) selB.value = bidang;
    if (selT && tahun && tahunList.includes(tahun)) selT.value = tahun;
    if (selJ) selJ.value = jenis;
    onLaporanBidangChange();
    document.querySelector('#page-laporan .filter-bar')
      ?.scrollIntoView({ behavior: 'smooth' });
  }, 100);
}

// ── Time Ago Helper (Bahasa Indonesia) ────────────────────
function timeAgo(isoStr) {
  if (!isoStr) return '—';
  const now  = new Date();
  const then = new Date(isoStr);
  const diffMs = now - then;
  if (diffMs < 0) return formatDate(isoStr);

  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1)  return 'Baru saja';
  if (diffMin < 60) return `${diffMin} menit lalu`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'Kemarin';
  if (diffDay < 7)   return `${diffDay} hari lalu`;
  if (diffDay < 30)  return `${Math.floor(diffDay / 7)} minggu lalu`;
  if (diffDay < 365) return `${Math.floor(diffDay / 30)} bulan lalu`;
  return formatDate(isoStr);
}

// ── Bidang Cards ──────────────────────────────────────────
// Dipanggil sekali saat init: siapkan laci kosong dan satu
// penangan klik untuk semua tombol di Beranda.
// Jumlah kolom laci dipilih dari lebar yang tersedia: semua bidang
// dalam satu baris bila muat; bila tidak, pilih kolom terbanyak yang
// tidak menyisakan baris terakhir yang terlalu kosong (5 bidang: 3 + 2,
// bukan 4 + 1).
const BX_MIN_LACI = 190;
const BX_GAP      = 14;

function bxAturKolom(wrap) {
  const n = wrap.querySelectorAll('.bx-laci').length;
  if (!n) return;
  const muat = Math.max(1, Math.floor((wrap.clientWidth + BX_GAP) / (BX_MIN_LACI + BX_GAP)));
  let kolom = Math.min(n, muat);
  if (n > muat) {
    for (let c = muat; c >= 1; c--) {
      const kosong = (c - (n % c)) % c;
      if (kosong <= Math.floor(c / 2)) { kolom = c; break; }
    }
  }
  wrap.style.gridTemplateColumns = `repeat(${kolom}, minmax(0, 1fr))`;
}

function renderBidangCards() {
  const wrap = document.getElementById('bxLemari');
  const foot = document.getElementById('bxFoot');
  if (wrap && !wrap.dataset.bound) {
    wrap.addEventListener('click', bxOnClick);
    if ('ResizeObserver' in window) new ResizeObserver(() => bxAturKolom(wrap)).observe(wrap);
    wrap.dataset.bound = '1';
  }
  if (foot && !foot.dataset.bound) {
    foot.addEventListener('click', bxOnClick);
    foot.dataset.bound = '1';
  }
  renderLemari();
  renderBerandaHeader();
}

// Cek apakah user boleh upload ke bidang tertentu
function canUploadToBidang(bidang) {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;
  return currentUser.bidang === bidang;
}

// ── Navigation ────────────────────────────────────────────
function setPage(pageId, el) {
  // Guard: hanya admin yang boleh ke page admin-only
  if ((pageId === 'pengguna' || pageId === 'audit' || pageId === 'pengaturan') && currentUser?.role !== 'admin') {
    showToast('Hanya admin yang dapat mengakses halaman ini', 'error');
    return false;
  }

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + pageId)?.classList.add('active');
  if (el) el.classList.add('active');

  const titles = {
    beranda:     'Beranda',
    dokumen:     'Manajemen Dokumen',
    laporan:     'Laporan',
    pengguna:    'Manajemen Pengguna',
    audit:       'Log Aktivitas',
    pengaturan:  'Pengaturan Sistem',
  };
  document.getElementById('topbarTitle').textContent = titles[pageId] || pageId;

  if (pageId === 'laporan')  loadLaporanProgress();
  if (pageId === 'pengguna') loadUsers();
  if (pageId === 'pengaturan') loadSettings();
  if (pageId === 'audit') {
    auditOffset = 0;
    auditAccum  = [];
    loadAuditLog();
  }
  if (pageId === 'beranda') {
    loadDashboardStats();
    loadActivity();
    loadIncompleteReports();
    loadReminders();
  }
  if (window.innerWidth <= 768) closeSidebar();
  return false;
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarOverlay').classList.toggle('open');
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
}

// ── Logout ────────────────────────────────────────────────
async function logout() {
  if (!confirm('Yakin ingin keluar?')) return;
  await fetch('/api/logout', { method: 'POST' });
  window.location.href = '/';
}

// ── Global Search ─────────────────────────────────────────
let searchDebounceTimer = null;
let isSearchActive = false;

function onGlobalSearchInput() {
  const val = document.getElementById('globalSearchInput').value;
  const clearBtn = document.getElementById('gsbClearBtn');
  clearBtn.style.display = val.length > 0 ? 'flex' : 'none';

  // Debounce auto-search hanya jika lebih dari 2 karakter
  clearTimeout(searchDebounceTimer);
  if (val.trim().length >= 2) {
    searchDebounceTimer = setTimeout(() => doGlobalSearch(), 600);
  } else if (val.trim().length === 0) {
    clearGlobalSearch();
  }
}

async function doGlobalSearch() {
  const q = document.getElementById('globalSearchInput').value.trim();
  const resultCard  = document.getElementById('searchResultCard');
  const resultArea  = document.getElementById('searchResultArea');
  const resultTitle = document.getElementById('searchResultTitle');
  const resultCount = document.getElementById('searchResultCount');
  const filterBar   = document.getElementById('mainFilterBar');
  const tableCard   = filterBar?.nextElementSibling;

  if (!q || q.length < 2) {
    showToast('Masukkan minimal 2 karakter untuk mencari', 'error');
    return;
  }

  isSearchActive = true;
  resultCard.style.display  = 'block';
  if (filterBar)   filterBar.style.opacity = '0.4';
  if (tableCard)   tableCard.style.opacity = '0.4';

  resultTitle.textContent = `🔍 Hasil pencarian: "${q}"`;
  resultCount.textContent = '';
  resultArea.innerHTML = `
    <div class="loading-state">
      <div class="spinner-lg"></div>
      Mencari di semua folder bidang dan tahun...
    </div>`;

  try {
    const res  = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    resultCount.textContent = `${data.total} file ditemukan`;
    renderSearchResults(data.results, q);
  } catch (err) {
    resultArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p>Gagal mencari: ${err.message}</p>
      </div>`;
  }
}

function renderSearchResults(results, keyword) {
  const resultArea = document.getElementById('searchResultArea');
  const isAdmin    = currentUser?.role === 'admin';

  if (results.length === 0) {
    resultArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <p>Tidak ada file yang cocok dengan <strong>"${escHtml(keyword)}"</strong></p>
        <p style="font-size:13px;color:var(--muted);margin-top:6px">Coba kata kunci lain atau periksa ejaan</p>
      </div>`;
    return;
  }

  // Highlight keyword dalam nama file
  function highlight(text) {
    const safe = escHtml(text);
    const re   = new RegExp(`(${escHtml(keyword).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})`, 'gi');
    return safe.replace(re, '<mark class="search-highlight">$1</mark>');
  }

  const rows = results.map(f => {
    const extClass = getExtClass(f.name);
    const ext      = f.name.split('.').pop()?.toUpperCase()?.slice(0, 4) || '—';
    const link     = f.webViewLink || '';
    const safeName = escHtml(f.name).replace(/'/g, "\\'");
    const icon     = BIDANG_ICONS[f.bidang] || '📁';

    return `
      <tr>
        <td>
          <div class="file-name-cell">
            <span class="file-ext ${extClass}">${ext}</span>
            <span class="file-fname">${highlight(f.name)}</span>
          </div>
        </td>
        <td>
          <span class="search-badge-bidang">${icon} ${escHtml(f.bidang)}</span>
        </td>
        <td>
          <span class="search-badge-tahun">📅 ${escHtml(f.tahun)}</span>
        </td>
        <td>${f.size}</td>
        <td>${formatDate(f.modifiedTime)}</td>
        <td>
          <div class="action-btns">
            <button class="btn btn-view btn-sm" title="Buka di Google Drive"
              onclick="window.open('${link}','_blank','noopener,noreferrer')">
              👁️ Lihat
            </button>
            <button class="btn btn-primary btn-sm" title="Unduh file"
              onclick="downloadFile('${f.id}','${safeName}')">
              ⬇️ Unduh
            </button>
            ${isAdmin
              ? `<button class="btn btn-danger btn-sm" title="Hapus file"
                   onclick="openDeleteModal('${f.id}','${safeName}')">
                   🗑️ Hapus
                 </button>`
              : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  resultArea.innerHTML = `
    <table class="file-table search-result-table">
      <thead>
        <tr>
          <th>Nama File</th>
          <th>Bidang</th>
          <th>Tahun</th>
          <th>Ukuran</th>
          <th>Diubah</th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function clearGlobalSearch() {
  document.getElementById('globalSearchInput').value = '';
  document.getElementById('gsbClearBtn').style.display = 'none';
  document.getElementById('searchResultCard').style.display = 'none';

  const filterBar = document.getElementById('mainFilterBar');
  const tableCard = filterBar?.nextElementSibling;
  if (filterBar) filterBar.style.opacity = '1';
  if (tableCard) tableCard.style.opacity = '1';

  isSearchActive = false;
  clearTimeout(searchDebounceTimer);
}

// ── File Loading ──────────────────────────────────────────
async function loadFiles() {
  const bidang    = document.getElementById('selBidang').value;
  const tahun     = document.getElementById('selTahun').value;
  const btnUpload = document.getElementById('btnUpload');
  const tableArea  = document.getElementById('tableArea');
  const tableTitle = document.getElementById('tableTitle');
  const tableCount = document.getElementById('tableCount');

  if (!bidang || !tahun) {
    btnUpload.disabled = true;
    tableTitle.textContent = 'Pilih bidang dan tahun untuk memuat dokumen';
    tableCount.textContent = '';
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📂</div>
        <p>Silakan pilih <strong>Bidang</strong> dan <strong>Tahun</strong></p>
      </div>`;
    document.getElementById('subBidangBar').style.display = 'none';
    return;
  }

  // Tombol upload hanya aktif jika user punya izin ke bidang ini
  btnUpload.disabled = !canUploadToBidang(bidang);
  if (!canUploadToBidang(bidang)) {
    btnUpload.title = `Anda hanya dapat mengupload ke bidang ${currentUser.bidang}`;
  } else {
    btnUpload.title = '';
  }

  tableTitle.textContent = `${BIDANG_ICONS[bidang] || '📁'} ${bidang} — ${tahun}`;
  tableCount.textContent = '';

  // Reset sub-bidang ke root tiap ganti bidang/tahun
  activeSubBidang = '__root__';
  await loadSubBidangBar(bidang, tahun);

  tableArea.innerHTML = `
    <div class="loading-state">
      <div class="spinner-lg"></div>
      Memuat dokumen...
    </div>`;

  await _fetchAndRenderFiles(bidang, tahun, activeSubBidang);
}

// Load file dari sub-bidang tertentu (dipanggil juga saat ganti tab)
async function _fetchAndRenderFiles(bidang, tahun, subBidang) {
  const tableArea  = document.getElementById('tableArea');
  const tableCount = document.getElementById('tableCount');
  try {
    const url = `/api/files?bidang=${encodeURIComponent(bidang)}&tahun=${encodeURIComponent(tahun)}&subBidang=${encodeURIComponent(subBidang)}`;
    const res  = await fetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    allDokFiles = data.files;
    dokFilterType = 'all';
    dokSelection.clear();
    updateDokBulkBar();

    // Reset chip active state
    document.querySelectorAll('#filterToolbar .ft-chip').forEach(b => b.classList.remove('ft-active'));
    const allChip = document.querySelector('#filterToolbar [data-filter="all"]');
    if (allChip) allChip.classList.add('ft-active');

    // Reset sort ke default
    const sortSel = document.getElementById('dokSortBy');
    if (sortSel) sortSel.value = 'modifiedTime-desc';

    // Tampilkan toolbar hanya jika ada file
    const toolbar = document.getElementById('filterToolbar');
    if (toolbar) toolbar.style.display = data.files.length > 0 ? 'flex' : 'none';

    updateChipCounts(allDokFiles, 'filterToolbar');
    applyFileSort();

    tableCount.textContent = `${data.files.length} file`;
  } catch (err) {
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p>Gagal memuat file: ${err.message}</p>
      </div>`;
  }
}

// ── Sub Bidang Functions ─────────────────────────────────────────────

async function loadSubBidangBar(bidang, tahun) {
  const bar    = document.getElementById('subBidangBar');
  const sbTabs = document.getElementById('sbTabs');
  const sbAdd  = document.getElementById('sbAddBtn');

  // Fetch sub-bidang list
  try {
    const res  = await fetch(`/api/sub-bidang?bidang=${encodeURIComponent(bidang)}&tahun=${encodeURIComponent(tahun)}`);
    const data = await res.json();
    currentSubBidangList = data.subBidang || [];
  } catch { currentSubBidangList = []; }

  // Tampilkan bar (selalu ada, karena bisa tambah sub bidang)
  bar.style.display = 'flex';

  // Tombol tambah hanya untuk admin atau operator bidang ini
  const canManage = currentUser?.role === 'admin' || currentUser?.bidang === bidang;
  sbAdd.style.display = canManage ? 'inline-flex' : 'none';

  renderSubBidangTabs(bidang, tahun);
}

function renderSubBidangTabs(bidang, tahun) {
  const sbTabs = document.getElementById('sbTabs');
  if (!sbTabs) return;

  const tabs = [
    { key: '__root__', label: '📄 Umum', title: 'File tanpa sub bidang' },
    ...currentSubBidangList.map(sb => ({ key: sb, label: `📁 ${sb}`, title: sb })),
  ];

  sbTabs.innerHTML = tabs.map(t => `
    <button class="sb-tab ${activeSubBidang === t.key ? 'sb-tab-active' : ''}"
            title="${escHtml(t.title)}"
            onclick="switchSubBidang('${bidang}','${tahun}','${t.key.replace(/'/g,"\\'")}', this)">
      ${escHtml(t.label)}
      ${t.key !== '__root__' && (currentUser?.role === 'admin' || currentUser?.bidang === bidang)
        ? `<span class="sb-tab-del" title="Hapus sub bidang" onclick="event.stopPropagation();deleteSubBidang('${bidang}','${t.key.replace(/'/g,"\\'")}')">✕</span>`
        : ''}
    </button>
  `).join('');
}

async function switchSubBidang(bidang, tahun, subBidang, el) {
  activeSubBidang = subBidang;
  // Update tab active state
  document.querySelectorAll('#sbTabs .sb-tab').forEach(b => b.classList.remove('sb-tab-active'));
  if (el) el.classList.add('sb-tab-active');

  // Update upload sub-bidang dropdown
  populateUploadSubBidangSelect(bidang);

  const tableArea = document.getElementById('tableArea');
  tableArea.innerHTML = `<div class="loading-state"><div class="spinner-lg"></div>Memuat dokumen...</div>`;
  await _fetchAndRenderFiles(bidang, tahun, subBidang);
}

function populateUploadSubBidangSelect(bidang) {
  const sel = document.getElementById('selUploadSubBidang');
  const row = document.getElementById('uploadSubBidangRow');
  if (!sel) return;

  const list = currentSubBidangList;
  if (list.length === 0) {
    row.style.display = 'none';
    sel.value = '';
    return;
  }

  row.style.display = 'block';
  sel.innerHTML = '<option value="">— Umum (tanpa sub bidang) —</option>' +
    list.map(sb => `<option value="${escHtml(sb)}" ${activeSubBidang === sb ? 'selected' : ''}>${escHtml(sb)}</option>`).join('');
  // Pre-select active tab
  if (activeSubBidang !== '__root__') sel.value = activeSubBidang;
}

// ── Add Sub Bidang Modal ──────────────────────────────────────

function openAddSubBidang() {
  const bidang = document.getElementById('selBidang').value;
  if (!bidang) return showToast('Pilih bidang terlebih dahulu', 'error');
  document.getElementById('addSubBidangHint').textContent = `Tambah sub bidang untuk ${bidang}`;
  document.getElementById('inputSubBidangNama').value = '';
  document.getElementById('modalAddSubBidang').classList.add('open');
  setTimeout(() => document.getElementById('inputSubBidangNama').focus(), 100);
}

function closeAddSubBidang() {
  document.getElementById('modalAddSubBidang').classList.remove('open');
}

async function submitAddSubBidang() {
  const bidang = document.getElementById('selBidang').value;
  const nama   = document.getElementById('inputSubBidangNama').value.trim();
  const tahun  = document.getElementById('selTahun').value;
  if (!nama)  return showToast('Nama sub bidang tidak boleh kosong', 'error');
  if (!tahun) return showToast('Pilih tahun terlebih dahulu', 'error');

  try {
    const res  = await fetch('/api/sub-bidang', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ bidang, nama, tahun }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    currentSubBidangList = data.subBidang;
    closeAddSubBidang();
    renderSubBidangTabs(bidang, tahun);
    await switchSubBidang(bidang, tahun, nama, null);
    setTimeout(() => {
      document.querySelectorAll('#sbTabs .sb-tab').forEach(b => {
        b.classList.toggle('sb-tab-active', b.textContent.trim().includes(nama));
      });
    }, 100);
    showToast(`Sub bidang "${nama}" berhasil ditambahkan di tahun ${tahun}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteSubBidang(bidang, nama) {
  const tahun = document.getElementById('selTahun').value;
  if (!confirm(`Hapus sub bidang "${nama}" di tahun ${tahun}?\n\nFolder ini beserta SEMUA FILE di dalamnya akan dihapus permanen dari Google Drive.\nTindakan ini tidak dapat dibatalkan.`)) return;
  try {
    const res  = await fetch('/api/sub-bidang', {
      method:  'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ bidang, nama, tahun }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    // Update daftar tab — server sudah hapus dari settings[bidang][tahun]
    currentSubBidangList = data.subBidang;
    // Kembali ke Umum jika tab yang dihapus sedang aktif
    if (activeSubBidang === nama) activeSubBidang = '__root__';
    renderSubBidangTabs(bidang, tahun);
    await _fetchAndRenderFiles(bidang, tahun, activeSubBidang);
    const del = data.deletedFolders?.length || 0;
    showToast(
      del > 0
        ? `Sub bidang "${nama}" dihapus di tahun ${tahun} (${del} folder di Drive ikut dihapus)`
        : `Sub bidang "${nama}" dihapus di tahun ${tahun}`,
      'success'
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Terapkan filter + sort pada tabel dokumen
function applyFileSort() {
  const sortVal = document.getElementById('dokSortBy')?.value || 'modifiedTime-desc';
  const filtered = filterFiles(allDokFiles, dokFilterType);
  const sorted   = sortFiles(filtered, sortVal);
  renderFileTable(sorted);
  const count = document.getElementById('tableCount');
  if (count) count.textContent = filtered.length < allDokFiles.length
    ? `${filtered.length} dari ${allDokFiles.length} file`
    : `${allDokFiles.length} file`;
}

function setFileFilter(type, btn) {
  dokFilterType = type;
  document.querySelectorAll('#filterToolbar .ft-chip').forEach(b => b.classList.remove('ft-active'));
  btn.classList.add('ft-active');
  applyFileSort();
}

function setSortDok(field) {
  const sel = document.getElementById('dokSortBy');
  if (!sel) return;
  const cur = sel.value;
  const [curField, curDir] = cur.split('-');
  sel.value = curField === field
    ? `${field}-${curDir === 'asc' ? 'desc' : 'asc'}`
    : `${field}-${field === 'name' ? 'asc' : 'desc'}`;
  applyFileSort();
  updateSortArrows('dok', sel.value);
}

function updateSortArrows(prefix, sortVal) {
  const [field, dir] = sortVal.split('-');
  ['name','size','modifiedTime'].forEach(f => {
    const el = document.getElementById(`${prefix}-sort-${f}`);
    if (el) el.textContent = f === field ? (dir === 'asc' ? '↑' : '↓') : '';
  });
}

// ── File Table ────────────────────────────────────────────
function getExtClass(name) {
  const ext = name.split('.').pop()?.toLowerCase();
  if (['pdf'].includes(ext))                                    return 'pdf';
  if (['doc','docx'].includes(ext))                             return 'doc';
  if (['xls','xlsx','csv'].includes(ext))                       return 'xls';
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext))     return 'img';
  return 'other';
}

function formatDate(isoStr) {
  if (!isoStr) return '—';
  return new Date(isoStr).toLocaleDateString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}

// Mime type & ekstensi yang bisa ditampilkan inline (langsung di browser)
const INLINE_EXTS = ['pdf','jpg','jpeg','png','gif','webp','svg','txt','csv','html'];

function isInlineViewable(name) {
  const ext = name.split('.').pop()?.toLowerCase();
  return INLINE_EXTS.includes(ext);
}

// Semua file bisa "dibuka", tapi non-inline akan otomatis trigger download
// lewat server (redirect). Tombol Lihat tetap ditampilkan untuk semua file.
function renderFileTable(files) {
  const tableArea = document.getElementById('tableArea');
  const bidang    = document.getElementById('selBidang').value;

  if (files.length === 0) {
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🗂️</div>
        <p>Belum ada dokumen di folder ini.<br>
           ${canUploadToBidang(bidang) ? 'Klik <strong>Upload File</strong> untuk menambahkan.' : 'Hubungi operator bidang ini untuk menambahkan dokumen.'}</p>
      </div>`;
    return;
  }

  const isAdmin = currentUser?.role === 'admin';
  const canRename = (bidang) => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin') return true;
    return currentUser.bidang === bidang;
  };

  const rows = files.map(f => {
    const extClass  = getExtClass(f.name);
    const ext       = f.name.split('.').pop()?.toUpperCase()?.slice(0, 4) || '—';
    const link      = f.webViewLink || '';
    const safeName  = escHtml(f.name).replace(/'/g, "\\'");
    const isChecked = dokSelection.has(f.id);
    const showRename = canRename(bidang);

    return `
      <tr class="${isChecked ? 'tr-selected' : ''}" data-id="${f.id}" onclick="toggleDokRow(event,'${f.id}')">
        <td class="td-cb" onclick="event.stopPropagation()">
          <label class="cb-wrap">
            <input type="checkbox" class="select-cb" data-id="${f.id}"
              ${isChecked ? 'checked' : ''}
              onchange="onDokCbChange(this,'${f.id}')">
            <span class="cb-box"></span>
          </label>
        </td>
        <td>
          <div class="file-name-cell">
            <span class="file-ext ${extClass}">${ext}</span>
            <span class="file-fname">${escHtml(f.name)}</span>
          </div>
        </td>
        <td>${f.size}</td>
        <td>${formatDate(f.modifiedTime)}</td>
        <td onclick="event.stopPropagation()">
          <div class="action-btns">
            <button class="btn btn-view btn-sm" title="Buka di Google Drive"
              onclick="window.open('${link}','_blank','noopener,noreferrer')">
              👁️ Lihat
            </button>
            <button class="btn btn-primary btn-sm" title="Unduh file"
              onclick="downloadFile('${f.id}','${safeName}')">
              ⬇️ Unduh
            </button>
            ${showRename
              ? `<button class="btn btn-rename btn-sm" title="Ubah nama file"
                   onclick="openRenameModal('${f.id}','${safeName}','dok','${escHtml(bidang)}')">
                   ✏️ Rename
                 </button>`
              : ''}
            ${isAdmin
              ? `<button class="btn btn-move btn-sm" title="Pindahkan file"
                   onclick="openMoveDokModal('${f.id}','${safeName}')">
                   📦 Pindah
                 </button>
                 <button class="btn btn-danger btn-sm" title="Hapus file"
                   onclick="openDeleteModal('${f.id}','${safeName}')">
                   🗑️ Hapus
                 </button>`
              : ''
            }
          </div>
        </td>
      </tr>`;
  }).join('');

  const allChecked = files.length > 0 && files.every(f => dokSelection.has(f.id));

  tableArea.innerHTML = `
    <table class="file-table">
      <thead>
        <tr>
          <th class="th-cb">
            <label class="cb-wrap">
              <input type="checkbox" class="select-cb" id="dokSelectAll"
                ${allChecked ? 'checked' : ''}
                onchange="toggleDokSelectAll(this)">
              <span class="cb-box"></span>
            </label>
          </th>
          <th class="th-sort" onclick="setSortDok('name')">
            Nama File <span class="sort-arrow" id="dok-sort-name"></span>
          </th>
          <th class="th-sort" onclick="setSortDok('size')">
            Ukuran <span class="sort-arrow" id="dok-sort-size"></span>
          </th>
          <th class="th-sort" onclick="setSortDok('modifiedTime')">
            Diubah <span class="sort-arrow" id="dok-sort-modifiedTime">↓</span>
          </th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

// ── Download ──────────────────────────────────────────────
function downloadFile(fileId, name) {
  const a = document.createElement('a');
  a.href     = `/api/download/${fileId}`;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// ── View / Preview ────────────────────────────────────────
function viewFile(fileId, name, isInline) {
  const canInline = isInline === 'true' || isInline === true;

  document.getElementById('viewFileName').textContent = name;
  const frame    = document.getElementById('viewFrame');
  const fallback = document.getElementById('viewFallback');
  const dlBtn    = document.getElementById('viewDownloadBtn');

  dlBtn.onclick = () => downloadFile(fileId, name);

  if (canInline) {
    // Tampilkan inline di iframe
    frame.style.display    = 'block';
    fallback.style.display = 'none';
    frame.src = `/api/view/${fileId}`;

    frame.onerror = () => {
      frame.style.display    = 'none';
      fallback.style.display = 'flex';
    };
  } else {
    // File tidak bisa inline → tampilkan panel fallback dengan tombol download
    frame.style.display    = 'none';
    fallback.style.display = 'flex';
    frame.src = '';

    // Update pesan
    const p = fallback.querySelector('p');
    if (p) p.textContent = `File "${name}" tidak dapat di-preview di browser.`;
  }

  document.getElementById('modalView').classList.add('open');
}

function closeViewModal() {
  document.getElementById('modalView').classList.remove('open');
  document.getElementById('viewFrame').src = '';
}

// ── Upload ────────────────────────────────────────────────
function openUploadModal() {
  _pendingUploadReplace = null;
  const bidang = document.getElementById('selBidang').value;
  const tahun  = document.getElementById('selTahun').value;

  if (!bidang || !tahun) {
    showToast('Pilih bidang dan tahun terlebih dahulu', 'error');
    return;
  }

  if (!canUploadToBidang(bidang)) {
    showToast(`Anda tidak memiliki izin upload ke bidang ${bidang}`, 'error');
    return;
  }

  laporanUploadMode = false;
  selectedFiles = [];
  document.getElementById('filePreviewList').innerHTML = '';
  document.getElementById('fileInput').value           = '';
  document.getElementById('uploadProgress').style.display = 'none';
  document.getElementById('btnDoUpload').disabled      = true;
  document.getElementById('modalUpload').querySelector('h3').textContent = '⬆️ Upload Dokumen';
  document.getElementById('uploadBidangLabel').textContent = bidang;
  document.getElementById('uploadTahunLabel').textContent  = tahun;
  document.getElementById('uploadTahunLabel').style.display   = 'inline-block';
  document.getElementById('uploadJenisLabel').style.display   = 'none';
  document.getElementById('modalUpload').classList.add('open');
}

function handleDragOver(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.add('drag-over');
}

function handleDragLeave() {
  document.getElementById('dropZone').classList.remove('drag-over');
}

function handleDrop(e) {
  e.preventDefault();
  document.getElementById('dropZone').classList.remove('drag-over');
  addFiles(Array.from(e.dataTransfer.files));
}

function handleFileSelect(e) {
  addFiles(Array.from(e.target.files));
}

function addFiles(newFiles) {
  newFiles.forEach(f => {
    if (!selectedFiles.find(s => s.name === f.name && s.size === f.size)) {
      selectedFiles.push(f);
    }
  });
  renderFilePreview();
}

// Cek nama file yang duplikat dengan file yang sudah ada di folder
function getDuplikatNames() {
  const existingList = laporanUploadMode ? (allLapFiles || []) : (allDokFiles || []);
  const existingNames = new Set(existingList.map(f => f.name));
  return selectedFiles.filter(f => existingNames.has(f.name)).map(f => f.name);
}

function removeFile(idx) {
  selectedFiles.splice(idx, 1);
  renderFilePreview();
}

function renderFilePreview() {
  const list = document.getElementById('filePreviewList');
  const existingList  = laporanUploadMode ? (allLapFiles || []) : (allDokFiles || []);
  const existingNames = new Set(existingList.map(f => f.name));
  const dupCount = selectedFiles.filter(f => existingNames.has(f.name)).length;

  list.innerHTML = selectedFiles.map((f, i) => {
    const isDup = existingNames.has(f.name);
    return `
    <div class="file-preview-item ${isDup ? 'fp-duplicate' : ''}">
      <span>${isDup ? '⚠️' : '📄'}</span>
      <span class="fp-name">${escHtml(f.name)}</span>
      ${isDup ? '<span class="fp-dup-badge">Nama sudah ada</span>' : ''}
      <span class="fp-size">${formatBytesUI(f.size)}</span>
      <span class="fp-remove" onclick="removeFile(${i})" title="Hapus dari daftar">✕</span>
    </div>`;
  }).join('');

  // Tampilkan ringkasan warning jika ada duplikat
  const warnEl = document.getElementById('duplikatInlineWarn');
  if (warnEl) {
    if (dupCount > 0) {
      warnEl.style.display = 'flex';
      warnEl.textContent = `⚠️ ${dupCount} file sudah ada — akan ditanya saat upload`;
    } else {
      warnEl.style.display = 'none';
    }
  }

  document.getElementById('btnDoUpload').disabled = selectedFiles.length === 0;
}

// ── Delete ────────────────────────────────────────────────
function openDeleteModal(fileId, name) {
  deleteTargetId   = fileId;
  deleteTargetName = name;
  document.getElementById('deleteFileName').textContent = name;
  document.getElementById('modalDelete').classList.add('open');
}

function closeDeleteModal() {
  document.getElementById('modalDelete').classList.remove('open');
  deleteTargetId   = null;
  deleteTargetName = null;
}

async function confirmDelete() {
  if (!deleteTargetId) return;
  const btn = document.getElementById('btnConfirmDelete');
  btn.disabled    = true;
  btn.textContent = 'Menghapus...';

  try {
    const res  = await fetch(`/api/files/${deleteTargetId}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) {
      showToast('File berhasil dihapus', 'success');
      closeDeleteModal();
      loadFiles();
      loadDashboardStats();
    } else {
      throw new Error(data.error);
    }
  } catch (err) {
    showToast('Gagal menghapus: ' + err.message, 'error');
  } finally {
    btn.disabled    = false;
    btn.textContent = 'Ya, Hapus';
  }
}

// ── Laporan: Global Search ────────────────────────────────
let laporanSearchDebounceTimer = null;

function onLaporanSearchInput() {
  const val     = document.getElementById('laporanSearchInput').value;
  const clearBtn = document.getElementById('laporanClearBtn');
  clearBtn.style.display = val.length > 0 ? 'flex' : 'none';

  clearTimeout(laporanSearchDebounceTimer);
  if (val.trim().length >= 2) {
    laporanSearchDebounceTimer = setTimeout(() => doLaporanSearch(), 600);
  } else if (val.trim().length === 0) {
    clearLaporanSearch();
  }
}

async function doLaporanSearch() {
  const q = document.getElementById('laporanSearchInput').value.trim();
  const resultCard   = document.getElementById('laporanSearchResultCard');
  const resultArea   = document.getElementById('laporanSearchResultArea');
  const resultTitle  = document.getElementById('laporanSearchResultTitle');
  const resultCount  = document.getElementById('laporanSearchResultCount');
  const overview     = document.getElementById('laporanOverview');
  const filterBar    = document.querySelector('#page-laporan .filter-bar');
  const tableCard    = document.querySelector('#page-laporan .table-card:last-of-type');

  if (!q || q.length < 2) {
    showToast('Masukkan minimal 2 karakter untuk mencari', 'error');
    return;
  }

  resultCard.style.display = 'block';
  if (overview)   overview.style.opacity  = '0.4';
  if (filterBar)  filterBar.style.opacity = '0.4';
  if (tableCard)  tableCard.style.opacity = '0.4';

  resultTitle.textContent = `🔍 Hasil pencarian laporan: "${q}"`;
  resultCount.textContent = '';
  resultArea.innerHTML = `
    <div class="loading-state">
      <div class="spinner-lg"></div>
      Mencari di semua bidang, tahun, dan jenis laporan...
    </div>`;

  try {
    const res  = await fetch(`/api/laporan/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    resultCount.textContent = `${data.total} file ditemukan`;
    renderLaporanSearchResults(data.results, q);
  } catch (err) {
    resultArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p>Gagal mencari: ${err.message}</p>
      </div>`;
  }
}

function renderLaporanSearchResults(results, keyword) {
  const resultArea = document.getElementById('laporanSearchResultArea');
  const isAdmin    = currentUser?.role === 'admin';

  if (results.length === 0) {
    resultArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <p>Tidak ada file laporan yang cocok dengan <strong>"${escHtml(keyword)}"</strong></p>
        <p style="font-size:13px;color:var(--muted);margin-top:6px">Coba kata kunci lain atau periksa ejaan</p>
      </div>`;
    return;
  }

  function highlight(text) {
    const safe = escHtml(text);
    const re   = new RegExp(`(${escHtml(keyword).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})`, 'gi');
    return safe.replace(re, '<mark class="search-highlight">$1</mark>');
  }

  const rows = results.map(f => {
    const extClass = getExtClass(f.name);
    const ext      = f.name.split('.').pop()?.toUpperCase()?.slice(0, 4) || '—';
    const link     = f.webViewLink || '';
    const safeName = escHtml(f.name).replace(/'/g, "\\'");
    const icon     = BIDANG_ICONS[f.bidang] || '📁';
    const jenisIcon = JENIS_ICONS[f.jenis] || '📄';

    return `
      <tr>
        <td>
          <div class="file-name-cell">
            <span class="file-ext ${extClass}">${ext}</span>
            <span class="file-fname">${highlight(f.name)}</span>
          </div>
        </td>
        <td><span class="search-badge-bidang">${icon} ${escHtml(f.bidang)}</span></td>
        <td><span class="search-badge-tahun">📅 ${escHtml(f.tahun)}</span></td>
        <td><span class="search-badge-jenis">${jenisIcon} ${escHtml(f.jenis)}</span></td>
        <td>${f.size}</td>
        <td>${formatDate(f.modifiedTime)}</td>
        <td>
          <div class="action-btns">
            <button class="btn btn-view btn-sm" title="Buka di Google Drive"
              onclick="window.open('${link}','_blank','noopener,noreferrer')">
              👁️ Lihat
            </button>
            <button class="btn btn-primary btn-sm" title="Unduh file"
              onclick="downloadFile('${f.id}','${safeName}')">
              ⬇️ Unduh
            </button>
            ${isAdmin
              ? `<button class="btn btn-danger btn-sm"
                   onclick="openDeleteLaporanModal('${f.id}','${safeName}')">
                   🗑️ Hapus
                 </button>`
              : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  resultArea.innerHTML = `
    <table class="file-table search-result-table">
      <thead>
        <tr>
          <th>Nama File</th>
          <th>Bidang</th>
          <th>Tahun</th>
          <th>Jenis Laporan</th>
          <th>Ukuran</th>
          <th>Diubah</th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function clearLaporanSearch() {
  document.getElementById('laporanSearchInput').value     = '';
  document.getElementById('laporanClearBtn').style.display = 'none';
  document.getElementById('laporanSearchResultCard').style.display = 'none';

  const overview  = document.getElementById('laporanOverview');
  const filterBar = document.querySelector('#page-laporan .filter-bar');
  const tableCard = document.querySelector('#page-laporan .table-card:last-of-type');
  if (overview)   overview.style.opacity  = '1';
  if (filterBar)  filterBar.style.opacity = '1';
  if (tableCard)  tableCard.style.opacity = '1';

  clearTimeout(laporanSearchDebounceTimer);
}

// ── Laporan: Populate Selects ─────────────────────────────
function populateLaporanSelects() {
  const selB  = document.getElementById('selLaporanBidang');
  const selT  = document.getElementById('selLaporanTahun');
  const selJ  = document.getElementById('selLaporanJenis');
  const selPT = document.getElementById('selProgressTahun');
  if (!selB || !selT || !selJ) return;

  bidangList.forEach(b => {
    const o = document.createElement('option');
    o.value = b; o.textContent = b;
    selB.appendChild(o);
  });

  tahunList.forEach(t => {
    const oT = document.createElement('option');
    oT.value = t; oT.textContent = t;
    selT.appendChild(oT);

    if (selPT) {
      const oPT = document.createElement('option');
      oPT.value = t; oPT.textContent = t;
      selPT.appendChild(oPT);
    }
  });

  laporanJenisList.forEach(j => {
    const o = document.createElement('option');
    o.value = j; o.textContent = j;
    selJ.appendChild(o);
  });

  // Jika sudah ada bidang terpilih, filter ulang jenis
  if (selB.value) updateJenisDropdown(selB.value);

  // Default tahun ke tahun sekarang
  const now = new Date().getFullYear().toString();
  if (tahunList.includes(now)) {
    selT.value = now;
    if (selPT) selPT.value = now;
  }
}

// Filter dropdown jenis sesuai jenis aktif bidang yang dipilih
function updateJenisDropdown(bidang) {
  const selJ  = document.getElementById('selLaporanJenis');
  if (!selJ) return;
  const prevVal   = selJ.value;
  const aktifList = (laporanJenisBidang[bidang] && laporanJenisBidang[bidang].length > 0)
    ? laporanJenisBidang[bidang] : laporanJenisList;
  selJ.innerHTML = '<option value="">-- Jenis Laporan --</option>';
  aktifList.forEach(j => {
    const o = document.createElement('option');
    o.value = j; o.textContent = j;
    selJ.appendChild(o);
  });
  // Pertahankan pilihan sebelumnya jika masih ada di list
  if (aktifList.includes(prevVal)) selJ.value = prevVal;
}

function onLaporanBidangChange() {
  const bidang  = document.getElementById('selLaporanBidang').value;
  const tahun   = document.getElementById('selLaporanTahun').value;
  const btnUp   = document.getElementById('btnLaporanUpload');
  // Perbarui dropdown jenis sesuai bidang
  updateJenisDropdown(bidang);
  const jenis = document.getElementById('selLaporanJenis').value;
  btnUp.disabled = !(bidang && tahun && jenis && canUploadToBidang(bidang));
  const dedupBtn = document.getElementById('btnDedupLaporan');
  if (dedupBtn) dedupBtn.style.display = (bidang && canUploadToBidang(bidang)) ? '' : 'none';
  loadLaporanFiles();
}

// ── Laporan: Progress Overview ────────────────────────────
async function loadLaporanProgress() {
  const grid  = document.getElementById('progressGrid');
  const tahun = document.getElementById('selProgressTahun')?.value || '';
  if (!grid) return;
  grid.innerHTML = '<div class="loading-state"><div class="spinner-lg"></div> Memuat data...</div>';

  try {
    const url  = tahun ? `/api/laporan/stats?tahun=${encodeURIComponent(tahun)}` : '/api/laporan/stats';
    const res  = await fetch(url);
    const data = await res.json();
    renderProgressGrid(data.stats || {}, tahun);
  } catch {
    grid.innerHTML = '<div class="empty-state"><div class="empty-icon">⚠️</div><p>Gagal memuat statistik</p></div>';
  }
}

const JENIS_ICONS = {
  'Laporan Kinerja':   '📋',
  'Pakta Integritas':  '🤝',
  'Perjanjian Kinerja':'📝',
};

function renderProgressGrid(stats, tahun) {
  const grid = document.getElementById('progressGrid');
  if (!grid) return;

  const cards = bidangList.map(b => {
    const bidangQuota = laporanQuota[b] || 1;
    const isAdmin = currentUser?.role === 'admin';
    const isOwner = currentUser?.bidang === b;
    const canClick = isAdmin || isOwner;

    // Jenis laporan aktif untuk bidang ini
    const bidangJenisList = (laporanJenisBidang[b] && laporanJenisBidang[b].length > 0)
      ? laporanJenisBidang[b] : laporanJenisList;

    // Helper: quota efektif untuk 1 jenis di bidang ini
    // Prioritas: kuotaJenisBidang[b][j] → kuotaJenis[j] → kuotaBidang[b]
    // Kuota 0 = tidak ada target (unlimited)
    const effectiveQuota = j => {
      const kjb = laporanKuotaJenisBidang?.[b]?.[j];
      if (kjb !== undefined && kjb !== null) return kjb;
      const kj = laporanKuotaJenis[j];
      return (kj !== undefined && kj !== null) ? kj : bidangQuota;
    };
    const isUnlimited = j => effectiveQuota(j) === 0;

    // Hitung total untuk overview ring — hanya jenis yang ada target
    const totalUploaded = bidangJenisList.reduce((sum, j) => sum + ((stats[b]?.[j]) || 0), 0);
    const jenisAdaTarget = bidangJenisList.filter(j => !isUnlimited(j));
    const totalQuota    = jenisAdaTarget.reduce((sum, j) => sum + effectiveQuota(j), 0);
    const allUnlimited  = jenisAdaTarget.length === 0;
    const totalPct      = (!allUnlimited && totalQuota > 0)
      ? Math.min(100, Math.round((totalUploaded / totalQuota) * 100)) : 0;

    // Baris progress per jenis
    const jenisRows = bidangJenisList.map(j => {
      const quota    = effectiveQuota(j);
      const noTarget = quota === 0;
      const uploaded = (stats[b]?.[j]) || 0;
      const pct      = noTarget ? 0 : Math.min(100, Math.round((uploaded / quota) * 100));
      let colorClass = noTarget ? 'bar-notarget' : 'bar-low';
      if (!noTarget && pct >= 100) colorClass = 'bar-full';
      else if (!noTarget && pct >= 60) colorClass = 'bar-mid';

      const countLabel = noTarget
        ? `<span class="jenis-row-count count-notarget">${uploaded} <span class="notarget-inf">∞</span></span>`
        : `<span class="jenis-row-count ${pct >= 100 ? 'count-full' : ''}">${uploaded}/${quota}</span>`;

      const progressBar = noTarget
        ? `<div class="progress-track progress-track-notarget">
             <div class="progress-thumb bar-notarget" style="width:${uploaded > 0 ? 100 : 0}%"></div>
           </div>`
        : `<div class="progress-track">
             <div class="progress-thumb ${colorClass}" style="width:${pct}%"></div>
           </div>`;

      return `
        <div class="jenis-progress-row"
             onclick="event.stopPropagation(); goToLaporanBidangJenis('${b}','${j}')">
          <div class="jenis-row-header">
            <span class="jenis-row-icon">${JENIS_ICONS[j] || '📄'}</span>
            <span class="jenis-row-name">${j}</span>
            ${countLabel}
          </div>
          ${progressBar}
        </div>`;
    }).join('');

    let ringClass = 'ring-low';
    if (allUnlimited) ringClass = 'ring-notarget';
    else if (totalPct >= 100) ringClass = 'ring-full';
    else if (totalPct >= 60) ringClass = 'ring-mid';

    const labelTahun = tahun ? ` (${tahun})` : ' (semua tahun)';
    const subText = allUnlimited
      ? `${totalUploaded} dokumen${labelTahun}`
      : `${totalUploaded} / ${totalQuota} dokumen${labelTahun}`;
    const ringText = allUnlimited ? `${totalUploaded}` : `${totalPct}%`;

    return `
      <div class="progress-card ${canClick ? 'clickable' : ''}"
           ${canClick ? `onclick="goToLaporanBidang('${b}')"` : ''}>
        <div class="progress-card-header">
          <span class="progress-icon">${BIDANG_ICONS[b] || '📁'}</span>
          <div class="progress-title-wrap">
            <span class="progress-bidang">${b}</span>
            <span class="progress-sub">${subText}</span>
          </div>
          <div class="progress-ring ${ringClass}">
            <span>${ringText}</span>
          </div>
        </div>
        <div class="jenis-progress-list">
          ${jenisRows}
        </div>
      </div>`;
  }).join('');

  grid.innerHTML = cards;
}

function goToLaporanBidang(bidang) {
  // Sync tahun dari progress dropdown ke filter bawah
  const progressTahun = document.getElementById('selProgressTahun')?.value || '';
  document.getElementById('selLaporanBidang').value = bidang;
  const selT = document.getElementById('selLaporanTahun');
  if (progressTahun && selT) selT.value = progressTahun;
  onLaporanBidangChange();
  document.querySelector('#page-laporan .filter-bar').scrollIntoView({ behavior: 'smooth' });
}

function goToLaporanBidangJenis(bidang, jenis) {
  document.getElementById('selLaporanBidang').value = bidang;
  // Pertahankan tahun yang sudah dipilih, atau set ke tahun sekarang
  const selT = document.getElementById('selLaporanTahun');
  if (!selT.value) {
    const now = new Date().getFullYear().toString();
    if (tahunList.includes(now)) selT.value = now;
  }
  document.getElementById('selLaporanJenis').value  = jenis;
  onLaporanBidangChange();
  document.querySelector('#page-laporan .filter-bar').scrollIntoView({ behavior: 'smooth' });
}

// ── Laporan: Load Files ───────────────────────────────────
async function loadLaporanFiles() {
  const bidang    = document.getElementById('selLaporanBidang').value;
  const tahun     = document.getElementById('selLaporanTahun').value;
  const jenis     = document.getElementById('selLaporanJenis').value;
  const btnUp     = document.getElementById('btnLaporanUpload');
  const tableArea  = document.getElementById('laporanTableArea');
  const tableTitle = document.getElementById('laporanTableTitle');
  const tableCount = document.getElementById('laporanTableCount');

  btnUp.disabled = !(bidang && tahun && jenis && canUploadToBidang(bidang));

  if (!bidang || !tahun || !jenis) {
    tableTitle.textContent = 'Pilih bidang, tahun, dan jenis laporan untuk memuat dokumen';
    tableCount.textContent = '';
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📊</div>
        <p>Silakan pilih <strong>Bidang</strong>, <strong>Tahun</strong>, dan <strong>Jenis Laporan</strong></p>
      </div>`;
    return;
  }

  tableTitle.textContent = `${JENIS_ICONS[jenis] || '📄'} ${jenis} — ${bidang} (${tahun})`;
  tableCount.textContent = '';
  tableArea.innerHTML = '<div class="loading-state"><div class="spinner-lg"></div> Memuat...</div>';

  try {
    const res  = await fetch(`/api/laporan/files?bidang=${encodeURIComponent(bidang)}&tahun=${encodeURIComponent(tahun)}&jenis=${encodeURIComponent(jenis)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    allLapFiles   = data.files;
    lapFilterType = 'all';
    lapSelection.clear();
    updateLapBulkBar();

    document.querySelectorAll('#laporanFilterToolbar .ft-chip').forEach(b => b.classList.remove('ft-active'));
    const allChip = document.querySelector('#laporanFilterToolbar [data-filter="all"]');
    if (allChip) allChip.classList.add('ft-active');

    const sortSel = document.getElementById('lapSortBy');
    if (sortSel) sortSel.value = 'modifiedTime-desc';

    const toolbar = document.getElementById('laporanFilterToolbar');
    if (toolbar) toolbar.style.display = data.files.length > 0 ? 'flex' : 'none';

    updateChipCounts(allLapFiles, 'laporanFilterToolbar');
    applyLaporanSort(bidang, jenis);

    tableCount.textContent = `${data.files.length} file`;
  } catch (err) {
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <p>Gagal memuat: ${err.message}</p>
      </div>`;
  }
}

function applyLaporanSort(bidang, jenis) {
  // Pakai bidang/jenis dari select jika tidak dikirim sebagai argumen
  const b = bidang || document.getElementById('selLaporanBidang')?.value || '';
  const j = jenis  || document.getElementById('selLaporanJenis')?.value  || '';
  const sortVal  = document.getElementById('lapSortBy')?.value || 'modifiedTime-desc';
  const filtered = filterFiles(allLapFiles, lapFilterType);
  const sorted   = sortFiles(filtered, sortVal);
  renderLaporanTable(sorted, b, j);
  const count = document.getElementById('laporanTableCount');
  if (count) count.textContent = filtered.length < allLapFiles.length
    ? `${filtered.length} dari ${allLapFiles.length} file`
    : `${allLapFiles.length} file`;
}

function setLaporanFilter(type, btn) {
  lapFilterType = type;
  document.querySelectorAll('#laporanFilterToolbar .ft-chip').forEach(b => b.classList.remove('ft-active'));
  btn.classList.add('ft-active');
  applyLaporanSort();
}

function setSortLap(field) {
  const sel = document.getElementById('lapSortBy');
  if (!sel) return;
  const [curField, curDir] = sel.value.split('-');
  sel.value = curField === field
    ? `${field}-${curDir === 'asc' ? 'desc' : 'asc'}`
    : `${field}-${field === 'name' ? 'asc' : 'desc'}`;
  applyLaporanSort();
  updateSortArrows('lap', sel.value);
}

function renderLaporanTable(files, bidang, jenis) {
  const tableArea = document.getElementById('laporanTableArea');
  const isAdmin   = currentUser?.role === 'admin';
  const canRename = () => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin') return true;
    return currentUser.bidang === bidang;
  };

  if (files.length === 0) {
    tableArea.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🗂️</div>
        <p>Belum ada dokumen ${jenis} untuk bidang ${bidang}.<br>
          ${canUploadToBidang(bidang) ? 'Klik <strong>Upload Laporan</strong> untuk menambahkan.' : 'Hubungi operator bidang ini.'}
        </p>
      </div>`;
    return;
  }

  const showRename = canRename();

  const rows = files.map(f => {
    const extClass  = getExtClass(f.name);
    const ext       = f.name.split('.').pop()?.toUpperCase()?.slice(0, 4) || '—';
    const link      = f.webViewLink || '';
    const safeName  = escHtml(f.name).replace(/'/g, "\\'");
    const isChecked = lapSelection.has(f.id);

    return `
      <tr class="${isChecked ? 'tr-selected' : ''}" data-id="${f.id}" onclick="toggleLapRow(event,'${f.id}')">
        <td class="td-cb" onclick="event.stopPropagation()">
          <label class="cb-wrap">
            <input type="checkbox" class="select-cb" data-id="${f.id}"
              ${isChecked ? 'checked' : ''}
              onchange="onLapCbChange(this,'${f.id}')">
            <span class="cb-box"></span>
          </label>
        </td>
        <td>
          <div class="file-name-cell">
            <span class="file-ext ${extClass}">${ext}</span>
            <span class="file-fname">${escHtml(f.name)}</span>
          </div>
        </td>
        <td>${f.size}</td>
        <td>${formatDate(f.modifiedTime)}</td>
        <td onclick="event.stopPropagation()">
          <div class="action-btns">
            <button class="btn btn-view btn-sm"
              onclick="window.open('${link}','_blank','noopener,noreferrer')">
              👁️ Lihat
            </button>
            <button class="btn btn-primary btn-sm"
              onclick="downloadFile('${f.id}','${safeName}')">
              ⬇️ Unduh
            </button>
            ${showRename
              ? `<button class="btn btn-rename btn-sm" title="Ubah nama file"
                   onclick="openRenameModal('${f.id}','${safeName}','lap','${escHtml(bidang)}')">
                   ✏️ Rename
                 </button>`
              : ''}
            ${isAdmin
              ? `<button class="btn btn-move btn-sm" title="Pindahkan file laporan"
                   onclick="openMoveLapModal('${f.id}','${safeName}')">
                   📦 Pindah
                 </button>
                 <button class="btn btn-danger btn-sm"
                   onclick="openDeleteLaporanModal('${f.id}','${safeName}')">
                   🗑️ Hapus
                 </button>`
              : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  const allChecked = files.length > 0 && files.every(f => lapSelection.has(f.id));

  tableArea.innerHTML = `
    <table class="file-table">
      <thead>
        <tr>
          <th class="th-cb">
            <label class="cb-wrap">
              <input type="checkbox" class="select-cb" id="lapSelectAll"
                ${allChecked ? 'checked' : ''}
                onchange="toggleLapSelectAll(this)">
              <span class="cb-box"></span>
            </label>
          </th>
          <th class="th-sort" onclick="setSortLap('name')">
            Nama File <span class="sort-arrow" id="lap-sort-name"></span>
          </th>
          <th class="th-sort" onclick="setSortLap('size')">
            Ukuran <span class="sort-arrow" id="lap-sort-size"></span>
          </th>
          <th class="th-sort" onclick="setSortLap('modifiedTime')">
            Diubah <span class="sort-arrow" id="lap-sort-modifiedTime">↓</span>
          </th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}


// ── Laporan: Upload ───────────────────────────────────────
function openLaporanUploadModal() {
  _pendingUploadReplace = null;
  const bidang = document.getElementById('selLaporanBidang').value;
  const tahun  = document.getElementById('selLaporanTahun').value;
  const jenis  = document.getElementById('selLaporanJenis').value;

  if (!bidang || !tahun || !jenis) { showToast('Pilih bidang, tahun, dan jenis laporan', 'error'); return; }
  if (!canUploadToBidang(bidang)) { showToast(`Anda tidak punya izin upload ke ${bidang}`, 'error'); return; }

  laporanUploadMode = true;
  selectedFiles     = [];
  document.getElementById('filePreviewList').innerHTML  = '';
  document.getElementById('fileInput').value            = '';
  document.getElementById('uploadProgress').style.display = 'none';
  document.getElementById('btnDoUpload').disabled       = true;
  document.getElementById('modalUpload').querySelector('h3').textContent = '⬆️ Upload Laporan';
  document.getElementById('uploadBidangLabel').textContent = bidang;

  // Tampilkan tahun (tetap) + jenis (tambahan)
  const tahunEl = document.getElementById('uploadTahunLabel');
  tahunEl.style.display   = 'inline-block';
  tahunEl.textContent     = tahun;
  const jenisEl = document.getElementById('uploadJenisLabel');
  jenisEl.style.display   = 'inline-block';
  jenisEl.textContent     = jenis;

  document.getElementById('modalUpload').classList.add('open');
}

// ── Duplikat Modal ───────────────────────────────────────
function openDuplikatModal(dupNames) {
  const list = document.getElementById('duplikatList');
  if (list) {
    list.innerHTML = dupNames.map(n =>
      `<li class="dup-item"><span class="dup-icon">📄</span>${escHtml(n)}</li>`
    ).join('');
  }
  document.getElementById('modalDuplikat').classList.add('open');
}

function closeDuplikatModal() {
  _pendingUploadReplace = null;
  document.getElementById('modalDuplikat').classList.remove('open');
}

function confirmDuplikatUpload() {
  // Ambil pilihan dari tombol aktif di modal
  const mode = document.getElementById('modalDuplikat').dataset.mode || 'keep';
  _pendingUploadReplace = mode;
  document.getElementById('modalDuplikat').classList.remove('open');
  doUpload();
}

function setDuplikatMode(mode) {
  // mode: 'replace' atau 'keep'
  document.getElementById('modalDuplikat').dataset.mode = mode;
  const btnReplace = document.getElementById('btnDuplikatReplace');
  const btnKeep    = document.getElementById('btnDuplikatKeep');
  const btnLanjut  = document.getElementById('btnDuplikatLanjut');
  if (btnReplace) btnReplace.classList.toggle('btn-mode-active', mode === 'replace');
  if (btnKeep)    btnKeep.classList.toggle('btn-mode-active',    mode === 'keep');
  if (btnLanjut) {
    btnLanjut.textContent = mode === 'replace' ? '🔄 Ganti File Lama' : '⬆️ Upload Tetap';
  }
}

function closeUploadModal() {
  document.getElementById('modalUpload').classList.remove('open');
  // Reset modal ke mode data dokumen biasa
  laporanUploadMode = false;
  document.getElementById('uploadTahunLabel').style.display   = 'inline-block';
  document.getElementById('uploadJenisLabel').style.display   = 'none';
  document.getElementById('modalUpload').querySelector('h3').textContent = '⬆️ Upload Dokumen';
  selectedFiles = [];
}

// Hapus file duplikat (nama sama) di folder laporan aktif — hanya admin
async function dedupLaporan() {
  const bidang = document.getElementById('selLaporanBidang').value;
  const tahun  = document.getElementById('selLaporanTahun').value;
  const jenis  = document.getElementById('selLaporanJenis').value;
  if (!bidang || !tahun || !jenis) {
    showToast('Pilih bidang, tahun, dan jenis laporan terlebih dahulu', 'error');
    return;
  }
  if (!confirm(`Hapus semua file duplikat di folder "${jenis} — ${bidang} (${tahun})"?\nFile terbaru dipertahankan, file lama dihapus.`)) return;

  const btn = document.getElementById('btnDedupLaporan');
  btn.disabled = true;
  btn.textContent = '⏳ Memproses...';
  try {
    const res  = await fetch('/api/dedup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bidang, tahun, jenis }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(data.message, 'success');
    loadLaporanFiles();
  } catch (err) {
    showToast('Gagal: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🧹 Hapus Duplikat';
  }
}

async function doUpload() {
  if (laporanUploadMode) {
    await doLaporanUpload();
    return;
  }

  // Cek duplikat — jika ada dan belum ada keputusan, tampilkan modal
  const dups = getDuplikatNames();
  if (dups.length > 0 && _pendingUploadReplace === null) {
    openDuplikatModal(dups);
    return;
  }

  const isReplace = _pendingUploadReplace === 'replace';
  _pendingUploadReplace = null;

  const bidang = document.getElementById('selBidang').value;
  const tahun  = document.getElementById('selTahun').value;
  if (selectedFiles.length === 0) return;

  const btn      = document.getElementById('btnDoUpload');
  const prog     = document.getElementById('uploadProgress');
  const fill     = document.getElementById('progressFill');
  const progText = document.getElementById('progressText');

  btn.disabled = true;
  prog.style.display = 'block';
  fill.style.width   = '20%';
  progText.textContent = `Mengupload ${selectedFiles.length} file...`;

  const subBidangVal = document.getElementById('selUploadSubBidang')?.value || '';
  const formData = new FormData();
  formData.append('bidang', bidang);
  formData.append('tahun', tahun);
  if (subBidangVal) formData.append('subBidang', subBidangVal);
  if (isReplace) {
    // Kirim map nama→id langsung dari cache frontend (lebih reliable dari Drive search)
    const replaceMap = {};
    (allDokFiles || []).forEach(e => { replaceMap[e.name] = e.id; });
    formData.append('replaceMap', JSON.stringify(replaceMap));
  }
  selectedFiles.forEach(f => formData.append('files', f));

  try {
    fill.style.width = '60%';
    const res  = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();
    fill.style.width = '100%';
    if (res.ok) {
      progText.textContent = data.message;
      showToast(data.message, 'success');
      setTimeout(async () => {
        const uploadedSb = subBidangVal || '__root__';
        activeSubBidang  = uploadedSb;
        closeUploadModal();
        await loadFiles();
        // Switch ke tab sub-bidang yang baru diupload
        if (uploadedSb !== '__root__') {
          document.querySelectorAll('#sbTabs .sb-tab').forEach(b => {
            b.classList.toggle('sb-tab-active', b.textContent.trim().includes(uploadedSb));
          });
          await _fetchAndRenderFiles(bidang, tahun, uploadedSb);
        }
        loadDashboardStats();
      }, 800);
    } else { throw new Error(data.error); }
  } catch (err) {
    showToast('Upload gagal: ' + err.message, 'error');
    fill.style.width = '0%'; progText.textContent = '';
    btn.disabled = false;
  }
}

async function doLaporanUpload() {
  // Cek duplikat
  const dups = getDuplikatNames();
  if (dups.length > 0 && _pendingUploadReplace === null) {
    openDuplikatModal(dups);
    return;
  }

  const isReplace = _pendingUploadReplace === 'replace';
  _pendingUploadReplace = null;

  const bidang = document.getElementById('selLaporanBidang').value;
  const tahun  = document.getElementById('selLaporanTahun').value;
  const jenis  = document.getElementById('selLaporanJenis').value;
  if (selectedFiles.length === 0) return;

  const btn      = document.getElementById('btnDoUpload');
  const prog     = document.getElementById('uploadProgress');
  const fill     = document.getElementById('progressFill');
  const progText = document.getElementById('progressText');

  btn.disabled = true;
  prog.style.display = 'block';
  fill.style.width   = '20%';
  progText.textContent = `Mengupload ${selectedFiles.length} file laporan...`;

  const formData = new FormData();
  formData.append('bidang', bidang);
  formData.append('tahun', tahun);
  formData.append('jenis', jenis);
  if (isReplace) {
    // Kirim map nama→id langsung dari cache frontend (lebih reliable dari Drive search)
    const replaceMap = {};
    (allLapFiles || []).forEach(e => { replaceMap[e.name] = e.id; });
    formData.append('replaceMap', JSON.stringify(replaceMap));
  }
  selectedFiles.forEach(f => formData.append('files', f));

  try {
    fill.style.width = '60%';
    const res  = await fetch('/api/laporan/upload', { method: 'POST', body: formData });
    const data = await res.json();
    fill.style.width = '100%';
    if (res.ok) {
      progText.textContent = data.message;
      showToast(data.message, 'success');
      setTimeout(() => {
        closeUploadModal();
        loadLaporanFiles();
        loadLaporanProgress();
      }, 800);
    } else { throw new Error(data.error); }
  } catch (err) {
    showToast('Upload laporan gagal: ' + err.message, 'error');
    fill.style.width = '0%'; progText.textContent = '';
    btn.disabled = false;
  }
}

// ── Laporan: Delete ───────────────────────────────────────
function openDeleteLaporanModal(fileId, name) {
  deleteLaporanTargetId   = fileId;
  deleteLaporanTargetName = name;
  document.getElementById('deleteLaporanFileName').textContent = name;
  document.getElementById('modalDeleteLaporan').classList.add('open');
}

function closeDeleteLaporanModal() {
  document.getElementById('modalDeleteLaporan').classList.remove('open');
  deleteLaporanTargetId   = null;
  deleteLaporanTargetName = null;
}

async function confirmDeleteLaporan() {
  if (!deleteLaporanTargetId) return;
  const btn = document.getElementById('btnConfirmDeleteLaporan');
  btn.disabled = true; btn.textContent = 'Menghapus...';
  try {
    const res  = await fetch(`/api/laporan/files/${deleteLaporanTargetId}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) {
      showToast('File laporan berhasil dihapus', 'success');
      closeDeleteLaporanModal();
      loadLaporanFiles();
      loadLaporanProgress();
    } else { throw new Error(data.error); }
  } catch (err) {
    showToast('Gagal menghapus: ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Ya, Hapus';
  }
}

// ── Rename File ───────────────────────────────────────────
function openRenameModal(fileId, name, mode, bidang) {
  renameTargetId     = fileId;
  renameTargetName   = name;
  renameTargetMode   = mode;   // 'dok' | 'lap'
  renameTargetBidang = bidang;

  document.getElementById('renameCurrentName').textContent = name;
  const input = document.getElementById('renameInput');
  // Suggest current name tanpa ekstensi sebagai default
  const dotIdx = name.lastIndexOf('.');
  input.value = dotIdx > 0 ? name.substring(0, dotIdx) : name;
  input.dataset.ext = dotIdx > 0 ? name.substring(dotIdx) : ''; // simpan ekstensi

  document.getElementById('renameHint').style.display = 'none';
  document.getElementById('btnConfirmRename').disabled = false;
  document.getElementById('modalRename').classList.add('open');
  setTimeout(() => { input.focus(); input.select(); }, 100);
}

function closeRenameModal() {
  document.getElementById('modalRename').classList.remove('open');
  renameTargetId = null; renameTargetName = null;
  renameTargetMode = ''; renameTargetBidang = null;
}

function onRenameInput() {
  const val  = document.getElementById('renameInput').value.trim();
  const hint = document.getElementById('renameHint');
  const btn  = document.getElementById('btnConfirmRename');
  const ext  = document.getElementById('renameInput').dataset.ext || '';
  const fullName = val + ext;

  if (!val) {
    hint.textContent = '⚠️ Nama file tidak boleh kosong';
    hint.style.display = 'block'; hint.className = 'rename-hint warn';
    btn.disabled = true;
    return;
  }
  if (fullName === renameTargetName) {
    hint.textContent = 'Nama sama dengan sebelumnya';
    hint.style.display = 'block'; hint.className = 'rename-hint info';
    btn.disabled = true;
    return;
  }
  hint.textContent = `Nama baru: ${fullName}`;
  hint.style.display = 'block'; hint.className = 'rename-hint ok';
  btn.disabled = false;
}

async function confirmRename() {
  if (!renameTargetId) return;
  const inputVal = document.getElementById('renameInput').value.trim();
  if (!inputVal) return;

  const ext     = document.getElementById('renameInput').dataset.ext || '';
  const newName = inputVal + ext;

  if (newName === renameTargetName) {
    showToast('Nama tidak berubah', 'error');
    return;
  }

  const btn = document.getElementById('btnConfirmRename');
  btn.disabled = true; btn.textContent = 'Menyimpan...';

  const endpoint = renameTargetMode === 'lap'
    ? `/api/laporan/files/${renameTargetId}/rename`
    : `/api/files/${renameTargetId}/rename`;

  try {
    const res  = await fetch(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newName, bidang: renameTargetBidang }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.message, 'success');
      closeRenameModal();
      if (renameTargetMode === 'lap') {
        loadLaporanFiles();
      } else {
        loadFiles();
      }
    } else {
      throw new Error(data.error);
    }
  } catch (err) {
    showToast('Gagal rename: ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Simpan Perubahan';
  }
}

// ── Move File — Dokumen (Admin) ───────────────────────────
function openMoveDokModal(fileId, name) {
  moveTargetId   = fileId;
  moveTargetName = name;

  document.getElementById('moveDokFileName').textContent = name;
  document.getElementById('moveDokInfo').style.display   = 'none';
  document.getElementById('btnConfirmMoveDok').disabled  = true;

  // Populate selects if empty
  const selB = document.getElementById('moveDokBidang');
  const selT = document.getElementById('moveDokTahun');
  if (selB.options.length <= 1) {
    bidangList.forEach(b => {
      const o = document.createElement('option'); o.value = b; o.textContent = b;
      selB.appendChild(o);
    });
  }
  if (selT.options.length <= 1) {
    tahunList.forEach(t => {
      const o = document.createElement('option'); o.value = t; o.textContent = t;
      selT.appendChild(o);
    });
  }

  // Pre-select current bidang/tahun from filter
  const curBidang = document.getElementById('selBidang')?.value;
  const curTahun  = document.getElementById('selTahun')?.value;
  selB.value = curBidang || '';
  selT.value = curTahun  || '';

  document.getElementById('modalMoveDok').classList.add('open');
}

function closeMoveDokModal() {
  document.getElementById('modalMoveDok').classList.remove('open');
  moveTargetId = null; moveTargetName = null;
}

function onMoveDokChange() {
  const b   = document.getElementById('moveDokBidang').value;
  const t   = document.getElementById('moveDokTahun').value;
  const btn = document.getElementById('btnConfirmMoveDok');
  const info = document.getElementById('moveDokInfo');
  if (b && t) {
    btn.disabled = false;
    info.textContent = `→ ${BIDANG_ICONS[b] || '📁'} ${b} / ${t}`;
    info.style.display = 'block';
  } else {
    btn.disabled = true;
    info.style.display = 'none';
  }
}

async function confirmMoveDok() {
  if (!moveTargetId) return;
  const targetBidang = document.getElementById('moveDokBidang').value;
  const targetTahun  = document.getElementById('moveDokTahun').value;
  if (!targetBidang || !targetTahun) return;

  const btn = document.getElementById('btnConfirmMoveDok');
  btn.disabled = true; btn.textContent = 'Memindahkan...';

  try {
    const res  = await fetch(`/api/files/${moveTargetId}/move`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetBidang, targetTahun }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.message, 'success');
      closeMoveDokModal();
      loadFiles();
      loadDashboardStats();
    } else {
      throw new Error(data.error);
    }
  } catch (err) {
    showToast('Gagal memindahkan: ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Pindahkan File';
  }
}

// ── Move File — Laporan (Admin) ───────────────────────────
function openMoveLapModal(fileId, name) {
  moveTargetId   = fileId;
  moveTargetName = name;

  document.getElementById('moveLapFileName').textContent = name;
  document.getElementById('moveLapInfo').style.display   = 'none';
  document.getElementById('btnConfirmMoveLap').disabled  = true;

  const selB = document.getElementById('moveLapBidang');
  const selT = document.getElementById('moveLapTahun');
  const selJ = document.getElementById('moveLapJenis');
  if (selB.options.length <= 1) {
    bidangList.forEach(b => {
      const o = document.createElement('option'); o.value = b; o.textContent = b;
      selB.appendChild(o);
    });
  }
  if (selT.options.length <= 1) {
    tahunList.forEach(t => {
      const o = document.createElement('option'); o.value = t; o.textContent = t;
      selT.appendChild(o);
    });
  }
  if (selJ.options.length <= 1) {
    laporanJenisList.forEach(j => {
      const o = document.createElement('option'); o.value = j; o.textContent = j;
      selJ.appendChild(o);
    });
  }

  // Pre-select current values from laporan filter
  const preB = document.getElementById('selLaporanBidang')?.value || '';
  selB.value = preB;
  selT.value = document.getElementById('selLaporanTahun')?.value  || '';
  selJ.value = document.getElementById('selLaporanJenis')?.value  || '';

  // Filter jenis sesuai bidang yang dipilih
  if (preB) {
    const aktif = (laporanJenisBidang[preB] && laporanJenisBidang[preB].length > 0)
      ? laporanJenisBidang[preB] : laporanJenisList;
    selJ.innerHTML = '<option value="">-- Jenis --</option>';
    aktif.forEach(j => {
      const o = document.createElement('option'); o.value = j; o.textContent = j;
      selJ.appendChild(o);
    });
    selJ.value = document.getElementById('selLaporanJenis')?.value || '';
  }

  document.getElementById('modalMoveLap').classList.add('open');
}

function closeMoveLapModal() {
  document.getElementById('modalMoveLap').classList.remove('open');
  moveTargetId = null; moveTargetName = null;
}

function onMoveLapChange() {
  const b   = document.getElementById('moveLapBidang').value;
  const t   = document.getElementById('moveLapTahun').value;
  const selJ = document.getElementById('moveLapJenis');
  const btn = document.getElementById('btnConfirmMoveLap');
  const info = document.getElementById('moveLapInfo');

  // Refresh jenis list berdasarkan bidang
  if (b) {
    const aktif = (laporanJenisBidang[b] && laporanJenisBidang[b].length > 0)
      ? laporanJenisBidang[b] : laporanJenisList;
    const prevJ = selJ.value;
    selJ.innerHTML = '<option value="">-- Jenis --</option>';
    aktif.forEach(j => {
      const o = document.createElement('option'); o.value = j; o.textContent = j;
      selJ.appendChild(o);
    });
    if (aktif.includes(prevJ)) selJ.value = prevJ;
  }

  const j = selJ.value;
  if (b && t && j) {
    btn.disabled = false;
    info.textContent = `→ ${BIDANG_ICONS[b] || '📁'} ${b} / ${t} / ${j}`;
    info.style.display = 'block';
  } else {
    btn.disabled = true;
    info.style.display = 'none';
  }
}

async function confirmMoveLap() {
  if (!moveTargetId) return;
  const targetBidang = document.getElementById('moveLapBidang').value;
  const targetTahun  = document.getElementById('moveLapTahun').value;
  const targetJenis  = document.getElementById('moveLapJenis').value;
  if (!targetBidang || !targetTahun || !targetJenis) return;

  const btn = document.getElementById('btnConfirmMoveLap');
  btn.disabled = true; btn.textContent = 'Memindahkan...';

  try {
    const res  = await fetch(`/api/laporan/files/${moveTargetId}/move`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetBidang, targetTahun, targetJenis }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.message, 'success');
      closeMoveLapModal();
      loadLaporanFiles();
      loadLaporanProgress();
    } else {
      throw new Error(data.error);
    }
  } catch (err) {
    showToast('Gagal memindahkan: ' + err.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Pindahkan File';
  }
}

// ── Toast Notification ────────────────────────────────────
let toastTimer;
function showToast(msg, type = '') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className   = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

// ── Helpers ───────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}

function formatBytesUI(bytes) {
  if (bytes < 1024)           return bytes + ' B';
  if (bytes < 1024 * 1024)    return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ── Multi-Select: Dokumen ─────────────────────────────────

function updateDokBulkBar() {
  const bar     = document.getElementById('bulkBarDok');
  const countEl = document.getElementById('bulkDokCount');
  const delBtn  = document.getElementById('bulkDokDeleteBtn');
  const n       = dokSelection.size;

  if (n > 0) {
    bar.classList.add('visible');
    countEl.textContent = `${n} file dipilih`;
    if (delBtn) delBtn.style.display = currentUser?.role === 'admin' ? 'inline-flex' : 'none';
  } else {
    bar.classList.remove('visible');
  }
}

function onDokCbChange(cb, fileId) {
  const tr = cb.closest('tr');
  if (cb.checked) {
    dokSelection.set(fileId, { id: fileId, name: tr.querySelector('.file-fname')?.textContent || fileId });
    tr.classList.add('tr-selected');
  } else {
    dokSelection.delete(fileId);
    tr.classList.remove('tr-selected');
  }
  syncDokSelectAll();
  updateDokBulkBar();
}

function toggleDokRow(event, fileId) {
  // Klik baris (bukan tombol/checkbox) → toggle checkbox
  if (event.target.closest('.action-btns') || event.target.closest('.td-cb')) return;
  const cb = document.querySelector(`.select-cb[data-id="${fileId}"]`);
  if (cb) { cb.checked = !cb.checked; onDokCbChange(cb, fileId); }
}

function toggleDokSelectAll(masterCb) {
  const cbs = document.querySelectorAll('#tableArea .select-cb[data-id]');
  cbs.forEach(cb => {
    cb.checked = masterCb.checked;
    const fileId = cb.dataset.id;
    const tr = cb.closest('tr');
    if (masterCb.checked) {
      dokSelection.set(fileId, { id: fileId, name: tr.querySelector('.file-fname')?.textContent || fileId });
      tr.classList.add('tr-selected');
    } else {
      dokSelection.delete(fileId);
      tr.classList.remove('tr-selected');
    }
  });
  updateDokBulkBar();
}

function syncDokSelectAll() {
  const cbs     = document.querySelectorAll('#tableArea .select-cb[data-id]');
  const master  = document.getElementById('dokSelectAll');
  if (!master || cbs.length === 0) return;
  const allChecked = [...cbs].every(c => c.checked);
  master.checked       = allChecked;
  master.indeterminate = !allChecked && [...cbs].some(c => c.checked);
}

function clearDokSelection() {
  dokSelection.clear();
  document.querySelectorAll('#tableArea .select-cb').forEach(cb => cb.checked = false);
  document.querySelectorAll('#tableArea .tr-selected').forEach(tr => tr.classList.remove('tr-selected'));
  const master = document.getElementById('dokSelectAll');
  if (master) { master.checked = false; master.indeterminate = false; }
  updateDokBulkBar();
}

async function bulkDownloadDok() {
  if (dokSelection.size === 0) return;
  const files = [...dokSelection.values()];
  showToast(`Mengunduh ${files.length} file...`, 'success');
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    await new Promise(resolve => setTimeout(resolve, i === 0 ? 0 : 500));
    downloadFile(f.id, f.name);
  }
}

// ── Multi-Select: Laporan ─────────────────────────────────

function updateLapBulkBar() {
  const bar     = document.getElementById('bulkBarLap');
  const countEl = document.getElementById('bulkLapCount');
  const delBtn  = document.getElementById('bulkLapDeleteBtn');
  const n       = lapSelection.size;

  if (n > 0) {
    bar.classList.add('visible');
    countEl.textContent = `${n} file dipilih`;
    if (delBtn) delBtn.style.display = currentUser?.role === 'admin' ? 'inline-flex' : 'none';
  } else {
    bar.classList.remove('visible');
  }
}

function onLapCbChange(cb, fileId) {
  const tr = cb.closest('tr');
  if (cb.checked) {
    lapSelection.set(fileId, { id: fileId, name: tr.querySelector('.file-fname')?.textContent || fileId });
    tr.classList.add('tr-selected');
  } else {
    lapSelection.delete(fileId);
    tr.classList.remove('tr-selected');
  }
  syncLapSelectAll();
  updateLapBulkBar();
}

function toggleLapRow(event, fileId) {
  if (event.target.closest('.action-btns') || event.target.closest('.td-cb')) return;
  const cb = document.querySelector(`#laporanTableArea .select-cb[data-id="${fileId}"]`);
  if (cb) { cb.checked = !cb.checked; onLapCbChange(cb, fileId); }
}

function toggleLapSelectAll(masterCb) {
  const cbs = document.querySelectorAll('#laporanTableArea .select-cb[data-id]');
  cbs.forEach(cb => {
    cb.checked = masterCb.checked;
    const fileId = cb.dataset.id;
    const tr = cb.closest('tr');
    if (masterCb.checked) {
      lapSelection.set(fileId, { id: fileId, name: tr.querySelector('.file-fname')?.textContent || fileId });
      tr.classList.add('tr-selected');
    } else {
      lapSelection.delete(fileId);
      tr.classList.remove('tr-selected');
    }
  });
  updateLapBulkBar();
}

function syncLapSelectAll() {
  const cbs    = document.querySelectorAll('#laporanTableArea .select-cb[data-id]');
  const master = document.getElementById('lapSelectAll');
  if (!master || cbs.length === 0) return;
  const allChecked = [...cbs].every(c => c.checked);
  master.checked       = allChecked;
  master.indeterminate = !allChecked && [...cbs].some(c => c.checked);
}

function clearLapSelection() {
  lapSelection.clear();
  document.querySelectorAll('#laporanTableArea .select-cb').forEach(cb => cb.checked = false);
  document.querySelectorAll('#laporanTableArea .tr-selected').forEach(tr => tr.classList.remove('tr-selected'));
  const master = document.getElementById('lapSelectAll');
  if (master) { master.checked = false; master.indeterminate = false; }
  updateLapBulkBar();
}

async function bulkDownloadLap() {
  if (lapSelection.size === 0) return;
  const files = [...lapSelection.values()];
  showToast(`Mengunduh ${files.length} file...`, 'success');
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    await new Promise(resolve => setTimeout(resolve, i === 0 ? 0 : 500));
    downloadFile(f.id, f.name);
  }
}

// ── Bulk Delete Modal ─────────────────────────────────────

function openBulkDeleteModal(mode) {
  const sel = mode === 'dok' ? dokSelection : lapSelection;
  if (sel.size === 0) return;
  bulkDeleteMode = mode;

  const n = sel.size;
  document.getElementById('bulkDeleteCount').textContent = n;
  document.getElementById('bulkDeleteDesc').innerHTML =
    `Anda akan menghapus <strong>${n} file</strong> secara permanen.`;
  document.getElementById('bulkDeleteProgressWrap').style.display = 'none';
  document.getElementById('bulkDeleteFill').style.width = '0%';
  document.getElementById('bulkDeleteProgressText').textContent = '';
  document.getElementById('btnConfirmBulkDelete').disabled = false;
  document.getElementById('bulkDeleteCancelBtn').disabled  = false;
  document.getElementById('modalBulkDelete').classList.add('open');
}

function closeBulkDeleteModal() {
  document.getElementById('modalBulkDelete').classList.remove('open');
  bulkDeleteMode = '';
}

async function confirmBulkDelete() {
  const sel      = bulkDeleteMode === 'dok' ? dokSelection : lapSelection;
  const endpoint = bulkDeleteMode === 'dok' ? '/api/files' : '/api/laporan/files';
  const files    = [...sel.values()];
  const total    = files.length;

  const confirmBtn  = document.getElementById('btnConfirmBulkDelete');
  const cancelBtn   = document.getElementById('bulkDeleteCancelBtn');
  const progWrap    = document.getElementById('bulkDeleteProgressWrap');
  const fill        = document.getElementById('bulkDeleteFill');
  const progText    = document.getElementById('bulkDeleteProgressText');

  confirmBtn.disabled = true;
  cancelBtn.disabled  = true;
  progWrap.style.display = 'block';

  let done = 0;
  let failed = 0;

  for (const f of files) {
    progText.textContent = `Menghapus "${f.name}"... (${done + 1}/${total})`;
    fill.style.width = `${Math.round(((done) / total) * 100)}%`;

    try {
      const res = await fetch(`${endpoint}/${f.id}`, { method: 'DELETE' });
      if (res.ok) done++;
      else failed++;
    } catch {
      failed++;
    }

    await new Promise(r => setTimeout(r, 200));
  }

  fill.style.width = '100%';

  if (failed === 0) {
    showToast(`${done} file berhasil dihapus`, 'success');
  } else {
    showToast(`${done} berhasil, ${failed} gagal dihapus`, 'error');
  }

  const mode = bulkDeleteMode;
  closeBulkDeleteModal();

  if (mode === 'dok') {
    clearDokSelection();
    loadFiles();
    loadDashboardStats();
  } else {
    clearLapSelection();
    loadLaporanFiles();
    loadLaporanProgress();
  }
}

// ── Keyboard shortcuts ─────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeViewModal();
    closeDeleteModal();
    closeUploadModal();
    closeDeleteLaporanModal();
    closeBulkDeleteModal();
    closeRenameModal();
    closeMoveDokModal();
    closeMoveLapModal();
  }
});

// =============================================================
// REMINDER (sisa hari menuju tenggat laporan, dipakai kepala Beranda)
// =============================================================
async function loadReminders() {
  try {
    const res = await fetch('/api/reminders');
    if (!res.ok) throw new Error('gagal');
    const data = await res.json();
    beranda.reminder = data.summary || null;
  } catch {
    beranda.reminder = null;
  }
  renderBerandaHeader();
}

// =============================================================
// USER MANAGEMENT (admin only)
// =============================================================
let userList = [];

async function loadUsers() {
  const tbody = document.getElementById('userTableBody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="6" class="td-loading">Memuat data...</td></tr>';
  try {
    const res = await fetch('/api/users');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    userList = data.users || [];
    renderUserTable();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="td-empty">Gagal memuat: ${escHtml(err.message)}</td></tr>`;
  }
}

function renderUserTable() {
  const tbody   = document.getElementById('userTableBody');
  const summary = document.getElementById('userListSummary');
  if (!tbody) return;

  if (!userList.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="td-empty">Tidak ada pengguna</td></tr>';
    return;
  }

  const adminCount = userList.filter(u => u.role === 'admin').length;
  const opCount    = userList.filter(u => u.role === 'operator').length;
  const inactive   = userList.filter(u => !u.active).length;
  if (summary) {
    summary.textContent = `${userList.length} pengguna (${adminCount} admin, ${opCount} operator${inactive ? `, ${inactive} nonaktif` : ''})`;
  }

  tbody.innerHTML = userList.map(u => {
    const roleBadge = u.role === 'admin'
      ? '<span class="user-badge user-badge-admin">🛡️ Admin</span>'
      : '<span class="user-badge user-badge-op">👤 Operator</span>';
    const bidangText = u.role === 'admin'
      ? '<span class="muted">— semua —</span>'
      : `${BIDANG_ICONS[u.bidang] || '📁'} ${escHtml(u.bidang || '—')}`;
    const statusBadge = u.active
      ? '<span class="user-badge user-badge-active">✓ Aktif</span>'
      : '<span class="user-badge user-badge-inactive">⊘ Nonaktif</span>';
    const isProtected = u.username === 'admin';
    const isSelf      = u.username === currentUser.username;

    return `
      <tr>
        <td><code>${escHtml(u.username)}</code></td>
        <td>${escHtml(u.namaLengkap)}</td>
        <td>${roleBadge}</td>
        <td>${bidangText}</td>
        <td>${statusBadge}</td>
        <td class="td-actions">
          <button class="btn-icon" title="Edit" onclick="openUserEditModal('${escAttr(u.username)}')">✏️</button>
          <button class="btn-icon" title="Reset Password" onclick="openResetPwModal('${escAttr(u.username)}')">🔑</button>
          ${u.active && !isSelf && !isProtected
            ? `<button class="btn-icon" title="Nonaktifkan" onclick="toggleUserActive('${escAttr(u.username)}', false)">⊘</button>`
            : !u.active
              ? `<button class="btn-icon" title="Aktifkan" onclick="toggleUserActive('${escAttr(u.username)}', true)">✓</button>`
              : ''}
          ${!isProtected && !isSelf
            ? `<button class="btn-icon btn-icon-danger" title="Hapus" onclick="deleteUser('${escAttr(u.username)}')">🗑️</button>`
            : ''}
        </td>
      </tr>`;
  }).join('');
}

let userFormMode = 'create';   // 'create' | 'edit'
let userFormEditingUsername = null;

function openUserCreateModal() {
  userFormMode = 'create';
  userFormEditingUsername = null;
  document.getElementById('userModalTitle').textContent = '➕ Tambah Pengguna';
  document.getElementById('userFormUsername').value = '';
  document.getElementById('userFormUsername').disabled = false;
  document.getElementById('userFormPasswordGroup').style.display = '';
  document.getElementById('userFormPassword').value = '';
  document.getElementById('userFormNama').value = '';
  document.getElementById('userFormRole').value = 'operator';
  populateUserFormBidang();
  document.getElementById('userFormBidang').value = bidangList[0] || '';
  onUserRoleChange();
  document.getElementById('modalUser').classList.add('open');
}

function openUserEditModal(username) {
  const u = userList.find(x => x.username === username);
  if (!u) return;
  userFormMode = 'edit';
  userFormEditingUsername = username;
  document.getElementById('userModalTitle').textContent = `✏️ Edit ${u.username}`;
  document.getElementById('userFormUsername').value = u.username;
  document.getElementById('userFormUsername').disabled = true;
  document.getElementById('userFormPasswordGroup').style.display = 'none';
  document.getElementById('userFormNama').value = u.namaLengkap;
  document.getElementById('userFormRole').value = u.role;
  populateUserFormBidang();
  if (u.role === 'operator') {
    document.getElementById('userFormBidang').value = u.bidang || '';
  }
  // Akun "admin" default tidak boleh ganti role
  document.getElementById('userFormRole').disabled = (u.username === 'admin');
  onUserRoleChange();
  document.getElementById('modalUser').classList.add('open');
}

function closeUserModal() {
  document.getElementById('modalUser').classList.remove('open');
  document.getElementById('userFormRole').disabled = false;
}

function populateUserFormBidang() {
  const sel = document.getElementById('userFormBidang');
  if (!sel) return;
  sel.innerHTML = '';
  bidangList.forEach(b => {
    const o = document.createElement('option');
    o.value = b; o.textContent = b;
    sel.appendChild(o);
  });
}

function onUserRoleChange() {
  const role = document.getElementById('userFormRole').value;
  document.getElementById('userFormBidangGroup').style.display =
    role === 'operator' ? '' : 'none';
}

async function submitUserForm() {
  const username    = document.getElementById('userFormUsername').value.trim().toLowerCase();
  const password    = document.getElementById('userFormPassword').value;
  const namaLengkap = document.getElementById('userFormNama').value.trim();
  const role        = document.getElementById('userFormRole').value;
  const bidang      = document.getElementById('userFormBidang').value;

  if (!namaLengkap) { showToast('Nama lengkap wajib diisi', 'error'); return; }

  try {
    let res, data;
    if (userFormMode === 'create') {
      if (!username || !/^[a-z0-9_]{3,32}$/.test(username)) {
        showToast('Username 3–32 karakter, huruf kecil/angka/underscore', 'error');
        return;
      }
      if (!password || password.length < 6) {
        showToast('Password minimal 6 karakter', 'error');
        return;
      }
      res = await fetch('/api/users', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ username, password, namaLengkap, role, bidang }),
      });
    } else {
      const body = { namaLengkap, role };
      if (role === 'operator') body.bidang = bidang;
      res = await fetch('/api/users/' + encodeURIComponent(userFormEditingUsername), {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
    }
    data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    showToast(userFormMode === 'create' ? 'Pengguna ditambahkan' : 'Pengguna diperbarui', 'success');
    closeUserModal();
    loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleUserActive(username, active) {
  if (!confirm(active
        ? `Aktifkan kembali user "${username}"?`
        : `Nonaktifkan user "${username}"? Mereka tidak bisa login sampai diaktifkan kembali.`)) return;
  try {
    const res = await fetch('/api/users/' + encodeURIComponent(username), {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ active }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    showToast(active ? 'User diaktifkan' : 'User dinonaktifkan', 'success');
    loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteUser(username) {
  if (!confirm(`Hapus user "${username}" secara permanen?\nTindakan ini tidak dapat dibatalkan.`)) return;
  try {
    const res = await fetch('/api/users/' + encodeURIComponent(username), { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    showToast('Pengguna dihapus', 'success');
    loadUsers();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Reset Password (admin → user lain) ───────────────────
let resetPwTargetUsername = null;
function openResetPwModal(username) {
  resetPwTargetUsername = username;
  document.getElementById('resetPwUsername').textContent = username;
  document.getElementById('resetPwNew').value = '';
  document.getElementById('modalResetPw').classList.add('open');
}
function closeResetPwModal() {
  document.getElementById('modalResetPw').classList.remove('open');
  resetPwTargetUsername = null;
}
async function submitResetPw() {
  const newPassword = document.getElementById('resetPwNew').value;
  if (!newPassword || newPassword.length < 6) {
    showToast('Password baru minimal 6 karakter', 'error'); return;
  }
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(resetPwTargetUsername)}/password`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    showToast(`Password ${resetPwTargetUsername} berhasil di-reset`, 'success');
    closeResetPwModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Ubah Password Sendiri ────────────────────────────────
function openChangePasswordModal() {
  document.getElementById('changePwCurrent').value = '';
  document.getElementById('changePwNew').value = '';
  document.getElementById('changePwConfirm').value = '';
  document.getElementById('modalChangePw').classList.add('open');
}
function closeChangePasswordModal() {
  document.getElementById('modalChangePw').classList.remove('open');
}
async function submitChangePassword() {
  const currentPassword = document.getElementById('changePwCurrent').value;
  const newPassword     = document.getElementById('changePwNew').value;
  const confirm2        = document.getElementById('changePwConfirm').value;
  if (!currentPassword) { showToast('Masukkan password saat ini', 'error'); return; }
  if (!newPassword || newPassword.length < 6) {
    showToast('Password baru minimal 6 karakter', 'error'); return;
  }
  if (newPassword !== confirm2) {
    showToast('Konfirmasi password tidak cocok', 'error'); return;
  }
  try {
    const res = await fetch('/api/me/password', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');
    showToast('Password berhasil diubah', 'success');
    closeChangePasswordModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =============================================================
// AUDIT LOG (admin only)
// =============================================================
let auditOffset = 0;
let auditAccum  = [];
const AUDIT_PAGE_SIZE = 50;

const ACTION_META = {
  LOGIN:               { icon: '🔓', label: 'Login',          color: 'audit-blue'   },
  LOGOUT:              { icon: '🔒', label: 'Logout',         color: 'audit-gray'   },
  UPLOAD:              { icon: '⬆️', label: 'Upload',         color: 'audit-green'  },
  DELETE:              { icon: '🗑️', label: 'Hapus',          color: 'audit-red'    },
  RENAME:              { icon: '✏️', label: 'Rename',         color: 'audit-yellow' },
  MOVE:                { icon: '➡️', label: 'Pindah',         color: 'audit-purple' },
  EXPORT_PDF:          { icon: '📑', label: 'Export PDF',     color: 'audit-blue'   },
  USER_CREATE:         { icon: '➕', label: 'Buat User',      color: 'audit-green'  },
  USER_UPDATE:         { icon: '✏️', label: 'Ubah User',      color: 'audit-yellow' },
  USER_DELETE:         { icon: '🗑️', label: 'Hapus User',     color: 'audit-red'    },
  USER_PASSWORD_RESET: { icon: '🔑', label: 'Reset Password', color: 'audit-purple' },
  PASSWORD_CHANGE:     { icon: '🔑', label: 'Ganti Password', color: 'audit-purple' },
};

async function loadAuditLog(append = false) {
  const list = document.getElementById('auditList');
  if (!list) return;
  if (!append) {
    auditOffset = 0;
    auditAccum  = [];
    list.innerHTML = '<div class="loading-state"><div class="spinner-lg"></div> Memuat log...</div>';
  }

  try {
    const params = new URLSearchParams();
    params.set('limit',  AUDIT_PAGE_SIZE);
    params.set('offset', auditOffset);
    const action = document.getElementById('filterAuditAction')?.value;
    const user   = document.getElementById('filterAuditUser')?.value;
    const from   = document.getElementById('filterAuditFrom')?.value;
    const to     = document.getElementById('filterAuditTo')?.value;
    if (action) params.set('action', action);
    if (user)   params.set('user',   user);
    if (from)   params.set('from',   from);
    if (to)     params.set('to',     to);

    const res  = await fetch('/api/audit?' + params.toString());
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'gagal');

    auditAccum = auditAccum.concat(data.items || []);
    populateAuditFilters(data);
    renderAuditList(auditAccum, data.total);
  } catch (err) {
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">⚠️</div><p>Gagal: ${escHtml(err.message)}</p></div>`;
  }
}

function loadMoreAudit() {
  auditOffset += AUDIT_PAGE_SIZE;
  loadAuditLog(true);
}

function populateAuditFilters(data) {
  const selA = document.getElementById('filterAuditAction');
  const selU = document.getElementById('filterAuditUser');
  if (selA && selA.options.length <= 1) {
    (data.actions || []).forEach(a => {
      const meta = ACTION_META[a] || { label: a };
      const o = document.createElement('option');
      o.value = a; o.textContent = meta.label;
      selA.appendChild(o);
    });
  }
  if (selU && selU.options.length <= 1) {
    (data.usernames || []).forEach(u => {
      const o = document.createElement('option');
      o.value = u; o.textContent = u;
      selU.appendChild(o);
    });
  }
}

function renderAuditList(items, total) {
  const list    = document.getElementById('auditList');
  const summary = document.getElementById('auditSummary');
  const footer  = document.getElementById('auditFooter');
  if (!list) return;

  if (summary) {
    summary.textContent = `Menampilkan ${items.length} dari ${total} entri`;
  }

  if (!items.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📭</div>
        <p>Tidak ada log aktivitas</p>
      </div>`;
    if (footer) footer.style.display = 'none';
    return;
  }

  list.innerHTML = items.map(e => {
    const meta = ACTION_META[e.action] || { icon: '•', label: e.action, color: 'audit-gray' };
    return `
      <div class="audit-item ${meta.color}">
        <div class="audit-icon">${meta.icon}</div>
        <div class="audit-main">
          <div class="audit-row1">
            <strong>${escHtml(e.namaLengkap || e.username)}</strong>
            <span class="audit-action-label">${meta.label}</span>
          </div>
          <div class="audit-row2">${formatAuditDetails(e)}</div>
        </div>
        <div class="audit-side">
          <div class="audit-time">${timeAgo(e.timestamp)}</div>
          <div class="audit-ip" title="IP">${escHtml(e.ip || '—')}</div>
        </div>
      </div>`;
  }).join('');

  if (footer) {
    footer.style.display = items.length < total ? '' : 'none';
  }
}

function formatAuditDetails(e) {
  const parts = [];
  if (e.fileName)        parts.push(`📄 <code>${escHtml(e.fileName)}</code>`);
  if (e.count)           parts.push(`${e.count} file`);
  if (e.bidang)          parts.push(`${BIDANG_ICONS[e.bidang] || '📁'} ${escHtml(e.bidang)}`);
  if (e.tahun)           parts.push(`📅 ${escHtml(e.tahun)}`);
  if (e.jenis)           parts.push(`${JENIS_ICONS[e.jenis] || '📄'} ${escHtml(e.jenis)}`);
  if (e.category === 'laporan') parts.push('<span class="cat-badge">Laporan</span>');
  if (e.oldName && e.newName) {
    parts.push(`<code>${escHtml(e.oldName)}</code> → <code>${escHtml(e.newName)}</code>`);
  }
  if (e.fromBidang && e.toBidang) {
    parts.push(`${escHtml(e.fromBidang)}/${escHtml(e.fromTahun || '—')} → ${escHtml(e.toBidang)}/${escHtml(e.toTahun || '—')}`);
  }
  if (e.targetUsername)  parts.push(`👤 <code>${escHtml(e.targetUsername)}</code>`);
  if (e.targetRole)      parts.push(`role: ${escHtml(e.targetRole)}`);
  if (e.changes && Object.keys(e.changes).length) {
    parts.push('perubahan: ' + Object.keys(e.changes).join(', '));
  }
  if (e.files && Array.isArray(e.files) && e.files.length <= 3) {
    parts.push(e.files.map(f => `<code>${escHtml(f)}</code>`).join(', '));
  }
  return parts.length ? parts.join(' • ') : '<span class="muted">—</span>';
}

function resetAuditFilter() {
  document.getElementById('filterAuditAction').value = '';
  document.getElementById('filterAuditUser').value   = '';
  document.getElementById('filterAuditFrom').value   = '';
  document.getElementById('filterAuditTo').value     = '';
  loadAuditLog();
}

// ── Helper ────────────────────────────────────────────────
function escAttr(s) {
  return String(s ?? '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

// =============================================================
// REKAP PDF
// =============================================================
function openRekapPdfModal() {
  // Populate tahun (sekali saja)
  const selT = document.getElementById('rekapPdfTahun');
  if (selT && selT.options.length === 0) {
    tahunList.forEach(t => {
      const o = document.createElement('option');
      o.value = t; o.textContent = t;
      selT.appendChild(o);
    });
    const now = new Date().getFullYear().toString();
    if (tahunList.includes(now)) selT.value = now;
  }

  // Populate bidang & set logika role
  const selB         = document.getElementById('rekapPdfBidang');
  const bidangGroup  = document.getElementById('rekapPdfBidangGroup');
  if (currentUser?.role === 'operator') {
    // Operator: paksa bidang sendiri, sembunyikan dropdown
    if (bidangGroup) bidangGroup.style.display = 'none';
    if (selB) selB.value = currentUser.bidang || '';
  } else {
    // Admin: tampilkan semua opsi
    if (bidangGroup) bidangGroup.style.display = '';
    if (selB && selB.options.length <= 1) {
      bidangList.forEach(b => {
        const o = document.createElement('option');
        o.value = b; o.textContent = b;
        selB.appendChild(o);
      });
    }
    if (selB) selB.value = '';
  }

  document.getElementById('modalRekapPdf').classList.add('open');
}

function closeRekapPdfModal() {
  document.getElementById('modalRekapPdf').classList.remove('open');
  const btn = document.getElementById('btnRekapPdfDownload');
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = '📥 Download PDF';
  }
}

async function downloadRekapPdf() {
  const tahun         = document.getElementById('rekapPdfTahun').value;
  const bidang        = document.getElementById('rekapPdfBidang').value;
  const includeFiles  = document.getElementById('rekapPdfIncludeFiles').checked;
  const btn           = document.getElementById('btnRekapPdfDownload');

  if (!tahun) {
    showToast('Pilih tahun terlebih dahulu', 'error');
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-sm"></span> Membuat PDF...';

  try {
    const params = new URLSearchParams({ tahun });
    if (bidang)        params.set('bidang', bidang);
    if (!includeFiles) params.set('include_files', '0');

    const res = await fetch('/api/laporan/rekap-pdf?' + params.toString());

    // Kalau server return JSON error (PDF gagal generate), parse dan tampilkan
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/pdf')) {
      let msg = 'Gagal membuat PDF';
      try {
        const j = await res.json();
        msg = j.error || msg;
      } catch {}
      throw new Error(msg);
    }

    // Trigger download
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);

    // Coba ambil filename dari Content-Disposition
    let filename = 'rekap-laporan.pdf';
    const cd = res.headers.get('Content-Disposition') || '';
    const m  = cd.match(/filename="?([^"]+)"?/);
    if (m) filename = m[1];

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    showToast('PDF berhasil dibuat', 'success');
    closeRekapPdfModal();
  } catch (err) {
    showToast(err.message || 'Gagal membuat PDF', 'error');
    btn.disabled = false;
    btn.innerHTML = '📥 Download PDF';
  }
}

// ══════════════════════════════════════════════════════════════
// PENGATURAN SISTEM
// ══════════════════════════════════════════════════════════════

let _settingsCache = null;  // data terakhir dari server
let _activeSettingsTahun = 'global'; // 'global' atau tahun tertentu yang sedang diedit

// Panggil saat membuka tab Pengaturan
async function loadSettings() {
  try {
    const res  = await fetch('/api/settings');
    if (!res.ok) throw new Error(await res.text());
    _settingsCache = await res.json();
    if (!_settingsCache.perTahun) _settingsCache.perTahun = {};
    // Sync global laporan vars agar card laporan ikut terupdate
    if (_settingsCache.kuotaJenis) laporanKuotaJenis = _settingsCache.kuotaJenis;
    if (_settingsCache.kuotaBidang) laporanQuota     = _settingsCache.kuotaBidang;
    if (_settingsCache.kuotaJenisBidang) laporanKuotaJenisBidang = _settingsCache.kuotaJenisBidang;
    if (_settingsCache.jenisLaporan) laporanJenisList = _settingsCache.jenisLaporan;
    if (_settingsCache.jenisBidang) laporanJenisBidang = _settingsCache.jenisBidang;
    _activeSettingsTahun = 'global';
    renderTahunCheckboxes(_settingsCache);
    renderSettingsYearTabs();
    const view = getActiveSettingsView();
    renderJenisLaporanList(view);
    renderQuotaTable(view);
    updateSettingsStats();
  } catch (err) {
    showToast('Gagal memuat pengaturan: ' + err.message, 'error');
  }
}

// ── Helpers: per-tahun view ────────────────────────────────────

/**
 * Kembalikan "active target" untuk dimodifikasi saat user mengedit.
 * Global  -> _settingsCache langsung.
 * Tahun X -> _settingsCache.perTahun[X] (dibuat kalau belum ada).
 */
function getActiveTarget() {
  if (!_settingsCache) return null;
  if (_activeSettingsTahun === 'global') return _settingsCache;
  if (!_settingsCache.perTahun) _settingsCache.perTahun = {};
  const t = _activeSettingsTahun;
  if (!_settingsCache.perTahun[t]) {
    // Saat pertama kali diedit, copy dari global sebagai titik awal
    _settingsCache.perTahun[t] = {
      jenisLaporan:     [...(_settingsCache.jenisLaporan || [])],
      jenisBidang:      JSON.parse(JSON.stringify(_settingsCache.jenisBidang || {})),
      kuotaJenisBidang: JSON.parse(JSON.stringify(_settingsCache.kuotaJenisBidang || {})),
    };
  }
  return _settingsCache.perTahun[t];
}

/**
 * Ambil "view" (read-only) untuk tab aktif.
 * Global -> _settingsCache.
 * Tahun X -> merge global + override per-tahun.
 */
function getActiveSettingsView() {
  if (!_settingsCache) return {};
  if (_activeSettingsTahun === 'global') return _settingsCache;
  const t  = _activeSettingsTahun;
  const pt = (_settingsCache.perTahun || {})[t] || {};
  return {
    ..._settingsCache,
    jenisLaporan:     pt.jenisLaporan     !== undefined ? pt.jenisLaporan     : _settingsCache.jenisLaporan,
    jenisBidang:      pt.jenisBidang      !== undefined ? pt.jenisBidang      : _settingsCache.jenisBidang,
    kuotaJenisBidang: pt.kuotaJenisBidang !== undefined ? pt.kuotaJenisBidang : _settingsCache.kuotaJenisBidang,
    _isTahunOverride: true,
    _tahun: t,
  };
}

function tahunHasOverride(t) {
  if (!_settingsCache || !_settingsCache.perTahun) return false;
  const pt = _settingsCache.perTahun[t];
  return !!(pt && (pt.jenisLaporan || pt.jenisBidang || pt.kuotaJenisBidang));
}

function renderSettingsYearTabs() {
  if (!_settingsCache) return;
  const tabs = document.getElementById('settingsYearTabs');
  if (!tabs) return;
  const tahunList = _settingsCache.tahunAktif || [];
  const gA = _activeSettingsTahun === 'global';
  let html = '<button class="year-tab' + (gA ? ' active' : '') + '" onclick="setActiveSettingsTahun(\'global\')">Global</button>';
  for (const t of tahunList) {
    const isActive = _activeSettingsTahun === t;
    const hasOv    = tahunHasOverride(t);
    html += '<button class="year-tab' + (isActive ? ' active' : '') + (hasOv ? ' has-override' : '') + '" onclick="setActiveSettingsTahun(\'' + t + '\')">' + t + (hasOv ? ' *' : '') + '</button>';
  }
  if (_activeSettingsTahun !== 'global' && tahunHasOverride(_activeSettingsTahun)) {
    html += '<button class="year-tab year-tab-reset" onclick="resetTahunOverride()" title="Hapus pengaturan khusus, kembali ke Global">Reset ke Global</button>';
  }
  tabs.innerHTML = html;
  const hint = document.getElementById('settingsYearHint');
  if (hint) {
    if (_activeSettingsTahun === 'global') {
      hint.innerHTML = 'Pengaturan <strong>Global</strong> &mdash; berlaku untuk semua tahun yang tidak punya pengaturan sendiri (ditandai *).';
    } else {
      const isOv = tahunHasOverride(_activeSettingsTahun);
      hint.innerHTML = isOv
        ? 'Tahun <strong>' + _activeSettingsTahun + '</strong> punya pengaturan <em>khusus</em> (*). Perubahan di sini tidak mempengaruhi Global.'
        : 'Tahun <strong>' + _activeSettingsTahun + '</strong> &mdash; belum punya pengaturan khusus (mengikuti Global). Edit di bawah untuk override.';
    }
  }
}

function setActiveSettingsTahun(t) {
  _activeSettingsTahun = t;
  renderSettingsYearTabs();
  const view = getActiveSettingsView();
  renderJenisLaporanList(view);
  renderQuotaTable(view);
}

function resetTahunOverride() {
  const t = _activeSettingsTahun;
  if (t === 'global') return;
  if (!confirm('Hapus pengaturan khusus tahun ' + t + '?\nTahun ini akan kembali mengikuti pengaturan Global.')) return;
  if (_settingsCache.perTahun) delete _settingsCache.perTahun[t];
  renderSettingsYearTabs();
  renderJenisLaporanList(getActiveSettingsView());
  renderQuotaTable(getActiveSettingsView());
  showToast('Override tahun ' + t + ' dihapus. Klik Simpan untuk menyimpan.', 'success');
}

// ── Stats overview cards ──────────────────────────────────────
function updateSettingsStats() {
  if (!_settingsCache) return;
  const tahunCount = (_settingsCache.tahunAktif || []).length;
  const jenisCount = (_settingsCache.jenisLaporan || []).length;
  const bidangArr  = _settingsCache.bidang || [];
  const kuotaObj   = _settingsCache.kuotaBidang || {};
  const jbMap      = _settingsCache.jenisBidang || {};
  const kjbMap     = _settingsCache.kuotaJenisBidang || {};
  // Total wajib = sum per bidang: sum of kuota per jenis aktif
  const totalWajib = bidangArr.reduce((s, b) => {
    const aktif = (jbMap[b] && jbMap[b].length > 0) ? jbMap[b] : (_settingsCache.jenisLaporan || []);
    const bidangTotal = aktif.reduce((sum, j) => {
      const q = (kjbMap[b] && kjbMap[b][j] !== undefined) ? kjbMap[b][j] : (parseInt(kuotaObj[b], 10) || 0);
      return sum + q;
    }, 0);
    return s + bidangTotal;
  }, 0);

  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  set('statTahunAktif',  tahunCount);
  set('statJenisLaporan', jenisCount);
  set('statBidang',       bidangArr.length);
  set('statTotalWajib',   totalWajib.toLocaleString('id-ID'));
}

// ── Tahun Aktif ──────────────────────────────────────────────
function renderTahunCheckboxes({ tahunPool, tahunAktif }) {
  const wrap = document.getElementById('tahunCheckboxes');
  if (!wrap) return;
  wrap.innerHTML = tahunPool.map(t => `
    <label class="tahun-check-label ${tahunAktif.includes(t) ? 'checked' : ''}">
      <input type="checkbox" value="${t}" ${tahunAktif.includes(t) ? 'checked' : ''}
             onchange="onTahunChange(this)">
      <span>${t}</span>
    </label>
  `).join('');
  updateTahunHint();
}

function onTahunChange(cb) {
  cb.closest('.tahun-check-label').classList.toggle('checked', cb.checked);
  updateTahunHint();
  // sync ke cache + refresh stats
  if (_settingsCache) {
    _settingsCache.tahunAktif = getSelectedTahun();
    updateSettingsStats();
  }
}

function updateTahunHint() {
  const checked = document.querySelectorAll('#tahunCheckboxes input:checked').length;
  const hint    = document.getElementById('tahunHint');
  if (hint) {
    hint.textContent = `${checked} tahun aktif`;
    hint.className   = 'settings-hint' + (checked === 0 ? ' hint-error' : '');
  }
}

function getSelectedTahun() {
  return [...document.querySelectorAll('#tahunCheckboxes input:checked')].map(i => i.value);
}

// ── Jenis Laporan ─────────────────────────────────────────────
function renderJenisLaporanList({ jenisLaporan, kuotaJenis }) {
  const ul = document.getElementById('jenisLaporanList');
  if (!ul) return;
  const kj = kuotaJenis || _settingsCache?.kuotaJenis || {};
  ul.innerHTML = jenisLaporan.map((j, idx) => {
    const quota = kj[j] !== undefined && kj[j] !== null ? kj[j] : '';
    const hasCustom = quota !== '';
    return `
    <li class="jenis-item" data-idx="${idx}">
      <span class="jenis-item-icon">📋</span>
      <span class="jenis-item-name" contenteditable="true"
            onblur="onJenisEdit(this, ${idx})"
            onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur()}"
      >${escapeHtml(j)}</span>
      <div class="jenis-kuota-wrap ${hasCustom ? 'has-custom' : ''}" title="Kosongkan = ikut kuota bidang | Isi angka = kuota khusus jenis ini">
        <input type="number" class="jenis-kuota-input" min="0" max="9999"
               value="${quota}"
               placeholder="—"
               onchange="onJenisKuotaChange(this, ${idx})"
               oninput="onJenisKuotaChange(this, ${idx})"
               title="Kosongkan = ikut kuota bidang masing-masing&#10;Isi angka = target khusus untuk semua bidang" />
        <span class="jenis-kuota-unit">${hasCustom ? 'lap' : 'bidang'}</span>
      </div>
      <button class="jenis-del-btn" onclick="deleteJenis(${idx})" title="Hapus">✕</button>
    </li>
  `}).join('');
  updateJenisHint();
}

function escapeHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function onJenisEdit(el, idx) {
  if (!_settingsCache) return;
  const tgt = getActiveTarget();
  const view = getActiveSettingsView();
  const val = el.textContent.trim();
  if (val.length < 3) {
    showToast('Nama jenis laporan minimal 3 karakter', 'error');
    el.textContent = (tgt.jenisLaporan || _settingsCache.jenisLaporan)[idx];
    return;
  }
  if (!tgt.jenisLaporan) tgt.jenisLaporan = [...(_settingsCache.jenisLaporan || [])];
  const oldName = tgt.jenisLaporan[idx];
  tgt.jenisLaporan[idx] = val;
  // Migrate kuotaJenis key (hanya di global)
  if (_activeSettingsTahun === 'global' && _settingsCache.kuotaJenis && oldName !== val) {
    const prev = _settingsCache.kuotaJenis[oldName];
    delete _settingsCache.kuotaJenis[oldName];
    _settingsCache.kuotaJenis[val] = prev !== undefined ? prev : 1;
  }
  // Migrate jenisBidang key
  if (tgt.jenisBidang && oldName !== val) {
    for (const b of Object.keys(tgt.jenisBidang)) {
      const arr = tgt.jenisBidang[b];
      const i = arr.indexOf(oldName);
      if (i !== -1) arr[i] = val;
    }
  }
  // Migrate kuotaJenisBidang key
  if (tgt.kuotaJenisBidang && oldName !== val) {
    for (const b of Object.keys(tgt.kuotaJenisBidang)) {
      const bMap = tgt.kuotaJenisBidang[b];
      if (bMap && oldName in bMap) { bMap[val] = bMap[oldName]; delete bMap[oldName]; }
    }
  }
  renderSettingsYearTabs();
  renderQuotaTable(getActiveSettingsView());
  updateJenisHint();
}

function onJenisKuotaChange(input, idx) {
  if (!_settingsCache) return;
  const tgt   = getActiveTarget();
  const jList = tgt.jenisLaporan || _settingsCache.jenisLaporan;
  const jenis = jList[idx];
  // kuotaJenis hanya relevan di Global
  if (_activeSettingsTahun === 'global') {
    if (!_settingsCache.kuotaJenis) _settingsCache.kuotaJenis = {};
    const raw = input.value.trim();
    if (raw === '') {
      _settingsCache.kuotaJenis[jenis] = null;
      input.closest('.jenis-kuota-wrap').classList.remove('has-custom');
      input.closest('.jenis-kuota-wrap').querySelector('.jenis-kuota-unit').textContent = 'bidang';
    } else {
      const val = parseInt(raw, 10);
      _settingsCache.kuotaJenis[jenis] = isNaN(val) || val < 0 ? 0 : Math.min(val, 9999);
      input.closest('.jenis-kuota-wrap').classList.add('has-custom');
      input.closest('.jenis-kuota-wrap').querySelector('.jenis-kuota-unit').textContent = 'lap';
    }
  }
}

function addJenisLaporan() {
  const inp = document.getElementById('jenisNewInput');
  const kuotaInp = document.getElementById('jenisNewKuota');
  const val = inp?.value?.trim();
  if (!val || val.length < 3) {
    showToast('Nama minimal 3 karakter', 'error');
    return;
  }
  if (_settingsCache.jenisLaporan.includes(val)) {
    showToast('Jenis laporan sudah ada', 'error');
    return;
  }
  const kuota = (kuotaInp && kuotaInp.value.trim() !== '')
    ? Math.max(0, Math.min(9999, parseInt(kuotaInp.value, 10) || 0))
    : null; // null = ikut kuotaBidang
  const tgt = getActiveTarget();
  if (!tgt.jenisLaporan) tgt.jenisLaporan = [...(_settingsCache.jenisLaporan || [])];
  if (tgt.jenisLaporan.includes(val)) { showToast('Jenis laporan sudah ada di tahun ini', 'error'); return; }
  tgt.jenisLaporan.push(val);
  if (_activeSettingsTahun === 'global') {
    if (!_settingsCache.kuotaJenis) _settingsCache.kuotaJenis = {};
    _settingsCache.kuotaJenis[val] = kuota;
  }
  if (!tgt.jenisBidang) tgt.jenisBidang = JSON.parse(JSON.stringify(_settingsCache.jenisBidang || {}));
  if (!tgt.kuotaJenisBidang) tgt.kuotaJenisBidang = JSON.parse(JSON.stringify(_settingsCache.kuotaJenisBidang || {}));
  const defaultKuotaNew = kuota !== null ? kuota : 0;
  for (const b of (_settingsCache.bidang || [])) {
    if (!Array.isArray(tgt.jenisBidang[b])) {
      tgt.jenisBidang[b] = [...tgt.jenisLaporan];
    } else if (!tgt.jenisBidang[b].includes(val)) {
      tgt.jenisBidang[b].push(val);
    }
    if (!tgt.kuotaJenisBidang[b]) tgt.kuotaJenisBidang[b] = {};
    if (tgt.kuotaJenisBidang[b][val] === undefined) tgt.kuotaJenisBidang[b][val] = defaultKuotaNew;
  }
  inp.value = '';
  if (kuotaInp) kuotaInp.value = '';
  renderSettingsYearTabs();
  renderJenisLaporanList(getActiveSettingsView());
  renderQuotaTable(getActiveSettingsView());
  updateSettingsStats();
}

function deleteJenis(idx) {
  const tgt = getActiveTarget();
  const jList = tgt.jenisLaporan || _settingsCache.jenisLaporan;
  if (jList.length <= 1) { showToast('Minimal 1 jenis laporan harus ada', 'error'); return; }
  const nama = jList[idx];
  if (!confirm('Hapus jenis laporan "' + nama + '" dari ' + (_activeSettingsTahun === 'global' ? 'Global' : 'tahun ' + _activeSettingsTahun) + '?\n\nFile yang sudah ada di Drive tidak akan terhapus.')) return;
  if (!tgt.jenisLaporan) tgt.jenisLaporan = [...(_settingsCache.jenisLaporan || [])];
  tgt.jenisLaporan.splice(idx, 1);
  if (_activeSettingsTahun === 'global' && _settingsCache.kuotaJenis) delete _settingsCache.kuotaJenis[nama];
  if (!tgt.jenisBidang) tgt.jenisBidang = JSON.parse(JSON.stringify(_settingsCache.jenisBidang || {}));
  for (const b of Object.keys(tgt.jenisBidang)) {
    tgt.jenisBidang[b] = tgt.jenisBidang[b].filter(j => j !== nama);
    if (tgt.jenisBidang[b].length === 0) tgt.jenisBidang[b] = [...tgt.jenisLaporan];
  }
  if (!tgt.kuotaJenisBidang) tgt.kuotaJenisBidang = JSON.parse(JSON.stringify(_settingsCache.kuotaJenisBidang || {}));
  for (const b of Object.keys(tgt.kuotaJenisBidang)) {
    if (tgt.kuotaJenisBidang[b]) delete tgt.kuotaJenisBidang[b][nama];
  }
  renderSettingsYearTabs();
  renderJenisLaporanList(getActiveSettingsView());
  renderQuotaTable(getActiveSettingsView());
  updateSettingsStats();
}

function getCurrentJenis() {
  return [...document.querySelectorAll('#jenisLaporanList .jenis-item-name')].map(el => el.textContent.trim());
}

function getKuotaJenis() {
  const result = {};
  document.querySelectorAll('#jenisLaporanList .jenis-item').forEach(li => {
    const name = li.querySelector('.jenis-item-name')?.textContent?.trim();
    const raw  = li.querySelector('.jenis-kuota-input')?.value?.trim();
    if (name) {
      if (raw === '' || raw === undefined) {
        result[name] = null; // ikut kuotaBidang
      } else {
        const val = parseInt(raw, 10);
        result[name] = isNaN(val) || val < 0 ? 0 : Math.min(val, 9999);
      }
    }
  });
  return result;
}

function updateJenisHint() {
  const count = document.querySelectorAll('#jenisLaporanList .jenis-item').length;
  const hint  = document.getElementById('jenisHint');
  if (hint) hint.textContent = `${count} jenis laporan`;
}

// ── Kuota per Bidang ──────────────────────────────────────────
function renderQuotaTable({ bidang, kuotaBidang, jenisLaporan, jenisBidang, kuotaJenisBidang }) {
  const tbody = document.getElementById('quotaTableBody');
  const label = document.getElementById('quotaTotalLabel');
  if (!tbody) return;
  const allJenis = jenisLaporan     || _settingsCache?.jenisLaporan     || [];
  const jbMap    = jenisBidang      || _settingsCache?.jenisBidang      || {};
  const kjbMap   = kuotaJenisBidang || _settingsCache?.kuotaJenisBidang || {};
  const kb       = kuotaBidang      || _settingsCache?.kuotaBidang      || {};
  if (label) label.textContent = `per tahun`;

  tbody.innerHTML = (bidang || []).map(b => {
    const aktif  = Array.isArray(jbMap[b]) ? jbMap[b] : [...allJenis];
    // total = sum of per-jenis quota for active jenis
    const total  = aktif.reduce((s, j) => {
      const q = (kjbMap[b] && kjbMap[b][j] !== undefined) ? kjbMap[b][j] : (kb[b] || 0);
      return s + q;
    }, 0);
    const safeId = b.replace(/\s/g,'_');
    const defaultQ = kb[b] || 0;

    const checkboxes = allJenis.map(j => {
      const isAktif = aktif.includes(j);
      const checked = isAktif ? 'checked' : '';
      const safeJ   = escapeHtml(j);
      const kuota   = (kjbMap[b] && kjbMap[b][j] !== undefined) ? kjbMap[b][j] : defaultQ;
      return `<label class="jenis-bidang-cb ${isAktif ? 'cb-aktif' : 'cb-nonaktif'}" title="${safeJ}">` +
        `<input type="checkbox" data-bidang="${b}" data-jenis="${safeJ}" ${checked} ` +
        `onchange="onJenisBidangChange(this)">` +
        `<span class="jenis-bidang-label">${safeJ}</span>` +
        `<input type="number" class="jenis-kuota-inline" min="0" max="9999" ` +
        `data-bidang="${b}" data-jenis="${safeJ}" value="${kuota}" ` +
        `${isAktif ? '' : 'disabled'} ` +
        `oninput="onKuotaJenisBidangChange(this)" ` +
        `title="Kuota ${safeJ} untuk ${b}. Isi 0 = tidak ada target (∞)">` +
        `</label>`;
    }).join('');

    return `
      <tr>
        <td class="quota-bidang-name">
          <span class="quota-badge">${b.substring(0,2)}</span>${b}
        </td>
        <td class="quota-jenis-cell">${checkboxes}</td>
        <td class="quota-total" id="quotaTotal_${safeId}">${total} dok</td>
        <td class="quota-action-cell">
          <button class="quota-del-btn" title="Hapus bidang ${b}"
                  onclick="removeBidang('${b.replace(/'/g,"\\'")}')">✕</button>
        </td>
      </tr>`;
  }).join('');

  // Add-bidang row
  const addRow = document.createElement('tr');
  addRow.id = 'addBidangRow';
  addRow.innerHTML = `
    <td colspan="4">
      <div class="bidang-add-row">
        <input type="text" id="bidangNewInput" class="select-input bidang-add-input"
               placeholder="Nama bidang baru..." maxlength="60"
               onkeydown="if(event.key==='Enter') addBidang()" />
        <input type="number" id="bidangNewKuota" class="quota-input bidang-kuota-input"
               min="0" max="9999" placeholder="Kuota" value="" />
        <span class="quota-unit">dok/jenis (default)</span>
        <button class="btn btn-primary btn-sm" onclick="addBidang()">+ Tambah Bidang</button>
      </div>
    </td>`;
  tbody.appendChild(addRow);
}
function onQuotaChange(inp) {
  // Legacy: update kuotaBidang cache (used as fallback)
  const b   = inp.dataset.bidang;
  const val = parseInt(inp.value, 10);
  if (_settingsCache) {
    if (!_settingsCache.kuotaBidang) _settingsCache.kuotaBidang = {};
    _settingsCache.kuotaBidang[b] = isNaN(val) ? 0 : val;
    updateSettingsStats();
  }
}

// ── Kuota per Jenis per Bidang ────────────────────────────────
function onKuotaJenisBidangChange(inp) {
  const b     = inp.dataset.bidang;
  const j     = inp.dataset.jenis;
  const val   = Math.max(0, Math.min(9999, parseInt(inp.value, 10) || 0));
  if (!_settingsCache || !b || !j) return;
  const tgt = getActiveTarget();
  if (!tgt.kuotaJenisBidang) tgt.kuotaJenisBidang = JSON.parse(JSON.stringify(_settingsCache.kuotaJenisBidang || {}));
  if (!tgt.kuotaJenisBidang[b]) tgt.kuotaJenisBidang[b] = {};
  tgt.kuotaJenisBidang[b][j] = val;

  // Recalculate row total
  const view   = getActiveSettingsView();
  const jbMap  = view.jenisBidang      || {};
  const kjbMap = view.kuotaJenisBidang || {};
  const kb     = view.kuotaBidang      || {};
  const aktif  = Array.isArray(jbMap[b]) ? jbMap[b] : (view.jenisLaporan || []);
  const total  = aktif.reduce((s, jj) => {
    const q = (kjbMap[b] && kjbMap[b][jj] !== undefined) ? kjbMap[b][jj] : (kb[b] || 0);
    return s + q;
  }, 0);
  const totalEl = document.getElementById('quotaTotal_' + b.replace(/\s/g,'_'));
  if (totalEl) totalEl.textContent = total + ' dok';
  updateSettingsStats();
}

function getQuotaValues() {
  // Return kuotaBidang from cache (for backward compat)
  return _settingsCache?.kuotaBidang || {};
}

function getKuotaJenisBidang() {
  const result = {};
  document.querySelectorAll('#quotaTableBody .jenis-kuota-inline[data-bidang][data-jenis]').forEach(inp => {
    const b = inp.dataset.bidang;
    const j = inp.dataset.jenis;
    if (!result[b]) result[b] = {};
    result[b][j] = parseInt(inp.value, 10) || 0;
  });
  return result;
}

// ── Jenis laporan per bidang ──────────────────────────────────
function onJenisBidangChange(cb) {
  const b     = cb.dataset.bidang;
  const jenis = cb.dataset.jenis;
  if (!_settingsCache || !b || !jenis) return;
  const tgt = getActiveTarget();
  if (!tgt.jenisBidang) tgt.jenisBidang = JSON.parse(JSON.stringify(_settingsCache.jenisBidang || {}));
  const view = getActiveSettingsView();
  const allJenis = view.jenisLaporan || [];
  let aktif = Array.isArray(tgt.jenisBidang[b]) ? [...tgt.jenisBidang[b]] : [...allJenis];

  if (cb.checked) {
    if (!aktif.includes(jenis)) aktif.push(jenis);
    const kuotaInp = cb.closest('label')?.querySelector('.jenis-kuota-inline');
    if (kuotaInp) kuotaInp.disabled = false;
    cb.closest('label')?.classList.replace('cb-nonaktif','cb-aktif');
  } else {
    if (aktif.length <= 1) {
      showToast('Minimal 1 jenis laporan per bidang', 'error');
      cb.checked = true;
      return;
    }
    aktif = aktif.filter(j => j !== jenis);
    const kuotaInp = cb.closest('label')?.querySelector('.jenis-kuota-inline');
    if (kuotaInp) kuotaInp.disabled = true;
    cb.closest('label')?.classList.replace('cb-aktif','cb-nonaktif');
  }
  tgt.jenisBidang[b] = aktif;
  renderSettingsYearTabs();

  // Recalculate row total using per-jenis quotas
  const kjbMap = view.kuotaJenisBidang || (tgt.kuotaJenisBidang || _settingsCache.kuotaJenisBidang || {});
  const kb     = view.kuotaBidang || _settingsCache.kuotaBidang || {};
  const total  = aktif.reduce((s, j) => {
    const q = (kjbMap[b] && kjbMap[b][j] !== undefined) ? kjbMap[b][j] : (kb[b] || 0);
    return s + q;
  }, 0);
  const safeId  = b.replace(/\s/g,'_');
  const totalEl = document.getElementById('quotaTotal_' + safeId);
  if (totalEl) totalEl.textContent = total + ' dok';
  updateSettingsStats();
}

function getJenisBidang() {
  const result = {};
  const bidang = _settingsCache?.bidang || [];
  bidang.forEach(b => {
    const cbs = document.querySelectorAll(`#quotaTableBody input[type=checkbox][data-bidang="${b}"]`);
    result[b] = [...cbs].filter(c => c.checked).map(c => c.dataset.jenis);
    if (result[b].length === 0) result[b] = [...(_settingsCache?.jenisLaporan || [])];
  });
  return result;
}

// ── Tambah bidang baru ──────────────────────────────────────────
function addBidang() {
  const nameInput  = document.getElementById('bidangNewInput');
  const kuotaInput = document.getElementById('bidangNewKuota');
  if (!nameInput || !_settingsCache) return;

  const nama  = nameInput.value.trim().toUpperCase();
  const kuota = parseInt(kuotaInput?.value, 10);

  if (nama.length < 2) {
    showToast('Nama bidang minimal 2 karakter', 'error'); return;
  }
  if ((_settingsCache.bidang || []).includes(nama)) {
    showToast('Bidang sudah ada', 'error'); return;
  }
  if (isNaN(kuota) || kuota < 0 || kuota > 9999) {
    showToast('Isi kuota dokumen (0–9999) untuk bidang baru', 'error'); return;
  }

  if (!_settingsCache.bidang) _settingsCache.bidang = [];
  if (!_settingsCache.kuotaBidang) _settingsCache.kuotaBidang = {};
  if (!_settingsCache.jenisBidang) _settingsCache.jenisBidang = {};

  _settingsCache.bidang.push(nama);
  _settingsCache.kuotaBidang[nama] = kuota;
  _settingsCache.jenisBidang[nama] = [...(_settingsCache.jenisLaporan || [])]; // semua jenis by default
  // Initialize per-jenis quota with default kuota for all active jenis
  if (!_settingsCache.kuotaJenisBidang) _settingsCache.kuotaJenisBidang = {};
  _settingsCache.kuotaJenisBidang[nama] = {};
  for (const j of (_settingsCache.jenisLaporan || [])) {
    _settingsCache.kuotaJenisBidang[nama][j] = kuota;
  }

  renderQuotaTable(_settingsCache);
  updateSettingsStats();
  showToast(`Bidang "${nama}" ditambahkan. Klik Simpan untuk menyimpan.`, 'success');
}

// ── Hapus bidang ────────────────────────────────────────────────
function removeBidang(nama) {
  if (!_settingsCache) return;
  if ((_settingsCache.bidang || []).length <= 1) {
    showToast('Minimal 1 bidang harus ada', 'error'); return;
  }
  if (!confirm(`Hapus bidang "${nama}"? Kuota bidang ini akan dihapus dari pengaturan.`)) return;

  _settingsCache.bidang = (_settingsCache.bidang || []).filter(b => b !== nama);
  if (_settingsCache.kuotaBidang) delete _settingsCache.kuotaBidang[nama];
  if (_settingsCache.jenisBidang) delete _settingsCache.jenisBidang[nama];
  if (_settingsCache.kuotaJenisBidang) delete _settingsCache.kuotaJenisBidang[nama];

  renderQuotaTable(_settingsCache);
  updateSettingsStats();
  showToast(`Bidang "${nama}" dihapus. Klik Simpan untuk menyimpan.`, 'success');
}

// ── Simpan semua ──────────────────────────────────────────────
async function saveAllSettings() {
  const tahunAktif   = getSelectedTahun();
  const jenisLaporan = getCurrentJenis();
  const kuotaBidang        = getQuotaValues();
  const kuotaJenis         = getKuotaJenis();
  const jenisBidang        = getJenisBidang();
  const kuotaJenisBidang   = getKuotaJenisBidang();
  const bidang             = _settingsCache?.bidang || [];

  if (tahunAktif.length === 0) {
    showToast('Centang minimal 1 tahun aktif', 'error');
    return;
  }
  if (jenisLaporan.length === 0) {
    showToast('Minimal 1 jenis laporan harus ada', 'error');
    return;
  }
  if (bidang.length === 0) {
    showToast('Minimal 1 bidang harus ada', 'error');
    return;
  }

  const btn = document.getElementById('btnSaveSettings');
  btn.disabled  = true;
  btn.innerHTML = '⏳ Menyimpan...';

  try {
    const res = await fetch('/api/settings', {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ tahunAktif, jenisLaporan, kuotaBidang, kuotaJenis, jenisBidang, kuotaJenisBidang, bidang, perTahun: _settingsCache.perTahun || {} }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan');

    _settingsCache = { ..._settingsCache, tahunAktif, jenisLaporan, kuotaBidang, kuotaJenis, jenisBidang, kuotaJenisBidang, bidang, perTahun: _settingsCache.perTahun || {} };
    // Sync global vars
    laporanKuotaJenis  = kuotaJenis;
    laporanQuota       = kuotaBidang;
    laporanJenisList   = jenisLaporan;
    laporanJenisBidang = jenisBidang;
    laporanKuotaJenisBidang = kuotaJenisBidang;
    showToast('✅ Pengaturan berhasil disimpan', 'success');

    // Re-render supaya UI sinkron dengan server
    renderTahunCheckboxes(_settingsCache);
    renderSettingsYearTabs();
    const savedView = getActiveSettingsView();
    renderJenisLaporanList(savedView);
    renderQuotaTable(savedView);
  } catch (err) {
    showToast('Gagal menyimpan: ' + err.message, 'error');
  } finally {
    btn.disabled  = false;
    btn.innerHTML = '💾 Simpan Semua Perubahan';
  }
}
