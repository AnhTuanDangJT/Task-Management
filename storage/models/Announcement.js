const mongoose = require('mongoose');

// "What's new" posts from the admin. Every signed-in user sees them under the bell.
const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Announcement', announcementSchema);
