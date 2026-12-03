const mongoose = require('mongoose');

const allocationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  date: { type: String, required: true },
  channel: { 
    type: String, 
    enum: ['EXTERNAL_SHOP', 'OWN_SHOWROOM', 'FACTORY_STOCK', 'OWNER_SPECIAL'],
    default: 'OWN_SHOWROOM' 
  },
  channelName: { type: String, default: 'Ashadi Showroom' },
  craftsmanId: { type: String, required: true },
  craftsmanName: { type: String, required: true },
  skillTier: { type: String, default: 'Grade B' },
  workOrder: { type: String, required: true },
  craftingMethod: { 
    type: String, 
    enum: ['HANDMADE', 'CASTING', 'CNC_LASER'], 
    default: 'HANDMADE' 
  },
  metalType: { 
    type: String, 
    default: 'Gold 22K' 
  },
  designCode: { type: String, required: true },
  designName: { type: String, required: true },
  unitSMT: { type: Number, required: true },
  qtyAllocated: { type: Number, required: true, default: 1 },
  budgetedSMT: { type: Number, required: true },
  assumedHours: { type: Number, default: 8.0 },
  actualHours: { type: Number, default: null },
  varianceHours: { type: Number, default: null },
  variancePct: { type: Number, default: null },
  goldIssuedGrams: { type: Number, default: null },
  goldReturnedGrams: { type: Number, default: null },
  goldLossPct: { type: Number, default: null },
  finishedItemGrams: { type: Number, default: null },
  scrapReturnedGrams: { type: Number, default: null },
  allowedWastageGrams: { type: Number, default: null },
  expectedScrapGrams: { type: Number, default: null },
  actualLossGrams: { type: Number, default: null },
  orderGivenTime: { type: String, default: null },
  orderStartTime: { type: String, default: null },
  targetETATime: { type: String, default: null },
  dispatchTime: { type: String, default: null },
  dueDate: { type: String, default: null },
  goldOffsetGrams: { type: Number, default: 0 },
  netGoldIssuedGrams: { type: Number, default: null },
  pausedMinutes: { type: Number, default: 0 },
  // Manual queue position (lower = earlier). null = natural date/time order. Set by Smart Insert.
  queueRank: { type: Number, default: null },
  isUrgent: { type: Boolean, default: false },
  pausedForUrgent: { type: Boolean, default: false },
  pausedWorkedMins: { type: Number, default: 0 },
  manualPausedWorkMins: { type: Number, default: 0 },
  manualPauseStartDate: { type: String, default: null },
  manualPauseStartMin: { type: Number, default: null },
  pausedAt: { type: String, default: null },
  pausedForWorkOrder: { type: String, default: null },
  resumeAtDate: { type: String, default: null },
  resumeAtMin: { type: Number, default: null },
  breakHours: { type: Number, default: 2.0 },
  breakMinutes: { type: Number, default: 120 },
  status: { type: String, default: 'Completed' },
  budgetWarning: { type: String, default: null },
  isSuite: { type: Boolean, default: false },
  suiteName: { type: String, default: null },
  items: { type: Array, default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Allocation', allocationSchema); 
