// Remembers which piecework (time) logs the user deleted, so the built-in sample logs
// (TL-001..TL-015) and old in-memory copies do not come back after a refresh or restart.
const fs = require('fs');
const path = require('path');

const isServerless = !!process.env.VERCEL || !!process.env.AWS_LAMBDA_FUNCTION_NAME;
const filePath = isServerless
  ? path.join('/tmp', 'deletedTimeLogs.json')
  : path.join(__dirname, 'deletedTimeLogs.json');

let live = null;

const load = () => {
  if (live !== null) return live;
  live = [];
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed)) live = parsed;
    }
  } catch (e) {}
  return live;
};

const save = () => {
  try { fs.writeFileSync(filePath, JSON.stringify(live, null, 2), 'utf8'); } catch (e) {}
};

// ---- MongoDB copy (the /tmp file above is wiped on Vercel, so the DB is the real memory) ----
const mongoose = require('mongoose');
const getModel = () => require('../models/DeletedTimeLog');
const dbReady = () => mongoose.connection.readyState === 1;

// Pull every tombstone from Atlas into memory (call before filtering the list)
const syncFromDb = async () => {
  if (!dbReady()) return;
  try {
    const docs = await getModel().find().lean();
    const list = load();
    docs.forEach(d => {
      if (!list.some(x => x.id === d.id && (x.allocId || '') === (d.allocId || ''))) {
        list.push({ id: d.id, allocId: d.allocId || '', at: d.at });
      }
    });
  } catch (e) {
    console.log('Deleted timelog sync notice:', e.message);
  }
};

// A log counts as deleted only if BOTH id and allocId match, so a new order that reuses an id is never hidden
const isDeleted = (log) => {
  if (!log) return false;
  return load().some(d => d.id === log.id && (d.allocId || '') === (log.allocId || ''));
};

const markDeleted = async (log) => {
  if (!log || !log.id) return;
  if (!isDeleted(log)) {
    load().push({ id: log.id, allocId: log.allocId || '', at: new Date().toISOString() });
    save();
  }
  if (dbReady()) {
    try {
      await getModel().updateOne(
        { id: log.id, allocId: log.allocId || '' },
        { $setOnInsert: { id: log.id, allocId: log.allocId || '', at: new Date().toISOString() } },
        { upsert: true }
      );
    } catch (e) {
      console.log('Deleted timelog save notice:', e.message);
    }
  }
};

// When an order is completed again, its piecework log must show up again
const unmarkAlloc = async (allocId) => {
  if (!allocId) return;
  const before = load().length;
  live = load().filter(d => (d.allocId || '') !== allocId);
  if (live.length !== before) save();
  if (dbReady()) {
    try { await getModel().deleteMany({ allocId }); } catch (e) {}
  }
};

module.exports = { isDeleted, markDeleted, unmarkAlloc, syncFromDb };
