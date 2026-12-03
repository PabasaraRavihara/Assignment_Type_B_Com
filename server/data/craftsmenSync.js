// Keeps the in-memory craftsmen list in sync with MongoDB Atlas.
// Needed on Vercel serverless: every request can be served by a different instance,
// so an instance that never saw a newly added craftsman would otherwise return 404 / miss him.
// The list is updated IN PLACE so every route that imported it keeps seeing the same array.
const mongoose = require('mongoose');
const Craftsman = require('../models/Craftsman');
const { ensureDbConnected } = require('../db');
const craftsmenList = require('./craftsmenData');

let lastSync = 0;
const SYNC_TTL_MS = 2000;

const syncCraftsmenFromDb = async (force = false) => {
  if (!force && Date.now() - lastSync < SYNC_TTL_MS) return craftsmenList;
  try {
    const connected = await ensureDbConnected();
    if (!connected || mongoose.connection.readyState !== 1) return craftsmenList;
    const dbCraftsmen = await Craftsman.find().lean();
    if (dbCraftsmen && dbCraftsmen.length > 0) {
      dbCraftsmen.sort((a, b) =>
        String(a.id || '').localeCompare(String(b.id || ''), undefined, { numeric: true })
      );
      craftsmenList.length = 0;
      dbCraftsmen.forEach(c => craftsmenList.push(c));
      lastSync = Date.now();
    }
  } catch (err) {
    console.log('Craftsmen DB sync notice:', err.message);
  }
  return craftsmenList;
};

module.exports = { syncCraftsmenFromDb };
