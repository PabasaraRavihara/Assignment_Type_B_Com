const mongoose = require('mongoose');

// A gold movement that is NOT tied to one order:
//   RETURN   = craftsman hands unreturned gold back to the workshop
//   TRANSFER = unreturned gold is taken from one craftsman and given to another craftsman
const goldTransactionSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  type: { type: String, enum: ['RETURN', 'TRANSFER'], required: true },
  date: { type: String, required: true },      // YYYY-MM-DD
  time: { type: String, default: '' },         // HH:MM
  fromCraftsmanId: { type: String, required: true },
  fromCraftsmanName: { type: String, default: '' },
  toCraftsmanId: { type: String, default: null },
  toCraftsmanName: { type: String, default: null },
  metalType: { type: String, default: 'Gold 22K' },
  grams: { type: Number, required: true },
  note: { type: String, default: '' },
  createdAt: { type: String, default: () => new Date().toISOString() }
});

goldTransactionSchema.index({ fromCraftsmanId: 1, date: 1 });
goldTransactionSchema.index({ toCraftsmanId: 1, date: 1 });

module.exports = mongoose.model('GoldTransaction', goldTransactionSchema);
