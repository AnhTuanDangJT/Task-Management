const mongoose = require('mongoose');

// What was done with admin accounts, so a takeover can be traced. The app never edits or deletes these.
const adminActionSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorEmail: { type: String, required: true },
    action: { type: String, required: true },
    detail: { type: String, default: '' },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

module.exports = mongoose.model('AdminAction', adminActionSchema);
