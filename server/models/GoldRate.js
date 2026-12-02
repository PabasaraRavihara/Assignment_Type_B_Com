const mongoose = require('mongoose');

// Single shared document (key = 'current') holding the factory's gold rate.
// Every device/browser reads this, so the rate is the same everywhere.
const goldRateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'current', unique: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('GoldRate', goldRateSchema);
