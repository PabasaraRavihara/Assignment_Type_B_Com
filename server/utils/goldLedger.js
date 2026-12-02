// Server-side bench gold ledger.
const TOL = 0.05;
const r3 = n => Math.round(n * 1000) / 1000;

const metalCeiling = (metal) => {
  // Gold 22K = 3.75%, other Gold = 5%, Silver = 10%, all other metals = 5%
  const m = String(metal || '').toLowerCase();
  if (!m) return 3.75; // default metal is Gold 22K
  if (m.includes('silver')) return 10;
  if (m.includes('22k')) return 3.75;
  return 5;
};

const isDone = o => o.status === 'Completed' || (o.actualHours !== null && o.actualHours !== undefined && o.actualHours !== '');

function computeHoldings(allocations = [], goldTx = []) {
  const map = new Map();
  const get = (o) => {
    const k = String(o.craftsmanId || 'BENCH').toUpperCase();
    if (!map.has(k)) map.set(k, { craftsmanId: o.craftsmanId, craftsmanName: o.craftsmanName, activeBenchGrams: 0, unsettledPastGrams: 0, offsetUsedGrams: 0, unsettledOrders: [], byMetal: {} });
    return map.get(k);
  };
  const pastByKey = new Map();
  const offsetByKey = new Map();

  for (const o of allocations) {
    const e = get(o);
    const metal = o.metalType || 'Gold 22K';
    const key = `${String(o.craftsmanId).toUpperCase()}|${metal}`;
    const off = parseFloat(o.goldOffsetGrams) || 0;
    if (off > 0) offsetByKey.set(key, (offsetByKey.get(key) || 0) + off);

    const issued = parseFloat(o.goldIssuedGrams) || 0;
    if (issued <= 0) continue;

    if (!isDone(o)) {
      const held = Math.max(0, issued - (parseFloat(o.goldReturnedGrams) || 0));
      if (held > 0.005) {
        e.activeBenchGrams = r3(e.activeBenchGrams + held);
        e.byMetal[metal] = r3((e.byMetal[metal] || 0) + held);
      }
    } else {
      const finish = parseFloat(o.finishedItemGrams) || 0;
      const scrap = parseFloat(o.scrapReturnedGrams) || 0;
      const returned = finish > 0 ? finish + scrap : (parseFloat(o.goldReturnedGrams) || 0);
      const allowed = (finish > 0 ? finish : issued) * metalCeiling(metal) / 100;
      const excess = r3(Math.max(0, issued - returned - allowed));
      if (excess > TOL) {
        if (!pastByKey.has(key)) pastByKey.set(key, []);
        pastByKey.get(key).push({ e, metal, entry: { id: o.id, workOrder: o.workOrder || o.id, date: o.date, metalType: metal, issuedGrams: issued, unsettledGrams: excess, reason: 'Unreturned Scrap / Excess Gold' } });
      }
    }
  }

  // Gold RECEIVED from another craftsman counts as gold in the receiver's hand (not tied to any of his orders)
  for (const t of goldTx || []) {
    if (t.type !== 'TRANSFER' || !t.toCraftsmanId) continue;
    const grams = parseFloat(t.grams) || 0;
    if (grams <= 0) continue;
    const metal = t.metalType || 'Gold 22K';
    const e = get({ craftsmanId: t.toCraftsmanId, craftsmanName: t.toCraftsmanName });
    const key = `${String(t.toCraftsmanId).toUpperCase()}|${metal}`;
    if (!pastByKey.has(key)) pastByKey.set(key, []);
    pastByKey.get(key).push({ e, metal, entry: { id: t.id, workOrder: `From ${t.fromCraftsmanName || t.fromCraftsmanId}`, date: t.date, metalType: metal, issuedGrams: 0, unsettledGrams: r3(grams), reason: 'Received from Transfer' } });
  }
  // Gold HANDED OUT (returned to workshop or given to someone else) leaves the craftsman's hand, same as an offset
  const outByKey = new Map();
  for (const t of goldTx || []) {
    const grams = parseFloat(t.grams) || 0;
    if (grams <= 0 || !t.fromCraftsmanId) continue;
    const k = `${String(t.fromCraftsmanId).toUpperCase()}|${t.metalType || 'Gold 22K'}`;
    outByKey.set(k, (outByKey.get(k) || 0) + grams);
  }

  for (const [key, list] of pastByKey) {
    let pool = (offsetByKey.get(key) || 0) + (outByKey.get(key) || 0);
    list.sort((a, b) => String(a.entry.date).localeCompare(String(b.entry.date)));
    for (const { e, metal, entry } of list) {
      const used = Math.min(pool, entry.unsettledGrams);
      pool = r3(pool - used);
      entry.unsettledGrams = r3(entry.unsettledGrams - used);
      e.offsetUsedGrams = r3(e.offsetUsedGrams + used);
      if (entry.unsettledGrams > TOL) {
        e.unsettledPastGrams = r3(e.unsettledPastGrams + entry.unsettledGrams);
        e.byMetal[metal] = r3((e.byMetal[metal] || 0) + entry.unsettledGrams);
        e.unsettledOrders.push(entry);
      }
    }
  }

  return [...map.values()]
    .map(e => ({ ...e, totalInHandGrams: r3(e.activeBenchGrams + e.unsettledPastGrams) }))
    .sort((a, b) => b.unsettledPastGrams - a.unsettledPastGrams);
}

function checkClearance(allocations, { craftsmanId, metalType = 'Gold 22K', goldIssuedGrams = 0, goldOffsetGrams = 0 }, goldTx = []) {
  const h = computeHoldings(allocations, goldTx).find(x => String(x.craftsmanId).toUpperCase() === String(craftsmanId).toUpperCase());
  const unsettled = h ? r3(h.unsettledOrders.filter(o => o.metalType === metalType).reduce((s, o) => s + o.unsettledGrams, 0)) : 0;
  const offset = parseFloat(goldOffsetGrams) || 0;
  const issued = parseFloat(goldIssuedGrams) || 0;
  if (offset > unsettled + TOL) return { ok: false, code: 'OFFSET_EXCEEDS_UNSETTLED', unsettledGrams: unsettled, message: `Offset ${offset}g is more than the unsettled balance (${unsettled}g).` };
  if (offset > issued + TOL) return { ok: false, code: 'OFFSET_EXCEEDS_ISSUE', unsettledGrams: unsettled, message: `Offset ${offset}g is more than the gold needed for this order (${issued}g).` };
  const remaining = r3(unsettled - offset);
  if (remaining > TOL) return { ok: false, code: 'GOLD_CLEARANCE_REQUIRED', unsettledGrams: unsettled, remainingGrams: remaining, orders: h.unsettledOrders, message: `${remaining}g of old gold is still unsettled. Return it to the vault or offset it on this order first.` };
  return { ok: true, unsettledGrams: unsettled, remainingGrams: 0 };
}

module.exports = { computeHoldings, checkClearance, TOL };
