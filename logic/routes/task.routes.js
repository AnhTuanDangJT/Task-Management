const express = require('express');
const { z } = require('zod');
const Task = require('../../storage/models/Task');
const UserPreference = require('../../storage/models/UserPreference');
const auth = require('../middleware/auth');
const { generateSchedule, shouldAutoScheduleTask } = require('../services/scheduler.service');
const { sendSuccess, sendError } = require('../utils/response.utils');

const router = express.Router();

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const taskSchema = z.object({
  title: z.string().min(1, 'Title is required').trim(),
  description: z.string().optional(),
  deadlineDate: z.string().regex(dateRegex).nullable().optional(),
  deadlineTime: z.string().regex(timeRegex).nullable().optional(),
  estimatedMinutes: z.number().min(0).nullable().optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  status: z.enum(['pending', 'in_progress', 'completed']).optional(),
  autoSchedule: z.boolean().optional(),
});

const taskUpdateSchema = taskSchema.omit({ autoSchedule: true }).partial();

router.get('/', auth, async (req, res, next) => {
  try {
    const filter = { userId: req.user.id };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.priority) filter.priority = req.query.priority;

    const tasks = await Task.find(filter).sort({ createdAt: -1 });
    return sendSuccess(res, 'Tasks retrieved', { tasks });
  } catch (error) {
    next(error);
  }
});

router.post('/', auth, async (req, res, next) => {
  try {
    const data = taskSchema.parse(req.body);
    const { autoSchedule, ...taskData } = data;

    const task = await Task.create({
      ...taskData,
      userId: req.user.id,
      source: 'manual',
    });

    let scheduleBlocks = [];
    let warning = null;

    if (autoSchedule && shouldAutoScheduleTask(task)) {
      const preferences = await UserPreference.getOrCreate(req.user.id);
      const result = await generateSchedule({
        task,
        preferences,
        userId: req.user.id,
      });
      scheduleBlocks = result.blocks || [];
      warning = result.warning || null;
    }

    return sendSuccess(
      res,
      'Task created',
      { task, scheduleBlocks, warning },
      201
    );
  } catch (error) {
    next(error);
  }
});

router.get('/:id', auth, async (req, res, next) => {
  try {
    const task = await Task.findOne({ _id: req.params.id, userId: req.user.id });
    if (!task) {
      return sendError(res, 'Task not found', 'Task not found', 404);
    }
    return sendSuccess(res, 'Task retrieved', { task });
  } catch (error) {
    next(error);
  }
});

router.put('/:id', auth, async (req, res, next) => {
  try {
    const data = taskUpdateSchema.parse(req.body);
    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      data,
      { new: true, runValidators: true }
    );
    if (!task) {
      return sendError(res, 'Task not found', 'Task not found', 404);
    }
    return sendSuccess(res, 'Task updated', { task });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', auth, async (req, res, next) => {
  try {
    const task = await Task.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!task) {
      return sendError(res, 'Task not found', 'Task not found', 404);
    }

    const ScheduleBlock = require('../../storage/models/ScheduleBlock');
    const ChatMessage = require('../../storage/models/ChatMessage');

    await ScheduleBlock.deleteMany({ taskId: task._id, userId: req.user.id });

    // Clear any chat proposals still offering Confirm schedule for this task
    const pendingMessages = await ChatMessage.find({
      userId: req.user.id,
      role: 'assistant',
      $or: [
        { taskId: task._id },
        { 'pendingSchedule.taskId': String(task._id) },
        { 'pendingSchedule.taskId': task._id },
      ],
    });

    for (const message of pendingMessages) {
      if (message.pendingSchedule && message.pendingSchedule.status !== 'confirmed') {
        message.pendingSchedule = {
          ...message.pendingSchedule,
          status: 'rejected',
          taskId: null,
        };
        message.markModified('pendingSchedule');
      }
      if (message.taskId && String(message.taskId) === String(task._id)) {
        message.taskId = null;
      }
      message.needsConfirmation = false;
      message.suggestedSlots = [];
      await message.save();
    }

    return sendSuccess(res, 'Task deleted', { task });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/complete', auth, async (req, res, next) => {
  try {
    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { status: 'completed' },
      { new: true }
    );
    if (!task) {
      return sendError(res, 'Task not found', 'Task not found', 404);
    }
    return sendSuccess(res, 'Task marked as completed', { task });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
