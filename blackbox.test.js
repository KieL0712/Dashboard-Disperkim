/**
 * BLACK BOX TESTING — Sistem Dokumen Dinas (Web2)
 * ------------------------------------------------------------
 * Pendekatan: Black Box Testing murni.
 * Yang diuji  : INPUT (request) -> OUTPUT (response) dari API.
 * Yang TIDAK dilihat : source code internal / alur logika di dalamnya.
 *
 * Teknik yang dipakai:
 *  1. Equivalence Partitioning (EP)   -> partisi data valid & invalid
 *  2. Boundary Value Analysis (BVA)   -> nilai batas (mis. panjang password)
 *  3. Decision Table (kombinasi role/aktivasi)
 *
 * Cara jalan:
 *   node blackbox.test.js
 * (server akan otomatis di-start dan dimatikan oleh script ini)
 */

const http = require('http');
const { spawn } = require('child_process');

const PORT = 4123;
const BASE = `http://localhost:${PORT}`;

// ---------- util HTTP kecil tanpa dependency luar ----------
function request(method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      BASE + path,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(raw); } catch (_) { /* bisa html */ }
          resolve({
            status: res.statusCode,
            body: json,
            cookie: res.headers['set-cookie']?.[0]?.split(';')[0],
          });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// ---------- mini test runner ----------
let pass = 0, fail = 0;
const results = [];
async function test(name, fn) {
  try {
    await fn();
    pass++;
    results.push({ name, status: 'PASS' });
    console.log(`  ✅ ${name}`);
  } catch (e) {
    fail++;
    results.push({ name, status: 'FAIL', error: e.message });
    console.log(`  ❌ ${name} -> ${e.message}`);
  }
}
function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || 'assert'} | expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
  }
}
function assertTrue(cond, msg) {
  if (!cond) throw new Error(msg || 'assertTrue failed');
}

// ============================================================
// SKENARIO TEST (semua berbasis INPUT/OUTPUT API, black box)
// ============================================================
async function runAllTests() {
  console.log('\n=== 1. LOGIN — Equivalence Partitioning ===');

  await test('EP-valid: login admin dengan kredensial benar -> 200 + role admin', async () => {
    const r = await request('POST', '/api/login', { body: { username: 'admin', password: 'admin123' } });
    assertEqual(r.status, 200, 'status');
    assertEqual(r.body.role, 'admin', 'role');
  });

  await test('EP-invalid: password salah -> 401', async () => {
    const r = await request('POST', '/api/login', { body: { username: 'admin', password: 'salahbanget' } });
    assertEqual(r.status, 401, 'status');
  });

  await test('EP-invalid: username tidak terdaftar -> 401', async () => {
    const r = await request('POST', '/api/login', { body: { username: 'tidak_ada', password: 'apapun123' } });
    assertEqual(r.status, 401, 'status');
  });

  await test('EP-invalid: field kosong -> 401 (bukan 500/crash)', async () => {
    const r = await request('POST', '/api/login', { body: { username: '', password: '' } });
    assertTrue(r.status === 401, `seharusnya 401, didapat ${r.status}`);
  });

  await test('EP: username case-insensitive (ADMIN == admin) -> 200', async () => {
    const r = await request('POST', '/api/login', { body: { username: 'ADMIN', password: 'admin123' } });
    assertEqual(r.status, 200, 'status');
  });

  console.log('\n=== 2. AUTORISASI — akses tanpa session ===');

  await test('Akses /api/me tanpa login -> 401 (proteksi requireAuth)', async () => {
    const r = await request('GET', '/api/me');
    assertEqual(r.status, 401, 'status');
  });

  await test('Akses /api/users tanpa login -> 401', async () => {
    const r = await request('GET', '/api/users');
    assertEqual(r.status, 401, 'status');
  });

  // Ambil cookie session admin & operator untuk test selanjutnya
  const adminLogin = await request('POST', '/api/login', { body: { username: 'admin', password: 'admin123' } });
  const adminCookie = adminLogin.cookie;

  const opLogin = await request('POST', '/api/login', { body: { username: 'op_sekretariat', password: 'sekretariat123' } });
  const opCookie = opLogin.cookie;

  await test('Operator login valid -> 200 + role operator', async () => {
    assertEqual(opLogin.status, 200, 'status');
    assertEqual(opLogin.body.role, 'operator', 'role');
  });

  await test('Operator akses /api/users (khusus admin) -> 403 (requireAdmin)', async () => {
    const r = await request('GET', '/api/users', { cookie: opCookie });
    assertEqual(r.status, 403, 'status');
  });

  await test('Admin akses /api/users -> 200', async () => {
    const r = await request('GET', '/api/users', { cookie: adminCookie });
    assertEqual(r.status, 200, 'status');
  });

  console.log('\n=== 3. CREATE USER — Boundary Value Analysis (panjang password) ===');

  await test('BVA: password 5 karakter (di bawah batas minimum 6) -> 400', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'usertest1', password: '12345', role: 'operator', namaLengkap: 'Test Satu', bidang: 'SEKRETARIAT' },
    });
    assertEqual(r.status, 400, 'status');
  });

  await test('BVA: password tepat 6 karakter (batas minimum valid) -> 200', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'usertest2', password: '123456', role: 'operator', namaLengkap: 'Test Dua', bidang: 'SEKRETARIAT' },
    });
    assertEqual(r.status, 200, 'status');
  });

  console.log('\n=== 4. CREATE USER — Equivalence Partitioning (validasi field) ===');

  await test('EP-invalid: role tidak dikenal ("superadmin") -> 400', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'usertest3', password: '123456', role: 'superadmin', namaLengkap: 'Test Tiga' },
    });
    assertEqual(r.status, 400, 'status');
  });

  await test('EP-invalid: bidang tidak ada di daftar BIDANG -> 400', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'usertest4', password: '123456', role: 'operator', namaLengkap: 'Test Empat', bidang: 'BIDANG_TIDAK_ADA' },
    });
    assertEqual(r.status, 400, 'status');
  });

  await test('EP-invalid: username mengandung huruf besar/simbol tidak valid -> 400', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'User Test!', password: '123456', role: 'operator', namaLengkap: 'Test', bidang: 'SEKRETARIAT' },
    });
    assertEqual(r.status, 400, 'status');
  });

  await test('EP-invalid: username sudah dipakai (duplikat "admin") -> 400', async () => {
    const r = await request('POST', '/api/users', {
      cookie: adminCookie,
      body: { username: 'admin', password: '123456', role: 'admin', namaLengkap: 'Duplikat' },
    });
    assertEqual(r.status, 400, 'status');
  });

  console.log('\n=== 5. DECISION TABLE — aturan bisnis non-aktif/hapus diri sendiri ===');

  await test('Admin tidak bisa menonaktifkan akun sendiri -> 400', async () => {
    const r = await request('PATCH', '/api/users/admin', {
      cookie: adminCookie,
      body: { active: false },
    });
    assertEqual(r.status, 400, 'status');
  });

  await test('User "admin" default tidak bisa dihapus -> 400', async () => {
    const r = await request('DELETE', '/api/users/admin', { cookie: adminCookie });
    assertEqual(r.status, 400, 'status');
  });

  await test('Akun nonaktif tidak bisa login -> 403', async () => {
    await request('PATCH', '/api/users/usertest2', { cookie: adminCookie, body: { active: false } });
    const r = await request('POST', '/api/login', { body: { username: 'usertest2', password: '123456' } });
    assertEqual(r.status, 403, 'status');
  });

  console.log('\n=== 6. EDGE CASE — input tidak terduga (robustness) ===');

  await test('Body kosong/tanpa JSON valid -> tidak crash (tetap dapat status terdefinisi)', async () => {
    const r = await request('POST', '/api/login', { body: {} });
    assertTrue([400, 401].includes(r.status), `status tak terduga: ${r.status}`);
  });

  await test('Path acak tidak terdaftar -> fallback (bukan crash 500)', async () => {
    const r = await request('GET', '/api/path-yang-tidak-ada-xyz');
    assertTrue(r.status !== 500, `server crash dengan 500`);
  });

  // ---------------- ringkasan ----------------
  console.log('\n============================================');
  console.log(`HASIL: ${pass} PASS, ${fail} FAIL, dari total ${pass + fail} skenario`);
  console.log('============================================\n');
  return { pass, fail, results };
}

// ============================================================
// Bootstrap: start server -> jalankan test -> matikan server
// ============================================================
function waitForServer(retries = 30) {
  return new Promise((resolve, reject) => {
    const tryOnce = (n) => {
      const req = http.get(BASE + '/api/config', () => resolve());
      req.on('error', () => {
        if (n <= 0) return reject(new Error('Server tidak merespons'));
        setTimeout(() => tryOnce(n - 1), 300);
      });
    };
    tryOnce(retries);
  });
}

(async () => {
  console.log(`Menjalankan server uji coba di ${BASE} ...`);
  const server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  server.stdout.on('data', () => {});
  server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

  try {
    await waitForServer();
    console.log('Server siap. Mulai eksekusi black box test...\n');
    await runAllTests();
  } catch (e) {
    console.error('GAGAL menjalankan test:', e.message);
  } finally {
    server.kill();
  }
})();
