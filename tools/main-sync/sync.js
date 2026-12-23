/**
 * Main system (cloudbuzz) -> snapshot / your API sync worker.
 *
 * READ-ONLY: only calls login, get-data, load-order-flow.
 *
 * Usage (Windows cmd):
 *   set MAIN_USER=...
 *   set MAIN_PASS=...
 *   node sync.js            -> one run, writes orders_snapshot.json
 *   node sync.js --watch    -> repeats every INTERVAL_SEC (default 180)
 *
 * Optional env:
 *   PUSH_URL   e.g. http://localhost:5000/api/main-orders/bulk  (step 2, not needed yet)
 *   PUSH_KEY   shared secret sent as x-api-key
 *   INTERVAL_SEC (default 180)
 */
const fs = require("fs");
const path = require("path");

const BASE = "https://ashadiv1.cloudbuzz.lk";
const USER = process.env.MAIN_USER;
const PASS = process.env.MAIN_PASS;
const PUSH_URL = process.env.PUSH_URL || "";
const PUSH_KEY = process.env.PUSH_KEY || "";
const INTERVAL = (parseInt(process.env.INTERVAL_SEC, 10) || 180) * 1000;
const SNAP = path.join(__dirname, "orders_snapshot.json");
const DEPT_SNAP = path.join(__dirname, "dept_snapshot.json");
const DUE_CACHE = path.join(__dirname, "due_cache.json");
const DEPT_ONLY = (process.env.DEPT_ONLY || "").split(",").map((x) => x.trim()).filter(Boolean); // e.g. "2" = Workshop only (fast mode)
const SKIP_ORDERS = process.env.SKIP_ORDERS === "1";                                              // skip the pending-orders part (fast mode)
const DAYS_BACK = parseInt(process.env.DAYS_BACK, 10) || 30;   // how far back department items are read
const ACTIVE = new Set(["pending", "in_progress"]); // flow is re-fetched every run for these
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = "";

// ---------- login / http ----------
async function login() {
  if (!USER || !PASS) throw new Error("MAIN_USER / MAIN_PASS set karala nehe");
  const res = await fetch(`${BASE}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: USER, password: PASS }),
    redirect: "manual",
  });
  cookie = (res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  const loc = res.headers.get("location") || "";
  if (!cookie || !/dashboard/i.test(loc)) {
    throw new Error("Login fail: username / password waradi wage (MAIN_USER / MAIN_PASS check karanna). Redirect: " + (loc || res.status));
  }
}

// JSON request; if session expired (non-JSON/redirect) login again once.
async function mainJson(url, opts = {}, retry = true) {
  const res = await fetch(url, {
    ...opts,
    redirect: "manual",
    headers: { ...(opts.headers || {}), Cookie: cookie, "X-Requested-With": "XMLHttpRequest" },
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    if (retry) {
      await login();
      return mainJson(url, opts, false);
    }
    throw new Error(`JSON nemei (HTTP ${res.status}) ${url}`);
  }
}

// ---------- order list (DataTables) ----------
function listBody(start, length) {
  const p = new URLSearchParams();
  p.set("draw", "1");
  const orderable = [false, true, true, true, true, true, true, false];
  for (let i = 0; i < 8; i++) {
    p.set(`columns[${i}][data]`, String(i));
    p.set(`columns[${i}][name]`, "");
    p.set(`columns[${i}][searchable]`, "true");
    p.set(`columns[${i}][orderable]`, String(orderable[i]));
    p.set(`columns[${i}][search][value]`, "");
    p.set(`columns[${i}][search][regex]`, "false");
  }
  p.set("order[0][column]", "2");
  p.set("order[0][dir]", "desc");
  p.set("start", String(start));
  p.set("length", String(length));
  p.set("search[value]", "");
  p.set("search[regex]", "false");
  p.set("filter_order_no", "");
  p.set("filter_date_from", "");
  p.set("filter_date_to", "");
  return p;
}

const stripTags = (s) => String(s || "").replace(/<[^>]*>/g, "").trim();
const isoDate = (dmy) => {
  const m = String(dmy || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

function parseListRow(r) {
  const h = String(r[0] || "");
  const id = (h.match(/value="(\d+)"/) || [])[1];
  const orderNo = (h.match(/data-order-no="([^"]*)"/) || [])[1];
  const status = (h.match(/data-status="([^"]*)"/) || [])[1];
  if (!id) return null;
  return {
    id,
    orderNo: orderNo || null,
    status: status || stripTags(r[7]).toLowerCase().replace(/\s+/g, "_"),
    customerOrderId: stripTags(r[1]),
    orderDate: isoDate(r[2]),
    customer: stripTags(r[3]),
    orderType: stripTags(r[4]),
    itemsText: stripTags(r[5]),
    dueDate: isoDate(r[6]),
  };
}

async function fetchAllListRows() {
  const out = [];
  const length = 100;
  for (let start = 0; ; start += length) {
    const j = await mainJson(`${BASE}/order-management/get-data`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: listBody(start, length),
    });
    const rows = (j.data || []).map(parseListRow).filter(Boolean);
    out.push(...rows);
    if (!rows.length || out.length >= (j.recordsFiltered || 0)) break;
    await sleep(300);
  }
  return out;
}

// ---------- order flow ----------
const toMinutes = (s) => {
  const m = String(s || "").match(/(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?/i);
  if (!m || (!m[1] && !m[2])) return null;
  return parseInt(m[1] || 0, 10) * 60 + parseInt(m[2] || 0, 10);
};

async function fetchFlow(id) {
  const j = await mainJson(`${BASE}/order-management/load-order-flow`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id }),
  });
  if (!j.success || !j.flow) throw new Error(`flow fail id=${id}`);
  const f = j.flow;
  const timeline = (f.timeline || []).map((t) => ({
    stage: t.stage,
    dept: String(t.label || "").trim(),
    time: t.time,
    type: t.type,
    item: t.item,
    orderItemId: t.order_item_id || null,
    receivedWeightG: t.received_weight != null ? Number(t.received_weight) : null,
  }));
  const items = (f.items || [])
    .filter((i) => String(i.is_deleted) !== "1")
    .map((i) => ({
      orderItemId: String(i.id),
      name: String(i.item_name || "").trim(),
      qty: Number(i.quantity),
      weightG: i.weight != null ? Number(i.weight) : null,
      estimatedTime: i.estimated_time,
      estimatedMinutes: toMinutes(i.estimated_time),
      complexity: i.complexity_name || null,
      currentDept: String(i.current_dept_name || "").trim() || null,
      itemStatus: i.item_status,
      deptItemStatus: i.dept_item_status,
      originDept: String(i.department_name || "").trim() || null,
    }));
  const moves = timeline.filter((t) => t.type && t.type.startsWith("dept_"));
  return {
    approvedAt: f.order.approved_at || null,
    createdAt: f.order.created_at || null,
    items,
    timeline,
    lastMovementAt: moves.length ? moves[moves.length - 1].time : null,
  };
}

// POST json with retry (Vercel cold start / DB reconnect can answer 503 on the first call)
async function pushJson(url, payload) {
  let res;
  for (let attempt = 1; attempt <= 4; attempt++) {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": PUSH_KEY },
      body: JSON.stringify(payload),
    });
    if (res.status !== 503 && res.status < 500) return res;
    console.log(`  (HTTP ${res.status}, retry ${attempt}/4 in 4s...)`);
    await sleep(4000);
  }
  return res;
}

// ---------- main sync ----------
function loadSnap() {
  try { return JSON.parse(fs.readFileSync(SNAP, "utf8")); } catch { return {}; }
}

async function runOnce() {
  if (!cookie) await login();
  const started = new Date();
  const rows = await fetchAllListRows();
  console.log(`[${started.toLocaleTimeString()}] list: ${rows.length} orders`);

  const prev = loadSnap();
  if (!rows.length && Object.keys(prev).length) {
    throw new Error("Order list eka empty awa (login / permission prashnayak wenna puluwan). Snapshot eka wenas karanne nehe.");
  }
  const next = {};
  const changed = [];

  for (const r of rows) {
    const old = prev[r.id];
    const needFlow = ACTIVE.has(r.status) || !old || !old.items;
    let flow = old ? { items: old.items, timeline: old.timeline, approvedAt: old.approvedAt, createdAt: old.createdAt, lastMovementAt: old.lastMovementAt } : null;
    if (needFlow) {
      try { flow = await fetchFlow(r.id); } catch (e) { console.log("  skip", r.id, e.message); }
      await sleep(250); // gentle on the main system
    }
    if (!flow) continue;
    const rec = { ...r, ...flow, syncedAt: new Date().toISOString() };
    const sig = JSON.stringify({ ...rec, syncedAt: 0 });
    rec.hash = require("crypto").createHash("md5").update(sig).digest("hex");
    next[r.id] = rec;
    if (!old || old.hash !== rec.hash) changed.push(rec);
  }

  console.log(`  fetched ${Object.keys(next).length} orders | changed: ${changed.length}`);

  // department summary (what is where right now)
  const byDept = {};
  for (const o of Object.values(next)) {
    if (!ACTIVE.has(o.status)) continue;
    for (const it of o.items) {
      const d = it.currentDept || "(unassigned)";
      byDept[d] = byDept[d] || { items: 0, pieces: 0, grams: 0 };
      byDept[d].items += 1;
      byDept[d].pieces += it.qty || 0;
      byDept[d].grams += (it.weightG || 0) * (it.qty || 1);
    }
  }
  console.table(
    Object.fromEntries(Object.entries(byDept).map(([k, v]) => [k, { items: v.items, pieces: v.pieces, "grams(approx)": +v.grams.toFixed(3) }]))
  );

  let pushed = true;
  if (PUSH_URL && changed.length) {
    // send in batches of 15 so the request stays small
    for (let i = 0; i < changed.length; i += 15) {
      const batch = changed.slice(i, i + 15);
      const res = await pushJson(PUSH_URL, { orders: batch });
      console.log(`  push ${i + 1}-${i + batch.length} -> HTTP ${res.status}`);
      if (!res.ok) {
        pushed = false;
        console.log("  push body:", (await res.text()).slice(0, 300));
        break;
      }
    }
  }
  // snapshot is saved ONLY after a successful push, so failed pushes are retried next run
  if (pushed) {
    fs.writeFileSync(SNAP, JSON.stringify(next, null, 2));
    console.log("  snapshot saved -> orders_snapshot.json");
  } else {
    console.log("  snapshot NOT saved (push failed), will retry next run");
  }
}


// ---------- department items (get-department-data) ----------
function deptBody(dept, start, length) {
  const p = new URLSearchParams();
  p.set("draw", "1");
  const orderable = [false, false, true, true, true, true, true, false, false];
  for (let i = 0; i < 9; i++) {
    p.set(`columns[${i}][data]`, String(i));
    p.set(`columns[${i}][name]`, "");
    p.set(`columns[${i}][searchable]`, "true");
    p.set(`columns[${i}][orderable]`, String(orderable[i]));
    p.set(`columns[${i}][search][value]`, "");
    p.set(`columns[${i}][search][regex]`, "false");
  }
  p.set("order[0][column]", "2");
  p.set("order[0][dir]", "desc");
  p.set("start", String(start));
  p.set("length", String(length));
  p.set("search[value]", "");
  p.set("search[regex]", "false");
  p.set("department_id", String(dept));
  p.set("filter_order_no", "");
  p.set("filter_status", "");
  p.set("filter_date_from", "");
  p.set("filter_date_to", "");
  return p;
}

function parseDeptRow(r, deptId, deptName) {
  const h = String(r[0] || "");
  const g = (re) => (h.match(re) || [])[1] || null;
  const itemId = g(/data-item-id="(\d+)"/);
  if (!itemId) return null;
  return {
    key: `${deptId}-${itemId}`,
    deptId: String(deptId),
    deptName,
    orderId: g(/data-order-id="(\d+)"/),
    itemId,
    coid: stripTags(r[2]),
    orderDate: isoDate(stripTags(r[3])),
    customer: stripTags(r[4]),
    type: stripTags(r[5]),
    item: stripTags(r[6]),
    craftsman: stripTags(r[7]).replace(/\s+/g, " ").replace(/\s*\d{2}-\d{2}-\d{4}.*$/, "").trim() || "-",
    status: stripTags(r[8]),
  };
}

async function fetchDeptItems() {
  const dj = await mainJson(`${BASE}/order-management/get-departments`);
  const depts = (dj.departments || []).map((d) => ({ id: String(d.id), name: String(d.name).trim() }))
    .filter((d) => !DEPT_ONLY.length || DEPT_ONLY.includes(d.id));
  const cutoff = new Date(Date.now() - DAYS_BACK * 86400000).toISOString().slice(0, 10);
  const out = [];
  for (const d of depts) {
    for (let page = 0; page < 40; page++) {
      const j = await mainJson(`${BASE}/order-management/get-department-data`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: deptBody(d.id, page * 100, 100),
      });
      const rows = (j.data || []).map((r) => parseDeptRow(r, d.id, d.name)).filter(Boolean);
      const recent = rows.filter((r) => r.orderDate && r.orderDate >= cutoff);
      out.push(...recent);
      if (!rows.length || !recent.length || (page + 1) * 100 >= (j.recordsFiltered || 0)) break;
      await sleep(250);
    }
    await sleep(250);
  }
  return out;
}


// ---------- due dates (from order flow, cached: a due date rarely changes) ----------
async function addDueDates(items) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(DUE_CACHE, "utf8")); } catch {}
  const active = new Set(["Pending", "Approved", "Assigned"]);
  const now = Date.now();
  const activeItems = items.filter((i) => active.has(i.status));
  // Workshop (department 2) orders first, because the Workshop Board needs those due dates
  const ordered = [...activeItems.filter((i) => i.deptId === "2"), ...activeItems.filter((i) => i.deptId !== "2")].map((i) => i.orderId);
  const need = [...new Set(ordered)]
    .filter((id) => !cache[id] || now - cache[id].at > 6 * 3600 * 1000);   // new, or older than 6 h
  const MAX = 150;                                                         // per run, keeps each run short
  let n = 0;
  for (const id of need.slice(0, MAX)) {
    try {
      const j = await mainJson(`${BASE}/order-management/load-order-flow`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ id }),
      });
      const o = j && j.flow && j.flow.order;
      cache[id] = { dueDate: o && o.due_date ? o.due_date : null, status: o ? o.status : null, at: now };
      n++;
    } catch (e) { /* try again next run */ }
    await sleep(250);
  }
  if (n) fs.writeFileSync(DUE_CACHE, JSON.stringify(cache));
  const left = Math.max(0, need.length - MAX);
  console.log(`  due dates: looked up ${n}${left ? `, ${left} more in the next runs` : ""}`);
  items.forEach((i) => { i.dueDate = (cache[i.orderId] && cache[i.orderId].dueDate) || null; });
}

async function syncDeptItems() {
  const items = await fetchDeptItems();
  await addDueDates(items);
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(DEPT_SNAP, "utf8")); } catch {}
  const next = {}, changed = [];
  for (const it of items) {
    it.syncedAt = new Date().toISOString();
    it.hash = require("crypto").createHash("md5").update(JSON.stringify({ ...it, syncedAt: 0 })).digest("hex");
    next[it.key] = it.hash;
    if (prev[it.key] !== it.hash) changed.push(it);
  }
  const byDept = {};
  items.forEach((i) => { const k = `${i.deptName} / ${i.status}`; byDept[k] = (byDept[k] || 0) + 1; });
  console.log(`  dept items (last ${DAYS_BACK} days): ${items.length} | changed: ${changed.length}`);
  console.table(byDept);

  let ok = true;
  if (PUSH_URL && changed.length) {
    const url = PUSH_URL.replace(/\/bulk$/, "/dept-items/bulk");
    for (let i = 0; i < changed.length; i += 100) {
      const batch = changed.slice(i, i + 100);
      const res = await pushJson(url, { items: batch });
      console.log(`  dept push ${i + 1}-${i + batch.length} -> HTTP ${res.status}`);
      if (!res.ok) { ok = false; console.log("  body:", (await res.text()).slice(0, 300)); break; }
    }
  }
  if (ok) fs.writeFileSync(DEPT_SNAP, JSON.stringify({ ...prev, ...next }));
}

// Prevents two runs (fast + full scheduled tasks) from overlapping. A lock older than 10 min is ignored.
const LOCK = path.join(__dirname, "sync.lock");
function takeLock() {
  try {
    const age = Date.now() - fs.statSync(LOCK).mtimeMs;
    if (age < 10 * 60 * 1000) return false;
  } catch (e) { /* no lock */ }
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}
function dropLock() { try { fs.unlinkSync(LOCK); } catch (e) { /* ignore */ } }

(async () => {
  if (!process.argv.includes("--watch")) {
    if (!takeLock()) { console.log("Another sync is still running, skipping this run."); process.exit(0); }
    process.on("exit", dropLock);
  }
  if (!USER || !PASS) { console.error("MAIN_USER / MAIN_PASS set karala nehe"); process.exit(1); }
  if (!cookie) { try { await login(); } catch (e) { console.error(e.message); process.exit(1); } }
  const watch = process.argv.includes("--watch");
  do {
    if (!SKIP_ORDERS) { try { await runOnce(); } catch (e) { console.error("Sync error:", e.message); } }
    try { await syncDeptItems(); } catch (e) { console.error("Dept sync error:", e.message); }
    if (watch) await sleep(INTERVAL);
  } while (watch);
})();

module.exports = { parseListRow, toMinutes, parseDeptRow };
