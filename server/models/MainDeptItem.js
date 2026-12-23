const mongoose = require('mongoose');

// One row of a department list in the main system (department + item). Read-only mirror.
const mainDeptItemSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },   // "<deptId>-<itemId>"
  deptId: String,
  deptName: String,
  orderId: String,
  itemId: String,
  coid: String,           // customer order id shown in main system
  orderDate: String,      // ISO yyyy-mm-dd
  dueDate: String,        // ISO yyyy-mm-dd (from the order; may be null until looked up)
  customer: String,
  type: String,           // Order | Stock | ...
  item: String,           // "Ring (x1)"
  craftsman: String,      // assigned person or "-"
  status: String,         // Pending | Approved | Assigned | Completed | Rejected
  hash: String,
  syncedAt: String
}, { timestamps: true });

mainDeptItemSchema.index({ deptId: 1, orderDate: -1 });

module.exports = mongoose.model('MainDeptItem', mainDeptItemSchema);
