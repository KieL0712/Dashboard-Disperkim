/* Mode demo: penanda demo di dasbor, pratinjau ke halaman berkas contoh,
   dan unduhan yang dinonaktifkan (berkas contoh tidak punya isi). */
(function () {
  'use strict';
  const REPO = 'https://github.com/KieL0712/Dashboard-Disperkim';

  function pasangPenanda() {
    const main = document.getElementById('main');
    if (!main || document.getElementById('demoBar')) return;
    const bar = document.createElement('div');
    bar.id = 'demoBar';
    bar.className = 'demo-bar';
    bar.setAttribute('role', 'note');
    bar.innerHTML = 'Demo dengan data contoh. Perubahan hanya tersimpan di tab ini. '
      + '<button type="button" id="demoReset">Atur ulang data</button>'
      + `<a href="${REPO}" target="_blank" rel="noopener noreferrer">Kode sumber</a>`;
    main.insertBefore(bar, main.firstChild);
    document.getElementById('demoReset').addEventListener('click', () => {
      if (!confirm('Kembalikan semua data demo ke keadaan awal? Anda akan keluar.')) return;
      window.SDD_DEMO.reset();
      location.href = 'index.html';
    });
  }

  if (typeof window.viewFile === 'function') {
    const asli = window.viewFile;
    window.viewFile = function (fileId, name, isInline) {
      asli(fileId, name, true);
      const frame = document.getElementById('viewFrame');
      const fallback = document.getElementById('viewFallback');
      if (frame) {
        frame.onerror = null;
        frame.src = 'demo/berkas.html?nama=' + encodeURIComponent(name);
        frame.style.display = 'block';
      }
      if (fallback) fallback.style.display = 'none';
    };
  }

  window.downloadFile = function (fileId, name) {
    showToast(`Unduhan tidak tersedia di demo: "${name}" adalah berkas contoh tanpa isi.`, 'error');
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasangPenanda);
  else pasangPenanda();
})();
