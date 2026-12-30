'use strict';
/* Sinkronisasi lewat Firebase.
   localStorage tetap jadi salinan kerja di perangkat ini. Perubahan yang belum sampai ke
   server dicatat di DIRTY_KEY, jadi tidak hilang walau sedang offline atau halaman ditutup. */
(() => {
  if (!FIREBASE_CONFIG || !location.protocol.startsWith('http')) return;
  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const OWNER_KEY = 'catatan-keuangan-akun-v1', DIRTY_KEY = 'catatan-keuangan-tertunda-v1';
  const BUDGETS = '@anggaran', MERGE_BUDGETS = '@anggaran-gabung';
  let fb, auth, db, user = null, stops = [], problem = '', ready = false, seeded = false;
  let remoteItems = null, remoteBudgets = null; // isi terakhir dari server
  const sending = new Map();

  const readJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
  const getDirty = () => readJson(DIRTY_KEY, {});
  const setDirty = d => { try { localStorage.setItem(DIRTY_KEY, JSON.stringify(d)); } catch {} };
  const mark = ids => {
    const d = getDirty();
    ids.forEach(id => { d[id] = Date.now() + '-' + Math.random(); });
    setDirty(d);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const itemRef = id => fb.doc(db, 'users', user.uid, 'transactions', encodeURIComponent(id));
  const userRef = () => fb.doc(db, 'users', user.uid);

  /* ---------- Tampilan ---------- */
  function status() {
    const waiting = Object.keys(getDirty()).length;
    $('account').hidden = false;
    $('login').hidden = !!user;
    $('login').disabled = !ready;
    $('logout').hidden = !user;
    $('syncText').textContent = !user ? (problem || (localStorage.getItem(OWNER_KEY) ? 'Masuk lagi untuk sinkron' : ''))
      : problem || (!navigator.onLine ? 'Offline, disinkronkan nanti' : waiting || !seeded ? 'Menyinkronkan…' : 'Tersinkron');
    $('syncText').title = user?.email || '';
    $('storageNote').textContent = user
      ? `Catatan tersimpan di akun ${user.email} dan sama di semua perangkat yang masuk dengan akun itu.`
      : 'Data tersimpan di browser ini saja. Masuk dengan Google supaya sama di HP dan laptop.';
  }

  /* ---------- Kirim ---------- */
  function push() {
    if (!user) return;
    for (const [id, version] of Object.entries(getDirty())) {
      if (sending.get(id) === version) continue;
      sending.set(id, version);
      const item = items.find(t => t.id === id);
      const write = id === BUDGETS ? fb.setDoc(userRef(), { budgets })
        : id === MERGE_BUDGETS ? fb.setDoc(userRef(), { budgets }, { merge: true })
        : item ? fb.setDoc(itemRef(id), item) : fb.deleteDoc(itemRef(id));
      write.then(() => {
        const d = getDirty();
        if (d[id] === version) { delete d[id]; setDirty(d); }
        problem = '';
        apply();
      }, fail).finally(() => {
        if (sending.get(id) === version) sending.delete(id);
        status();
      });
    }
    status();
  }
  function fail(err) {
    console.error(err);
    problem = err?.code === 'permission-denied' ? 'Gagal sinkron: akses ditolak'
      : err?.code === 'resource-exhausted' ? 'Gagal sinkron: kuota harian habis' : 'Gagal sinkron, muat ulang halaman';
    status();
  }

  // Dipanggil save() setiap kali pengguna mengubah sesuatu.
  onSave = (rawItems, rawBudgets) => {
    if (!localStorage.getItem(OWNER_KEY)) return;
    const parse = (raw, empty) => { try { return JSON.parse(raw) || empty; } catch { return empty; } };
    const before = new Map(parse(rawItems, []).map(clean).filter(Boolean).map(t => [t.id, t])), changed = [];
    items.forEach(t => { if (!same(before.get(t.id), t)) changed.push(t.id); before.delete(t.id); });
    changed.push(...before.keys());
    if (!same(parse(rawBudgets, {}), budgets)) changed.push(BUDGETS);
    if (changed.length) { mark(changed); push(); }
  };

  /* ---------- Terima ---------- */
  function apply() {
    if (!user) return;
    const dirty = getDirty();
    let changed = false;
    if (remoteItems) {
      const merged = [...remoteItems.filter(t => !dirty[t.id]), ...items.filter(t => dirty[t.id])];
      const sorted = list => [...list].sort((a, b) => a.id < b.id ? -1 : 1);
      if (!same(sorted(merged), sorted(items))) { items = merged; changed = true; }
    }
    if (remoteBudgets && !dirty[BUDGETS] && !dirty[MERGE_BUDGETS] && !same(remoteBudgets, budgets)) {
      budgets = remoteBudgets;
      changed = true;
    }
    if (changed) {
      if (editing && !items.some(t => t.id === editing)) resetForm();
      persist(); render();
    }
  }
  function listen() {
    // Sebelum ada jawaban server, isi cache bisa kosong dan tidak boleh menimpa catatan lokal.
    const live = { includeMetadataChanges: true };
    stops.push(fb.onSnapshot(fb.collection(db, 'users', user.uid, 'transactions'), live, snap => {
      if (snap.metadata.fromCache && !seeded) return;
      seeded = true;
      remoteItems = snap.docs.map(d => clean(d.data())).filter(Boolean);
      apply(); status();
    }, fail));
    stops.push(fb.onSnapshot(userRef(), live, snap => {
      if (snap.metadata.fromCache && !remoteBudgets) return;
      remoteBudgets = cleanBudgets(snap.data()?.budgets);
      apply();
    }, fail));
  }

  async function signedIn(next) {
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner && owner !== next.uid) {
      if (Object.keys(getDirty()).length) {
        await fb.signOut(auth);
        return toast('Ada catatan akun lain yang belum terkirim. Masuk dengan akun sebelumnya dulu.');
      }
      items = []; budgets = {}; persist(); render();
    }
    user = next;
    if (!owner) {
      // Pertama kali masuk di perangkat ini: gabungkan catatan lokal ke akun.
      mark(items.map(t => t.id));
      if (Object.keys(budgets).length) mark([MERGE_BUDGETS]);
    }
    localStorage.setItem(OWNER_KEY, next.uid);
    listen();
    push();
  }
  function stop() {
    stops.forEach(f => f());
    stops = []; user = null; seeded = false; remoteItems = remoteBudgets = null; sending.clear();
  }

  $('login').onclick = async () => {
    problem = '';
    try { await fb.signInWithPopup(auth, new fb.GoogleAuthProvider()); }
    catch (err) {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err?.code)) return;
      console.error(err);
      toast(err?.code === 'auth/popup-blocked' ? 'Izinkan pop-up di browser, lalu coba lagi'
        : err?.code === 'auth/unauthorized-domain' ? 'Alamat web ini belum diizinkan di Firebase'
        : 'Gagal masuk. Buka lewat Chrome atau Safari, lalu coba lagi.');
    }
  };
  $('logout').onclick = async () => {
    const until = Date.now() + 5000;
    push();
    while (Object.keys(getDirty()).length && Date.now() < until) await new Promise(r => setTimeout(r, 100));
    if (Object.keys(getDirty()).length) return toast('Masih ada catatan yang belum terkirim. Coba lagi saat online.');
    stop();
    await fb.signOut(auth);
    // Data sudah aman di akun; salinan di perangkat ini dibersihkan.
    [OWNER_KEY, DIRTY_KEY].forEach(k => localStorage.removeItem(k));
    items = []; budgets = {};
    persist(); resetForm(); render(); status();
    toast('Sudah keluar. Catatanmu tetap tersimpan di akun.');
  };
  addEventListener('online', () => { problem = ''; push(); status(); });
  addEventListener('offline', status);

  status();
  Promise.all(['app', 'auth', 'firestore'].map(n => import(`${SDK}firebase-${n}.js`))).then(mods => {
    fb = Object.assign({}, ...mods);
    const app = fb.initializeApp(FIREBASE_CONFIG);
    auth = fb.getAuth(app);
    db = fb.getFirestore(app);
    ready = true;
    fb.onAuthStateChanged(auth, next => {
      if (next?.uid === user?.uid && (next || !user)) return status();
      stop();
      if (next) signedIn(next).then(status, fail); else status();
    });
  }).catch(err => { console.error(err); problem = 'Sinkronisasi belum bisa dimuat'; status(); });
})();
