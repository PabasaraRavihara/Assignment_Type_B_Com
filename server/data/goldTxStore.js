const fs = require('fs');
const path = require('path');

const isServerless = !!process.env.VERCEL || !!process.env.AWS_LAMBDA_FUNCTION_NAME;
const filePath = isServerless
  ? path.join('/tmp', 'goldTransactions.json')
  : path.join(__dirname, 'goldTransactions.json');

let live = null;

function getGoldTx() {
  if (live !== null) return live;
  live = [];
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed)) live = parsed;
    }
  } catch (e) {
    console.log('Notice reading goldTransactions.json:', e.message);
  }
  return live;
}

function setGoldTx(list) {
  live = Array.isArray(list) ? list : [];
  try {
    fs.writeFileSync(filePath, JSON.stringify(live, null, 2), 'utf8');
  } catch (e) {
    // read-only environments: keep in memory only
  }
  return live;
}

module.exports = { getGoldTx, setGoldTx };
