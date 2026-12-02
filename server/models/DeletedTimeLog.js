const mongoose = require('mongoose');

// Remembers which piecework logs were deleted, so they stay deleted after a refresh / restart / new serverless instance
const deletedTimeLogSchema = new mongoose.Schema({
  id: { type: String, required: true },
  allocId: { type: String, default: '' },
  at: { type: String, default: () => new Date().toISOString() }
});
deletedTimeLogSchema.index({ id: 1, allocId: 1 }, { unique: true });

module.exports = mongoose.models.DeletedTimeLog || mongoose.model('DeletedTimeLog', deletedTimeLogSchema);
