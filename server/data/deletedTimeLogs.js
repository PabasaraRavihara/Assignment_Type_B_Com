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

// A log counts as deleted only if BOTH id and allocId match, so a new order that reuses an id is never hidden
const isDeleted = (log) => {
  if (!log) return false;
  return load().some(d => d.id === log.id && (d.allocId || '') === (log.allocId || ''));
};

const markDeleted = (log) => {
  if (!log || !log.id) return;
  if (!isDeleted(log)) {
    load().push({ id: log.id, allocId: log.allocId || '', at: new Date().toISOString() });
    save();
  }
};

// When an order is completed again, its piecework log must show up again
const unmarkAlloc = (allocId) => {
  if (!allocId) return;
  const before = load().length;
  live = live.filter(d => (d.allocId || '') !== allocId);
  if (live.length !== before) save();
};

module.exports = { isDeleted, markDeleted, unmarkAlloc };
