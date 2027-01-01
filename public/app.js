'use strict';

/* ================== Helpers ================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const kgStr = n => String(Math.round(num(n) * 1000) / 1000);
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (date, days) => { const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = iso => { if (!iso) return '—'; try { return new Date(iso).toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return '—'; } };
const fmtTime = iso => { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const uidLocal = () => 'l_' + Math.random().toString(36).slice(2, 9);

let state = { settings: {}, items: [], customers: [], suppliers: [], sales: [], purchases: [], payments: [], adjustments: [], seq: {} };
let offline = false;
const isViewOnly = new URLSearchParams(location.search).get('mode') === 'view';
const ui = {
  tab: isViewOnly ? 'reports' : 'pos',
  posType: 'retail',
  search: '',
  category: 'الكل',
  cart: [],
  customerId: '',
  discount: '',
  paidMode: 'full',
  paid: '',
  dueDate: '',
  note: '',
  custFilter: 'all',
  custSearch: '',
  supTab: 'purchases',
  reportRange: 'today',
  itemSearch: ''
};

function money(n) {
  const s = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(num(n)));
  return `${s} ${state.settings.currency || 'د.ع'}`;
}

function toast(msg, err = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.className = 'toast', 3200);
}

async function api(method, path, body) {
  try {
    const r = await fetch('/api/' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'حدث خطأ');
    setOffline(false);
    return data;
  } catch (e) {
    if (e instanceof TypeError) setOffline(true);
    throw e;
  }
}

function setOffline(v) {
  offline = v;
  const pill = $('#syncStatus');
  pill.textContent = v ? 'بدون اتصال' : 'متصل';
  pill.className = 'status-pill ' + (v ? 'off' : 'ok');
}

async function refresh() {
  try {
    state = await api('GET', 'state');
    try { localStorage.setItem('grainshop_cache', JSON.stringify(state)); } catch {}
    setOffline(false);
  } catch (e) {
    setOffline(true);
    try {
      const cached = localStorage.getItem('grainshop_cache');
      if (cached) state = JSON.parse(cached);
    } catch {}
  }
  renderChrome();
  render();
}

async function mutate(method, path, body, okMsg) {
  try {
    const res = await api(method, path, body);
    if (okMsg) toast(okMsg);
    await refresh();
    return res;
  } catch (e) {
    toast(e.message || 'تعذّر الحفظ', true);
    return null;
  }
}

/* ================== Derived data ================== */
const activeItems = () => state.items.filter(i => i.active !== false);
const getItem = id => state.items.find(i => i.id === id);
const getCustomer = id => state.customers.find(c => c.id === id);
const getSupplier = id => state.suppliers.find(s => s.id === id);

function customerBalance(id) {
  let bal = state.sales.filter(s => s.customerId === id).reduce((a, s) => a + num(s.credit), 0);
  bal -= state.payments.filter(p => p.partyType === 'customer' && p.partyId === id).reduce((a, p) => a + num(p.amount), 0);
  return Math.round(bal * 100) / 100;
}
function supplierBalance(id) {
  let bal = state.purchases.filter(p => p.supplierId === id).reduce((a, p) => a + num(p.credit), 0);
  bal -= state.payments.filter(p => p.partyType === 'supplier' && p.partyId === id).reduce((a, p) => a + num(p.amount), 0);
  return Math.round(bal * 100) / 100;
}
function customerNextDue(id) {
  const dates = state.sales.filter(s => s.customerId === id && num(s.credit) > 0 && s.dueDate).map(s => s.dueDate).sort();
  return dates[0] || '';
}
function isOverdue(dueDate, balance) {
  return balance > 0 && dueDate && dueDate < todayStr();
}
function lowStockItems() {
  return activeItems().filter(i => num(i.minStockKg) > 0 && num(i.stockKg) <= num(i.minStockKg));
}
function inRange(iso, range) {
  const d = new Date(iso);
  if (isNaN(d)) return false;
  if (range === 'all') return true;
  const t = new Date();
  if (range === 'today') return d.toDateString() === t.toDateString();
  if (range === 'week') return d >= new Date(t.getTime() - 7 * 864e5);
  if (range === 'month') return d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear();
  return true;
}

/* ================== Chrome & Badges ================== */
function renderChrome() {
  const shopTitle = state.settings.shopName || 'أسواق أبو ياسر للغذائية';
  const ph = state.settings.phone ? ` &nbsp;•&nbsp; 📞 ${esc(state.settings.phone)}` : '';
  $('#shopNameTop').innerHTML = `<div class="marquee-wrap"><div class="marquee-track"><span>${esc(shopTitle)}${ph}</span><span>${esc(shopTitle)}${ph}</span></div></div>`;
  $('#todayLabel').textContent = fmtDate(new Date().toISOString());
  const debtCount = state.customers.filter(c => {
    const b = customerBalance(c.id);
    return b > 0 && isOverdue(customerNextDue(c.id), b);
  }).length;
  const supDebt = state.suppliers.filter(s => supplierBalance(s.id) > 0).length;
  $('#badgeItems').textContent = lowStockItems().length || '';
  $('#badgeDebt').textContent = debtCount || '';
  $('#badgeSupplier').textContent = supDebt || '';
  $$('#tabs .tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === ui.tab);
    if (isViewOnly && (b.dataset.tab === 'pos' || b.dataset.tab === 'settings')) {
      b.style.display = 'none';
    }
  });
  if (isViewOnly) {
    const pill = $('#syncStatus');
    if (pill && !pill.dataset.viewTagged) {
      pill.insertAdjacentHTML('beforebegin', '<span class="tag blue">وضع المتابعة (للقراءة فقط)</span>');
      pill.dataset.viewTagged = '1';
    }
  }
}

function switchTab(tab) {
  ui.tab = tab;
  renderChrome();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function render() {
  const main = $('#main');
  switch (ui.tab) {
    case 'pos': main.innerHTML = viewPos(); break;
    case 'items': main.innerHTML = viewItems(); break;
    case 'customers': main.innerHTML = viewCustomers(); break;
    case 'purchases': main.innerHTML = viewPurchases(); break;
    case 'reports': main.innerHTML = viewReports(); break;
    case 'settings': main.innerHTML = viewSettings(); break;
  }
  syncPosFocus();
}

/* ================== POS ================== */
function cartAdd(item, pkg) {
  const price = ui.posType === 'wholesale' ? (num(item.wholesalePrice) || num(item.retailPrice)) : num(item.retailPrice);
  const kg = pkg ? num(pkg.kg) : 1;
  const unitPrice = pkg && num(pkg.price) > 0 && kg > 0 ? num(pkg.price) / kg : price;
  const existing = ui.cart.find(l => l.itemId === item.id && !l.packageName && !pkg);
  if (existing && !pkg) {
    existing.kg = Math.round((num(existing.kg) + 1) * 1000) / 1000;
  } else {
    ui.cart.push({
      lineId: uidLocal(), itemId: item.id, name: item.name,
      kg, unitPrice, packageName: pkg ? pkg.name : '', pkgKg: pkg ? num(pkg.kg) : 0
    });
  }
  render();
}
function applyRound(n) {
  const r = num(state.settings.rounding);
  return r > 0 ? Math.round(n / r) * r : Math.round(n);
}
function cartTotals() {
  const linesTotal = ui.cart.reduce((a, l) => a + Math.round(num(l.kg) * num(l.unitPrice)), 0);
  const discount = Math.min(Math.max(0, num(ui.discount)), linesTotal);
  const rawTotal = Math.max(0, linesTotal - discount);
  const total = Math.max(0, applyRound(rawTotal));
  let paid = total;
  if (ui.paidMode === 'none') paid = 0;
  else if (ui.paidMode === 'custom') paid = Math.min(Math.max(0, num(ui.paid)), total);
  return { linesTotal, discount, total, paid, credit: Math.max(0, total - paid) };
}

function viewPos() {
  const items = activeItems();
  const cats = ['الكل', ...Array.from(new Set(items.map(i => i.category || 'عام')))];
  const q = ui.search.trim().toLowerCase();
  const filtered = items.filter(i =>
    (ui.category === 'الكل' || (i.category || 'عام') === ui.category) &&
    (!q || i.name.toLowerCase().includes(q))
  );
  const t = cartTotals();
  const defaultDue = ui.dueDate || addDays(todayStr(), num(state.settings.dueReminderDays) || 7);

  const catalog = items.length ? `
    <div class="pos-tools">
      <div class="pos-search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input id="posSearch" value="${esc(ui.search)}" placeholder="ابحث عن صنف (رز، عدس، حمص...)" autocomplete="off">
      </div>
      <div class="seg">
        <button data-act="pos-type" data-val="retail" class="${ui.posType === 'retail' ? 'active' : ''}">مفرد</button>
        <button data-act="pos-type" data-val="wholesale" class="${ui.posType === 'wholesale' ? 'active' : ''}">جملة</button>
      </div>
    </div>
    <div class="chips">${cats.map(c => `<button class="chip ${ui.category === c ? 'active' : ''}" data-act="pos-cat" data-val="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    ${filtered.length ? `<div class="item-grid">${filtered.map(i => {
      const price = ui.posType === 'wholesale' ? (num(i.wholesalePrice) || num(i.retailPrice)) : num(i.retailPrice);
      const low = num(i.stockKg) <= 0 || (num(i.minStockKg) > 0 && num(i.stockKg) <= num(i.minStockKg));
      const pkgMenu = (i.packages || []).length ? `<div class="row tight" style="margin-top:7px">${i.packages.map(p => `<button class="btn sm" data-act="add-pkg" data-item="${i.id}" data-pkg="${p.id}" title="إضافة ${esc(p.name)}">${esc(p.name)} (${kgStr(p.kg)} ك)</button>`).join('')}</div>` : '';
      return `<div class="item-card">
        ${low ? '<span class="stock-dot tag red">قارب النفاد</span>' : ''}
        <div class="item-name">${esc(i.name)}</div>
        <div class="item-price">${money(price)} <span class="small muted" style="font-weight:500">/ ${i.unitType === 'piece' ? 'قطعة' : 'كيلو'}</span></div>
        <div class="item-sub">المخزون: ${kgStr(i.stockKg)} ${i.unitType === 'piece' ? 'قطعة' : 'كيلو'}</div>
        ${pkgMenu}
        <button class="btn sm primary" style="width:100%;margin-top:9px" data-act="add-item" data-item="${i.id}">+ إضافة للفاتورة</button>
      </div>`;
    }).join('')}</div>` : `<div class="empty"><h3>ما انوجد صنف بهذا الاسم</h3><p>جرّب كلمة ثانية أو أضف الصنف من صفحة الأصناف</p></div>`}`
    : `<div class="card empty"><div class="empty-icon">🌾</div><h3>ابدأ بإضافة أصناف محلك</h3><p>أضف الأصناف وأسعار المفرد والجملة والمخزون، بعدين تقدر تبيع منها مباشرة.</p><button class="btn primary" data-act="open-item-modal">+ إضافة أول صنف</button></div>`;

  const linesHtml = ui.cart.length ? ui.cart.map(l => {
    const item = getItem(l.itemId);
    const pkgs = item ? (item.packages || []) : [];
    return `<div class="cart-line">
      <div class="cart-line-top">
        <span class="cart-line-name">${esc(l.name)}${l.packageName ? ` <span class="tag amber">${esc(l.packageName)}</span>` : ''}</span>
        <span class="cart-line-total">${money(num(l.kg) * num(l.unitPrice))}</span>
      </div>
      <div class="cart-line-inputs">
        <div><label>${item?.unitType === 'piece' ? 'العدد (قطعة)' : 'الوزن (كيلو)'}</label><input type="number" step="any" min="0" data-cart="${l.lineId}" data-field="kg" value="${kgStr(l.kg)}"></div>
        <div><label>${item?.unitType === 'piece' ? 'سعر القطعة' : 'سعر الكيلو'}</label><input type="number" step="any" min="0" data-cart="${l.lineId}" data-field="unitPrice" value="${num(l.unitPrice)}"></div>
        <button class="icon-btn" data-act="cart-del" data-line="${l.lineId}" title="حذف">×</button>
      </div>
      <div class="quick-weights">
        ${item?.unitType === 'piece' ? `
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="1">1</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="2">2</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="6">6</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="12">12</button>
        ` : `
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="0.5">نصف</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="1">1 ك</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="1.5">1.5 ك</button>
          <button data-act="quick-kg" data-line="${l.lineId}" data-val="2">2 ك</button>
          ${item ? `<button data-act="quick-kg" data-line="${l.lineId}" data-val="${kgStr(item.defaultBagKg || 50)}">كيس ${kgStr(item.defaultBagKg || 50)}</button>` : ''}
        `}
        ${pkgs.map(p => `<button data-act="cart-pkg" data-line="${l.lineId}" data-pkg="${p.id}">${esc(p.name)}</button>`).join('')}
      </div>
    </div>`;
  }).join('') : `<div class="cart-empty">الفاتورة فارغة<br>اضغط على أي صنف من القائمة لإضافته</div>`;

  return `<div class="page-head">
      <div><h1>شاشة البيع</h1><p>اختر الصنف، اكتب الوزن بالكيلو ( مثل 1 أو 1.5 ) أو اختر كيس جاهز</p></div>
      ${offline ? '<span class="tag red">بدون اتصال — البيانات المعروضة آخر نسخة محفوظة</span>' : ''}
    </div>
    <div class="pos-layout">
      <section class="pos-catalog">${catalog}</section>
      <aside class="card invoice">
        <div class="invoice-head">
          <h2>الفاتورة الحالية</h2>
          <div class="row tight"><span class="tag ${ui.posType === 'wholesale' ? 'blue' : 'green'}">${ui.posType === 'wholesale' ? 'جملة' : 'مفرد'}</span>
          ${ui.cart.length ? '<button class="btn sm ghost" data-act="cart-clear">تفريغ</button>' : ''}</div>
        </div>
        <div class="cart-lines">${linesHtml}</div>
        <div class="invoice-fields">
          <div class="grid2">
            <div class="field">
              <label>الزبون</label>
              <select id="posCustomer">
                <option value="">زبون نقدي (بدون حساب)</option>
                ${state.customers.map(c => `<option value="${c.id}" ${ui.customerId === c.id ? 'selected' : ''}>${esc(c.name)}${customerBalance(c.id) > 0 ? ' — عليه ' + money(customerBalance(c.id)) : ''}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="display:flex;align-items:flex-end"><button class="btn" style="width:100%" data-act="open-customer-modal">+ زبون جديد</button></div>
          </div>
          <div class="grid2">
            <div class="field"><label>خصم (د.ع)</label><input type="number" min="0" step="any" id="posDiscount" value="${esc(ui.discount)}" placeholder="0"></div>
            <div class="field"><label>المبلغ المدفوع</label><input type="number" min="0" step="any" id="posPaid" value="${ui.paidMode === 'custom' ? esc(ui.paid) : (ui.paidMode === 'none' ? '0' : t.total)}" ${ui.paidMode !== 'custom' ? 'readonly' : ''}></div>
          </div>
          <div class="pay-quick">
            <button data-act="pay-mode" data-val="full" class="${ui.paidMode === 'full' ? 'btn primary sm' : ''}">كامل نقدي</button>
            <button data-act="pay-mode" data-val="half" class="${ui.paidMode === 'half' ? 'btn primary sm' : ''}">نصف</button>
            <button data-act="pay-mode" data-val="custom" class="${ui.paidMode === 'custom' ? 'btn primary sm' : ''}">مبلغ مخصّص</button>
            <button data-act="pay-mode" data-val="none" class="${ui.paidMode === 'none' ? 'btn primary sm' : ''}">كله دين</button>
          </div>
          ${t.credit > 0 ? `<div class="grid2">
            <div class="field"><label>تاريخ الاستحقاق (للدّين)</label><input type="date" id="posDue" value="${esc(ui.dueDate || defaultDue)}"></div>
            <div class="field"><label>ملاحظة</label><input id="posNote" value="${esc(ui.note)}" placeholder="اختياري"></div>
          </div>` : ''}
          <div class="totals">
            <div class="line"><span>المجموع</span><span class="money">${money(t.linesTotal)}</span></div>
            ${t.discount > 0 ? `<div class="line"><span>الخصم</span><span class="money">− ${money(t.discount)}</span></div>` : ''}
            <div class="line grand"><span>الإجمالي</span><span>${money(t.total)}</span></div>
            <div class="line"><span>المدفوع نقدي</span><span class="money" style="color:var(--green)">${money(t.paid)}</span></div>
            ${t.credit > 0 ? `<div class="line due"><span>متبقّي دين ${ui.customerId ? '' : '(بدون زبون مسجّل!)'}</span><span>${money(t.credit)}</span></div>` : ''}
          </div>
          <div class="invoice-actions">
            <button class="btn success lg" data-act="save-sale" ${!ui.cart.length ? 'disabled' : ''}>✓ إتمام البيع وطباعة الوصل</button>
            <button class="btn" data-act="save-sale-noprint" ${!ui.cart.length ? 'disabled' : ''}>إتمام بدون طباعة</button>
          </div>
        </div>
      </aside>
    </div>`;
}

function syncPosFocus() {
  if (ui.tab !== 'pos') return;
  const s = $('#posSearch');
  if (s && ui.search) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}

/* ================== Items ================== */
function viewItems() {
  const q = ui.itemSearch.trim().toLowerCase();
  const items = activeItems().filter(i => !q || i.name.toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q));
  const totalStock = activeItems().reduce((a, i) => a + num(i.stockKg), 0);
  const stockValue = activeItems().reduce((a, i) => a + num(i.stockKg) * num(i.costPrice), 0);
  const low = lowStockItems();
  return `<div class="page-head">
      <div><h1>الأصناف والمخزون</h1><p>عرّف أصنافك يدوياً مع سعر المفرد والجملة والعبوات الجاهزة</p></div>
      <div class="row"><button class="btn primary" data-act="open-item-modal">+ إضافة صنف</button></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="stat-label">عدد الأصناف</div><div class="stat-value">${activeItems().length}</div></div>
      <div class="stat blue"><div class="stat-label">إجمالي المخزون</div><div class="stat-value">${kgStr(totalStock)} <small style="font-size:13px">كيلو</small></div></div>
      <div class="stat green"><div class="stat-label">قيمة المخزون (بالتكلفة)</div><div class="stat-value" style="font-size:18px">${money(stockValue)}</div></div>
      <div class="stat red"><div class="stat-label">أصناف تحت الحد الأدنى</div><div class="stat-value">${low.length}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h2>قائمة الأصناف</h2>
        <input style="max-width:260px" id="itemSearch" value="${esc(ui.itemSearch)}" placeholder="بحث بالاسم أو التصنيف...">
      </div>
      ${items.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الصنف</th><th>التصنيف</th><th>سعر الشراء</th><th>سعر المفرد</th><th>سعر الجملة</th><th>المخزون</th><th>عبوات جاهزة</th><th style="text-align:left">إجراءات</th></tr></thead>
        <tbody>${items.map(i => `<tr>
          <td><strong>${esc(i.name)}</strong></td>
          <td><span class="tag">${esc(i.category || 'عام')}</span></td>
          <td class="td-num" style="color:var(--muted)">${num(i.costPrice) > 0 ? money(i.costPrice) : '—'}</td>
          <td class="td-num">${money(i.retailPrice)}</td>
          <td class="td-num">${money(i.wholesalePrice)}</td>
          <td class="td-num"><strong style="color:${num(i.minStockKg) > 0 && num(i.stockKg) <= num(i.minStockKg) ? 'var(--red)' : 'inherit'}">${kgStr(i.stockKg)} ${i.unitType === 'piece' ? 'قطعة' : 'كيلو'}</strong>${num(i.minStockKg) > 0 ? `<div class="small muted">الحد: ${kgStr(i.minStockKg)}</div>` : ''}</td>
          <td>${(i.packages || []).map(p => `<span class="tag amber" style="margin:2px">${esc(p.name)}: ${kgStr(p.kg)}ك${num(p.price) > 0 ? ' / ' + money(p.price) : ''}</span>`).join('') || '<span class="muted small">—</span>'}</td>
          <td class="td-actions">
            <button class="btn sm" data-act="edit-item" data-id="${i.id}">تعديل</button>
            <button class="btn sm" data-act="adjust-item" data-id="${i.id}">جرد</button>
            <button class="btn sm danger" data-act="del-item" data-id="${i.id}">حذف</button>
          </td>
        </tr>`).join('')}</tbody>
      </table></div>` : `<div class="empty"><div class="empty-icon">📦</div><h3>${q ? 'لا توجد نتائج' : 'ما أُضيف أي صنف بعد'}</h3><p>${q ? 'جرّب كلمة بحث ثانية' : 'اضغط «إضافة صنف» وابدأ بمحلك'}</p>${q ? '' : '<button class="btn primary" data-act="open-item-modal">+ إضافة صنف</button>'}</div>`}
    </div>`;
}

function itemModal(item) {
  const isEdit = !!item;
  const x = item || { name: '', category: 'حبوب', retailPrice: '', wholesalePrice: '', costPrice: '', stockKg: '', minStockKg: '', defaultBagKg: 50, packages: [] };
  const pkgRows = (x.packages || []).map((p, idx) => pkgRowHtml(p, idx)).join('');
  openModal(isEdit ? 'تعديل الصنف: ' + esc(x.name) : 'إضافة صنف جديد', `
    <form id="itemForm" class="grid2">
      <div class="field full"><label>اسم الصنف *</label><input name="name" required value="${esc(x.name)}" placeholder="مثال: رز بسمتي، عدس أحمر، حمص..."></div>
      <div class="field"><label>التصنيف</label><input name="category" value="${esc(x.category)}" placeholder="حبوب / بهارات / منظفات / غذائية"></div>
      <div class="field"><label>وحدة البيع</label>
        <select name="unitType">
          <option value="kg" ${x.unitType !== 'piece' ? 'selected' : ''}>بالوزن (كيلو)</option>
          <option value="piece" ${x.unitType === 'piece' ? 'selected' : ''}>بالقطعة / علبة / شيشة</option>
        </select>
      </div>
      <div class="field"><label>سعر المفرد (لكل كيلو) *</label><input name="retailPrice" type="number" min="0" step="any" required value="${esc(x.retailPrice)}" placeholder="0"></div>
      <div class="field"><label>سعر الجملة (لكل كيلو)</label><input name="wholesalePrice" type="number" min="0" step="any" value="${esc(x.wholesalePrice)}" placeholder="اتركه فارغاً للاستخدام نفس سعر المفرد"></div>
      <div class="field"><label>سعر التكلفة (لكل كيلو) — لحساب الربح</label><input name="costPrice" type="number" min="0" step="any" value="${esc(x.costPrice)}" placeholder="اختياري"></div>
      <div class="field"><label>${isEdit ? 'المخزون الحالي' : 'الرصيد الافتتاحي'} (كيلو)</label><input name="stockKg" type="number" min="0" step="any" value="${esc(x.stockKg)}" placeholder="0"></div>
      <div class="field"><label>وزن الكيس الافتراضي (كيلو)</label><input name="defaultBagKg" type="number" min="0" step="any" value="${esc(x.defaultBagKg || 50)}"></div>
      <div class="field"><label>حدّ التنبيه عند النفاد (كيلو)</label><input name="minStockKg" type="number" min="0" step="any" value="${esc(x.minStockKg)}" placeholder="مثال: 20"></div>
      <div class="field full">
        <div id="itemProfitPreview" class="totals" style="flex-direction:row;justify-content:space-around;text-align:center">
          <div><div class="small muted">ربح المفرد</div><strong style="color:var(--green-text)">${money(Math.max(0, num(x.retailPrice) - num(x.costPrice)))}</strong></div>
          <div><div class="small muted">ربح الجملة</div><strong style="color:var(--primary)">${money(Math.max(0, num(x.wholesalePrice || x.retailPrice) - num(x.costPrice)))}</strong></div>
        </div>
      </div>
      <div class="field full">
        <div class="row" style="justify-content:space-between"><label style="margin:0">عبوات / أكياس بوزن جاهز (اختياري)</label><button type="button" class="btn sm" data-act="pkg-add">+ إضافة عبوة</button></div>
        <div class="small muted" style="margin:4px 0 8px">مثال: «كيس 50 كيلو» أو «عبوة 5 كيلو». اترك السعر فارغاً إذا يُحسب من سعر الكيلو.</div>
        <div id="pkgRows">${pkgRows}</div>
      </div>
    </form>`, `
    <button class="btn" data-act="close-modal">إلغاء</button>
    <button class="btn primary" data-act="submit-item" data-id="${x.id || ''}">${isEdit ? 'حفظ التعديلات' : 'إضافة الصنف'}</button>`);
}
function pkgRowHtml(p = {}, idx = 0) {
  return `<div class="row tight pkg-row" style="margin-bottom:6px">
    <input class="pkg-name" style="flex:2" value="${esc(p.name || '')}" placeholder="اسم العبوة (كيس 50 كيلو)">
    <input class="pkg-kg" type="number" step="any" min="0" style="flex:1" value="${esc(p.kg || '')}" placeholder="الوزن كـ">
    <input class="pkg-price" type="number" step="any" min="0" style="flex:1" value="${esc(p.price || '')}" placeholder="سعر ثابت (اختياري)">
    <button type="button" class="icon-btn" data-act="pkg-del">×</button>
  </div>`;
}

function adjustModal(id) {
  const item = getItem(id);
  openModal('جرد / تعديل مخزون: ' + esc(item.name), `
    <div class="grid2">
      <div class="field"><label>المخزون المسجّل الآن</label><input value="${kgStr(item.stockKg)} كيلو" readonly></div>
      <div class="field"><label>الوزن الفعلي الموجود (كيلو) *</label><input id="adjNew" type="number" min="0" step="any" value="${kgStr(item.stockKg)}"></div>
      <div class="field full"><label>السبب / ملاحظة</label><input id="adjNote" placeholder="مثال: جرد يومي، تلف، نقص كيس..."></div>
    </div>`, `<button class="btn" data-act="close-modal">إلغاء</button><button class="btn primary" data-act="submit-adjust" data-id="${id}">حفظ الجرد</button>`);
}

/* ================== Customers ================== */
function viewCustomers() {
  const q = ui.custSearch.trim().toLowerCase();
  const all = state.customers.map(c => {
    const bal = customerBalance(c.id);
    const due = customerNextDue(c.id);
    return { ...c, bal, due, overdue: isOverdue(due, bal) };
  });
  const list = all.filter(c => {
    if (ui.custFilter === 'debt' && c.bal <= 0) return false;
    if (ui.custFilter === 'overdue' && !c.overdue) return false;
    return !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q);
  });
  const totalDebt = all.reduce((a, c) => a + Math.max(0, c.bal), 0);
  const overdueCount = all.filter(c => c.overdue).length;
  const dueDays = num(state.settings.dueReminderDays) || 7;
  const soon = all.filter(c => c.bal > 0 && c.due && c.due <= addDays(todayStr(), dueDays)).length;
  return `<div class="page-head">
      <div><h1>الزبائن ودفتر الدّين</h1><p>كل بيع بالدين يُضاف تلقائياً، والدفعات تُخصم منه، مع تنبيه عند التأخّر</p></div>
      <button class="btn primary" data-act="open-customer-modal">+ إضافة زبون</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="stat-label">عدد الزبائن</div><div class="stat-value">${all.length}</div></div>
      <div class="stat red"><div class="stat-label">إجمالي الدّين على الزبائن</div><div class="stat-value" style="font-size:19px">${money(totalDebt)}</div></div>
      <div class="stat red"><div class="stat-label">حسابات متأخّرة</div><div class="stat-value">${overdueCount}</div></div>
      <div class="stat blue"><div class="stat-label">تستحق خلال ${dueDays} أيام</div><div class="stat-value">${soon}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <div class="row tight">
          <button class="chip ${ui.custFilter === 'all' ? 'active' : ''}" data-act="cust-filter" data-val="all">الكل</button>
          <button class="chip ${ui.custFilter === 'debt' ? 'active' : ''}" data-act="cust-filter" data-val="debt">عليه دين</button>
          <button class="chip ${ui.custFilter === 'overdue' ? 'active' : ''}" data-act="cust-filter" data-val="overdue">متأخر</button>
        </div>
        <input style="max-width:260px" id="custSearch" value="${esc(ui.custSearch)}" placeholder="بحث بالاسم أو الهاتف...">
      </div>
      ${list.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الزبون</th><th>الهاتف</th><th>الرصيد</th><th>أقرب استحقاق</th><th>الحالة</th><th style="text-align:left">إجراءات</th></tr></thead>
        <tbody>${list.map(c => `<tr>
          <td><strong>${esc(c.name)}</strong>${c.address ? `<div class="small muted">${esc(c.address)}</div>` : ''}</td>
          <td class="td-num" dir="ltr">${esc(c.phone || '—')}</td>
          <td class="td-num" style="color:${c.bal > 0 ? 'var(--red)' : 'var(--green)'}"><strong>${money(c.bal)}</strong></td>
          <td class="td-num">${c.bal > 0 ? fmtDate(c.due) : '—'}</td>
          <td>${c.overdue ? '<span class="tag red">متأخر</span>' : c.bal > 0 ? '<span class="tag amber">عليه دين</span>' : '<span class="tag green">مسدّد</span>'}</td>
          <td class="td-actions">
            <button class="btn sm primary" data-act="pay-modal" data-type="customer" data-id="${c.id}">دفعة</button>
            <button class="btn sm" data-act="statement" data-type="customer" data-id="${c.id}">كشف حساب</button>
            ${c.bal > 0 ? `<button class="btn sm" data-act="whatsapp" data-id="${c.id}" title="تذكير واتساب">💬</button>` : ''}
            <button class="btn sm ghost" data-act="edit-customer" data-id="${c.id}">✎</button>
          </td>
        </tr>`).join('')}</tbody>
      </table></div>` : `<div class="empty"><div class="empty-icon">👥</div><h3>لا يوجد زبائن</h3><p>أضف زبوناً ليسجّل عليه البيع بالدين والدفعات</p><button class="btn primary" data-act="open-customer-modal">+ إضافة زبون</button></div>`}
    </div>`;
}

function customerModal(c) {
  const isEdit = !!c;
  openModal(isEdit ? 'تعديل بيانات الزبون' : 'إضافة زبون جديد', `
    <form id="customerForm" class="grid2">
      <div class="field"><label>الاسم *</label><input name="name" required value="${esc(c?.name || '')}" placeholder="اسم الزبون"></div>
      <div class="field"><label>رقم الهاتف (لواتساب والتذكير)</label><input name="phone" value="${esc(c?.phone || '')}" placeholder="07xxxxxxxxx"></div>
      <div class="field full"><label>العنوان / ملاحظة</label><input name="address" value="${esc(c?.address || '')}" placeholder="المنطقة أو أي ملاحظة"></div>
    </form>`, `<button class="btn" data-act="close-modal">إلغاء</button><button class="btn primary" data-act="submit-customer" data-id="${c?.id || ''}">حفظ</button>`);
}

function statementModal(partyType) {
  const isSup = partyType === 'supplier';
  const list = isSup ? state.suppliers : state.customers;
  const balanceFn = isSup ? supplierBalance : customerBalance;
  const options = list.map(p => `<option value="${p.id}">${esc(p.name)} — ${money(balanceFn(p.id))}</option>`).join('');
  openModal(isSup ? 'كشف حساب مورّد' : 'كشف حساب زبون', `
    <div class="field" style="margin-bottom:14px"><label>اختر ${isSup ? 'المورّد' : 'الزبون'}</label><select id="stmtParty">${options || '<option>لا يوجد</option>'}</select></div>
    <div id="stmtBody"></div>`, `<button class="btn" data-act="close-modal">إغلاق</button><button class="btn primary" data-act="print-statement" data-type="${partyType}">طباعة كشف الحساب</button>`);
  if (list.length) renderStatementBody(list[0].id, partyType);
}

function renderStatementBody(partyId, partyType) {
  const isSup = partyType === 'supplier';
  const party = isSup ? getSupplier(partyId) : getCustomer(partyId);
  if (!party) return;
  const balFn = isSup ? supplierBalance : customerBalance;
  const tx = [];
  if (isSup) {
    state.purchases.filter(p => p.supplierId === partyId).forEach(p => tx.push({ date: p.date, title: 'شراء بضاعة #' + p.no, debit: p.credit, due: '', credit: p.paid, note: p.note }));
  } else {
    state.sales.filter(s => s.customerId === partyId).forEach(s => tx.push({ date: s.date, title: 'بيع #' + s.no + (s.dueDate ? ` (استحقاق ${fmtDate(s.dueDate)})` : ''), debit: s.credit, due: s.dueDate, credit: s.paid, note: s.note }));
  }
  state.payments.filter(p => p.partyType === partyType && p.partyId === partyId).forEach(p => tx.push({ date: p.date, title: 'دفعة ' + (p.note ? '— ' + p.note : ''), debit: 0, due: '', credit: p.amount, note: '' }));
  tx.sort((a, b) => new Date(a.date) - new Date(b.date));
  let running = 0;
  const rows = tx.map(t => {
    running += num(t.debit) - num(t.credit);
    return `<tr><td class="td-num">${fmtDate(t.date)}</td><td>${esc(t.title)}</td>
      <td class="td-num" style="color:var(--red)">${t.debit > 0 ? money(t.debit) : '—'}</td>
      <td class="td-num" style="color:var(--green)">${t.credit > 0 ? money(t.credit) : '—'}</td>
      <td class="td-num"><strong>${money(running)}</strong></td></tr>`;
  }).join('');
  $('#stmtBody').innerHTML = `
    <div class="totals" style="margin-bottom:12px">
      <div class="line"><span>الاسم</span><span><strong>${esc(party.name)}</strong></span></div>
      <div class="line grand" style="font-size:17px"><span>${isSup ? 'المتبقّي لصالح المورّد' : 'المتبقّي على الزبون'}</span><span style="color:${balFn(partyId) > 0 ? 'var(--red)' : 'var(--green)'}">${money(balFn(partyId))}</span></div>
    </div>
    ${rows ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>البيان</th><th>عليه</th><th>دفع</th><th>الرصيد</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<div class="empty"><p>لا توجد حركات مسجّلة بعد</p></div>'}`;
}

/* Payment modal */
function paymentModal(partyType, partyId) {
  const isSup = partyType === 'supplier';
  const party = isSup ? getSupplier(partyId) : getCustomer(partyId);
  const bal = isSup ? supplierBalance(partyId) : customerBalance(partyId);
  openModal((isSup ? 'تسجيل دفعة للمورّد: ' : 'تسجيل دفعة من الزبون: ') + esc(party.name), `
    <div class="totals" style="margin-bottom:14px"><div class="line grand" style="font-size:16px"><span>الرصيد الحالي</span><span>${money(bal)}</span></div></div>
    <form id="paymentForm" class="grid2">
      <div class="field"><label>مبلغ الدفعة *</label><input name="amount" type="number" min="1" step="any" required placeholder="0"></div>
      <div class="field"><label>التاريخ</label><input name="date" type="date" value="${todayStr()}"></div>
      <div class="field full"><label>ملاحظة</label><input name="note" placeholder="نقدي / واتساب / تحويل..."></div>
    </form>`, `<button class="btn" data-act="close-modal">إلغاء</button><button class="btn success" data-act="submit-payment" data-type="${partyType}" data-id="${partyId}">تسجيل الدفعة</button>`);
}

/* ================== Purchases & Suppliers ================== */
function viewPurchases() {
  const isP = ui.supTab === 'purchases';
  const supDebt = state.suppliers.reduce((a, s) => a + Math.max(0, supplierBalance(s.id)), 0);
  return `<div class="page-head">
      <div><h1>المشتريات والمورّدون</h1><p>استلام البضاعة يزيد المخزون تلقائياً، والجزء غير المدفوع يُسجّل ديناً للمورّد</p></div>
      <div class="row">
        ${isP ? '<button class="btn primary" data-act="open-purchase-modal">+ تسجيل شراء</button>' : '<button class="btn primary" data-act="open-supplier-modal">+ إضافة مورّد</button>'}
      </div>
    </div>
    <div class="stats">
      <div class="stat"><div class="stat-label">فواتير الشراء</div><div class="stat-value">${state.purchases.length}</div></div>
      <div class="stat blue"><div class="stat-label">إجمالي المشتريات</div><div class="stat-value" style="font-size:19px">${money(state.purchases.reduce((a, p) => a + num(p.total), 0))}</div></div>
      <div class="stat red"><div class="stat-label">ما عليك للمورّدين</div><div class="stat-value" style="font-size:19px">${money(supDebt)}</div></div>
      <div class="stat"><div class="stat-label">عدد المورّدين</div><div class="stat-value">${state.suppliers.length}</div></div>
    </div>
    <div class="row" style="margin-bottom:14px">
      <div class="seg">
        <button data-act="sup-tab" data-val="purchases" class="${isP ? 'active' : ''}">فواتير الشراء</button>
        <button data-act="sup-tab" data-val="suppliers" class="${!isP ? 'active' : ''}">حسابات المورّدين</button>
      </div>
    </div>
    ${isP ? `
      <div class="card">${state.purchases.length ? `<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>التاريخ</th><th>المورّد</th><th>الأصناف</th><th>الإجمالي</th><th>المدفوع</th><th>الباقي للمورّد</th></tr></thead>
        <tbody>${[...state.purchases].reverse().map(p => `<tr>
          <td class="td-num">#${p.no}</td><td class="td-num">${fmtDate(p.date)}</td>
          <td>${esc(p.supplierId ? (getSupplier(p.supplierId)?.name || '—') : 'بدون مورّد')}</td>
          <td>${p.lines.map(l => `${esc(l.name)} (${kgStr(l.kg)}ك)`).join('، ')}</td>
          <td class="td-num">${money(p.total)}</td><td class="td-num" style="color:var(--green)">${money(p.paid)}</td>
          <td class="td-num" style="color:var(--red)"><strong>${money(p.credit)}</strong></td>
        </tr>`).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="empty-icon">🚚</div><h3>لا توجد مشتريات مسجّلة</h3><p>سجّل أول عملية شراء لتحديث المخزون وحساب المورّد</p><button class="btn primary" data-act="open-purchase-modal">+ تسجيل شراء</button></div>`}
      </div>` : `
      <div class="card">${state.suppliers.length ? `<div class="table-wrap"><table>
        <thead><tr><th>المورّد</th><th>الهاتف</th><th>ما عليك له</th><th style="text-align:left">إجراءات</th></tr></thead>
        <tbody>${state.suppliers.map(s => `<tr>
          <td><strong>${esc(s.name)}</strong></td><td class="td-num" dir="ltr">${esc(s.phone || '—')}</td>
          <td class="td-num" style="color:${supplierBalance(s.id) > 0 ? 'var(--red)' : 'var(--green)'}"><strong>${money(supplierBalance(s.id))}</strong></td>
          <td class="td-actions">
            <button class="btn sm primary" data-act="pay-modal" data-type="supplier" data-id="${s.id}">دفعة</button>
            <button class="btn sm" data-act="statement" data-type="supplier" data-id="${s.id}">كشف حساب</button>
            <button class="btn sm ghost" data-act="edit-supplier" data-id="${s.id}">✎</button>
          </td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty"><div class="empty-icon">🏢</div><h3>لا يوجد مورّدون</h3><p>أضف مورّديك لتتبع المشتريات والديون</p><button class="btn primary" data-act="open-supplier-modal">+ إضافة مورّد</button></div>`}
      </div>`}`;
}

function supplierModal(s) {
  openModal(s ? 'تعديل المورّد' : 'إضافة مورّد جديد', `
    <form id="supplierForm" class="grid2">
      <div class="field"><label>الاسم *</label><input name="name" required value="${esc(s?.name || '')}"></div>
      <div class="field"><label>الهاتف</label><input name="phone" value="${esc(s?.phone || '')}"></div>
      <div class="field full"><label>ملاحظة / العنوان</label><input name="address" value="${esc(s?.address || '')}"></div>
    </form>`, `<button class="btn" data-act="close-modal">إلغاء</button><button class="btn primary" data-act="submit-supplier" data-id="${s?.id || ''}">حفظ</button>`);
}

let purLines = [];
function openPurchaseModal() {
  purLines = [{ lineId: uidLocal(), itemId: activeItems()[0]?.id || '', kg: 50, unitPrice: '' }];
  openModal('تسجيل شراء بضاعة', `
    <div class="grid2" style="margin-bottom:14px">
      <div class="field"><label>المورّد</label><select id="purSupplier"><option value="">بدون مورّد</option>${state.suppliers.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label>التاريخ</label><input id="purDate" type="date" value="${todayStr()}"></div>
    </div>
    <div class="row" style="justify-content:space-between;margin-bottom:8px"><label style="margin:0">الأصناف المشتراة</label><button class="btn sm" data-act="pur-add-line">+ إضافة صنف</button></div>
    <div id="purLines"></div>
    <div class="grid2" style="margin-top:14px">
      <div class="field"><label>المبلغ المدفوع الآن (اتركه 0 للدين الكامل)</label><input id="purPaid" type="number" min="0" step="any" value="0"></div>
      <div class="field"><label>ملاحظة</label><input id="purNote" placeholder="رقم فاتورة المورّد..."></div>
    </div>
    <div class="totals" style="margin-top:12px"><div class="line grand" style="font-size:18px"><span>إجمالي الشراء</span><span id="purTotal">${money(0)}</span></div>
      <div class="line"><span>باقي للمورّد</span><span id="purCredit" style="color:var(--red);font-weight:800">${money(0)}</span></div></div>`,
    `<button class="btn" data-act="close-modal">إلغاء</button><button class="btn primary" data-act="submit-purchase">حفظ الشراء وتحديث المخزون</button>`);
  renderPurLines();
}
function renderPurLines() {
  const el = $('#purLines');
  if (!el) return;
  const itemOpts = activeItems().map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join('');
  el.innerHTML = purLines.map(l => `<div class="row tight pur-row" style="margin-bottom:8px">
    <select class="pl-item" style="flex:2">${itemOpts}</select>
    <input class="pl-kg" type="number" min="0" step="any" value="${esc(l.kg)}" placeholder="كيلو" style="flex:1">
    <input class="pl-price" type="number" min="0" step="any" value="${esc(l.unitPrice)}" placeholder="سعر/ك" style="flex:1">
    <span class="pl-total money" style="min-width:90px;text-align:left">${money(num(l.kg) * num(l.unitPrice))}</span>
    <button type="button" class="icon-btn" data-act="pur-del-line">×</button>
  </div>`).join('');
  $$('.pur-row', el).forEach((row, idx) => {
    $('.pl-item', row).value = purLines[idx].itemId;
    $('.pl-item', row).onchange = e => { purLines[idx].itemId = e.target.value; };
    $('.pl-kg', row).oninput = e => { purLines[idx].kg = num(e.target.value); updatePurTotals(); };
    $('.pl-price', row).oninput = e => { purLines[idx].unitPrice = num(e.target.value); updatePurTotals(); };
  });
  updatePurTotals();
}
function updatePurTotals() {
  const total = purLines.reduce((a, l) => a + num(l.kg) * num(l.unitPrice), 0);
  const paid = Math.min(num($('#purPaid')?.value), total);
  if ($('#purTotal')) $('#purTotal').textContent = money(total);
  if ($('#purCredit')) $('#purCredit').textContent = money(Math.max(0, total - paid));
  $$('.pur-row').forEach((row, idx) => { $('.pl-total', row).textContent = money(num(purLines[idx].kg) * num(purLines[idx].unitPrice)); });
}

/* ================== Reports ================== */
function viewReports() {
  const range = ui.reportRange;
  const sales = state.sales.filter(s => inRange(s.date, range));
  const purchases = state.purchases.filter(p => inRange(p.date, range));
  const totalSales = sales.reduce((a, s) => a + num(s.total), 0);
  const cash = sales.reduce((a, s) => a + num(s.paid), 0);
  const credit = sales.reduce((a, s) => a + num(s.credit), 0);
  const cogs = sales.reduce((a, s) => a + s.lines.reduce((x, l) => x + num(l.kg) * num(getItem(l.itemId)?.costPrice || 0), 0), 0);
  const profit = totalSales - cogs;
  const purTotal = purchases.reduce((a, p) => a + num(p.total), 0);
  const byItem = {};
  sales.forEach(s => s.lines.forEach(l => {
    const k = l.itemId || l.name;
    if (!byItem[k]) byItem[k] = { name: l.name, kg: 0, amount: 0 };
    byItem[k].kg += num(l.kg);
    byItem[k].amount += num(l.kg) * num(l.unitPrice);
  }));
  const top = Object.values(byItem).sort((a, b) => b.amount - a.amount).slice(0, 10);
  const low = lowStockItems();
  const overdue = state.customers.map(c => ({ ...c, bal: customerBalance(c.id), due: customerNextDue(c.id) }))
    .filter(c => isOverdue(c.due, c.bal));

  // Cashbox / Daily & Range Summary
  const custPayments = state.payments.filter(p => p.partyType === 'customer' && inRange(p.date, range)).reduce((a, p) => a + num(p.amount), 0);
  const supPayments = state.payments.filter(p => p.partyType === 'supplier' && inRange(p.date, range)).reduce((a, p) => a + num(p.amount), 0);
  const purCash = purchases.reduce((a, p) => a + num(p.paid), 0);
  const netCash = cash + custPayments - purCash - supPayments;

  return `<div class="page-head">
      <div><h1>التقارير</h1><p>ملخص المبيعات والأرباح وحركة الأصناف والديون</p></div>
      <div class="seg">
        <button data-act="range" data-val="today" class="${range === 'today' ? 'active' : ''}">اليوم</button>
        <button data-act="range" data-val="week" class="${range === 'week' ? 'active' : ''}">آخر ٧ أيام</button>
        <button data-act="range" data-val="month" class="${range === 'month' ? 'active' : ''}">هذا الشهر</button>
        <button data-act="range" data-val="all" class="${range === 'all' ? 'active' : ''}">الكل</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><div class="stat-label">عدد الفواتير</div><div class="stat-value">${sales.length}</div></div>
      <div class="stat blue"><div class="stat-label">إجمالي المبيعات</div><div class="stat-value" style="font-size:19px">${money(totalSales)}</div></div>
      <div class="stat green"><div class="stat-label">النقدي المقبوض</div><div class="stat-value" style="font-size:19px">${money(cash)}</div></div>
      <div class="stat red"><div class="stat-label">مبيعات بالدين</div><div class="stat-value" style="font-size:19px">${money(credit)}</div></div>
      <div class="stat green"><div class="stat-label">الربح التقديري</div><div class="stat-value" style="font-size:19px">${money(profit)}</div><div class="stat-sub">بناءً على سعر التكلفة المسجّل</div></div>
      <div class="stat"><div class="stat-label">المشتريات</div><div class="stat-value" style="font-size:19px">${money(purTotal)}</div></div>
    </div>
    <div class="card" style="margin-bottom:16px">
      <div class="card-head"><h2>ملخص الصندوق (إغلاق الفترة)</h2><span class="tag blue">النقد الداخل − النقد الخارج</span></div>
      <div class="stats" style="margin-bottom:0">
        <div class="stat green"><div class="stat-label">مبيعات نقدية</div><div class="stat-value" style="font-size:18px">+ ${money(cash)}</div></div>
        <div class="stat green"><div class="stat-label">دفعات من الزبائن</div><div class="stat-value" style="font-size:18px">+ ${money(custPayments)}</div></div>
        <div class="stat red"><div class="stat-label">مشتريات نقدية + دفعات مورّدين</div><div class="stat-value" style="font-size:18px">− ${money(purCash + supPayments)}</div></div>
        <div class="stat blue"><div class="stat-label">صافي النقد في الصندوق</div><div class="stat-value" style="font-size:20px">${money(netCash)}</div></div>
      </div>
    </div>
    <div class="grid2" style="align-items:start">
      <div class="card">
        <div class="card-head"><h2>أكثر الأصناف مبيعاً</h2></div>
        ${top.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>المبلغ</th></tr></thead><tbody>${top.map(t => `<tr><td><strong>${esc(t.name)}</strong></td><td class="td-num">${kgStr(t.kg)} كيلو</td><td class="td-num">${money(t.amount)}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty"><p>لا توجد مبيعات في هذه الفترة</p></div>'}
      </div>
      <div class="card">
        <div class="card-head"><h2>تنبيهات</h2></div>
        ${low.length || overdue.length ? `
          ${low.length ? `<h3 style="font-size:14px;color:var(--red);margin:0 0 8px">أصناف قاربت على النفاد</h3>
          <div class="table-wrap" style="margin-bottom:14px"><table><thead><tr><th>الصنف</th><th>الباقي</th></tr></thead><tbody>${low.map(i => `<tr><td>${esc(i.name)}</td><td class="td-num">${kgStr(i.stockKg)} كيلو</td></tr>`).join('')}</tbody></table></div>` : ''}
          ${overdue.length ? `<h3 style="font-size:14px;color:var(--red);margin:0 0 8px">ديون متأخّرة</h3>
          <div class="table-wrap"><table><thead><tr><th>الزبون</th><th>الاستحقاق</th><th>المبلغ</th></tr></thead><tbody>${overdue.map(c => `<tr><td>${esc(c.name)}</td><td class="td-num">${fmtDate(c.due)}</td><td class="td-num">${money(c.bal)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ` : '<div class="empty"><p>كل شي تمام، ما فيه تنبيهات حالياً ✓</p></div>'}
      </div>
    </div>
    <div class="card" style="margin-top:16px">
      <div class="card-head"><h2>آخر الفواتير</h2><span class="small muted">تقدر تعيد طباعة الوصل أو تصحّح بيع بالخطأ</span></div>
      ${sales.length ? `<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>التاريخ</th><th>الزبون</th><th>الإجمالي</th><th>المدفوع</th><th>الدّين</th><th style="text-align:left">إجراءات</th></tr></thead>
        <tbody>${[...sales].reverse().slice(0, 30).map(s => `<tr>
          <td class="td-num">#${s.no}</td><td class="td-num">${fmtDate(s.date)} ${fmtTime(s.date)}</td>
          <td>${s.customerId ? esc(getCustomer(s.customerId)?.name || '—') : 'نقدي'}</td>
          <td class="td-num"><strong>${money(s.total)}</strong></td><td class="td-num">${money(s.paid)}</td>
          <td class="td-num" style="color:${num(s.credit) > 0 ? 'var(--red)' : 'inherit'}">${money(s.credit)}</td>
          <td class="td-actions">
            <button class="btn sm" data-act="reprint" data-id="${s.id}">وصل</button>
            <button class="btn sm danger" data-act="del-sale" data-id="${s.id}">حذف</button>
          </td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><p>لا توجد فواتير في هذه الفترة</p></div>'}
    </div>`;
}

/* ================== Settings ================== */
function viewSettings() {
  const s = state.settings;
  return `<div class="page-head"><div><h1>الإعدادات</h1><p>بيانات المحل والوصل والنسخ الاحتياطي والمزامنة</p></div></div>
    <div class="grid2" style="align-items:start">
      <div class="card">
        <div class="card-head"><h2>بيانات المحل والوصل</h2></div>
        <form id="settingsForm" class="grid2">
          <div class="field full"><label>اسم المحل</label><input name="shopName" value="${esc(s.shopName || '')}"></div>
          <div class="field"><label>رقم الهاتف</label><input name="phone" value="${esc(s.phone || '')}"></div>
          <div class="field"><label>العنوان</label><input name="address" value="${esc(s.address || '')}"></div>
          <div class="field"><label>تقريب المبالغ عند البيع</label>
            <select name="rounding">
              <option value="0" ${num(s.rounding) === 0 ? 'selected' : ''}>بدون تقريب (بالدينار)</option>
              <option value="500" ${num(s.rounding) === 500 ? 'selected' : ''}>لأقرب 500 دينار</option>
              <option value="1000" ${num(s.rounding) === 1000 ? 'selected' : ''}>لأقرب 1,000 دينار</option>
            </select></div>
          <div class="field"><label>أيام تنبيه الاستحقاق الافتراضية</label><input name="dueReminderDays" type="number" min="1" max="90" value="${esc(s.dueReminderDays || 7)}"></div>
          <div class="field full"><label>عبارة أسفل الوصل</label><input name="receiptFooter" value="${esc(s.receiptFooter || '')}"></div>
          <div class="field full"><button class="btn primary" data-act="save-settings">حفظ الإعدادات</button></div>
        </form>
      </div>
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="card">
          <div class="card-head"><h2>المزامنة بين الكاونتر والجوال</h2></div>
          <p class="small muted" style="margin-top:0">افتح نفس هذا الرابط على جهاز الكاونتر وجوالك لتشوفوا نفس البيانات مباشرة، أو انسخ رابط «المتابعة فقط» لتلفونك.</p>
          <div class="row">
            <button class="btn" data-act="copy-link">نسخ رابط الكاونتر</button>
            <button class="btn primary" data-act="copy-view-link">📱 نسخ رابط المتابعة للتلفون (قراءة فقط)</button>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>النسخ الاحتياطي</h2></div>
          <p class="small muted" style="margin-top:0">يُحفظ نسخة تلقائية يومياً على الخادم، وتقدر تنزّل نسخة بيدك أو تستعيدها.</p>
          <div class="row">
            <button class="btn" data-act="export-backup">⬇ تنزيل نسخة احتياطية</button>
            <button class="btn" data-act="import-backup">⬆ استعادة من ملف</button>
            <input id="restoreFile" type="file" accept="application/json,.json" style="display:none">
          </div>
        </div>
        <div class="card" style="border-color:#f0c7c0">
          <div class="card-head"><h2 style="color:var(--red)">منطقة الخطر</h2></div>
          <p class="small muted" style="margin-top:0">مسح كل الأصناف والفواتير والديون. اكتب «مسح» للتأكيد.</p>
          <div class="row"><input id="wipeConfirm" placeholder="اكتب: مسح" style="max-width:140px"><button class="btn danger" data-act="wipe">مسح كل البيانات</button></div>
        </div>
      </div>
    </div>`;
}

/* ================== Modal ================== */
function openModal(title, body, footer) {
  $('#modalRoot').innerHTML = `<div class="modal-backdrop" data-act="backdrop">
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${title}</h3><button class="modal-close" data-act="close-modal" aria-label="إغلاق">×</button></div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div></div>`;
}
function closeModal() { $('#modalRoot').innerHTML = ''; }

/* ================== Receipt & Print ================== */
function receiptHtml(sale, copyLabel = '') {
  const s = state.settings;
  const rows = sale.lines.map(l => `<tr>
    <td>${esc(l.name)}${l.packageName ? `<br><span style="font-size:10px;color:#666">${esc(l.packageName)}</span>` : ''}</td>
    <td style="text-align:center">${kgStr(l.kg)}</td>
    <td style="text-align:center">${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(l.unitPrice)}</td>
    <td style="text-align:left">${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(l.kg * l.unitPrice)}</td>
  </tr>`).join('');
  const cust = sale.customerId ? getCustomer(sale.customerId)?.name || 'زبون' : 'نقدي';
  return `<div class="rcpt" style="width:92mm;margin:0 auto;font-family:Tahoma,Arial,sans-serif;color:#111;font-size:12px">
    <div style="text-align:center;border-bottom:2px solid #333;padding-bottom:6px;margin-bottom:8px">
      <div style="font-size:17px;font-weight:bold">${esc(s.shopName || 'أسواق أبو ياسر للغذائية')}</div>
      <div style="font-size:10.5px;color:#555">${esc(s.address || '')} ${s.phone ? ' | ' + esc(s.phone) : ''}</div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;margin-bottom:4px">
      <span>وصل بيع رقم: <strong>#${sale.no}</strong> ${copyLabel ? `(${copyLabel})` : ''}</span>
      <span>${fmtDate(sale.date)} — ${fmtTime(sale.date)}</span>
    </div>
    <div style="font-size:10.5px;margin-bottom:7px">الزبون: <strong>${esc(cust)}</strong> &nbsp;|&nbsp; النوع: ${sale.type === 'wholesale' ? 'جملة' : 'مفرد'}</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid #333"><th style="text-align:right;padding:4px 2px">الصنف</th><th style="text-align:center">كيلو</th><th style="text-align:center">سعر/ك</th><th style="text-align:left">المبلغ</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div style="border-top:1px dashed #555;margin-top:6px;padding-top:6px">
      <div style="display:flex;justify-content:space-between"><span>المجموع</span><span>${new Intl.NumberFormat('en-US').format(sale.subtotal)} ${esc(s.currency || 'د.ع')}</span></div>
      ${num(sale.discount) > 0 ? `<div style="display:flex;justify-content:space-between"><span>الخصم</span><span>- ${new Intl.NumberFormat('en-US').format(sale.discount)}</span></div>` : ''}
      ${num(sale.total) !== Math.round(num(sale.subtotal) - num(sale.discount)) ? `<div style="display:flex;justify-content:space-between"><span>التقريب</span><span>${num(sale.total) > num(sale.subtotal) - num(sale.discount) ? '+' : '-'} ${new Intl.NumberFormat('en-US').format(Math.abs(num(sale.total) - (num(sale.subtotal) - num(sale.discount))))}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:bold;margin-top:3px"><span>الإجمالي</span><span>${new Intl.NumberFormat('en-US').format(sale.total)} ${esc(s.currency || 'د.ع')}</span></div>
      <div style="display:flex;justify-content:space-between;color:#1a6b3c"><span>المدفوع</span><span>${new Intl.NumberFormat('en-US').format(sale.paid)}</span></div>
      ${num(sale.credit) > 0 ? `<div style="display:flex;justify-content:space-between;color:#b83a2d;font-weight:bold"><span>متبقّي دين</span><span>${new Intl.NumberFormat('en-US').format(sale.credit)}${sale.dueDate ? ' — استحقاق ' + fmtDate(sale.dueDate) : ''}</span></div>` : ''}
    </div>
    ${sale.note ? `<div style="font-size:10px;margin-top:5px">ملاحظة: ${esc(sale.note)}</div>` : ''}
    <div style="text-align:center;margin-top:12px;padding-top:6px;border-top:1px dashed #999;font-size:10px;color:#555">${esc(s.receiptFooter || 'شكراً لتعاملكم معنا')}</div>
  </div>`;
}

function showReceipt(sale) {
  openModal('وصل البيع #' + sale.no, `<div class="receipt-preview">${receiptHtml(sale)}</div>`, `
    <button class="btn" data-act="open-print-page" data-id="${sale.id}">فتح صفحة الطباعة</button>
    <button class="btn primary" data-act="do-print" data-id="${sale.id}">🖨 طباعة (أصل + صورة)</button>
    <button class="btn" data-act="close-modal">إغلاق</button>`);
}

function printDocHtml(innerHtml) {
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة</title>
    <style>@page{size:A4;margin:8mm}body{margin:0;background:#fff}.sheet{width:92mm;margin:0 auto 10mm;padding:0}.cut{border-top:1px dashed #888;max-width:92mm;margin:6mm auto;position:relative;text-align:center;color:#888;font-size:9px}.cut span{background:#fff;padding:0 6px;position:relative;top:-7px}@media print{.no-print{display:none}}</style>
    </head><body>${innerHtml}<script>window.addEventListener('load',function(){setTimeout(function(){try{window.print()}catch(e){}},300)});<\/script></body></html>`;
}
function printReceipt(sale) {
  const html = printDocHtml(`<div class="sheet">${receiptHtml(sale, 'الأصل — للزبون')}</div>
    <div class="cut"><span>✂ قصّ هنا — صورة المحل</span></div>
    <div class="sheet">${receiptHtml(sale, 'الصورة — للمحل')}</div>`);
  try {
    const frame = $('#printFrame');
    frame.srcdoc = html;
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast('استخدم زر «فتح صفحة الطباعة» ثم Ctrl+P', true); } };
  } catch (e) { toast('استخدم زر «فتح صفحة الطباعة»', true); }
}
function openPrintWindow(html) {
  try {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { toast('تعذّر فتح نافذة الطباعة', true); }
}
function printStatement(partyType, partyId) {
  const isSup = partyType === 'supplier';
  const party = isSup ? getSupplier(partyId) : getCustomer(partyId);
  if (!party) return;
  const bal = isSup ? supplierBalance(partyId) : customerBalance(partyId);
  const tx = [];
  (isSup ? state.purchases.filter(p => p.supplierId === partyId) : state.sales.filter(s => s.customerId === partyId))
    .forEach(x => tx.push({ date: x.date, text: (isSup ? 'شراء #' : 'بيع #') + x.no, debit: x.credit, credit: x.paid }));
  state.payments.filter(p => p.partyType === partyType && p.partyId === partyId)
    .forEach(p => tx.push({ date: p.date, text: 'دفعة', debit: 0, credit: p.amount }));
  tx.sort((a, b) => new Date(a.date) - new Date(b.date));
  let run = 0;
  const rows = tx.map(t => { run += num(t.debit) - num(t.credit); return `<tr><td>${fmtDate(t.date)}</td><td>${esc(t.text)}</td><td>${t.debit ? new Intl.NumberFormat('en-US').format(t.debit) : '—'}</td><td>${t.credit ? new Intl.NumberFormat('en-US').format(t.credit) : '—'}</td><td>${new Intl.NumberFormat('en-US').format(run)}</td></tr>`; }).join('');
  const html = printDocHtml(`<div class="sheet" style="font-family:Tahoma,Arial;font-size:12px">
    <h2 style="text-align:center;margin:0">${esc(state.settings.shopName || '')}</h2>
    <p style="text-align:center;font-size:11px;margin:2px 0 12px">كشف حساب ${isSup ? 'مورّد' : 'زبون'} — ${fmtDate(new Date().toISOString())}</p>
    <p>الاسم: <strong>${esc(party.name)}</strong> &nbsp;|&nbsp; الرصيد الحالي: <strong>${new Intl.NumberFormat('en-US').format(bal)} ${esc(state.settings.currency || 'د.ع')}</strong></p>
    <table style="width:100%;border-collapse:collapse"><thead><tr style="border-bottom:1px solid #333"><th>التاريخ</th><th>البيان</th><th>عليه</th><th>دفع</th><th>الرصيد</th></tr></thead><tbody>${rows}</tbody></table>
  </div>`);
  openPrintWindow(html);
}

/* ================== Events ================== */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;

  if (act === 'backdrop') { if (e.target === el) closeModal(); return; }
  if (act === 'close-modal') { closeModal(); return; }

  /* Tabs */
  if (act === 'tab') { switchTab(el.dataset.tab); return; }

  /* POS */
  if (act === 'pos-type') { ui.posType = el.dataset.val; render(); return; }
  if (act === 'pos-cat') { ui.category = el.dataset.val; render(); return; }
  if (act === 'add-item') { const it = getItem(el.dataset.item); if (it) cartAdd(it, null); return; }
  if (act === 'add-pkg') {
    const it = getItem(el.dataset.item);
    const pkg = (it?.packages || []).find(p => p.id === el.dataset.pkg);
    if (it && pkg) cartAdd(it, pkg);
    return;
  }
  if (act === 'cart-del') { ui.cart = ui.cart.filter(l => l.lineId !== el.dataset.line); render(); return; }
  if (act === 'cart-clear') { ui.cart = []; ui.discount = ''; ui.paid = ''; ui.paidMode = 'full'; render(); return; }
  if (act === 'quick-kg') {
    const l = ui.cart.find(x => x.lineId === el.dataset.line);
    if (l) { l.kg = num(el.dataset.val); l.packageName = ''; render(); }
    return;
  }
  if (act === 'cart-pkg') {
    const l = ui.cart.find(x => x.lineId === el.dataset.line);
    const it = getItem(l?.itemId);
    const p = (it?.packages || []).find(x => x.id === el.dataset.pkg);
    if (l && p) {
      l.kg = num(p.kg); l.packageName = p.name; l.pkgKg = num(p.kg);
      if (num(p.price) > 0 && num(p.kg) > 0) l.unitPrice = num(p.price) / num(p.kg);
      render();
    }
    return;
  }
  if (act === 'pay-mode') {
    const t = cartTotals();
    ui.paidMode = el.dataset.val;
    if (el.dataset.val === 'half') { ui.paidMode = 'custom'; ui.paid = Math.round(t.total / 2); }
    if (el.dataset.val === 'full' || el.dataset.val === 'none') ui.paid = '';
    render(); return;
  }
  if (act === 'save-sale' || act === 'save-sale-noprint') {
    const t = cartTotals();
    if (!ui.cart.length) return toast('الفاتورة فارغة', true);
    if (t.credit > 0 && !ui.customerId) return toast('اختر الزبون أولاً حتى يُسجّل الدين على حسابه', true);
    const due = $('#posDue')?.value || '';
    const note = $('#posNote')?.value || '';
    const body = {
      lines: ui.cart.map(l => ({ itemId: l.itemId, name: l.name, kg: num(l.kg), unitPrice: num(l.unitPrice), packageName: l.packageName })),
      discount: num(ui.discount),
      paid: t.paid,
      customerId: ui.customerId || null,
      type: ui.posType,
      dueDate: t.credit > 0 ? due : '',
      note
    };
    const sale = await mutate('POST', 'sales', body, 'تم تسجيل البيع ✓');
    if (sale) {
      ui.cart = []; ui.discount = ''; ui.paid = ''; ui.paidMode = 'full'; ui.dueDate = ''; ui.note = '';
      render();
      if (act === 'save-sale') showReceipt(sale);
    }
    return;
  }

  /* Items */
  if (act === 'open-item-modal') { itemModal(null); return; }
  if (act === 'edit-item') { itemModal(getItem(id)); return; }
  if (act === 'adjust-item') { adjustModal(id); return; }
  if (act === 'del-item') {
    const it = getItem(id);
    if (confirm(`حذف الصنف «${it.name}»؟`)) await mutate('DELETE', 'items/' + id, null, 'تم الحذف');
    return;
  }
  if (act === 'pkg-add') { $('#pkgRows')?.insertAdjacentHTML('beforeend', pkgRowHtml()); return; }
  if (act === 'pkg-del') { e.target.closest('.pkg-row')?.remove(); return; }
  if (act === 'submit-item') {
    const form = $('#itemForm');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const body = {
      name: fd.get('name'), category: fd.get('category'), unitType: fd.get('unitType') || 'kg',
      retailPrice: fd.get('retailPrice'), wholesalePrice: fd.get('wholesalePrice'),
      costPrice: fd.get('costPrice'), stockKg: fd.get('stockKg'),
      minStockKg: fd.get('minStockKg'), defaultBagKg: fd.get('defaultBagKg'),
      packages: $$('.pkg-row').map(r => ({ name: $('.pkg-name', r).value, kg: $('.pkg-kg', r).value, price: $('.pkg-price', r).value }))
    };
    const res = await mutate(id ? 'PUT' : 'POST', id ? 'items/' + id : 'items', body, id ? 'تم تعديل الصنف ✓' : 'تمت إضافة الصنف ✓');
    if (res) closeModal();
    return;
  }
  if (act === 'submit-adjust') {
    const newStock = $('#adjNew')?.value;
    const note = $('#adjNote')?.value;
    const res = await mutate('POST', 'adjustments', { itemId: id, newStock, note }, 'تم تحديث المخزون ✓');
    if (res) closeModal();
    return;
  }

  /* Customers */
  if (act === 'cust-filter') { ui.custFilter = el.dataset.val; render(); return; }
  if (act === 'open-customer-modal') { customerModal(null); return; }
  if (act === 'edit-customer') { customerModal(getCustomer(id)); return; }
  if (act === 'submit-customer') {
    const form = $('#customerForm');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const body = { name: fd.get('name'), phone: fd.get('phone'), address: fd.get('address') };
    const res = await mutate(id ? 'PUT' : 'POST', id ? 'customers/' + id : 'customers', body, 'تم الحفظ ✓');
    if (res) { closeModal(); render(); }
    return;
  }
  if (act === 'pay-modal') { paymentModal(el.dataset.type, id); return; }
  if (act === 'submit-payment') {
    const form = $('#paymentForm');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const res = await mutate('POST', 'payments', {
      partyType: el.dataset.type, partyId: id, amount: fd.get('amount'), date: fd.get('date'), note: fd.get('note')
    }, 'تم تسجيل الدفعة ✓');
    if (res) closeModal();
    return;
  }
  if (act === 'statement') { statementModal(el.dataset.type); return; }
  if (act === 'print-statement') {
    const pid = $('#stmtParty')?.value;
    if (pid) printStatement(el.dataset.type, pid);
    return;
  }
  if (act === 'whatsapp') {
    const c = getCustomer(id);
    const bal = customerBalance(id);
    const due = customerNextDue(id);
    let ph = (c.phone || '').replace(/\D/g, '');
    if (ph.startsWith('07')) ph = '964' + ph.slice(1);
    const msg = `السلام عليكم ${c.name}، نذكّركم بوجود مبلغ ${money(bal)} لدينا${due ? ' مستحق بتاريخ ' + fmtDate(due) : ''}. نرجو التسوية، وشكراً لتعاملكم مع ${state.settings.shopName || 'محلنا'}.`;
    window.open(`https://wa.me/${ph}?text=${encodeURIComponent(msg)}`, '_blank');
    return;
  }

  /* Suppliers & Purchases */
  if (act === 'sup-tab') { ui.supTab = el.dataset.val; render(); return; }
  if (act === 'open-supplier-modal') { supplierModal(null); return; }
  if (act === 'edit-supplier') { supplierModal(getSupplier(id)); return; }
  if (act === 'submit-supplier') {
    const form = $('#supplierForm');
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const res = await mutate(id ? 'PUT' : 'POST', id ? 'suppliers/' + id : 'suppliers',
      { name: fd.get('name'), phone: fd.get('phone'), address: fd.get('address') }, 'تم الحفظ ✓');
    if (res) closeModal();
    return;
  }
  if (act === 'open-purchase-modal') {
    if (!activeItems().length) return toast('أضف صنفاً أولاً قبل تسجيل الشراء', true);
    openPurchaseModal(); return;
  }
  if (act === 'pur-add-line') {
    purLines.push({ lineId: uidLocal(), itemId: activeItems()[0]?.id || '', kg: '', unitPrice: '' });
    renderPurLines(); return;
  }
  if (act === 'pur-del-line') {
    const idx = $$('.pur-row').indexOf(e.target.closest('.pur-row'));
    if (idx >= 0 && purLines.length > 1) { purLines.splice(idx, 1); renderPurLines(); }
    return;
  }
  if (act === 'submit-purchase') {
    const lines = $$('.pur-row').map((r, i) => ({
      itemId: purLines[i].itemId, kg: $('.pl-kg', r).value, unitPrice: $('.pl-price', r).value
    })).filter(l => num(l.kg) > 0);
    if (!lines.length) return toast('أدخل وزناً صحيحاً لصنف واحد على الأقل', true);
    const body = {
      supplierId: $('#purSupplier')?.value || null,
      date: $('#purDate')?.value || new Date().toISOString(),
      paid: $('#purPaid')?.value || 0,
      note: $('#purNote')?.value || '',
      lines
    };
    const res = await mutate('POST', 'purchases', body, 'تم تسجيل الشراء وتحديث المخزون ✓');
    if (res) closeModal();
    return;
  }

  /* Reports */
  if (act === 'range') { ui.reportRange = el.dataset.val; render(); return; }
  if (act === 'reprint') { const sale = state.sales.find(s => s.id === id); if (sale) showReceipt(sale); return; }
  if (act === 'del-sale') {
    if (confirm('حذف هذا البيع؟ سيُعاد الوزن إلى المخزون ويُعدّل حساب الزبون.')) await mutate('DELETE', 'sales/' + id, null, 'تم حذف البيع');
    return;
  }

  /* Receipt */
  if (act === 'do-print') { const sale = state.sales.find(s => s.id === id); if (sale) printReceipt(sale); return; }
  if (act === 'open-print-page') {
    const sale = state.sales.find(s => s.id === id);
    if (sale) openPrintWindow(printDocHtml(`<div class="sheet">${receiptHtml(sale, 'الأصل — للزبون')}</div><div class="cut"><span>✂ قصّ هنا — صورة المحل</span></div><div class="sheet">${receiptHtml(sale, 'الصورة — للمحل')}</div>`));
    return;
  }

  /* Settings */
  if (act === 'save-settings') {
    const fd = new FormData($('#settingsForm'));
    const body = Object.fromEntries(fd.entries());
    await mutate('PUT', 'settings', body, 'تم حفظ الإعدادات ✓');
    return;
  }
  if (act === 'copy-link') {
    try { await navigator.clipboard.writeText(location.origin); toast('تم نسخ رابط الكاونتر ✓'); }
    catch { prompt('انسخ هذا الرابط:', location.origin); }
    return;
  }
  if (act === 'copy-view-link') {
    const url = location.origin + '/?mode=view';
    try { await navigator.clipboard.writeText(url); toast('تم نسخ رابط المتابعة للتلفون ✓'); }
    catch { prompt('انسخ رابط المتابعة للتلفون:', url); }
    return;
  }
  if (act === 'export-backup') {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `grain-shop-backup-${todayStr()}.json`;
    a.click();
    return;
  }
  if (act === 'import-backup') { $('#restoreFile')?.click(); return; }
  if (act === 'wipe') {
    if ($('#wipeConfirm')?.value.trim() !== 'مسح') return toast('اكتب كلمة «مسح» للتأكيد', true);
    if (!confirm('هل أنت متأكد من مسح جميع البيانات؟ لا يمكن التراجع.')) return;
    const clean = { settings: state.settings, items: [], customers: [], suppliers: [], sales: [], purchases: [], payments: [], adjustments: [], seq: { sale: 0, purchase: 0 } };
    await mutate('POST', 'restore', clean, 'تم مسح البيانات');
    return;
  }
});

/* Input / change events */
document.addEventListener('input', async e => {
  const t = e.target;
  if (t.id === 'posSearch') { ui.search = t.value; render(); return; }
  if (t.id === 'itemSearch') { ui.itemSearch = t.value; render(); $('#itemSearch')?.focus(); return; }
  if (t.id === 'custSearch') { ui.custSearch = t.value; render(); $('#custSearch')?.focus(); return; }
  if (t.id === 'posDiscount') { ui.discount = t.value; updateInvoiceTotalsOnly(); return; }
  if (t.id === 'posPaid') { ui.paid = t.value; ui.paidMode = 'custom'; updateInvoiceTotalsOnly(); return; }
  if (t.dataset.cart) {
    const l = ui.cart.find(x => x.lineId === t.dataset.cart);
    if (l) {
      l[t.dataset.field] = num(t.value);
      if (t.dataset.field === 'kg') l.packageName = '';
      const box = t.closest('.cart-line');
      if (box) $('.cart-line-total', box).textContent = money(num(l.kg) * num(l.unitPrice));
      updateInvoiceTotalsOnly();
    }
    return;
  }
  if (t.id === 'purPaid') updatePurTotals();
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'posCustomer') { ui.customerId = t.value; updateInvoiceTotalsOnly(); return; }
  if (t.id === 'posDue') { ui.dueDate = t.value; return; }
  if (t.id === 'posNote') { ui.note = t.value; return; }
  if (t.id === 'stmtParty') { renderStatementBody(t.value, t.closest('.modal')?.querySelector('[data-act="print-statement"]')?.dataset.type || 'customer'); return; }
  if (t.id === 'restoreFile' && t.files?.[0]) {
    try {
      const json = JSON.parse(await t.files[0].text());
      if (confirm('استعادة هذه النسخة ستستبدل البيانات الحالية، هل تريد المتابعة؟')) {
        await mutate('POST', 'restore', json, 'تمت الاستعادة ✓');
      }
    } catch { toast('ملف غير صالح', true); }
    t.value = '';
  }
});

function updateInvoiceTotalsOnly() {
  if (ui.tab !== 'pos') return;
  const t = cartTotals();
  const box = $('.totals', $('.invoice'));
  if (!box) return;
  box.innerHTML = `
    <div class="line"><span>المجموع</span><span class="money">${money(t.linesTotal)}</span></div>
    ${t.discount > 0 ? `<div class="line"><span>الخصم</span><span class="money">− ${money(t.discount)}</span></div>` : ''}
    <div class="line grand"><span>الإجمالي</span><span>${money(t.total)}</span></div>
    <div class="line"><span>المدفوع نقدي</span><span class="money" style="color:var(--green)">${money(t.paid)}</span></div>
    ${t.credit > 0 ? `<div class="line due"><span>متبقّي دين ${ui.customerId ? '' : '(بدون زبون مسجّل!)'}</span><span>${money(t.credit)}</span></div>` : ''}`;
}

/* Boot */
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab');
  if (b) switchTab(b.dataset.tab);
});

refresh();
setInterval(() => { if (!document.querySelector('.modal-backdrop')) refresh(); }, 12000);
