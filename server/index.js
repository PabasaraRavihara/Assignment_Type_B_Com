const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { connectDB, ensureDbConnected } = require('./db');

const craftsmenRouter = require('./routes/craftsmen');
const designsRouter = require('./routes/designs');
const operationsRouter = require('./routes/operations');
const allocationsRouter = require('./routes/allocations');
const timelogsRouter = require('./routes/timelogs');
const dashboardRouter = require('./routes/dashboard');
const goldRouter = require('./routes/gold');
const goldRatesRouter = require('./routes/goldRates');
const leavesRouter = require('./routes/leaves');
const reportsRouter = require('./routes/reports');
const clientShopsRouter = require('./routes/clientShops');
const authRouter = require('./routes/auth');
const mainOrdersRouter = require('./routes/mainOrders');
const { syncAdminFromAtlas } = require('./data/adminStore');
const { syncCraftsmenFromDb } = require('./data/craftsmenSync');

const Craftsman = require('./models/Craftsman');
const Design = require('./models/Design');
const Allocation = require('./models/Allocation');
const TimeLog = require('./models/TimeLog');
const Leave = require('./models/Leave');
const { craftsmenList, designsMaster, allocationsList, timeLogsList, leavesList } = require('./data/initialData');

const app = express();
const PORT = process.env.PORT || 5000;

// Base Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Auto-seed database and sync Seniority-ordered Craftsmen
let isDbSeeded = false;
const checkAndSeedDB = async () => {
  if (isDbSeeded) return;
  try {
    const count = await Craftsman.countDocuments();
    if (count === 0) {
      console.log('MongoDB Atlas is empty. Auto-seeding initial 63 craftsmen & master data (Seniority Indexed)...');
      await Craftsman.insertMany(craftsmenList);
      await Design.insertMany(designsMaster);
      await Allocation.insertMany(allocationsList);
      await TimeLog.insertMany(timeLogsList);
      await Leave.insertMany(leavesList);
      console.log('Successfully seeded 63 Craftsmen, Master Designs, Leaves, and Orders into MongoDB Atlas!');
    } else {
      // Load user's saved craftsmen from MongoDB Atlas so edits persist across server restarts
      const dbCraftsmen = await Craftsman.find().lean();
      if (dbCraftsmen && dbCraftsmen.length > 0) {
        craftsmenList.length = 0;
        dbCraftsmen.forEach(c => craftsmenList.push(c));
        console.log(`Loaded ${dbCraftsmen.length} saved craftsmen from MongoDB Atlas.`);
      }

      // Sync and backfill master designs with curated photography & user custom photos
      const dbDesigns = await Design.find().lean();
      if (dbDesigns && dbDesigns.length > 0) {
        const map = new Map();
        designsMaster.forEach(d => {
          if (d.code) map.set(d.code.toUpperCase(), { ...d });
        });
        for (const dbD of dbDesigns) {
          const code = (dbD.code || '').toUpperCase();
          if (!code) continue;
          const initial = map.get(code);
          const hasDbImg = typeof dbD.imageUrl === 'string' && dbD.imageUrl.trim() !== '';
          const finalImg = hasDbImg ? dbD.imageUrl : (initial?.imageUrl || '');
          
          const dbLoss = (dbD.allowableLossPct !== undefined && dbD.allowableLossPct !== null && dbD.allowableLossPct !== '')
            ? parseFloat(dbD.allowableLossPct)
            : ((dbD.allowableGoldLossPct !== undefined && dbD.allowableGoldLossPct !== null && dbD.allowableGoldLossPct !== '')
                ? parseFloat(dbD.allowableGoldLossPct)
                : undefined);
          
          const finalLoss = dbLoss !== undefined
            ? dbLoss
            : parseFloat(initial?.allowableLossPct ?? initial?.allowableGoldLossPct ?? 3.0);

          map.set(code, {
            ...(initial || {}),
            ...dbD,
            allowableLossPct: finalLoss,
            allowableGoldLossPct: finalLoss,
            imageUrl: finalImg
          });
          if (!hasDbImg && finalImg) {
            Design.updateOne({ _id: dbD._id }, { $set: { imageUrl: finalImg } }).catch(() => {});
          }
        }
        designsMaster.length = 0;
        Array.from(map.values()).forEach(d => designsMaster.push(d));
        console.log(`Loaded and synced ${designsMaster.length} master designs with photography.`);
      } else {
        await Design.insertMany(designsMaster);
        console.log('Seeded initial designs with curated photography into MongoDB Atlas.');
      }
    }
    // Sync Admin credentials with MongoDB Atlas
    await syncAdminFromAtlas();
    isDbSeeded = true;
  } catch (err) {
    console.log('Auto-seed check notice:', err.message);
  }
};

// CRITICAL: Middleware to ensure DB is connected before ANY route is executed (Serverless resilient)
app.use(async (req, res, next) => {
  try {
    const connected = await ensureDbConnected();
    if (connected && !isDbSeeded) {
      await checkAndSeedDB();
    }
    // Keep craftsmen identical on every serverless instance (add / delete / edit)
    if (connected) await syncCraftsmenFromDb();
  } catch (e) {
    console.log('Serverless DB middleware notice:', e.message);
  }
  next();
});

// Routes (Supporting both /api/ and root mounts for local and Vercel serverless)
app.use('/api/craftsmen', craftsmenRouter);
app.use('/craftsmen', craftsmenRouter);
app.use('/api/designs', designsRouter);
app.use('/designs', designsRouter);
app.use('/api/operations', operationsRouter);
app.use('/operations', operationsRouter);
app.use('/api/allocations', allocationsRouter);
app.use('/allocations', allocationsRouter);
app.use('/api/timelogs', timelogsRouter);
app.use('/timelogs', timelogsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/dashboard', dashboardRouter);
app.use('/api/gold-rates', goldRatesRouter);
app.use('/gold-rates', goldRatesRouter);
app.use('/api/gold', goldRouter);
app.use('/gold', goldRouter);
app.use('/api/leaves', leavesRouter);
app.use('/leaves', leavesRouter);
app.use('/api/reports', reportsRouter);
app.use('/reports', reportsRouter);
app.use('/api/client-shops', clientShopsRouter);
app.use('/client-shops', clientShopsRouter);
app.use('/api/auth', authRouter);
app.use('/auth', authRouter);
app.use('/api/main-orders', mainOrdersRouter);
app.use('/main-orders', mainOrdersRouter);
// Root and API entrypoints
app.get('/api', (req, res) => {
  res.status(200).json({
    system: 'Ashadi Jewellers — Labour Cost & Production Management System API',
    status: 'online',
    version: '2.1.0',
    craftsmenHeadcount: craftsmenList.length,
    database: mongoose.connection.readyState === 1 ? 'MongoDB Atlas (Connected)' : 'In-Memory / File Mode',
    endpoints: {
      metrics: 'http://localhost:5000/api/dashboard/metrics',
      craftsmen: 'http://localhost:5000/api/craftsmen',
      leaves: 'http://localhost:5000/api/leaves',
      leavesSummary: 'http://localhost:5000/api/leaves/summary',
      designs: 'http://localhost:5000/api/designs',
      operations: 'http://localhost:5000/api/operations',
      allocations: 'http://localhost:5000/api/allocations',
      timelogs: 'http://localhost:5000/api/timelogs',
      monthlyReport: 'http://localhost:5000/api/reports/monthly',
      downloadExcel: 'http://localhost:5000/api/dashboard/download-excel',
      health: 'http://localhost:5000/api/health'
    }
  });
});

app.get('/', (req, res) => {
  res.redirect('/api');
});

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    system: 'Ashadi Jewellers Labour Cost & Production Management System',
    craftsmenHeadcount: craftsmenList.length,
    database: mongoose.connection.readyState === 1 ? 'MongoDB Atlas Connected' : 'In-Memory Resilient Mode',
    timestamp: new Date().toISOString()
  });
});

// Start local listener only if not running inside Vercel serverless
if (!process.env.VERCEL) {
  connectDB().then(async () => {
    await checkAndSeedDB();
    app.listen(PORT, () => {
      console.log(`Ashadi Jewellers Labour Management Server is running on port: ${PORT}`);
    });
  });
}

module.exports = app;
