const DEFAULT_DB = {
  version: 1,
  seq: { sale: 0, purchase: 0 },
  settings: {
    shopName: 'أسواق أبو ياسر للغذائية',
    phone: '',
    address: '',
    currency: 'د.ع',
    rounding: 'none',
    dueReminderDays: 7,
    receiptFooter: 'شكراً لتعاملكم معنا'
  },
  items: [],
  customers: [],
  suppliers: [],
  sales: [],
  purchases: [],
  payments: [],
  adjustments: []
};

const num = (v, fb = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
const uid = (p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
const roundMoney = (val, settings) => {
  const n = num(val);
  const r = settings?.rounding;
  if (r === '500' || r === 500) return Math.round(n / 500) * 500;
  if (r === '1000' || r === 1000) return Math.round(n / 1000) * 1000;
  return Math.round(n);
};

const extra = b => ({ wUnit: String(b.wUnit || '').trim(), rUnit: String(b.rUnit || '').trim(), count: num(b.count) || 1, barcodeW: String(b.barcodeW || '').trim(), barcodeR: String(b.barcodeR || '').trim() });
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
const fail = (msg, status = 400) => json({ error: msg }, status);

async function loadDB(env) {
  const row = await env.DB.prepare('SELECT data FROM shop_state WHERE id = ?').bind('main').first();
  if (!row) {
    const fresh = structuredClone(DEFAULT_DB);
    await saveDB(env, fresh);
    return fresh;
  }
  return JSON.parse(row.data);
}

async function saveDB(env, db) {
  await env.DB.prepare(
    'INSERT INTO shop_state (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
  ).bind('main', JSON.stringify(db), new Date().toISOString()).run();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;

    if (!p.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const method = request.method;
    let body = {};
    if (method === 'POST' || method === 'PUT') {
      try { body = await request.json(); } catch { return fail('بيانات غير صالحة'); }
    }

    const db = await loadDB(env);

    // GET /api/state
    if (method === 'GET' && p === '/api/state') {
      return json(db);
    }

    // PUT /api/settings
    if (method === 'PUT' && p === '/api/settings') {
      db.settings = { ...db.settings, ...body };
      await saveDB(env, db);
      return json(db.settings);
    }

    // ITEMS
    if (p === '/api/items' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (!name) return fail('اسم الصنف مطلوب');
      const item = {
        id: uid('itm'),
        name, ...extra(body),
        category: String(body.category || 'حبوب').trim(),
        retailPrice: num(body.retailPrice),
        wholesalePrice: num(body.wholesalePrice || body.retailPrice),
        costPrice: num(body.costPrice),
        stockKg: num(body.stockKg),
        minStockKg: num(body.minStockKg),
        defaultBagKg: num(body.defaultBagKg, 50),
        packages: Array.isArray(body.packages) ? body.packages.filter(x => x && x.name && num(x.kg) > 0).map(x => ({
          id: x.id || uid('pkg'), name: String(x.name).trim(), kg: num(x.kg), price: num(x.price)
        })) : [],
        active: true,
        createdAt: new Date().toISOString()
      };
      db.items.push(item);
      await saveDB(env, db);
      return json(item, 201);
    }

    if (p.startsWith('/api/items/') && method === 'PUT') {
      const id = p.split('/')[3];
      const item = db.items.find(i => i.id === id);
      if (!item) return fail('الصنف غير موجود', 404);
      if (body.name !== undefined) item.name = String(body.name).trim() || item.name;
      if (body.wUnit !== undefined) Object.assign(item, extra(body));
      if (body.category !== undefined) item.category = String(body.category).trim();
      if (body.retailPrice !== undefined) item.retailPrice = num(body.retailPrice);
      if (body.wholesalePrice !== undefined) item.wholesalePrice = num(body.wholesalePrice);
      if (body.costPrice !== undefined) item.costPrice = num(body.costPrice);
      if (body.stockKg !== undefined) item.stockKg = num(body.stockKg);
      if (body.minStockKg !== undefined) item.minStockKg = num(body.minStockKg);
      if (body.defaultBagKg !== undefined) item.defaultBagKg = num(body.defaultBagKg, 50);
      if (Array.isArray(body.packages)) {
        item.packages = body.packages.filter(x => x && x.name && num(x.kg) > 0).map(x => ({
          id: x.id || uid('pkg'), name: String(x.name).trim(), kg: num(x.kg), price: num(x.price)
        }));
      }
      await saveDB(env, db);
      return json(item);
    }

    if (p.startsWith('/api/items/') && method === 'DELETE') {
      const id = p.split('/')[3];
      const item = db.items.find(i => i.id === id);
      if (!item) return fail('الصنف غير موجود', 404);
      item.active = false;
      await saveDB(env, db);
      return json({ ok: true });
    }

    // CUSTOMERS
    if (p === '/api/customers' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (!name) return fail('اسم الزبون مطلوب');
      const c = { id: uid('cus'), name, phone: String(body.phone || '').trim(), address: String(body.address || '').trim(), createdAt: new Date().toISOString() };
      db.customers.push(c);
      await saveDB(env, db);
      return json(c, 201);
    }
    if (p.startsWith('/api/customers/') && method === 'PUT') {
      const id = p.split('/')[3];
      const c = db.customers.find(x => x.id === id);
      if (!c) return fail('الزبون غير موجود', 404);
      if (body.name !== undefined) c.name = String(body.name).trim() || c.name;
      if (body.phone !== undefined) c.phone = String(body.phone).trim();
      if (body.address !== undefined) c.address = String(body.address).trim();
      await saveDB(env, db);
      return json(c);
    }
    if (p.startsWith('/api/customers/') && method === 'DELETE') {
      const id = p.split('/')[3];
      db.customers = db.customers.filter(x => x.id !== id);
      await saveDB(env, db);
      return json({ ok: true });
    }

    // SUPPLIERS
    if (p === '/api/suppliers' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (!name) return fail('اسم المورّد مطلوب');
      const s = { id: uid('sup'), name, phone: String(body.phone || '').trim(), address: String(body.address || '').trim(), createdAt: new Date().toISOString() };
      db.suppliers.push(s);
      await saveDB(env, db);
      return json(s, 201);
    }
    if (p.startsWith('/api/suppliers/') && method === 'PUT') {
      const id = p.split('/')[3];
      const s = db.suppliers.find(x => x.id === id);
      if (!s) return fail('المورّد غير موجود', 404);
      if (body.name !== undefined) s.name = String(body.name).trim() || s.name;
      if (body.phone !== undefined) s.phone = String(body.phone).trim();
      if (body.address !== undefined) s.address = String(body.address).trim();
      await saveDB(env, db);
      return json(s);
    }
    if (p.startsWith('/api/suppliers/') && method === 'DELETE') {
      const id = p.split('/')[3];
      db.suppliers = db.suppliers.filter(x => x.id !== id);
      await saveDB(env, db);
      return json({ ok: true });
    }

    // SALES
    if (p === '/api/sales' && method === 'POST') {
      if (!Array.isArray(body.lines) || !body.lines.length) return fail('الفاتورة فارغة');
      const lines = body.lines.map(l => {
        const item = db.items.find(i => i.id === l.itemId);
        return {
          itemId: l.itemId,
          name: item ? item.name : String(l.name || 'صنف'),
          kg: num(l.kg),
          unitPrice: num(l.unitPrice),
          packageName: l.packageName ? String(l.packageName) : '',
          total: Math.round(num(l.kg) * num(l.unitPrice)),
          factor: num(l.factor) || 1
        };
      });
      const subtotal = lines.reduce((a, l) => a + l.total, 0);
      const discount = Math.min(num(body.discount), subtotal);
      const total = Math.max(0, roundMoney(subtotal - discount, db.settings));
      const paid = Math.min(Math.max(0, num(body.paid)), total);
      const credit = Math.max(0, total - paid);
      if (credit > 0 && !body.customerId) return fail('اختر الزبون لتسجيل الدّين');

      for (const l of lines) {
        const item = db.items.find(i => i.id === l.itemId);
        if (item) item.stockKg = Math.round((num(item.stockKg) - l.kg) * 1000) / 1000;
      }
      db.seq.sale = (db.seq.sale || 0) + 1;
      const sale = {
        id: uid('sal'), no: db.seq.sale, date: body.date || new Date().toISOString(),
        type: body.type === 'wholesale' ? 'wholesale' : 'retail',
        customerId: body.customerId || null, lines, subtotal, discount, total, paid, credit,
        dueDate: credit > 0 ? (body.dueDate || '') : '', note: String(body.note || '').trim()
      };
      db.sales.push(sale);
      await saveDB(env, db);
      return json(sale, 201);
    }

    if (p.startsWith('/api/sales/') && method === 'DELETE') {
      const id = p.split('/')[3];
      const idx = db.sales.findIndex(s => s.id === id);
      if (idx === -1) return fail('الفاتورة غير موجودة', 404);
      const [sale] = db.sales.splice(idx, 1);
      for (const l of sale.lines) {
        const item = db.items.find(i => i.id === l.itemId);
        if (item) item.stockKg = Math.round((num(item.stockKg) + num(l.kg)) * 1000) / 1000;
      }
      await saveDB(env, db);
      return json({ ok: true });
    }

    // PURCHASES
    if (p === '/api/purchases' && method === 'POST') {
      if (!Array.isArray(body.lines) || !body.lines.length) return fail('أضف صنفاً واحداً على الأقل');
      const lines = body.lines.map(l => {
        const item = db.items.find(i => i.id === l.itemId);
        if (!item || num(l.kg) <= 0) return null;
        return { itemId: item.id, name: item.name, kg: num(l.kg), unitPrice: num(l.unitPrice), total: Math.round(num(l.kg) * num(l.unitPrice)) };
      }).filter(Boolean);
      if (!lines.length) return fail('أضف صنفاً واحداً على الأقل');
      const total = roundMoney(lines.reduce((a, l) => a + num(l.total), 0), db.settings);
      const paid = Math.min(Math.max(0, num(body.paid)), total);
      const credit = Math.max(0, total - paid);

      for (const l of lines) {
        const item = db.items.find(i => i.id === l.itemId);
        if (item) {
          const oldKg = Math.max(0, num(item.stockKg));
          const oldCost = num(item.costPrice);
          const newKg = oldKg + l.kg;
          if (newKg > 0 && l.unitPrice > 0) {
            item.costPrice = Math.round(((oldKg * oldCost) + (l.kg * l.unitPrice)) / newKg);
          }
          item.stockKg = Math.round((num(item.stockKg) + l.kg) * 1000) / 1000;
        }
      }
      db.seq.purchase = (db.seq.purchase || 0) + 1;
      const pur = {
        id: uid('pur'), no: db.seq.purchase, date: body.date || new Date().toISOString(),
        supplierId: body.supplierId || null, lines, total, paid, credit, note: String(body.note || '').trim()
      };
      db.purchases.push(pur);
      await saveDB(env, db);
      return json(pur, 201);
    }

    // PAYMENTS
    if (p === '/api/payments' && method === 'POST') {
      const amount = num(body.amount);
      if (amount <= 0) return fail('أدخل مبلغاً صحيحاً');
      const pay = {
        id: uid('pay'),
        partyType: body.partyType === 'supplier' ? 'supplier' : 'customer',
        partyId: body.partyId,
        amount,
        date: body.date || new Date().toISOString(),
        note: String(body.note || '').trim()
      };
      db.payments.push(pay);
      await saveDB(env, db);
      return json(pay, 201);
    }

    // ADJUSTMENTS
    if (p === '/api/adjustments' && method === 'POST') {
      const item = db.items.find(i => i.id === body.itemId);
      if (!item) return fail('الصنف غير موجود', 404);
      const newStock = Math.max(0, num(body.newStock));
      const diff = Math.round((newStock - num(item.stockKg)) * 1000) / 1000;
      item.stockKg = newStock;
      db.adjustments.push({ id: uid('adj'), itemId: item.id, name: item.name, diff, newStock, note: String(body.note || '').trim(), date: new Date().toISOString() });
      await saveDB(env, db);
      return json(item);
    }

    if (p === '/api/import' && method === 'POST') {
      const upsert = (list, x, prefix) => {
        const old = list.find(o => o.name === x.name && o.active !== false);
        if (old) Object.assign(old, x);
        else list.push({ id: uid(prefix), stockKg: 0, active: true, createdAt: new Date().toISOString(), ...x });
      };
      (body.items || []).forEach(x => upsert(db.items, x, 'itm'));
      (body.customers || []).forEach(x => upsert(db.customers, x, 'cus'));
      (body.suppliers || []).forEach(x => upsert(db.suppliers, x, 'sup'));
      Object.assign(db.settings, body.settings || {});
      await saveDB(env, db);
      return json({ ok: true });
    }

    // RESTORE
    if (p === '/api/restore' && method === 'POST') {
      if (!body || !Array.isArray(body.items)) return fail('ملف النسخة الاحتياطية غير صالح');
      await saveDB(env, body);
      return json({ ok: true });
    }

    return fail('المسار غير موجود', 404);
  }
};
