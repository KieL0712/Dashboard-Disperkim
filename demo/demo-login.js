/* Mode demo: panel akun contoh di halaman masuk. */
(function () {
  'use strict';
  function pasang() {
    const form = document.getElementById('loginForm');
    if (!form || document.getElementById('demoAkun')) return;
    const a = window.SDD_DEMO.akun;
    const box = document.createElement('section');
    box.id = 'demoAkun';
    box.className = 'demo-akun';
    box.setAttribute('aria-labelledby', 'demoAkunJudul');
    box.innerHTML = `
      <h3 id="demoAkunJudul">Demo dengan data contoh</h3>
      <p>Tidak terhubung ke Google Drive atau data dinas. Pilih akun untuk masuk:</p>
      <div class="demo-akun-btns">
        <button type="button" data-u="${a.admin}">Admin</button>
        <button type="button" data-u="${a.operator}">Operator Perumahan</button>
      </div>
      <p class="demo-akun-kecil">Atau ketik sendiri: <code>${a.admin}</code> atau <code>${a.operator}</code>, sandi <code>${a.sandi}</code>.</p>`;
    form.after(box);
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-u]');
      if (!b) return;
      document.getElementById('username').value = b.dataset.u;
      document.getElementById('password').value = a.sandi;
      form.requestSubmit();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasang);
  else pasang();
})();
