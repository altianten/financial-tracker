'use strict';
const KEY = 'catatan-keuangan-v1', BUDGET_KEY = 'catatan-keuangan-anggaran-v1';
const CATEGORIES = {
  out: ['Makanan & minuman', 'Transportasi', 'Belanja', 'Tagihan', 'Kesehatan', 'Hiburan', 'Pendidikan', 'Lainnya'],
  in: ['Gaji', 'Usaha', 'Bonus', 'Hadiah', 'Investasi', 'Lainnya'],
  move: ['Ambil tunai', 'Setor tunai'], // pindah uang antara rekening dan tunai
};
// Warna mengikuti nama kategori, jadi tidak berubah walau urutan atau bulannya berubah.
const color = (type, category) => {
  if (type === 'in') return 'var(--in)';
  if (type === 'move') return 'var(--ink)';
  const i = CATEGORIES.out.indexOf(category);
  return `var(--c${i >= 0 && i < 7 ? i + 1 : 0})`;
};
const $ = id => document.getElementById(id);
const form = $('form'), amount = $('amount');

/* ---------- Format ---------- */
const number = new Intl.NumberFormat('id-ID');
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
const rp = n => (n < 0 ? '−' : '') + 'Rp' + number.format(Math.abs(n));
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const parse = iso => { const [y, m, d = 1] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const shiftMonth = (key, by) => { const d = parse(key); d.setMonth(d.getMonth() + by); return isoDate(d).slice(0, 7); };
const fmtDate = (iso, opts) => parse(iso).toLocaleDateString('id-ID', opts);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function key(fill) {
  const e = el('i', 'key');
  e.style.background = fill;
  return e;
}

/* ---------- Data ---------- */
function clean(t) {
  if (!t || !CATEGORIES[t.type] || !Number.isSafeInteger(t.amount) || t.amount <= 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || isoDate(parse(t.date)) !== t.date) return null;
  const deposit = t.category === 'Setor tunai';
  return {
    id: String(t.id || crypto.randomUUID?.() || Date.now() + '-' + Math.random()),
    type: t.type, amount: t.amount, date: t.date,
    category: t.type === 'move' ? CATEGORIES.move[deposit ? 1 : 0] : String(t.category || 'Lainnya').slice(0, 60),
    // Asal uang. Catatan lama belum punya ini dan dianggap dari rekening.
    wallet: (t.type === 'move' ? deposit : t.wallet === 'cash') ? 'cash' : 'bank',
    note: String(t.note || '').slice(0, 100),
    created: Number(t.created) || 0,
  };
}
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]');
    return data.map(clean).filter(Boolean);
  } catch {
    // Simpan salinan data yang rusak supaya tidak tertimpa.
    try { localStorage.setItem(KEY + '-rusak', localStorage.getItem(KEY)); } catch {}
    warn('Data tersimpan tidak bisa dibaca. Pulihkan dari file cadangan jika ada.');
    return [];
  }
}
function cleanBudgets(raw) {
  const ok = {};
  CATEGORIES.out.forEach(n => { if (Number.isSafeInteger(raw?.[n]) && raw[n] > 0) ok[n] = raw[n]; });
  return ok;
}
function loadBudgets() {
  try { return cleanBudgets(JSON.parse(localStorage.getItem(BUDGET_KEY))); } catch { return {}; }
}
let onSave = null; // diisi sync.js
function save() {
  const before = [localStorage.getItem(KEY), localStorage.getItem(BUDGET_KEY)];
  persist();
  onSave?.(...before);
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(items)); localStorage.setItem(BUDGET_KEY, JSON.stringify(budgets)); $('alert').hidden = true; }
  catch { warn('Perubahan tidak tersimpan karena penyimpanan browser penuh atau diblokir. Unduh cadangan sebelum menutup halaman.'); }
}
function warn(text) { $('alert').textContent = text; $('alert').hidden = false; }

let items = load();
let budgets = loadBudgets();
let month = today().slice(0, 7);
let editing = null;

const sum = (list, type) => list.reduce((s, t) => s + (t.type === type ? t.amount : 0), 0);
function walletBalance(wallet) {
  return items.reduce((s, t) => {
    if (t.type === 'move') return s + (t.wallet === wallet ? -t.amount : t.amount);
    return t.wallet !== wallet ? s : s + (t.type === 'in' ? t.amount : -t.amount);
  }, 0);
}
function byCategory(list) {
  const totals = {};
  list.forEach(t => { if (t.type === 'out') totals[t.category] = (totals[t.category] || 0) + t.amount; });
  return totals;
}
const inMonth = key => items.filter(t => t.date.startsWith(key));

/* ---------- Render ---------- */
function render() {
  const current = inMonth(month), inc = sum(current, 'in'), out = sum(current, 'out');
  $('monthLabel').textContent = fmtDate(month, { month: 'long', year: 'numeric' });
  $('today').hidden = month === today().slice(0, 7);
  $('balance').textContent = rp(sum(items, 'in') - sum(items, 'out'));
  const bank = rp(walletBalance('bank')), cash = rp(walletBalance('cash'));
  $('balBank').textContent = bank;
  $('balCash').textContent = cash;
  $('wallet').options[0].text = `Rekening (${bank})`;
  $('wallet').options[1].text = `Tunai (${cash})`;
  $('sumIn').textContent = rp(inc);
  $('sumOut').textContent = rp(out);
  $('sumNet').textContent = (inc > out ? '+' : '') + rp(inc - out);
  $('sumNet').previousElementSibling.textContent = 'Selisih ' + fmtDate(month, { month: 'long' });
  renderInsights(current, inc, out);
  renderFlow();
  renderCategories(current, out);
  renderList(current);
}

function renderInsights(list, inc, out) {
  const lines = [], now = today(), isNow = month === now.slice(0, 7), name = fmtDate(month, { month: 'long' });
  const say = (text, over) => lines.push(el('li', over ? 'over' : '', text));

  // Bulan berjalan dibandingkan sampai tanggal yang sama, supaya adil.
  const prev = shiftMonth(month, -1), day = isNow ? now.slice(8) : '31';
  const upTo = key => sum(inMonth(key).filter(t => t.date.slice(8) <= day), 'out');
  const before = upTo(prev), diff = upTo(month) - before;
  if (before && month <= now.slice(0, 7)) {
    const against = isNow ? `periode yang sama di ${fmtDate(prev, { month: 'long' })}` : fmtDate(prev, { month: 'long' });
    say(diff ? `Pengeluaranmu ${rp(Math.abs(diff))} ${diff > 0 ? 'lebih banyak' : 'lebih hemat'} dari ${against}.`
      : `Pengeluaranmu sama dengan ${against}.`);
  }
  const cats = byCategory(list);
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  if (top) say(`Paling banyak untuk ${top[0]}: ${rp(top[1])}, atau ${Math.round(top[1] / out * 100)}% dari pengeluaran.`);
  if (inc && out > inc) say(`Pengeluaran melebihi pemasukan sebesar ${rp(out - inc)}.`, true);
  else if (inc) say(`Kamu menyisakan ${rp(inc - out)}, atau ${Math.floor((inc - out) / inc * 100)}% dari pemasukan.`);

  if (isNow && walletBalance('cash') < 0) say('Saldo tunai minus. Mungkin ada ambil tunai yang belum dicatat.', true);

  const names = Object.keys(budgets);
  const over = names.filter(n => (cats[n] || 0) > budgets[n]);
  if (over.length) say(`Lewat anggaran: ${over.join(', ')}.`, true);
  const left = names.reduce((s, n) => s + Math.max(0, budgets[n] - (cats[n] || 0)), 0);
  if (isNow && left) {
    const end = parse(shiftMonth(month, 1)); end.setDate(0);
    const days = end.getDate() - Number(day) + 1;
    say(`Sisa anggaran ${rp(left)}, sekitar ${rp(Math.floor(left / days))} per hari sampai akhir bulan.`);
  }
  $('insights').hidden = !list.length || !lines.length;
  $('insights').querySelector('h2').textContent = isNow ? 'Sekilas bulan ini' : 'Sekilas ' + name;
  $('insightList').replaceChildren(...lines);
}

function renderFlow() {
  hideTip();
  const data = Array.from({ length: 6 }, (_, i) => {
    const key = shiftMonth(month, i - 5), list = inMonth(key);
    return { key, in: sum(list, 'in'), out: sum(list, 'out'), cats: byCategory(list) };
  });
  const used = new Set(data.flatMap(d => Object.keys(d.cats)));
  const names = [...CATEGORIES.out.filter(n => used.delete(n)), ...used];
  $('legend').replaceChildren(...[['Pemasukan', color('in')], ...names.map(n => [n, color('out', n)])].map(([n, c]) => {
    const item = el('span');
    item.append(key(c), n);
    return item;
  }));
  const box = $('flow'), W = box.clientWidth, H = box.clientHeight;
  const max = Math.max(...data.flatMap(d => [d.in, d.out]));

  const table = $('flowTable');
  table.replaceChildren();
  const addRow = (cells, tag) => {
    const tr = table.insertRow();
    cells.forEach((c, i) => tr.append(el(i && tag !== 'th' ? 'td' : 'th', '', c)));
  };
  addRow(['Bulan', 'Pemasukan', 'Total pengeluaran', ...names], 'th');
  data.forEach(d => addRow([fmtDate(d.key, { month: 'short', year: 'numeric' }), rp(d.in), rp(d.out), ...names.map(n => rp(d.cats[n] || 0))]));
  $('legend').hidden = !max;

  if (!max) return box.replaceChildren(el('p', 'empty', 'Grafik muncul setelah ada transaksi dalam enam bulan ini.'));

  // Langkah sumbu dibulatkan ke 1, 2, atau 5 × 10^n.
  const raw = max / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find(m => m * pow >= raw) * pow);
  const top = Math.ceil(max / step) * step;
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, text) => {
    const e = document.createElementNS(ns, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  };
  const L = 58, B = H - 26, T = 10, band = (W - L) / 6, bar = Math.min(22, band * .32);
  const y = v => B - v / top * (B - T);
  const svg = s('svg', { width: W, height: H, role: 'group', 'aria-label': 'Grafik pemasukan dan pengeluaran enam bulan' });
  for (let v = 0; v <= top + step / 2; v += step) {
    svg.append(s('line', { x1: L, x2: W, y1: y(v), y2: y(v), style: `stroke:var(${v ? '--line' : '--axis'})` }),
      s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, compact.format(v)));
  }
  data.forEach((d, i) => {
    const cx = L + band * (i + .5);
    // Satu ruas batang; hanya ruas paling atas yang membulat.
    const block = (x, from, to, fill, last) => {
      const h = Math.max(1, y(from) - y(to) - (last ? 0 : 2)), r = last ? Math.min(4, h, bar / 2) : 0;
      svg.append(s('path', { style: `fill:${fill}`, d: `M${x} ${y(from)}v${r - h}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
    };
    if (d.in) block(cx - bar - 1, 0, d.in, color('in'), true);
    const parts = names.filter(n => d.cats[n]);
    let base = 0;
    parts.forEach((n, j) => block(cx + 1, base, base += d.cats[n], color('out', n), j === parts.length - 1));
    svg.append(s('text', { x: cx, y: H - 6, 'text-anchor': 'middle', class: d.key === month ? 'now' : '' }, fmtDate(d.key, { month: 'short' })));
    const title = fmtDate(d.key, { month: 'long', year: 'numeric' });
    const lines = [['Pemasukan', rp(d.in), color('in')], ['Total pengeluaran', rp(d.out)], ...parts.map(n => [n, rp(d.cats[n]), color('out', n)])];
    const hit = s('rect', { x: L + band * i, y: T, width: band, height: B - T, rx: 6, class: 'hit', tabindex: 0, role: 'img', 'aria-label': [title, ...lines.map(l => `${l[0]} ${l[1]}`)].join(', ') });
    bindTip(hit, title, lines);
    svg.append(hit);
  });
  box.replaceChildren(svg);
}

function renderCategories(list, total) {
  const box = $('cats');
  const totals = byCategory(list), hasBudget = Object.keys(budgets).length > 0;
  Object.keys(budgets).forEach(n => { totals[n] ||= 0; });
  const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return box.replaceChildren(el('p', 'empty', 'Belum ada pengeluaran di bulan ini.'));
  box.replaceChildren(...rows.map(([name, value]) => {
    const row = el('div', 'cat'), head = el('div'), label = el('span'), wrap = el('span', 'bar'), bar = el('i'), limit = budgets[name];
    label.append(key(color('out', name)), name);
    head.append(label, el('b', '', rp(value)));
    bar.style.background = color('out', name);
    row.append(head);
    // Dengan anggaran, batang berarti "terpakai dari batas"; tanpa anggaran, perbandingan antar kategori.
    if (limit || !hasBudget) {
      bar.style.width = Math.min(100, value / (limit || rows[0][1]) * 100) + '%';
      if (value) wrap.append(bar); else wrap.style.height = '8px';
      wrap.classList.toggle('track', !!limit);
      row.append(wrap);
    }
    if (limit) row.append(el('p', value > limit ? 'over' : '', value > limit
      ? `Lewat ${rp(value - limit)} dari anggaran ${rp(limit)}`
      : `Sisa ${rp(limit - value)} dari anggaran ${rp(limit)}`));
    if (total) bindTip(row, `${number.format(Math.round(value / total * 1000) / 10)}% dari pengeluaran bulan ini`);
    return row;
  }));
}

const walletName = t => t.type === 'move' ? '' : t.wallet === 'cash' ? 'Tunai' : 'Rekening';
function renderList(current) {
  const q = $('search').value.trim().toLowerCase(), type = $('filter').value, box = $('list');
  const list = current
    .filter(t => (!type || t.type === type) && (!q || `${t.category} ${t.note} ${walletName(t)}`.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  if (!list.length) {
    return box.replaceChildren(el('p', 'empty', current.length
      ? 'Tidak ada transaksi yang cocok dengan pencarian ini.'
      : 'Belum ada transaksi di bulan ini. Isi formulir untuk mencatat yang pertama.'));
  }
  const nodes = [];
  let day = '';
  for (const t of list) {
    if (t.date !== day) nodes.push(el('h3', 'day', fmtDate(day = t.date, { weekday: 'long', day: 'numeric', month: 'long' })));
    const row = el('div', 'row' + (t.id === editing ? ' editing' : ''));
    const what = el('div', 'what'), amt = el('div', 'amt'), tools = el('div', 'tools');
    const title = el('strong');
    title.append(key(color(t.type, t.category)), t.category);
    what.append(title);
    const detail = [t.type !== 'move' && t.wallet === 'cash' && 'Tunai', t.note].filter(Boolean).join(' · ');
    if (detail) what.append(el('span', '', detail));
    amt.append(({ in: '+', out: '−' }[t.type] || '') + rp(t.amount));
    const name = `${t.note || t.category} ${rp(t.amount)}`;
    const edit = el('button', '', 'Edit'), del = el('button', 'del', 'Hapus');
    edit.type = del.type = 'button';
    edit.setAttribute('aria-label', 'Edit ' + name);
    del.setAttribute('aria-label', 'Hapus ' + name);
    edit.onclick = () => startEdit(t);
    del.onclick = () => remove(t);
    tools.append(edit, del);
    row.append(what, amt, tools);
    nodes.push(row);
  }
  box.replaceChildren(...nodes);
}

/* ---------- Tooltip ---------- */
function bindTip(node, title, lines = []) {
  const show = (x, y) => {
    const tip = $('tip');
    tip.replaceChildren(el('div', '', title), ...lines.map(([name, value, fill]) => {
      const row = el('div');
      if (fill) row.append(key(fill));
      row.append(name, el('b', '', value));
      return row;
    }));
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, y - tip.offsetHeight - 12) + 'px';
  };
  node.addEventListener('pointermove', e => show(e.clientX, e.clientY));
  node.addEventListener('pointerleave', hideTip);
  node.addEventListener('focus', () => { const r = node.getBoundingClientRect(); show(r.left, r.top + 40); });
  node.addEventListener('blur', hideTip);
}
function hideTip() { $('tip').hidden = true; }

/* ---------- Form ---------- */
const getType = () => form.elements.type.value;
function fillCategories(selected) {
  const names = [...CATEGORIES[getType()]];
  if (selected && !names.includes(selected)) names.push(selected);
  $('category').replaceChildren(...names.map(n => new Option(n, n)));
  if (selected) $('category').value = selected;
  const move = getType() === 'move';
  $('categoryLabel').textContent = move ? 'Ambil atau setor' : 'Kategori';
  $('moveHelp').hidden = !move;
  $('walletField').hidden = move;
  $('walletLabel').textContent = getType() === 'in' ? 'Masuk ke' : 'Dibayar dari';
}
function setError(id, bad) {
  $(id + 'Err').hidden = !bad;
  $(id).setAttribute('aria-invalid', bad);
}
function resetForm(keep) {
  editing = null;
  if (!keep) { form.reset(); $('date').value = today(); fillCategories(); }
  amount.value = $('note').value = '';
  setError('amount', false); setError('date', false);
  form.classList.remove('editing');
  $('formTitle').textContent = 'Tambah transaksi';
  $('submit').textContent = 'Simpan transaksi';
  $('cancel').hidden = true;
}
function startEdit(t) {
  editing = t.id;
  form.elements.type.value = t.type;
  fillCategories(t.category);
  $('wallet').value = t.wallet;
  amount.value = number.format(t.amount);
  $('date').value = t.date;
  $('note').value = t.note;
  setError('amount', false); setError('date', false);
  form.classList.add('editing');
  $('formTitle').textContent = 'Edit transaksi';
  $('submit').textContent = 'Simpan perubahan';
  $('cancel').hidden = false;
  render();
  form.scrollIntoView({ block: 'nearest' });
  amount.focus({ preventScroll: true });
  amount.select();
}

function formatMoney(input) {
  // Format ribuan sambil menjaga posisi kursor; ",00" dari hasil tempel dibuang.
  const before = input.value.slice(0, input.selectionStart).replace(/\D/g, '').length;
  const digits = input.value.replace(/,\d*$/, '').replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
  input.value = digits ? number.format(Number(digits)) : '';
  let pos = 0, seen = 0;
  while (pos < input.value.length && seen < before) if (/\d/.test(input.value[pos++])) seen++;
  input.setSelectionRange(pos, pos);
}
amount.addEventListener('input', () => { formatMoney(amount); if (amount.value) setError('amount', false); });
$('date').addEventListener('input', () => setError('date', false));
form.querySelectorAll('[name=type]').forEach(r => r.addEventListener('change', () => fillCategories()));

form.addEventListener('submit', e => {
  e.preventDefault();
  const value = Number(amount.value.replace(/\D/g, '')), date = $('date').value;
  setError('amount', !value);
  setError('date', !date);
  if (!value) return amount.focus();
  if (!date) return $('date').focus();
  const old = items.find(t => t.id === editing);
  const entry = clean({
    id: old?.id, created: old?.created || Date.now(), type: getType(), amount: value, date,
    category: $('category').value, wallet: $('wallet').value, note: $('note').value.trim(),
  });
  if (!entry) return setError('date', true);
  if (old) items = items.map(t => t.id === old.id ? entry : t);
  else items.push(entry);
  save();
  resetForm(!old && entry.type !== 'move');
  month = date.slice(0, 7);
  $('search').value = $('filter').value = '';
  render();
  toast(old ? 'Perubahan disimpan' : 'Transaksi disimpan');
  if (!old && matchMedia('(min-width: 781px)').matches) amount.focus();
});
$('cancel').onclick = () => { resetForm(); render(); };

function remove(t) {
  items = items.filter(x => x.id !== t.id);
  if (editing === t.id) resetForm();
  save();
  render();
  toast(`${t.category} ${rp(t.amount)} dihapus`, () => { items.push(t); save(); render(); });
}

let toastTimer;
function toast(text, undo) {
  const box = $('toast'), btn = box.querySelector('button');
  box.querySelector('span').textContent = text;
  btn.hidden = !undo;
  btn.onclick = () => { box.hidden = true; undo(); };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 8000 : 2500);
}

/* ---------- Anggaran ---------- */
$('budgetOpen').onclick = () => {
  $('budgetFields').replaceChildren(...CATEGORIES.out.map((name, i) => {
    const row = el('div', 'budget'), label = el('label'), money = el('div', 'money'), input = el('input');
    input.id = label.htmlFor = 'budget' + i;
    input.name = name;
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.placeholder = 'Tanpa batas';
    input.value = budgets[name] ? number.format(budgets[name]) : '';
    input.oninput = () => formatMoney(input);
    label.append(key(color('out', name)), name);
    money.append(el('span', '', 'Rp'), input);
    row.append(label, money);
    return row;
  }));
  $('budgetDialog').showModal();
};
$('budgetCancel').onclick = () => $('budgetDialog').close();
$('budgetForm').onsubmit = () => {
  budgets = cleanBudgets(Object.fromEntries([...$('budgetFields').querySelectorAll('input')]
    .map(i => [i.name, Number(i.value.replace(/\D/g, ''))])));
  save(); render();
  toast('Anggaran disimpan');
};

/* ---------- Navigasi & cadangan ---------- */
$('prev').onclick = () => { month = shiftMonth(month, -1); render(); };
$('next').onclick = () => { month = shiftMonth(month, 1); render(); };
$('today').onclick = () => { month = today().slice(0, 7); render(); };
$('search').oninput = $('filter').onchange = () => renderList(inMonth(month));

function download(text, type, ext) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = `keuangan-${today()}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('export').onclick = () => download(JSON.stringify({ items, budgets }, null, 2), 'application/json', 'json');
function toCsv() {
  // Awalan ' mencegah Excel menjalankan catatan sebagai rumus.
  // UTF-16 dengan pemisah tab terbuka rapi di Excel, apa pun pengaturan bahasanya.
  const cell = v => '"' + String(v).replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""') + '"';
  const rows = [...items].sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created)
    .map(t => [t.date, { in: 'Pemasukan', out: 'Pengeluaran', move: 'Pindah uang' }[t.type], cell(t.category), walletName(t), cell(t.note), t.amount]);
  const text = '\ufeff' + [['Tanggal', 'Jenis', 'Kategori', 'Sumber', 'Catatan', 'Nominal'], ...rows].map(r => r.join('\t')).join('\r\n');
  return Uint16Array.from(text, c => c.charCodeAt(0));
}
$('csv').onclick = () => items.length ? download(toCsv(), 'text/csv', 'csv') : toast('Belum ada transaksi untuk diunduh');
$('import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = (Array.isArray(data) ? data : data.items).map(clean).filter(Boolean);
    const limits = cleanBudgets(data.budgets);
    if (!incoming.length && !Object.keys(limits).length) throw 0;
    // Digabung per id: transaksi yang belum ada di cadangan tetap dipertahankan.
    const before = items, oldBudgets = budgets;
    budgets = { ...budgets, ...limits };
    items = [...new Map([...items, ...incoming].map(t => [t.id, t])).values()];
    save(); resetForm(); render();
    toast(`${incoming.length} transaksi dipulihkan`, () => { items = before; budgets = oldBudgets; save(); render(); });
  } catch { toast('File ini bukan cadangan yang valid'); }
};

// Tetap sinkron jika dibuka di beberapa tab.
addEventListener('storage', e => { if (e.key === KEY || e.key === BUDGET_KEY) { items = load(); budgets = loadBudgets(); render(); } });
let lastSize = '';
new ResizeObserver(() => {
  const size = $('flow').clientWidth + 'x' + $('flow').clientHeight;
  if (size !== lastSize) { lastSize = size; renderFlow(); }
}).observe($('flow'));

resetForm();
render();
