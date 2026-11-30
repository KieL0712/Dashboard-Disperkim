/* ============================================================
   MODE DEMO: Sistem Dokumen Dinas
   Mencegat fetch ke api/* lalu menjawab dari data contoh yang
   dibuat di browser. Tidak ada server, Google Drive, atau data
   dinas yang asli. Nama berkas memakai kode pegawai (P01, P02)
   sebagai pengganti nama orang. Perubahan (unggah, hapus, ubah
   nama, pengguna) disimpan di sessionStorage tab ini saja.
   ============================================================ */
(function () {
  'use strict';

  const KUNCI   = 'sdd-demo-v1';
  const SANDI   = 'demo123';
  const KINI    = new Date();
  const Y       = KINI.getFullYear();
  const BIDANG  = ['SEKRETARIAT', 'CIPTA KARYA', 'PERUMAHAN', 'BINA KONSTRUKSI', 'UPT PALD'];
  const JENIS   = ['Laporan Kinerja', 'Pakta Integritas', 'Perjanjian Kinerja', 'SOP'];
  const TAHUN   = [String(Y - 2), String(Y - 1), String(Y)];
  const KODE    = { 'SEKRETARIAT': 'SEK', 'CIPTA KARYA': 'CK', 'PERUMAHAN': 'PRM', 'BINA KONSTRUKSI': 'BK', 'UPT PALD': 'PALD' };
  const OPERATOR = {
    'SEKRETARIAT':     ['op_sekretariat', 'Operator Sekretariat'],
    'CIPTA KARYA':     ['op_ciptakarya', 'Operator Cipta Karya'],
    'PERUMAHAN':       ['op_perumahan', 'Operator Perumahan'],
    'BINA KONSTRUKSI': ['op_binakonstruksi', 'Operator Bina Konstruksi'],
    'UPT PALD':        ['op_uptpald', 'Operator UPT PALD'],
  };
  // Kuota per jenis [LK, PI, PK, SOP]; SOP 0 = tanpa target
  const KUOTA = {
    'SEKRETARIAT': [21, 24, 24, 0], 'CIPTA KARYA': [19, 19, 19, 0], 'PERUMAHAN': [12, 12, 12, 0],
    'BINA KONSTRUKSI': [7, 7, 7, 0], 'UPT PALD': [9, 9, 9, 0],
  };
  // Jumlah laporan contoh yang sudah masuk per tahun
  const ISI = {
    [Y]: {
      'SEKRETARIAT': [21, 18, 24, 1], 'CIPTA KARYA': [10, 19, 6, 0], 'PERUMAHAN': [12, 7, 3, 2],
      'BINA KONSTRUKSI': [4, 0, 0, 0], 'UPT PALD': [9, 9, 5, 0],
    },
    [Y - 1]: {
      'SEKRETARIAT': [21, 24, 24, 2], 'CIPTA KARYA': [19, 19, 19, 0], 'PERUMAHAN': [12, 12, 11, 0],
      'BINA KONSTRUKSI': [7, 7, 7, 1], 'UPT PALD': [9, 9, 9, 0],
    },
  };
  const BERKAS_UMUM = {
    'SEKRETARIAT':     ['Rekap Kepegawaian {y}.xlsx', 'Surat Edaran Jam Kerja {y}.pdf', 'Renstra Disperkim 2025-2029.pdf'],
    'CIPTA KARYA':     ['Daftar Paket Pekerjaan {y}.xlsx', 'Laporan Progres Fisik {y}.pdf'],
    'PERUMAHAN':       ['Data Dasar Perumahan {y}.xlsx', 'SK Penerima Bantuan Rumah {y}.pdf'],
    'BINA KONSTRUKSI': ['Daftar Tenaga Ahli Bersertifikat {y}.xlsx'],
    'UPT PALD':        ['Rekap Utilisasi IPAL Komunal {y}.xlsx', 'Jadwal Penyedotan Lumpur Tinja {y}.pdf'],
  };
  const SUB_BIDANG = {
    'PERUMAHAN': { nama: 'Rumah Swadaya', berkas: ['Verifikasi Calon Penerima {y}.xlsx', 'Foto Survei Lapangan {y}.jpg'] },
    'UPT PALD':  { nama: 'IPAL Komunal', berkas: ['Logbook Operasional IPAL {y}.xlsx'] },
  };
  const TOPIK_SOP = ['Pelayanan Arsip', 'Pengelolaan Aset', 'Verifikasi Lapangan', 'Penyusunan Laporan'];

  // ── Pembangkit acak tetap (hasil sama di setiap kunjungan) ──
  function acak(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ukuran(b) {
    if (!b) return '-';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }

  function mime(nama) {
    const e = nama.split('.').pop().toLowerCase();
    return {
      pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    }[e] || 'application/octet-stream';
  }

  let nomor = 0;
  function idBaru() { nomor += 1; return 'demo' + Date.now().toString(36) + nomor.toString(36); }

  // Waktu unggah contoh: tahun berjalan tersebar sampai hari ini,
  // tahun lalu tersebar sepanjang tahun.
  function waktu(r, tahun) {
    const awal = new Date(tahun, 0, 6).getTime();
    const akhir = tahun === Y ? KINI.getTime() - 3600e3 : new Date(tahun, 11, 20).getTime();
    return new Date(awal + Math.pow(r(), 0.8) * (akhir - awal)).toISOString();
  }

  function berkas(r, nama, extra) {
    const t = extra.createdTime;
    const size = Math.round(80e3 + r() * 2.4e6);
    return Object.assign({ id: idBaru(), name: nama, sizeRaw: size, mimeType: mime(nama), modifiedTime: t }, extra);
  }

  function pengunggah(r, bidang) {
    return r() < 0.7
      ? { uploadedBy: OPERATOR[bidang][1], uploadedUser: OPERATOR[bidang][0], uploadedRole: 'operator' }
      : { uploadedBy: 'Administrator', uploadedUser: 'admin', uploadedRole: 'admin' };
  }

  function dataAwal() {
    const r = acak(20260512);
    const laporan = [];
    const dokumen = [];

    [Y - 1, Y].forEach(th => {
      BIDANG.forEach(b => {
        JENIS.forEach((j, ji) => {
          const n = ISI[th][b][ji];
          for (let i = 1; i <= n; i++) {
            const p = 'P' + String(i).padStart(2, '0');
            const nama = j === 'Laporan Kinerja' ? `LAPKIN_${th}_${KODE[b]}_${p}.pdf`
              : j === 'Pakta Integritas' ? `PAKTA_INTEGRITAS_${th}_${KODE[b]}_${p}.pdf`
              : j === 'Perjanjian Kinerja' ? `PERJANJIAN_KINERJA_${th}_${KODE[b]}_${p}.pdf`
              : `SOP_${TOPIK_SOP[(i - 1) % TOPIK_SOP.length].replace(/ /g, '_')}_${KODE[b]}.pdf`;
            laporan.push(berkas(r, nama, Object.assign({
              bidang: b, tahun: String(th), jenis: j, createdTime: waktu(r, th),
            }, pengunggah(r, b))));
          }
        });
        BERKAS_UMUM[b].forEach(pola => {
          dokumen.push(berkas(r, pola.replace('{y}', th), Object.assign({
            bidang: b, tahun: String(th), subBidang: null, createdTime: waktu(r, th),
          }, pengunggah(r, b))));
        });
        const sb = SUB_BIDANG[b];
        if (sb) {
          sb.berkas.forEach(pola => {
            dokumen.push(berkas(r, pola.replace('{y}', th), Object.assign({
              bidang: b, tahun: String(th), subBidang: sb.nama, createdTime: waktu(r, th),
            }, pengunggah(r, b))));
          });
        }
      });
    });

    // Beberapa unggahan dalam dua minggu terakhir supaya feed terasa hidup
    const baru = laporan.filter(f => f.tahun === String(Y)).sort(() => r() - 0.5).slice(0, 6);
    baru.forEach((f, i) => {
      f.createdTime = f.modifiedTime = new Date(KINI.getTime() - (i * 2.3 + 0.2) * 86400e3).toISOString();
    });

    const users = { admin: { password: SANDI, role: 'admin', namaLengkap: 'Administrator', bidang: null, active: true } };
    BIDANG.forEach(b => {
      users[OPERATOR[b][0]] = { password: SANDI, role: 'operator', namaLengkap: OPERATOR[b][1], bidang: b, active: true };
    });

    const subBidang = {};
    Object.entries(SUB_BIDANG).forEach(([b, sb]) => {
      subBidang[b] = { [String(Y - 1)]: [sb.nama], [String(Y)]: [sb.nama] };
    });

    const kuotaJenisBidang = {};
    const jenisBidang = {};
    BIDANG.forEach(b => {
      kuotaJenisBidang[b] = {};
      JENIS.forEach((j, ji) => { kuotaJenisBidang[b][j] = KUOTA[b][ji]; });
      jenisBidang[b] = JENIS.slice();
    });

    const settings = {
      tahunAktif: TAHUN.slice(),
      bidang: BIDANG.slice(),
      jenisLaporan: JENIS.slice(),
      kuotaBidang: { 'SEKRETARIAT': 24, 'CIPTA KARYA': 19, 'PERUMAHAN': 12, 'BINA KONSTRUKSI': 7, 'UPT PALD': 9 },
      kuotaJenis: Object.fromEntries(JENIS.map(j => [j, null])),
      jenisBidang, kuotaJenisBidang, subBidang, perTahun: {},
    };

    const semua = laporan.concat(dokumen).sort((a, b) => b.createdTime.localeCompare(a.createdTime));
    const audit = semua.slice(0, 40).map(f => ({
      id: idBaru(), timestamp: f.createdTime, action: 'UPLOAD',
      username: f.uploadedUser, namaLengkap: f.uploadedBy, role: f.uploadedRole,
      bidang: f.uploadedRole === 'operator' ? f.bidang : null, ip: 'demo',
      count: 1, files: [f.name], tahun: f.tahun, ...(f.jenis ? { jenis: f.jenis } : {}),
    }));

    return { laporan, dokumen, users, settings, audit };
  }

  // ── Penyimpanan sesi ──
  let sesi;
  function muat() {
    try { sesi = JSON.parse(sessionStorage.getItem(KUNCI) || 'null'); } catch { sesi = null; }
    if (!sesi || sesi.tahun !== Y) sesi = { tahun: Y, user: null, data: dataAwal() };
  }
  function simpan() {
    try { sessionStorage.setItem(KUNCI, JSON.stringify(sesi)); } catch { /* penuh atau diblokir */ }
  }
  muat();

  window.SDD_DEMO = {
    reset() { sessionStorage.removeItem(KUNCI); muat(); simpan(); },
    get user() { return sesi.user; },
    akun: { admin: 'admin', operator: 'op_perumahan', sandi: SANDI },
  };

  // ── Bantu ──
  const D = () => sesi.data;
  const S = () => sesi.data.settings;

  function cfgTahun(t) {
    const pt = (S().perTahun && S().perTahun[t]) || {};
    return {
      jenisLaporan: Array.isArray(pt.jenisLaporan) ? pt.jenisLaporan : S().jenisLaporan,
      jenisBidang: pt.jenisBidang || S().jenisBidang,
      kuotaJenisBidang: pt.kuotaJenisBidang || S().kuotaJenisBidang,
    };
  }
  function kuotaEfektif(b, j, t) {
    const v = cfgTahun(t).kuotaJenisBidang?.[b]?.[j];
    if (v !== undefined && v !== null) return v;
    return S().kuotaBidang[b] || 0;
  }
  function jenisAktif(b, t) {
    const c = cfgTahun(t);
    return (c.jenisBidang?.[b]?.length > 0) ? c.jenisBidang[b] : c.jenisLaporan;
  }

  function publik(f) {
    return {
      id: f.id, name: f.name, size: ukuran(f.sizeRaw), sizeRaw: f.sizeRaw, mimeType: f.mimeType,
      createdTime: f.createdTime, modifiedTime: f.modifiedTime,
      webViewLink: 'demo/berkas.html?nama=' + encodeURIComponent(f.name),
      ...(f.subBidang !== undefined && !f.jenis ? { subBidang: f.subBidang } : {}),
    };
  }

  function catat(action, detail) {
    const u = sesi.user || {};
    D().audit.unshift(Object.assign({
      id: idBaru(), timestamp: new Date().toISOString(), action,
      username: u.username || detail?.username || '-', namaLengkap: u.namaLengkap || '-',
      role: u.role || '-', bidang: u.bidang || null, ip: 'demo',
    }, detail));
    D().audit = D().audit.slice(0, 500);
  }

  function json(status, body) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }
  const ok   = body => json(200, body);
  const salah = (status, error) => json(status, { error });

  function bolehUnggah(b) {
    const u = sesi.user;
    return u && (u.role === 'admin' || u.bidang === b);
  }

  // ── Rute ──
  async function jawab(method, path, q, body) {
    const u = sesi.user;

    if (path === 'login' && method === 'POST') {
      const uname = String(body.username || '').toLowerCase();
      const akun = D().users[uname];
      if (akun && akun.password === body.password && akun.active !== false) {
        sesi.user = { username: uname, role: akun.role, namaLengkap: akun.namaLengkap, bidang: akun.bidang };
        catat('LOGIN', { username: uname });
        simpan();
        return ok({ success: true, role: akun.role, namaLengkap: akun.namaLengkap, bidang: akun.bidang });
      }
      if (akun && akun.active === false) return salah(403, 'Akun ini telah dinonaktifkan oleh admin');
      return salah(401, `Username atau password salah. Di demo, semua akun memakai sandi ${SANDI}.`);
    }

    if (!u) return salah(401, 'Belum login');
    const admin = u.role === 'admin';
    const scopeB = admin || !u.bidang ? BIDANG : [u.bidang];

    if (path === 'logout') { catat('LOGOUT'); sesi.user = null; simpan(); return ok({ success: true }); }
    if (path === 'me' && method === 'GET') return ok(u);
    if (path === 'config') return ok({ bidang: S().bidang, tahun: S().tahunAktif });

    if (path === 'settings' && method === 'GET') {
      const base = { subBidang: S().subBidang, bidang: S().bidang, tahunAktif: S().tahunAktif };
      if (admin) {
        Object.assign(base, {
          jenisLaporan: S().jenisLaporan, kuotaBidang: S().kuotaBidang, kuotaJenis: S().kuotaJenis,
          jenisBidang: S().jenisBidang, kuotaJenisBidang: S().kuotaJenisBidang,
          tahunPool: Array.from({ length: 6 }, (_, i) => String(Y - 3 + i)), perTahun: S().perTahun,
        });
      }
      return ok(base);
    }
    if (path === 'settings' && method === 'PUT') {
      if (!admin) return salah(403, 'Hanya admin');
      ['tahunAktif', 'jenisLaporan', 'kuotaBidang', 'kuotaJenis', 'jenisBidang', 'kuotaJenisBidang', 'perTahun']
        .forEach(k => { if (body[k] !== undefined) S()[k] = body[k]; });
      catat('SETTINGS_UPDATE', {});
      simpan();
      return ok({ success: true, settings: S() });
    }

    if (path === 'laporan/config') {
      const t = q.get('tahun');
      const c = t ? cfgTahun(t) : { jenisLaporan: S().jenisLaporan, jenisBidang: S().jenisBidang, kuotaJenisBidang: S().kuotaJenisBidang };
      return ok({ jenisLaporan: c.jenisLaporan, quota: S().kuotaBidang, kuotaJenis: S().kuotaJenis,
        jenisBidang: c.jenisBidang, kuotaJenisBidang: c.kuotaJenisBidang });
    }

    if (path === 'laporan/stats') {
      const t = q.get('tahun');
      const tahunList = t ? [t] : S().tahunAktif;
      const stats = {};
      BIDANG.forEach(b => {
        stats[b] = {};
        const jenis = new Set(); tahunList.forEach(th => cfgTahun(th).jenisLaporan.forEach(j => jenis.add(j)));
        jenis.forEach(j => {
          stats[b][j] = D().laporan.filter(f => f.bidang === b && f.jenis === j && tahunList.includes(f.tahun)).length;
        });
      });
      return ok({ stats });
    }

    if (path === 'stats') {
      const t = String(Y);
      let totalKuota = 0, totalLaporan = 0;
      scopeB.forEach(b => jenisAktif(b, t).forEach(j => {
        const k = kuotaEfektif(b, j, t);
        totalKuota += k;
        totalLaporan += D().laporan.filter(f => f.bidang === b && f.jenis === j && f.tahun === t).length;
      }));
      const dok = D().dokumen.filter(f => scopeB.includes(f.bidang));
      const lapIni = D().laporan.filter(f => scopeB.includes(f.bidang) && f.tahun === t);
      const bulanIni = f => { const d = new Date(f.createdTime); return d.getFullYear() === Y && d.getMonth() === KINI.getMonth(); };
      const terakhir = dok.concat(lapIni).map(f => f.modifiedTime).sort().pop() || null;
      return ok({
        totalDokumen: dok.length, totalLaporan, totalKuota,
        progressPercent: totalKuota ? Math.min(100, Math.round(totalLaporan / totalKuota * 100)) : 0,
        progressYear: t, uploadBulanIni: dok.filter(bulanIni).length + lapIni.filter(bulanIni).length,
        lastUpload: terakhir, scope: admin ? 'all' : u.bidang,
      });
    }

    if (path === 'reminders') {
      const t = String(Y);
      const akhir = new Date(Y, 11, 31, 23, 59, 59);
      const daysLeft = Math.max(0, Math.ceil((akhir - KINI) / 86400000));
      let totalMissing = 0, totalQuota = 0, totalUploaded = 0;
      const reminders = [];
      scopeB.forEach(b => jenisAktif(b, t).forEach(j => {
        const quota = kuotaEfektif(b, j, t);
        if (!quota) return;
        const up = D().laporan.filter(f => f.bidang === b && f.jenis === j && f.tahun === t).length;
        totalQuota += quota; totalUploaded += up;
        if (up < quota) { totalMissing += quota - up; reminders.push({ bidang: b, jenis: j, uploaded: up, quota, missing: quota - up }); }
      }));
      const level = totalMissing === 0 ? 'done' : daysLeft <= 30 ? 'urgent' : daysLeft <= 90 ? 'warn' : 'info';
      return ok({ reminders, summary: { tahun: t, daysLeft, level, totalMissing, totalQuota, totalUploaded, scope: admin ? 'all' : u.bidang } });
    }

    if (path === 'activity') {
      const limit = Math.min(parseInt(q.get('limit'), 10) || 10, 30);
      const items = D().laporan.map(f => ({ f, category: 'laporan' }))
        .concat(D().dokumen.map(f => ({ f, category: 'dokumen' })))
        .sort((a, b) => b.f.createdTime.localeCompare(a.f.createdTime))
        .slice(0, limit)
        .map(({ f, category }) => Object.assign(publik(f), {
          category, bidang: f.bidang, tahun: f.tahun, jenis: f.jenis || null,
          uploadedBy: f.uploadedBy, uploadedRole: f.uploadedRole,
        }));
      return ok({ items });
    }

    if (path === 'upload-bulanan') {
      const t = /^\d{4}$/.test(q.get('tahun') || '') ? q.get('tahun') : String(Y);
      const perBidang = Object.fromEntries(BIDANG.map(b => [b, Array(12).fill(0)]));
      const total = Array(12).fill(0);
      D().laporan.concat(D().dokumen).forEach(f => {
        const d = new Date(f.createdTime);
        if (String(d.getFullYear()) !== t) return;
        total[d.getMonth()]++;
        if (perBidang[f.bidang]) perBidang[f.bidang][d.getMonth()]++;
      });
      return ok({ tahun: t, perBidang, total });
    }

    // ── Sub bidang ──
    if (path === 'sub-bidang') {
      const b = method === 'GET' ? q.get('bidang') : body.bidang;
      const t = method === 'GET' ? q.get('tahun') : body.tahun;
      if (!b || !t) return salah(400, 'Bidang dan tahun diperlukan');
      const daftar = (S().subBidang[b] = S().subBidang[b] || {});
      daftar[t] = daftar[t] || [];
      if (method === 'GET') return ok({ bidang: b, tahun: t, subBidang: daftar[t] });
      if (!admin && u.bidang !== b) return salah(403, 'Anda hanya dapat mengelola sub bidang milik bidang Anda');
      const nama = String(body.nama || '').trim();
      if (method === 'POST') {
        if (nama.length < 2) return salah(400, 'Nama sub bidang minimal 2 karakter');
        if (daftar[t].some(s => s.toLowerCase() === nama.toLowerCase())) return salah(409, `Sub bidang "${nama}" sudah ada di tahun ${t}`);
        daftar[t].push(nama); catat('TAMBAH_SUB_BIDANG', { bidang: b, tahun: t, nama }); simpan();
        return ok({ success: true, bidang: b, tahun: t, subBidang: daftar[t] });
      }
      if (method === 'DELETE') {
        daftar[t] = daftar[t].filter(s => s !== nama);
        D().dokumen = D().dokumen.filter(f => !(f.bidang === b && f.tahun === t && f.subBidang === nama));
        catat('HAPUS_SUB_BIDANG', { bidang: b, tahun: t, nama }); simpan();
        return ok({ success: true, bidang: b, tahun: t, subBidang: daftar[t] });
      }
    }
    if (path === 'sub-bidang/rename' && method === 'PUT') {
      const { bidang: b, namaLama, namaBaru, tahun: t } = body;
      if (!admin && u.bidang !== b) return salah(403, 'Anda hanya dapat mengelola sub bidang milik bidang Anda');
      const daftar = S().subBidang[b]?.[t] || [];
      const i = daftar.indexOf(namaLama);
      if (i < 0) return salah(404, `Sub bidang "${namaLama}" tidak ditemukan`);
      daftar[i] = String(namaBaru).trim();
      D().dokumen.forEach(f => { if (f.bidang === b && f.tahun === t && f.subBidang === namaLama) f.subBidang = daftar[i]; });
      simpan();
      return ok({ success: true, bidang: b, tahun: t, subBidang: daftar });
    }

    // ── Dokumen ──
    if (path === 'files' && method === 'GET') {
      const b = q.get('bidang'), t = q.get('tahun'), sb = q.get('subBidang');
      if (!BIDANG.includes(b)) return salah(400, 'Bidang tidak valid');
      let files = D().dokumen.filter(f => f.bidang === b && f.tahun === t);
      if (!sb || sb === '__root__') files = files.filter(f => !f.subBidang);
      else if (sb !== '__all__') files = files.filter(f => f.subBidang === sb);
      files.sort((a, c) => c.modifiedTime.localeCompare(a.modifiedTime));
      return ok({ files: files.map(publik), folderId: 'demo', subBidangList: S().subBidang[b]?.[t] || [] });
    }
    if (path === 'search' || path === 'laporan/search') {
      const kata = String(q.get('q') || '').trim().toLowerCase();
      if (kata.length < 2) return salah(400, 'Query minimal 2 karakter');
      const sumber = path === 'search' ? D().dokumen.filter(f => !f.subBidang) : D().laporan;
      const results = sumber.filter(f => f.name.toLowerCase().includes(kata))
        .map(f => Object.assign(publik(f), { bidang: f.bidang, tahun: f.tahun, ...(f.jenis ? { jenis: f.jenis } : {}) }))
        .sort((a, c) => a.name.localeCompare(c.name));
      return ok({ results, total: results.length });
    }

    // ── Laporan ──
    if (path === 'laporan/files' && method === 'GET') {
      const b = q.get('bidang'), t = q.get('tahun'), j = q.get('jenis');
      if (!BIDANG.includes(b)) return salah(400, 'Bidang tidak valid');
      const files = D().laporan.filter(f => f.bidang === b && f.tahun === t && f.jenis === j)
        .sort((a, c) => c.modifiedTime.localeCompare(a.modifiedTime)).map(publik);
      return ok({ files, folderId: 'demo' });
    }

    // ── Unggah ──
    if ((path === 'upload' || path === 'laporan/upload') && method === 'POST') {
      const fd = body instanceof FormData ? body : new FormData();
      const b = fd.get('bidang'), t = fd.get('tahun');
      if (!bolehUnggah(b)) return salah(403, `Akun Anda hanya dapat mengupload ke bidang ${u.bidang}`);
      const files = fd.getAll('files').filter(f => f && typeof f === 'object');
      if (!files.length) return salah(400, 'Tidak ada file');
      let ganti = {};
      try { ganti = JSON.parse(fd.get('replaceMap') || 'null') || {}; } catch { ganti = {}; }
      const laporan = path === 'laporan/upload';
      const daftar = laporan ? D().laporan : D().dokumen;
      const waktuKini = new Date().toISOString();
      const hasil = [], diganti = [];
      files.forEach(file => {
        const lama = ganti[file.name] && daftar.find(f => f.id === ganti[file.name]);
        if (lama) {
          Object.assign(lama, { sizeRaw: file.size, modifiedTime: waktuKini });
          diganti.push(file.name); hasil.push(publik(lama));
          return;
        }
        const baru = {
          id: idBaru(), name: file.name, sizeRaw: file.size, mimeType: file.type || mime(file.name),
          createdTime: waktuKini, modifiedTime: waktuKini, bidang: b, tahun: t,
          uploadedBy: u.namaLengkap, uploadedUser: u.username, uploadedRole: u.role,
        };
        if (laporan) baru.jenis = fd.get('jenis'); else baru.subBidang = fd.get('subBidang') || null;
        daftar.push(baru); hasil.push(publik(baru));
      });
      catat(diganti.length ? 'UPLOAD_REPLACE' : 'UPLOAD', {
        bidang: b, tahun: t, ...(laporan ? { jenis: fd.get('jenis') } : {}),
        count: hasil.length, files: hasil.map(f => f.name), replaced: diganti,
      });
      simpan();
      const message = diganti.length ? `${hasil.length} file diunggah (${diganti.length} diganti)` : `${hasil.length} file berhasil diunggah`;
      return ok({ success: true, message, files: hasil, replaced: diganti });
    }

    // ── Hapus, ubah nama, pindah ──
    const m = path.match(/^(laporan\/)?files\/([^/]+)(?:\/(rename|move))?$/);
    if (m) {
      const laporan = !!m[1];
      const daftar = laporan ? D().laporan : D().dokumen;
      const f = daftar.find(x => x.id === decodeURIComponent(m[2]));
      if (!f) return salah(404, 'File tidak ditemukan');
      if (!m[3] && method === 'DELETE') {
        if (!admin) return salah(403, 'Hanya admin yang dapat menghapus file');
        daftar.splice(daftar.indexOf(f), 1);
        catat(laporan ? 'LAPORAN_DELETE' : 'DELETE', { fileName: f.name, bidang: f.bidang, tahun: f.tahun });
        simpan();
        return ok({ success: true, message: 'File berhasil dihapus' });
      }
      if (m[3] === 'rename' && method === 'PATCH') {
        if (!bolehUnggah(f.bidang)) return salah(403, `Anda hanya dapat mengubah nama file di bidang ${u.bidang}`);
        const baru = String(body.newName || '').trim();
        if (!baru) return salah(400, 'Nama baru diperlukan');
        catat('RENAME', { oldName: f.name, newName: baru, bidang: f.bidang });
        f.name = baru; f.modifiedTime = new Date().toISOString(); simpan();
        return ok({ success: true, message: 'Nama file berhasil diubah' });
      }
      if (m[3] === 'move' && method === 'PATCH') {
        if (!admin) return salah(403, 'Hanya admin yang dapat memindahkan file');
        if (!BIDANG.includes(body.targetBidang)) return salah(400, 'Bidang tujuan tidak valid');
        f.bidang = body.targetBidang; f.tahun = body.targetTahun;
        if (laporan) f.jenis = body.targetJenis; else f.subBidang = null;
        catat('MOVE', { fileName: f.name, targetBidang: f.bidang, targetTahun: f.tahun });
        simpan();
        const tujuan = laporan ? `${f.bidang} / ${f.tahun} / ${f.jenis}` : `${f.bidang} / ${f.tahun}`;
        return ok({ success: true, message: `File berhasil dipindahkan ke ${tujuan}` });
      }
    }

    if (path === 'dedup' && method === 'POST') {
      const { bidang: b, tahun: t, jenis: j } = body;
      if (!bolehUnggah(b)) return salah(403, `Akun Anda hanya dapat mengelola bidang ${u.bidang}`);
      const lihat = new Set(); let hapus = 0;
      D().laporan = D().laporan
        .sort((a, c) => c.modifiedTime.localeCompare(a.modifiedTime))
        .filter(f => {
          if (f.bidang !== b || f.tahun !== t || f.jenis !== j) return true;
          if (lihat.has(f.name)) { hapus++; return false; }
          lihat.add(f.name); return true;
        });
      catat('DEDUP', { bidang: b, tahun: t, jenis: j, deleted: hapus }); simpan();
      return ok({ success: true, deleted: hapus, message: `${hapus} file duplikat dihapus` });
    }

    if (path === 'laporan/rekap-pdf') {
      return salah(501, 'Rekap PDF dibuat oleh server (pdfkit), jadi tidak tersedia di demo statis ini.');
    }

    // ── Audit & pengguna (admin) ──
    if (path === 'audit') {
      if (!admin) return salah(403, 'Hanya admin');
      const limit = Math.min(parseInt(q.get('limit'), 10) || 100, 500);
      const offset = parseInt(q.get('offset'), 10) || 0;
      let items = D().audit;
      if (q.get('action')) items = items.filter(e => e.action === q.get('action'));
      if (q.get('user')) items = items.filter(e => e.username === q.get('user'));
      if (q.get('from')) items = items.filter(e => e.timestamp >= q.get('from'));
      if (q.get('to')) items = items.filter(e => e.timestamp <= q.get('to') + 'T23:59:59.999Z');
      return ok({
        items: items.slice(offset, offset + limit), total: items.length, offset, limit,
        actions: [...new Set(D().audit.map(e => e.action))].sort(),
        usernames: [...new Set(D().audit.map(e => e.username))].sort(),
      });
    }

    const aman = (un, x) => ({ username: un, role: x.role, namaLengkap: x.namaLengkap, bidang: x.bidang, active: x.active !== false, hasPassword: true });
    if (path === 'users' && method === 'GET') {
      if (!admin) return salah(403, 'Hanya admin');
      const users = Object.entries(D().users).map(([un, x]) => aman(un, x))
        .sort((a, c) => (a.role !== c.role ? (a.role === 'admin' ? -1 : 1) : a.username.localeCompare(c.username)));
      return ok({ users });
    }
    if (path === 'users' && method === 'POST') {
      if (!admin) return salah(403, 'Hanya admin');
      const un = String(body.username || '').toLowerCase();
      if (!/^[a-z0-9_]{3,}$/.test(un)) return salah(400, 'Username minimal 3 karakter, hanya huruf kecil/angka/underscore');
      if (D().users[un]) return salah(400, 'Username sudah dipakai');
      if (!body.password || body.password.length < 6) return salah(400, 'Password minimal 6 karakter');
      if (!['admin', 'operator'].includes(body.role)) return salah(400, 'Role harus admin atau operator');
      if (body.role === 'operator' && !BIDANG.includes(body.bidang)) return salah(400, 'Bidang tidak valid untuk operator');
      if (!String(body.namaLengkap || '').trim()) return salah(400, 'Nama lengkap wajib diisi');
      D().users[un] = { password: body.password, role: body.role, namaLengkap: body.namaLengkap.trim(),
        bidang: body.role === 'operator' ? body.bidang : null, active: true };
      catat('USER_CREATE', { targetUsername: un }); simpan();
      return ok({ success: true, user: aman(un, D().users[un]) });
    }
    const mu = path.match(/^users\/([^/]+)(\/password)?$/);
    if (mu) {
      if (!admin) return salah(403, 'Hanya admin');
      const un = decodeURIComponent(mu[1]).toLowerCase();
      const x = D().users[un];
      if (!x) return salah(404, 'User tidak ditemukan');
      if (mu[2] && method === 'PATCH') {
        if (!body.newPassword || body.newPassword.length < 6) return salah(400, 'Password minimal 6 karakter');
        x.password = body.newPassword; catat('PASSWORD_RESET', { targetUsername: un }); simpan();
        return ok({ success: true });
      }
      if (method === 'PATCH') {
        if (un === 'admin' && (body.active === false || body.role === 'operator')) return salah(400, 'Akun admin bawaan tidak bisa dinonaktifkan atau diturunkan');
        ['namaLengkap', 'bidang', 'active', 'role'].forEach(k => { if (body[k] !== undefined) x[k] = body[k]; });
        catat('USER_UPDATE', { targetUsername: un }); simpan();
        return ok({ success: true, user: aman(un, x) });
      }
      if (method === 'DELETE') {
        if (un === 'admin') return salah(400, 'User admin default tidak bisa dihapus');
        if (un === u.username) return salah(400, 'Tidak bisa menghapus akun sendiri');
        delete D().users[un]; catat('USER_DELETE', { targetUsername: un }); simpan();
        return ok({ success: true });
      }
    }
    if (path === 'me/password' && method === 'POST') {
      const x = D().users[u.username];
      if (!x || x.password !== body.currentPassword) return salah(400, 'Password saat ini salah');
      if (!body.newPassword || body.newPassword.length < 6) return salah(400, 'Password baru minimal 6 karakter');
      x.password = body.newPassword; catat('PASSWORD_CHANGE'); simpan();
      return ok({ success: true });
    }

    return salah(404, 'Fitur ini tidak tersedia di demo');
  }

  // ── Pasang pencegat fetch ──
  const fetchAsli = window.fetch.bind(window);
  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const i = url.pathname.indexOf('/api/');
    if (url.origin !== location.origin || i < 0) return fetchAsli(input, init);
    const path = url.pathname.slice(i + 5).replace(/\/$/, '');
    const method = (init.method || 'GET').toUpperCase();
    let body = init.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    if (!body) body = {};
    await new Promise(r => setTimeout(r, 120 + Math.random() * 180));   // jeda jaringan kecil
    try {
      return await jawab(method, path, url.searchParams, body);
    } catch (err) {
      console.error('[demo]', err);
      return salah(500, 'Galat di data demo: ' + err.message);
    }
  };
})();
