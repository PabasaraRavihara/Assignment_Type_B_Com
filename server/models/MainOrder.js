const mongoose = require('mongoose');

// Mirror of orders pulled from the main (cloudbuzz) system. Read-only copy; never mixed with Allocation.
const mainOrderSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },     // main system internal id (e.g. "12418")
  orderNo: String,                                         // e.g. "26121600017"
  customerOrderId: String,                                 // e.g. "ORC 3606"
  customer: String,
  orderType: String,
  orderDate: String,
  dueDate: String,
  status: String,                                          // pending | in_progress | ...
  itemsText: String,
  approvedAt: String,
  createdAt: String,
  lastMovementAt: String,
  items: { type: Array, default: [] },
  timeline: { type: Array, default: [] },
  hash: String,
  syncedAt: String
}, { timestamps: true });

module.exports = mongoose.model('MainOrder', mainOrderSchema);
