const express = require('express');
const { z } = require('zod');
const auth = require('../middleware/auth');
const { chatLimiter } = require('../middleware/rateLimit');
const {
  processMessage,
  confirmScheduleProposal,
  confirmTaskProposal,
  getHistory,
  listConversations,
  createConversation,
  deleteConversation,
} = require('../services/chat.service');
const { sendSuccess } = require('../utils/response.utils');

const router = express.Router();

const messageSchema = z.object({
  content: z.string().min(1, 'Message content is required'),
  conversationId: z.string().min(1, 'Conversation ID is required'),
});

const createConversationSchema = z.object({
  title: z.string().trim().max(120).optional(),
});

router.get('/conversations', auth, async (req, res, next) => {
  try {
    const conversations = await listConversations(req.user.id);
    return sendSuccess(res, 'Conversations retrieved', { conversations });
  } catch (error) {
    next(error);
  }
});

router.post('/conversations', auth, async (req, res, next) => {
  try {
    const { title } = createConversationSchema.parse(req.body);
    const conversation = await createConversation(req.user.id, title || 'New Chat');
    return sendSuccess(res, 'Conversation created', { conversation }, 201);
  } catch (error) {
    next(error);
  }
});

router.get('/conversations/:id/history', auth, async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const messages = await getHistory(req.user.id, req.params.id, limit);
    return sendSuccess(res, 'Chat history retrieved', { messages });
  } catch (error) {
    next(error);
  }
});

router.delete('/conversations/:id', auth, async (req, res, next) => {
  try {
    await deleteConversation(req.user.id, req.params.id);
    return sendSuccess(res, 'Conversation deleted');
  } catch (error) {
    next(error);
  }
});

const confirmScheduleSchema = z.object({
  conversationId: z.string().min(1, 'Conversation ID is required'),
  messageId: z.string().min(1, 'Message ID is required'),
  action: z.enum(['confirm', 'reject']),
  slotIndex: z.number().int().min(0).optional(),
  deleteTask: z.boolean().optional(),
  userMessage: z.string().trim().max(200).optional(),
});

const confirmTaskSchema = z.object({
  conversationId: z.string().min(1, 'Conversation ID is required'),
  messageId: z.string().min(1, 'Message ID is required'),
  action: z.enum(['confirm', 'reject']),
  taskIds: z.array(z.string().min(1)).optional(),
  userMessage: z.string().trim().max(200).optional(),
});

router.post('/message', auth, chatLimiter, async (req, res, next) => {
  try {
    const { content, conversationId } = messageSchema.parse(req.body);
    const result = await processMessage(req.user.id, content, conversationId, {
      isAdmin: req.user.role === 'admin',
    });

    return sendSuccess(res, 'Message processed', {
      assistantMessage: result.assistantMessage,
      assistantMessageId: result.assistantMessage?._id
        ? String(result.assistantMessage._id)
        : undefined,
      task: result.task,
      tasks: result.tasks,
      scheduleBlocks: result.scheduleBlocks,
      suggestedSlots: result.suggestedSlots,
      warning: result.warning,
      needsConfirmation: result.needsConfirmation,
      pendingScheduleConfirmation: result.pendingScheduleConfirmation,
      pendingSchedule: result.pendingSchedule,
      actionTaken: result.actionTaken,
      quickActions: result.quickActions || result.assistantMessage?.quickActions || [],
      parsedIntent: result.parsedIntent,
      conversation: result.conversation,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/confirm-schedule', auth, chatLimiter, async (req, res, next) => {
  try {
    const { conversationId, messageId, action, slotIndex, deleteTask, userMessage } =
      confirmScheduleSchema.parse(req.body);

    const ChatMessage = require('../../storage/models/ChatMessage');

    if (userMessage) {
      await ChatMessage.create({
        userId: req.user.id,
        conversationId,
        role: 'user',
        content: userMessage,
      });
    }

    const result = await confirmScheduleProposal(req.user.id, conversationId, messageId, {
      action,
      slotIndex,
      deleteTask,
    });

    return sendSuccess(res, action === 'confirm' ? 'Schedule confirmed' : 'Schedule declined', {
      assistantMessage: result.assistantMessage,
      assistantMessageId: result.assistantMessage?._id
        ? String(result.assistantMessage._id)
        : undefined,
      task: result.task,
      scheduleBlocks: result.scheduleBlocks,
      pendingSchedule: result.sourceMessage?.pendingSchedule || null,
      confirmed: result.confirmed,
      taskDeleted: result.taskDeleted || false,
      actionTaken: result.confirmed ? 'confirm_schedule' : deleteTask ? 'reject_task' : 'reject_schedule',
    });
  } catch (error) {
    next(error);
  }
});

router.post('/confirm-task', auth, chatLimiter, async (req, res, next) => {
  try {
    const { conversationId, messageId, action, taskIds, userMessage } =
      confirmTaskSchema.parse(req.body);

    const ChatMessage = require('../../storage/models/ChatMessage');

    if (userMessage) {
      await ChatMessage.create({
        userId: req.user.id,
        conversationId,
        role: 'user',
        content: userMessage,
      });
    }

    const result = await confirmTaskProposal(req.user.id, conversationId, messageId, {
      action,
      taskIds,
    });

    return sendSuccess(res, action === 'confirm' ? 'Task kept' : 'Task declined', {
      assistantMessage: result.assistantMessage,
      assistantMessageId: result.assistantMessage?._id
        ? String(result.assistantMessage._id)
        : undefined,
      task: result.task,
      tasks: result.tasks || [],
      confirmed: result.confirmed,
      taskDeleted: result.taskDeleted || false,
      pendingSchedule: result.sourceMessage?.pendingSchedule || null,
      actionTaken: result.confirmed ? 'confirm_task' : 'reject_task',
    });
  } catch (error) {
    next(error);
  }
});

router.get('/history', auth, async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const messages = await getHistory(req.user.id, req.query.conversationId, limit);
    return sendSuccess(res, 'Chat history retrieved', { messages });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
