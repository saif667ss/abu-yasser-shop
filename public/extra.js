'use strict';
const per = i => num(i?.count) || 1;
const stockText = i => {
  const q = num(i.stockKg), f = per(i);
  if (f === 1) return `${kgStr(q)} ${esc(i.rUnit || i.wUnit || '')}`;
  const w = Math.trunc(q / f), r = Math.round((q - w * f) * 1000) / 1000;
  return `${w} ${esc(i.wUnit)}${r ? ` + ${kgStr(r)} ${esc(i.rUnit)}` : ''}`;
};
const unitButtons = i => [
  i.wUnit ? `<button class="btn sm primary" data-unit="w" data-item="${i.id}">${esc(i.wUnit)}<br>${money(num(i.wholesalePrice) * per(i))}</button>` : '',
  i.rUnit ? `<button class="btn sm" data-unit="r" data-item="${i.id}">${esc(i.rUnit)}<br>${money(i.retailPrice)}</button>` : ''
].join('');
function addUnit(item, kind) {
  const w = kind === 'w', factor = w ? per(item) : 1, name = w ? item.wUnit : item.rUnit;
  const line = ui.cart.find(l => l.itemId === item.id && l.packageName === name);
  if (line) line.kg += factor;
  else ui.cart.push({ lineId: uidLocal(), itemId: item.id, name: item.name, kg: factor, factor, unitPrice: num(w ? item.wholesalePrice : item.retailPrice), packageName: name });
  render();
}
function scanCode(code) {
  code = String(code).trim();
  for (const i of activeItems()) {
    const kind = i.barcodeW === code ? 'w' : i.barcodeR === code ? 'r' : '';
    if (kind) { addUnit(i, kind); toast('أضيفت: ' + i.name); return true; }
  }
  return false;
}
function openCamera(done) {
  if (!window.Html5Qrcode) return toast('تعذّر تحميل قارئ الكاميرا، تأكد من النت', true);
  const box = document.createElement('div');
  box.className = 'modal-backdrop';
  box.innerHTML = '<div class="modal" style="padding:14px"><div id="cam"></div><button class="btn" id="camClose">إغلاق</button></div>';
  document.body.append(box);
  const cam = new Html5Qrcode('cam');
  let closed = false;
  const close = async () => { if (closed) return; closed = true; try { await cam.stop(); } catch {} box.remove(); };
  box.querySelector('#camClose').onclick = close;
  cam.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 260, height: 160 } }, code => { if (!closed) { close(); done(code); } })
    .catch(() => { close(); toast('اسمح للمتصفح باستعمال الكاميرا', true); });
}
async function importExcel(file) {
  if (!window.XLSX) return toast('تعذّر تحميل قارئ Excel، تأكد من النت', true);
  const wb = XLSX.read(await file.arrayBuffer());
  const rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '' }) : [];
  const t = v => String(v ?? '').trim(), n = v => num(t(v).replace(/[,،]/g, ''));
  const items = [], skipped = [], noRetail = [];
  for (const r of rows('المواد')) {
    const name = t(r['اسم المادة']), wUnit = t(r['وحدة الجملة']), whole = n(r['سعر الجملة']), buy = n(r['سعر الشراء']);
    if (!name) continue;
    if (!wUnit || !whole || !buy) { skipped.push(name); continue; }
    let rUnit = t(r['وحدة المفرد']), count = n(r['العدد داخل وحدة الجملة']), retail = n(r['سعر المفرد']);
    if (!rUnit || !count || !retail) { if (rUnit) noRetail.push(name); rUnit = ''; count = 1; retail = 0; }
    const item = { name, category: t(r['الصنف']) || t(r['القسم']), wUnit, rUnit, count, wholesalePrice: whole / count, retailPrice: retail || whole, costPrice: buy / count,
      barcodeW: t(r['باركود الجملة']), barcodeR: t(r['باركود المفرد']) };
    const has = t(r['الموجود بالمحل (بوحدة الجملة)']);
    if (has !== '') item.stockKg = n(has) * count;
    items.push(item);
  }
  const debts = (sheet, who, amount) => rows(sheet).filter(r => t(r[who])).map(r => ({ name: t(r[who]), phone: t(r['رقم الهاتف']), opening: n(r[amount]),
    openingDue: typeof r['تاريخ الاستحقاق'] === 'number' ? new Date(Math.round((r['تاريخ الاستحقاق'] - 25569) * 864e5)).toISOString().slice(0, 10) : t(r['تاريخ الاستحقاق']) }));
  const info = Object.fromEntries(rows('معلومات المحل').map(r => [t(r['البيان']), t(r['المعلومة'])]));
  const settings = {};
  for (const [k, label] of [['shopName', 'اسم المحل'], ['phone', 'رقم الهاتف'], ['address', 'العنوان'], ['receiptFooter', 'عبارة أسفل الوصل'], ['rounding', 'تقريب المبالغ (بدون / 500 / 1000)']]) if (info[label]) settings[k] = info[label];
  const list = a => a.length ? `${a.length} (${a.slice(0, 5).join('، ')}...)` : '0';
  if (!confirm(`جاهز للاستيراد: ${items.length} مادة\nمتروكة لنقص البيانات: ${list(skipped)}\nدخلت جملة فقط لنقص المفرد: ${list(noRetail)}\nنكمل؟`)) return;
  await mutate('POST', 'import', { items, settings, customers: debts('ديون الزبائن', 'اسم الزبون', 'المبلغ المطلوب منه'), suppliers: debts('ديون المورّدين', 'اسم المورّد', 'المبلغ المطلوب له') }, 'تم الاستيراد');
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-unit],[data-x]');
  if (!el) return;
  if (el.dataset.unit) return addUnit(getItem(el.dataset.item), el.dataset.unit);
  const x = el.dataset.x;
  if (x === 'scan') openCamera(c => { if (!scanCode(c)) toast('الباركود غير مربوط بمادة: ' + c, true); });
  if (x === 'import') $('#xlsxFile').click();
  if (x === 'code') openCamera(c => { $(`[name="${el.dataset.for}"]`).value = c; });
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'xlsxFile' || !e.target.files[0]) return;
  try { await importExcel(e.target.files[0]); } catch { toast('ملف Excel غير صالح', true); }
  e.target.value = '';
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'posSearch' && scanCode(e.target.value)) { ui.search = ''; render(); }
});
