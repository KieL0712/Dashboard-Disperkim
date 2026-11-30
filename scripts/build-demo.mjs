// Merakit demo statis (GitHub Pages) dari public/ + demo/ ke _site/.
// Aplikasi asli memakai path absolut (/api, /css, /dashboard) karena
// dilayani Express di root domain. GitHub Pages melayani proyek di
// subpath (/Dashboard-Disperkim/), jadi path itu dijadikan relatif di
// salinan _site. Berkas di public/ tidak diubah.
// Pakai: node scripts/build-demo.mjs
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT  = join(ROOT, '_site');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, 'public'), OUT, { recursive: true });
cpSync(join(ROOT, 'demo'), join(OUT, 'demo'), { recursive: true });
rmSync(join(OUT, '.DS_Store'), { force: true });

// Ganti teks dan pastikan polanya memang ada, supaya build gagal
// (bukan diam-diam rusak) kalau kode aplikasi berubah.
function ubah(file, aturan) {
  const p = join(OUT, file);
  let s = readFileSync(p, 'utf8');
  for (const [cari, ganti, min = 1] of aturan) {
    const n = s.split(cari).length - 1;
    if (n < min) throw new Error(`${file}: pola "${cari}" ditemukan ${n}x, minimal ${min}`);
    s = s.split(cari).join(ganti);
  }
  writeFileSync(p, s);
}

ubah('dashboard.html', [
  ['href="/css/dashboard.css"', 'href="css/dashboard.css" />\n  <link rel="stylesheet" href="demo/demo.css"'],
  ['<script src="/js/dashboard.js"></script>',
   '<script src="demo/demo-api.js"></script>\n  <script src="js/dashboard.js"></script>\n  <script src="demo/demo-ui.js"></script>'],
  ['<title>Dashboard — Sistem Dokumen Dinas</title>', '<title>Demo Sistem Dokumen Dinas</title>'],
]);

ubah('js/dashboard.js', [
  ["'/api/", "'api/", 10],
  ['`/api/', '`api/', 10],
  ["window.location.href = '/'", "window.location.href = 'index.html'", 3],
]);

ubah('index.html', [
  ["'/api/", "'api/", 2],
  ["window.location.href = '/dashboard'", "window.location.href = 'dashboard.html'", 2],
  ['</head>', '  <link rel="stylesheet" href="demo/demo.css" />\n  <script src="demo/demo-api.js"></script>\n  <script src="demo/demo-login.js"></script>\n</head>'],
]);

writeFileSync(join(OUT, '.nojekyll'), '');
console.log('Demo siap di _site/');
