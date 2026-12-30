const express = require('express');
const mongoose = require('mongoose');
const NluLog = require('../../storage/models/NluLog');
const User = require('../../storage/models/User');
const Task = require('../../storage/models/Task');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const NluFailure = require('../../storage/models/NluFailure');
const { MIN_CONFIDENCE } = require('../services/secretary.service');
const auth = require('../middleware/auth');
const { deleteUserAndData } = require('../services/delete-user.service');
const AdminAction = require('../../storage/models/AdminAction');
const { logAdminAction } = require('../services/admin-log.service');
const requireAdmin = require('../middleware/requireAdmin');
const { sendSuccess, sendError } = require('../utils/response.utils');
const {
  listNluFailures,
  updateNluFailureStatus,
  updateNluFailureLabel,
  prelabelNluFailures,
  exportNluFailuresCsv,
  TRAINING_INTENTS,
} = require('../services/nlu-failure-log.service');
const { startTrainFromQueueBackground, cancelTraining, isTrainingInProgress, getTrainingStatus } = require('../services/nlu-train.service');

const router = express.Router();

// Apply auth and requireAdmin to all endpoints in this router
router.use(auth);
router.use(requireAdmin);

// GET /api/admin/stats
const CORRECT_INTENTS = [
  'create', 'change', 'delete', 'complete', 'view', 'free_time',
  'confirm', 'reject', 'help', 'chat', 'unknown',
];

// The messages the model was tested with, newest first, for the admin panel.
router.get('/nlu-logs', async (req, res, next) => {
  try {
    const wrong = { 'correction.intent': { $ne: null } };
    const unsure = { 'correction.intent': null, confidence: { $lt: MIN_CONFIDENCE } };
    const filters = { wrong, unsure, all: {} };
    const filter = Object.hasOwn(filters, req.query.show) ? filters[req.query.show] : wrong;
    const [items, wrongCount, unsureCount, allCount] = await Promise.all([
      NluLog.find(filter).sort({ createdAt: -1 }).limit(500).lean(),
      NluLog.countDocuments(wrong),
      NluLog.countDocuments(unsure),
      NluLog.countDocuments(),
    ]);
    return sendSuccess(res, 'Messages retrieved', {
      items,
      counts: { wrong: wrongCount, unsure: unsureCount, all: allCount },
    });
  } catch (error) {
    next(error);
  }
});

// The newest admin actions. There is deliberately no route that changes or removes them.
router.get('/actions', async (req, res, next) => {
  try {
    const items = await AdminAction.find().sort({ createdAt: -1 }).limit(200).lean();
    return sendSuccess(res, 'Activity retrieved', { items });
  } catch (error) {
    next(error);
  }
});

// "That's wrong" on a chat reply: what the message really meant.
router.post('/nlu-logs/:id/correction', async (req, res, next) => {
  try {
    const { intent, note = '' } = req.body || {};
    if (!CORRECT_INTENTS.includes(intent) || !mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'Invalid correction', 'Choose what the message meant', 400);
    }
    const log = await NluLog.findByIdAndUpdate(
      req.params.id,
      { correction: { intent, note: String(note).slice(0, 500), at: new Date() } },
      { new: true }
    );
    if (!log) return sendError(res, 'Not found', 'That message was not saved', 404);
    return sendSuccess(res, 'Correction saved', { correction: log.correction });
  } catch (error) {
    next(error);
  }
});

router.get('/stats', async (req, res, next) => {
  try {
    const [
      totalUsers,
      totalTasks,
      totalBlocks,
      onboardingCompletedCount,
      pendingNluFailures,
    ] = await Promise.all([
      User.countDocuments(),
      Task.countDocuments(),
      ScheduleBlock.countDocuments(),
      User.countDocuments({ onboardingCompleted: true }),
      NluFailure.countDocuments({ status: 'pending' }),
    ]);

    return sendSuccess(res, 'Admin stats retrieved', {
      stats: {
        totalUsers,
        totalTasks,
        totalBlocks,
        onboardingCompletedCount,
        pendingNluFailures,
      }
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/users
router.get('/users', async (req, res, next) => {
  try {
    const users = await User.find({}).sort({ createdAt: -1 });
    return sendSuccess(res, 'Users retrieved', { users });
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/nlu-failures
router.get('/nlu-failures', async (req, res, next) => {
  try {
    const result = await listNluFailures({
      status: req.query.status || 'pending',
      intent: req.query.intent || null,
      search: req.query.search || '',
      page: req.query.page,
      limit: req.query.limit,
    });
    return sendSuccess(res, 'NLU failures retrieved', result);
  } catch (error) {
    next(error);
  }
});

// GET /api/admin/nlu-failures/export
router.get('/nlu-failures/export', async (req, res, next) => {
  try {
    const csv = await exportNluFailuresCsv({
      status: req.query.status || 'pending',
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="nlu-training-${stamp}.csv"`
    );
    return res.status(200).send(csv);
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/nlu-failures/train
router.post('/nlu-failures/train', async (req, res, next) => {
  try {
    if (isTrainingInProgress()) {
      return sendSuccess(res, 'Training already in progress', {
        status: getTrainingStatus(),
      });
    }

    const pendingCount = await NluFailure.countDocuments({ status: 'pending' });
    if (pendingCount === 0) {
      return sendError(res, 'Training queue is empty', 'Training queue is empty', 400);
    }

    const status = startTrainFromQueueBackground();
    return sendSuccess(res, 'Training started', { status, queued: pendingCount });
  } catch (error) {
    if (error.status === 400 || error.status === 409) {
      return sendError(res, error.message, error.message, error.status);
    }
    next(error);
  }
});

// GET /api/admin/nlu-failures/train/status
router.get('/nlu-failures/train/status', async (req, res, next) => {
  try {
    return sendSuccess(res, 'Training status', { status: getTrainingStatus() });
  } catch (error) {
    next(error);
  }
});

// POST /api/admin/nlu-failures/train/cancel
router.post('/nlu-failures/train/cancel', async (req, res, next) => {
  try {
    const status = cancelTraining();
    return sendSuccess(res, 'Training cancelled — queue preserved', { status });
  } catch (error) {
    if (error.status === 400) {
      return sendError(res, error.message, error.message, 400);
    }
    next(error);
  }
});

// PATCH /api/admin/nlu-failures/:id
router.patch('/nlu-failures/:id', async (req, res, next) => {
  try {
    const { status, labeledIntent, labeledSlots } = req.body;

    if (labeledIntent !== undefined || labeledSlots !== undefined) {
      const failure = await updateNluFailureLabel(req.params.id, {
        labeledIntent,
        labeledSlots,
        status,
      });
      return sendSuccess(res, 'NLU failure label updated', { failure });
    }

    if (!status) {
      return sendError(res, 'Missing fields', 'status or labeledIntent is required', 400);
    }
    const failure = await updateNluFailureStatus(req.params.id, status);
    return sendSuccess(res, 'NLU failure updated', { failure });
  } catch (error) {
    if (error.status === 400 || error.status === 404) {
      return sendError(res, error.message, error.message, error.status);
    }
    next(error);
  }
});

// POST /api/admin/nlu-failures/prelabel — Phase C: LLM suggestions for admin review
router.post('/nlu-failures/prelabel', async (req, res, next) => {
  try {
    const result = await prelabelNluFailures({ limit: req.body?.limit });
    return sendSuccess(res, 'LLM pre-label complete', result);
  } catch (error) {
    if (error.status === 400) {
      return sendError(res, error.message, error.message, 400);
    }
    next(error);
  }
});

// GET /api/admin/nlu-failures/intents
router.get('/nlu-failures/intents', async (req, res, next) => {
  try {
    return sendSuccess(res, 'Training intents', { intents: TRAINING_INTENTS });
  } catch (error) {
    next(error);
  }
});

// PUT /api/admin/users/:id/role
router.put('/users/:id/role', async (req, res, next) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin'].includes(role)) {
      return sendError(res, 'Invalid role', 'Role must be user or admin', 400);
    }
    
    // Prevent self-demotion
    if (req.params.id === req.user.id && role !== 'admin') {
      return sendError(res, 'Forbidden', 'You cannot demote yourself from admin', 403);
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true }
    );

    if (!user) {
      return sendError(res, 'User not found', 'User not found', 404);
    }

    await logAdminAction(req, req.user, role === 'admin' ? 'Made an admin' : 'Removed an admin', user.email);
    return sendSuccess(res, 'User role updated', { user });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', async (req, res, next) => {
  try {
    // Prevent deleting oneself
    if (req.params.id === req.user.id) {
      return sendError(res, 'Forbidden', 'You cannot delete your own admin account', 403);
    }

    const user = await deleteUserAndData(req.params.id);
    if (!user) {
      return sendError(res, 'User not found', 'User not found', 404);
    }

    await logAdminAction(req, req.user, 'Deleted an account', user.email);
    return sendSuccess(res, 'User and associated data deleted', { user });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
