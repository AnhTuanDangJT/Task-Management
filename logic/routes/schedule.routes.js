const express = require('express');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const UserPreference = require('../../storage/models/UserPreference');
const auth = require('../middleware/auth');
const { regenerateSchedule } = require('../services/scheduler.service');
const { getTodayInTimezone, getWeekRange } = require('../utils/date.utils');
const { sendSuccess, sendError } = require('../utils/response.utils');

const router = express.Router();

router.get('/', auth, async (req, res, next) => {
  try {
    const blocks = await ScheduleBlock.find({ userId: req.user.id }).sort({
      date: 1,
      startTime: 1,
    });
    return sendSuccess(res, 'Schedule retrieved', { blocks });
  } catch (error) {
    next(error);
  }
});

router.get('/today', auth, async (req, res, next) => {
  try {
    const prefs = await UserPreference.getOrCreate(req.user.id);
    const today = getTodayInTimezone(prefs.timezone);

    const blocks = await ScheduleBlock.find({
      userId: req.user.id,
      date: today,
    }).sort({ startTime: 1 });

    return sendSuccess(res, 'Today schedule retrieved', { blocks, date: today });
  } catch (error) {
    next(error);
  }
});

router.get('/week', auth, async (req, res, next) => {
  try {
    const prefs = await UserPreference.getOrCreate(req.user.id);
    const { start, end } = getWeekRange(prefs.timezone);

    const blocks = await ScheduleBlock.find({
      userId: req.user.id,
      date: { $gte: start, $lte: end },
    }).sort({ date: 1, startTime: 1 });

    return sendSuccess(res, 'Week schedule retrieved', { blocks, start, end });
  } catch (error) {
    next(error);
  }
});

router.post('/regenerate/:taskId', auth, async (req, res, next) => {
  try {
    const result = await regenerateSchedule(req.params.taskId, req.user.id);
    return sendSuccess(res, 'Schedule regenerated', result);
  } catch (error) {
    if (error.message === 'Task not found') {
      return sendError(res, 'Task not found', error.message, 404);
    }
    next(error);
  }
});

router.patch('/block/:id/complete', auth, async (req, res, next) => {
  try {
    const block = await ScheduleBlock.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { status: 'completed' },
      { new: true }
    );
    if (!block) {
      return sendError(res, 'Schedule block not found', 'Block not found', 404);
    }
    return sendSuccess(res, 'Schedule block marked as completed', { block });
  } catch (error) {
    next(error);
  }
});

router.delete('/block/:id', auth, async (req, res, next) => {
  try {
    const block = await ScheduleBlock.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!block) {
      return sendError(res, 'Schedule block not found', 'Block not found', 404);
    }
    return sendSuccess(res, 'Schedule block deleted', { block });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
