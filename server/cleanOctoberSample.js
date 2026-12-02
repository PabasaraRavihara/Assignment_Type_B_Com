// One-off cleanup: removes the old October 2026 SAMPLE data from MongoDB Atlas.
// (The code and allocationsData.json no longer contain it, but Atlas keeps whatever was seeded earlier.)
//
//   cd server
//   node cleanOctoberSample.js          -> only COUNTS what would be deleted (safe)
//   node cleanOctoberSample.js --yes    -> actually deletes it
//
// Removes: allocations dated 2026-10-xx, and leaves dated 2026-10-xx.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mongoose = require('mongoose');
const { connectDB } = require('./db');
const Allocation = require('./models/Allocation');
const Leave = require('./models/Leave');

(async () => {
  const doDelete = process.argv.includes('--yes');
  try {
    await connectDB();
    const filter = { date: /^2026-10/ };
    const allocCount = await Allocation.countDocuments(filter);
    const leaveCount = await Leave.countDocuments(filter);
    console.log(`October 2026 in Atlas: ${allocCount} allocations, ${leaveCount} leaves.`);
    if (!doDelete) {
      console.log('Dry run only. Run again with --yes to delete them.');
    } else {
      const a = await Allocation.deleteMany(filter);
      const l = await Leave.deleteMany(filter);
      console.log(`Deleted ${a.deletedCount} allocations and ${l.deletedCount} leaves.`);
    }
  } catch (e) {
    console.error('Cleanup failed:', e.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
})();
