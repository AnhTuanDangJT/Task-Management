const mongoose = require('mongoose');

// One document: whether the admin is frozen. Only the control website changes it.
const adminLockSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'admin' },
    frozen: { type: Boolean, default: false },
    changedAt: { type: Date, default: null },
    // The whole site is closed to everyone.
    maintenance: { type: Boolean, default: false },
    // So that a code cannot be used twice.
    lastStep: { type: Number, default: 0 },
    usedBackupCodes: [String],
  },
  { versionKey: false }
);

module.exports = mongoose.model('AdminLock', adminLockSchema);
