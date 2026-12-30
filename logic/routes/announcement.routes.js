const express = require('express');
const mongoose = require('mongoose');
const Announcement = require('../../storage/models/Announcement');
const User = require('../../storage/models/User');
const auth = require('../middleware/auth');
const { logAdminAction } = require('../services/admin-log.service');
const requireAdmin = require('../middleware/requireAdmin');
const { sendSuccess, sendError } = require('../utils/response.utils');

const router = express.Router();
router.use(auth);

// The newest 50, each marked with whether this user has opened it.
router.get('/', async (req, res, next) => {
  try {
    const [items, user] = await Promise.all([
      Announcement.find().sort({ createdAt: -1 }).limit(50).lean(),
      User.findById(req.user.id).select('readAnnouncements').lean(),
    ]);
    const read = new Set((user?.readAnnouncements || []).map(String));
    return sendSuccess(res, 'Announcements retrieved', {
      items: items.map((a) => ({ ...a, read: read.has(String(a._id)) })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'Not found', 'No such announcement', 404);
    }
    await User.updateOne({ _id: req.user.id }, { $addToSet: { readAnnouncements: req.params.id } });
    return sendSuccess(res, 'Marked as read', {});
  } catch (error) {
    next(error);
  }
});

router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!title || !body || title.length > 120 || body.length > 4000) {
      return sendError(res, 'Invalid announcement', 'Write a title (up to 120 characters) and a message (up to 4000)', 400);
    }
    const announcement = await Announcement.create({ title, body });
    await logAdminAction(req, req.user, 'Published an announcement', title);
    return sendSuccess(res, 'Announcement published', { announcement });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const found = mongoose.Types.ObjectId.isValid(req.params.id)
      && (await Announcement.findByIdAndDelete(req.params.id));
    if (!found) return sendError(res, 'Not found', 'No such announcement', 404);
    await logAdminAction(req, req.user, 'Deleted an announcement', found.title);
    return sendSuccess(res, 'Announcement deleted', {});
  } catch (error) {
    next(error);
  }
});

module.exports = router;
