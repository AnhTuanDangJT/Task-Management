const mongoose = require('mongoose');
const ChatMessage = require('../../storage/models/ChatMessage');
const Conversation = require('../../storage/models/Conversation');
const Task = require('../../storage/models/Task');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const UserPreference = require('../../storage/models/UserPreference');
const { parseUserMessage } = require('./nlu.service');
const {
  generateSchedule,
  proposeSchedule,
  regenerateSchedule,
  findFreeSlots,
  resolveSuggestDateRange,
  shouldAutoScheduleTask,
} = require('./scheduler.service');
const { isDeadlineDayEvent } = require('./parser.service');
const { buildCapabilitiesReply, buildHowToReply, buildTaskFormatHint } = require('./help-content.service');
const { parseScheduleConfirmation } = require('./schedule-confirmation.service');
const { logNluFailure } = require('./nlu-failure-log.service');
const secretary = require('./secretary.service');
const {
  loadConversationContext,
  applyConversationContext,
  mapIntentToAction,
} = require('./conversation-context.service');
const { INTENTS, SLOTS, ACTIONS, CONFIDENCE_CONFIRM_THRESHOLD, isConversationIntent } = require('../nlu/schema');
const { DEFAULT_DURATION_MINUTES } = require('./nlu.service');
const { format, parseISO } = require('date-fns');
const {
  getTodayInTimezone,
  getWeekRange,
  addDaysSafe,
  formatScheduleTimeLabel,
} = require('../utils/date.utils');

function buildTitleFromMessage(content) {
  const trimmed = content.trim();
  if (!trimmed) return 'New Chat';
  return trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed;
}

async function migrateOrphanMessages(userId) {
  const orphanCount = await ChatMessage.countDocuments({
    userId,
    conversationId: null,
  });

  if (orphanCount === 0) return;

  const conversation = await Conversation.create({
    userId,
    title: 'Previous chats',
  });

  await ChatMessage.updateMany(
    { userId, conversationId: null },
    { conversationId: conversation._id }
  );
}

async function listConversations(userId) {
  await migrateOrphanMessages(userId);

  return Conversation.find({ userId })
    .sort({ updatedAt: -1 })
    .select('title createdAt updatedAt');
}

async function createConversation(userId, title = 'New Chat') {
  return Conversation.create({ userId, title });
}

async function getConversation(userId, conversationId) {
  const conversation = await Conversation.findOne({
    _id: conversationId,
    userId,
  });

  if (!conversation) {
    const error = new Error('Conversation not found');
    error.statusCode = 404;
    throw error;
  }

  return conversation;
}

async function deleteConversation(userId, conversationId) {
  const conversation = await getConversation(userId, conversationId);

  await ChatMessage.deleteMany({ userId, conversationId: conversation._id });
  await Conversation.deleteOne({ _id: conversation._id });

  return conversation;
}

async function processMessage(userId, content, conversationId, options = {}) {
  const conversation = await getConversation(userId, conversationId);

  const preferences = await UserPreference.getOrCreate(userId);

  const conversationContext = await loadConversationContext(
    userId,
    conversation._id
  );

  await ChatMessage.create({
    userId,
    conversationId: conversation._id,
    role: 'user',
    content,
  });

  if (conversation.title === 'New Chat') {
    conversation.title = buildTitleFromMessage(content);
    await conversation.save();
  } else {
    conversation.updatedAt = new Date();
    await conversation.save();
  }

  if (process.env.NLU_MODE === 'xlmr') {
    return processWithSecretary(userId, content, conversation, {
      preferences,
      lastAssistantMessage: conversationContext.lastAssistantMessage,
      isAdmin: options.isAdmin,
    });
  }

  const nluContext = {
    userId,
    timezone: preferences.timezone,
    referenceDate: new Date(),
    recentMessages: conversationContext.recentMessages,
    lastTask: conversationContext.lastTask,
    lastAssistantMessage: conversationContext.lastAssistantMessage,
  };

  const scheduleConfirm = parseScheduleConfirmation(content, conversationContext);
  if (scheduleConfirm) {
    return processScheduleConfirmation(userId, content, conversation._id, scheduleConfirm);
  }

  let parsed = await parseUserMessage(content, nluContext);
  parsed = applyConversationContext(
    parsed,
    content,
    conversationContext,
    nluContext
  );

  if (!parsed.action) {
    parsed.action = mapIntentToAction(parsed.intent);
  }

  logNluFailure({
    text: content,
    parsed,
    userId,
    conversationId: conversation._id,
  });

  let task = null;
  let tasks = [];
  let scheduleBlocks = [];
  let suggestedSlots = [];
  let pendingSchedule = null;
  let warning = null;
  let actionTaken = parsed.action;

  if (parsed.action === ACTIONS.RESCHEDULE_TASK && conversationContext.lastTask) {
    const result = await handleRescheduleTask(
      userId,
      conversationContext.lastTask,
      parsed,
      preferences
    );
    task = result.task;
    scheduleBlocks = result.blocks;
    warning = result.warning;
    pendingSchedule = result.pendingSchedule || null;
    actionTaken = ACTIONS.RESCHEDULE_TASK;
  } else if (parsed.intent === INTENTS.CREATE_TASKS && parsed.tasks?.length) {
    const result = await handleCreateMultipleTasks(userId, parsed.tasks, preferences);
    tasks = result.tasks;
    task = tasks[0] || null;
    scheduleBlocks = result.scheduleBlocks;
    warning = result.warning;
    actionTaken = ACTIONS.CREATE_TASKS;
  } else if (parsed.intent === INTENTS.CREATE_TASK && parsed.title) {
    task = await Task.create({
      userId,
      title: parsed.title,
      description: '',
      deadlineDate: parsed.deadlineDate,
      deadlineTime: parsed.deadlineTime,
      estimatedMinutes: parsed.estimatedMinutes,
      priority: parsed.priority,
      status: 'pending',
      source: 'chat',
    });

    if (shouldAutoScheduleTask(task)) {
      const scheduleResult = await proposeSchedule({
        task,
        preferences,
        userId,
      });
      scheduleBlocks = scheduleResult.blocks;
      warning = scheduleResult.warning;
      if (scheduleBlocks.length > 0) {
        pendingSchedule = buildPendingSchedule('blocks', {
          taskId: task._id,
          title: task.title,
          estimatedMinutes: task.estimatedMinutes,
          deadlineDate: task.deadlineDate,
          blocks: scheduleBlocks,
          replaceExisting: false,
        });
      }
    }
    actionTaken = ACTIONS.CREATE_TASK;
  } else if (parsed.intent === INTENTS.LIST_SCHEDULE) {
    scheduleBlocks = await fetchScheduleBlocks(userId, parsed, preferences);
    actionTaken = ACTIONS.LIST_SCHEDULE;
  } else if (parsed.intent === INTENTS.SUGGEST_TIMES) {
    suggestedSlots = await handleSuggestTimes(userId, parsed, preferences);
    if (suggestedSlots.length > 0) {
      pendingSchedule = buildPendingSchedule('slot', {
        taskId: null,
        title: parsed.title || 'New task',
        estimatedMinutes: parsed.estimatedMinutes,
        deadlineDate: parsed.deadlineDate || null,
        priority: parsed.priority || 'medium',
        slots: suggestedSlots,
        replaceExisting: false,
      });
    }
    actionTaken = ACTIONS.SUGGEST_TIMES;
  } else if (isConversationIntent(parsed.intent)) {
    actionTaken = mapIntentToAction(parsed.intent);
  } else if (parsed.intent === INTENTS.CLARIFY) {
    actionTaken = ACTIONS.CLARIFY;
  } else {
    actionTaken = ACTIONS.UNKNOWN;
  }

  const needsConfirmation = shouldAskConfirmation(parsed, actionTaken);
  const quickActions = buildQuickActions(parsed, actionTaken);

  const assistantContent = buildAssistantReply(
    parsed,
    task,
    scheduleBlocks,
    warning,
    { suggestedSlots, needsConfirmation, actionTaken, userMessage: content, tasks, pendingSchedule }
  );

  const assistantMessage = await ChatMessage.create({
    userId,
    conversationId: conversation._id,
    role: 'assistant',
    content: assistantContent,
    parsedIntent: parsed,
    actionTaken,
    taskId: task?._id || null,
    needsConfirmation,
    suggestedSlots,
    pendingSchedule: serializePendingSchedule(pendingSchedule),
    quickActions,
  });

  return {
    assistantMessage,
    task,
    tasks,
    scheduleBlocks,
    suggestedSlots,
    warning,
    needsConfirmation,
    pendingScheduleConfirmation: pendingSchedule?.status === 'pending',
    pendingSchedule,
    parsedIntent: parsed,
    actionTaken,
    quickActions,
    conversation,
  };
}

async function processWithSecretary(userId, content, conversation, context) {
  let result;
  try {
    result = await secretary.respond({
      userId,
      text: content,
      conversationId: conversation._id,
      ...context,
    });
  } catch (error) {
    console.error('[secretary]', error);
    result = { content: "Sorry, something went wrong and I couldn't handle that. Please try again." };
  }

  const assistantMessage = await ChatMessage.create({
    userId,
    conversationId: conversation._id,
    role: 'assistant',
    content: result.content,
    parsedIntent: result.understood || null,
    actionTaken: result.action || null,
    taskId: result.taskId || null,
    pendingAction: result.pending || null,
    quickActions: result.quickActions || [],
  });

  return {
    assistantMessage,
    task: result.task || null,
    tasks: result.tasks || [],
    scheduleBlocks: result.blocks || [],
    suggestedSlots: [],
    warning: null,
    needsConfirmation: false,
    pendingScheduleConfirmation: false,
    pendingSchedule: null,
    parsedIntent: result.understood || null,
    actionTaken: result.action || null,
    quickActions: result.quickActions || [],
    conversation,
  };
}

function buildPendingSchedule(kind, data) {
  return serializePendingSchedule({
    kind,
    status: 'pending',
    ...data,
  });
}

function serializePendingSchedule(pending) {
  if (!pending) return null;
  try {
    const plain = JSON.parse(JSON.stringify(pending));
    if (!plain.status) plain.status = 'pending';
    return plain;
  } catch {
    return {
      kind: pending.kind,
      status: pending.status || 'pending',
      taskId: pending.taskId ? String(pending.taskId) : null,
      title: pending.title,
      estimatedMinutes: pending.estimatedMinutes,
      deadlineDate: pending.deadlineDate,
      deadlineTime: pending.deadlineTime,
      priority: pending.priority,
      blocks: pending.blocks,
      slots: pending.slots,
      replaceExisting: pending.replaceExisting,
    };
  }
}

function isPendingSchedule(pending) {
  if (!pending || typeof pending !== 'object') return false;
  if (pending.status === 'confirmed' || pending.status === 'rejected') return false;
  if (pending.status === 'pending') return true;
  return Boolean(
    pending.kind === 'blocks' ||
      pending.kind === 'slot' ||
      pending.blocks?.length ||
      pending.slots?.length
  );
}

async function findPendingSourceMessage(userId, conversationId, sourceMessageId) {
  if (sourceMessageId && mongoose.Types.ObjectId.isValid(sourceMessageId)) {
    const byId = await ChatMessage.findOne({
      _id: sourceMessageId,
      userId,
      role: 'assistant',
    });
    if (isPendingSchedule(byId?.pendingSchedule)) {
      return byId;
    }
  }

  const latest = await ChatMessage.findOne({
    userId,
    conversationId,
    role: 'assistant',
    pendingSchedule: { $ne: null },
  }).sort({ createdAt: -1 });

  if (isPendingSchedule(latest?.pendingSchedule)) {
    return latest;
  }

  return null;
}

async function processScheduleConfirmation(userId, content, conversationId, confirmRequest) {
  const conversation = await getConversation(userId, conversationId);

  await ChatMessage.create({
    userId,
    conversationId: conversation._id,
    role: 'user',
    content,
  });

  conversation.updatedAt = new Date();
  await conversation.save();

  const result = await confirmScheduleProposal(
    userId,
    conversationId,
    confirmRequest.messageId,
    {
      action: confirmRequest.action,
      slotIndex: confirmRequest.slotIndex,
    }
  );

  return {
    assistantMessage: result.assistantMessage,
    task: result.task,
    tasks: [],
    scheduleBlocks: result.scheduleBlocks,
    suggestedSlots: [],
    warning: null,
    needsConfirmation: false,
    pendingScheduleConfirmation: false,
    pendingSchedule: result.sourceMessage?.pendingSchedule || null,
    parsedIntent: null,
    actionTaken: result.confirmed ? ACTIONS.CONFIRM_SCHEDULE : ACTIONS.REJECT_SCHEDULE,
    conversation,
  };
}

async function confirmScheduleProposal(userId, conversationId, sourceMessageId, options) {
  const { action, slotIndex = null, deleteTask = false } = options;

  await getConversation(userId, conversationId);

  const sourceMessage = await findPendingSourceMessage(
    userId,
    conversationId,
    sourceMessageId
  );

  if (!isPendingSchedule(sourceMessage?.pendingSchedule)) {
    const error = new Error('No pending schedule to confirm');
    error.statusCode = 404;
    throw error;
  }

  const pending = { ...sourceMessage.pendingSchedule };
  if (!pending.status) pending.status = 'pending';

  if (action === 'reject') {
    pending.status = 'rejected';
    sourceMessage.pendingSchedule = pending;
    sourceMessage.markModified('pendingSchedule');
    sourceMessage.needsConfirmation = false;
    sourceMessage.suggestedSlots = [];

    let removedTask = null;
    if (deleteTask && pending.taskId) {
      removedTask = await Task.findOne({ _id: pending.taskId, userId });
      await ScheduleBlock.deleteMany({ taskId: pending.taskId, userId });
      await Task.deleteOne({ _id: pending.taskId, userId });
      pending.taskId = null;
      sourceMessage.taskId = null;
    }

    await sourceMessage.save();

    const assistantMessage = await ChatMessage.create({
      userId,
      conversationId,
      role: 'assistant',
      content: buildRejectScheduleReply(pending, { deleteTask: Boolean(deleteTask && removedTask) }),
      actionTaken: deleteTask ? ACTIONS.REJECT_TASK : ACTIONS.REJECT_SCHEDULE,
      taskId: deleteTask ? null : pending.taskId || null,
    });

    return {
      assistantMessage,
      task: deleteTask ? null : pending.taskId ? await Task.findOne({ _id: pending.taskId, userId }) : null,
      scheduleBlocks: [],
      confirmed: false,
      sourceMessage,
      taskDeleted: Boolean(deleteTask && removedTask),
    };
  }

  let task = pending.taskId
    ? await Task.findOne({ _id: pending.taskId, userId })
    : null;

  if (!task) {
    task = await Task.create({
      userId,
      title: pending.title,
      description: '',
      deadlineDate: pending.deadlineDate,
      deadlineTime: pending.deadlineTime || null,
      estimatedMinutes: pending.estimatedMinutes,
      priority: pending.priority || 'medium',
      status: 'pending',
      source: 'chat',
    });
    pending.taskId = task._id;
  }

  if (pending.replaceExisting) {
    await ScheduleBlock.deleteMany({ taskId: task._id, userId });
  }

  let blocksToInsert = [];
  if (pending.kind === 'slot') {
    const index = slotIndex ?? 0;
    const slot = pending.slots?.[index];
    if (!slot) {
      const error = new Error('Invalid slot selection');
      error.statusCode = 400;
      throw error;
    }
    blocksToInsert = [
      {
        userId,
        taskId: task._id,
        title: slot.title || task.title,
        date: slot.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        durationMinutes: slot.durationMinutes,
        status: 'scheduled',
      },
    ];
    pending.selectedSlotIndex = index;
  } else {
    blocksToInsert = (pending.blocks || []).map((block) => ({
      userId,
      taskId: task._id,
      title: block.title || task.title,
      date: block.date,
      startTime: block.startTime,
      endTime: block.endTime,
      durationMinutes: block.durationMinutes,
      status: 'scheduled',
    }));
  }

  const scheduleBlocks = blocksToInsert.length
    ? await ScheduleBlock.insertMany(blocksToInsert)
    : [];

  pending.status = 'confirmed';
  sourceMessage.pendingSchedule = pending;
  sourceMessage.markModified('pendingSchedule');
  sourceMessage.suggestedSlots = [];
  if (!sourceMessage.taskId) {
    sourceMessage.taskId = task._id;
  }
  await sourceMessage.save();

  const assistantMessage = await ChatMessage.create({
    userId,
    conversationId,
    role: 'assistant',
    content: buildConfirmScheduleReply(task, scheduleBlocks, pending),
    actionTaken: ACTIONS.CONFIRM_SCHEDULE,
    taskId: task._id,
  });

  return {
    assistantMessage,
    task,
    scheduleBlocks,
    confirmed: true,
    sourceMessage,
  };
}

async function handleCreateMultipleTasks(userId, taskItems, preferences) {
  const created = [];
  const scheduleBlocks = [];
  const warnings = [];

  for (const item of taskItems) {
    const task = await Task.create({
      userId,
      title: item.title,
      description: '',
      deadlineDate: item.deadlineDate,
      deadlineTime: item.deadlineTime,
      estimatedMinutes: item.estimatedMinutes,
      priority: item.priority || 'medium',
      status: 'pending',
      source: 'chat',
    });
    created.push(task);

    if (shouldAutoScheduleTask(task)) {
      const scheduleResult = await generateSchedule({
        task,
        preferences,
        userId,
      });
      scheduleBlocks.push(...scheduleResult.blocks);
      if (scheduleResult.warning) {
        warnings.push(`${task.title}: ${scheduleResult.warning}`);
      }
    }
  }

  return {
    tasks: created,
    scheduleBlocks,
    warning: warnings.length ? warnings.join('; ') : null,
  };
}

async function handleRescheduleTask(userId, existingTask, parsed, preferences) {
  const updates = {};
  if (parsed.deadlineDate) updates.deadlineDate = parsed.deadlineDate;
  if (parsed.deadlineTime) updates.deadlineTime = parsed.deadlineTime;
  if (parsed.estimatedMinutes) updates.estimatedMinutes = parsed.estimatedMinutes;

  const task = await Task.findOneAndUpdate(
    { _id: existingTask._id, userId },
    { $set: updates },
    { new: true }
  );

  if (!task.estimatedMinutes || !task.deadlineDate) {
    return {
      task,
      blocks: [],
      warning: 'Updated deadline but duration or date is still missing for scheduling',
      pendingSchedule: null,
    };
  }

  const proposal = await proposeSchedule({ task, preferences, userId });
  const pendingSchedule =
    proposal.blocks.length > 0
      ? buildPendingSchedule('blocks', {
          taskId: task._id,
          title: task.title,
          estimatedMinutes: task.estimatedMinutes,
          deadlineDate: task.deadlineDate,
          blocks: proposal.blocks,
          replaceExisting: true,
        })
      : null;

  return {
    task,
    blocks: proposal.blocks,
    warning: proposal.warning,
    pendingSchedule,
  };
}

async function handleSuggestTimes(userId, parsed, preferences) {
  const duration = parsed.estimatedMinutes;
  const title = parsed.title || 'your task';

  if (!duration) {
    return [];
  }

  const { startDate, endDate } = resolveSuggestDateRange(parsed, preferences);
  return findFreeSlots({
    userId,
    preferences,
    durationMinutes: duration,
    startDate,
    endDate,
    maxSlots: 3,
    title,
    preferredTime: parsed.preferredTime,
  });
}

async function fetchScheduleBlocks(userId, parsed, preferences) {
  const timezone = preferences.timezone || 'UTC';
  const ref = parsed.dateReference || 'today';

  if (ref === 'this week') {
    const { start, end } = getWeekRange(timezone);
    return ScheduleBlock.find({
      userId,
      date: { $gte: start, $lte: end },
    }).sort({ date: 1, startTime: 1 });
  }

  if (ref === 'next week') {
    const thisWeek = getWeekRange(timezone);
    const start = addDaysSafe(thisWeek.end, 1);
    const end = addDaysSafe(start, 6);
    return ScheduleBlock.find({
      userId,
      date: { $gte: start, $lte: end },
    }).sort({ date: 1, startTime: 1 });
  }

  const isoRef = /^\d{4}-\d{2}-\d{2}$/.test(ref) ? ref : null;

  const date =
    parsed.deadlineDate ||
    isoRef ||
    (ref === 'tomorrow' ? null : getTodayInTimezone(timezone));

  let queryDate = date;
  if (!queryDate) {
    const today = getTodayInTimezone(timezone);
    if (ref === 'tomorrow') {
      queryDate = addDaysSafe(today, 1);
    } else {
      queryDate = today;
    }
  }

  return ScheduleBlock.find({ userId, date: queryDate }).sort({ startTime: 1 });
}

function shouldAskConfirmation(parsed, actionTaken) {
  if (isConversationIntent(parsed.intent)) {
    return false;
  }
  if (actionTaken === ACTIONS.CLARIFY || actionTaken === ACTIONS.UNKNOWN) {
    return false;
  }
  if (parsed.confidence >= CONFIDENCE_CONFIRM_THRESHOLD) {
    return false;
  }
  return true;
}

function buildAssistantReply(parsed, task, scheduleBlocks, warning, meta = {}) {
  const {
    suggestedSlots = [],
    needsConfirmation = false,
    actionTaken,
    userMessage = '',
    tasks = [],
    pendingSchedule = null,
  } = meta;
  let reply = '';

  if (parsed.intent === INTENTS.CLARIFY) {
    reply = buildClarifyReply(parsed);
  } else if (parsed.intent === INTENTS.LIST_SCHEDULE) {
    reply = buildListScheduleReply(scheduleBlocks, parsed);
  } else if (parsed.intent === INTENTS.SUGGEST_TIMES) {
    reply = buildSuggestTimesReply(parsed, suggestedSlots);
  } else if (parsed.intent === INTENTS.GREETING) {
    reply = buildGreetingReply();
  } else if (parsed.intent === INTENTS.THANKS) {
    reply = buildThanksReply();
  } else if (parsed.intent === INTENTS.GOODBYE) {
    reply = buildGoodbyeReply();
  } else if (parsed.intent === INTENTS.BOT_CAPABILITIES) {
    reply = buildCapabilitiesReply();
  } else if (parsed.intent === INTENTS.HOW_TO) {
    reply = buildHowToReply(userMessage);
  } else if (parsed.intent === INTENTS.SMALL_TALK) {
    reply = buildSmallTalkReply();
  } else if (parsed.intent === INTENTS.CREATE_TASKS && tasks.length > 0) {
    reply = buildCreateMultipleTasksReply(tasks);
  } else if (parsed.skipDurationNoContext) {
    reply =
      'There isn’t a pending task waiting for a duration right now. Tell me what you’d like to schedule first, then you can tap Skip duration if you don’t need a time estimate.';
  } else if (parsed.intent === INTENTS.UNKNOWN || !parsed.title) {
    reply = buildUnknownReply();
  } else if (!task) {
    reply = `I understood your message but could not create the task.\n\n${buildTaskFormatHint()}`;
  } else if (actionTaken === ACTIONS.RESCHEDULE_TASK) {
    reply = buildRescheduleReply(task, scheduleBlocks, warning, pendingSchedule);
  } else {
    reply = buildCreateTaskReply(task, scheduleBlocks, warning, pendingSchedule, {
      usedDefaultDuration: Boolean(parsed.usedDefaultDuration),
    });
  }

  if (needsConfirmation) {
    reply = `${buildConfirmationPrompt(parsed, actionTaken)}\n\n${reply}`;
  }

  return reply;
}

function buildConfirmationPrompt(parsed, actionTaken) {
  const title = parsed.slots?.title || parsed.title;
  const parts = [`Did you mean to ${describeAction(actionTaken)}`];

  if (title) parts.push(`"${title}"`);
  if (parsed.estimatedMinutes) {
    const hours = Math.floor(parsed.estimatedMinutes / 60);
    const mins = parsed.estimatedMinutes % 60;
    if (hours > 0 && mins > 0) parts.push(`for ${hours}h ${mins}m`);
    else if (hours > 0) parts.push(`for ${hours} hour(s)`);
    else parts.push(`for ${mins} minutes`);
  }
  if (parsed.deadlineDate) {
    parts.push(`by ${formatDeadlineLabel(parsed.deadlineDate)}`);
  }
  parts.push('?');
  return parts.join(' ');
}

function describeAction(actionTaken) {
  switch (actionTaken) {
    case ACTIONS.RESCHEDULE_TASK:
      return 'reschedule';
    case ACTIONS.LIST_SCHEDULE:
      return 'view your schedule for';
    case ACTIONS.SUGGEST_TIMES:
      return 'find open times for';
    case ACTIONS.GREETING:
      return 'say hello';
    case ACTIONS.THANKS:
      return 'thank me';
    case ACTIONS.GOODBYE:
      return 'end the chat';
    case ACTIONS.BOT_CAPABILITIES:
      return 'learn what I can do';
    case ACTIONS.HOW_TO:
      return 'get instructions for';
    case ACTIONS.SMALL_TALK:
      return 'chat about';
    case ACTIONS.CREATE_TASKS:
      return 'create multiple tasks from';
    case ACTIONS.CREATE_TASK:
    default:
      return 'schedule';
  }
}

function buildCreateMultipleTasksReply(tasks) {
  const lines = tasks.map((t, index) => {
    const due = t.deadlineDate ? `, due ${formatDeadlineLabel(t.deadlineDate)}` : '';
    return `${index + 1}. ${t.title}${due}`;
  });

  return (
    `I split your message into ${tasks.length} tasks:\n\n` +
    `${lines.join('\n')}\n\n` +
    `They're saved in your task list. Say something like "Block 2 hours for quiz 2" to schedule study time.`
  );
}

function buildCreateTaskReply(task, scheduleBlocks, warning, pendingSchedule = null, meta = {}) {
  const parts = [`Got it! I created '${task.title}'`];

  if (task.deadlineDate) {
    const when = task.deadlineTime
      ? `${formatDeadlineLabel(task.deadlineDate)} at ${formatClockLabel(task.deadlineTime)}`
      : formatDeadlineLabel(task.deadlineDate);
    parts.push(`due ${when}`);
  }

  if (task.deadlineTime) {
    // Timed event — duration is just the calendar block length
  } else if (task.estimatedMinutes) {
    parts.push(`with ${formatDurationLabel(task.estimatedMinutes)} of work`);
  }

  if (scheduleBlocks.length > 0 && pendingSchedule?.status === 'pending') {
    parts.push(`and proposed ${scheduleBlocks.length} schedule block(s). Confirm below to add them to your calendar`);
  } else if (scheduleBlocks.length > 0) {
    if (isDeadlineDayEvent(task.title)) {
      parts.push('and marked it on your calendar. Confirm below');
    } else {
      parts.push(`split across ${scheduleBlocks.length} schedule block(s)`);
    }
  } else if (shouldAutoScheduleTask(task)) {
    parts.push('but could not generate a schedule');
  } else {
    parts.push('but I need a deadline to schedule it');
  }

  let reply = `${parts.join(' ')}.`;

  if (meta.usedDefaultDuration && !task.deadlineTime) {
    reply += ` I assumed ${formatDurationLabel(task.estimatedMinutes || DEFAULT_DURATION_MINUTES)} because you didn't specify a duration. Tell me a different length if that's wrong.`;
  } else if (meta.usedDefaultDuration && task.deadlineTime) {
    reply += ` I blocked ${formatDurationLabel(task.estimatedMinutes || DEFAULT_DURATION_MINUTES)} for it. Tell me if it should be shorter or longer.`;
  }

  if (warning) {
    reply += ` Warning: ${warning}`;
  }

  return reply;
}

function buildRescheduleReply(task, scheduleBlocks, warning, pendingSchedule = null) {
  const parts = [`Done. I moved '${task.title}'`];

  if (task.deadlineDate) {
    parts.push(`to ${formatDeadlineLabel(task.deadlineDate)}`);
  }

  if (scheduleBlocks.length > 0 && pendingSchedule?.status === 'pending') {
    parts.push(`and proposed ${scheduleBlocks.length} new block(s). Confirm below to update your calendar`);
  } else if (scheduleBlocks.length > 0) {
    parts.push(`and refreshed ${scheduleBlocks.length} schedule block(s)`);
  } else {
    parts.push('but could not regenerate the schedule');
  }

  let reply = `${parts.join(' ')}.`;

  if (warning) {
    reply += ` Warning: ${warning}`;
  }

  return reply;
}

function buildClarifyReply(parsed) {
  const title = parsed.slots?.title || parsed.title;
  const missing = parsed.missingSlots || [];

  if (parsed.clarifyReason === 'suggest_times') {
    if (!title) {
      return `I'd love to suggest times. What task should I schedule?\n\n${buildTaskFormatHint()}`;
    }
    return `I can suggest times for "${title}". How long will it take? For example: "1 hour" or "90 minutes." Or tap Skip duration to use 1 hour.\n\n${buildTaskFormatHint({ compact: true })}`;
  }

  if (!title) {
    return `I couldn't figure out the task from that message.\n\n${buildTaskFormatHint()}`;
  }

  const questions = [];
  if (missing.includes(SLOTS.DEADLINE_DATE)) {
    questions.push(`when it's due (e.g. tomorrow, Friday, or July 4)`);
  }
  if (missing.includes(SLOTS.ESTIMATED_MINUTES)) {
    questions.push(`how long "${title}" will take (e.g. 2 hours)`);
  }

  if (questions.length === 0) {
    return `I have "${title}". Could you add a bit more detail so I can schedule it?\n\n${buildTaskFormatHint({ compact: true })}`;
  }

  const joined =
    questions.length === 1
      ? questions[0]
      : `${questions.slice(0, -1).join(', ')} and ${questions[questions.length - 1]}`;

  let reply = `I caught "${title}". Please tell me ${joined}.`;
  if (missing.includes(SLOTS.ESTIMATED_MINUTES)) {
    reply += `\n\nDon't need a duration? Tap Skip duration below.`;
  }
  reply += `\n\n${buildTaskFormatHint({ compact: true })}`;
  return reply;
}

function buildQuickActions(parsed, actionTaken) {
  if (actionTaken !== ACTIONS.CLARIFY) return [];

  const missing = parsed.missingSlots || [];
  const actions = [];

  if (
    missing.includes(SLOTS.ESTIMATED_MINUTES) ||
    parsed.clarifyReason === 'suggest_times'
  ) {
    actions.push({
      id: 'skip_duration',
      label: 'Skip duration',
      message: 'Skip duration',
    });
  }

  return actions;
}

function buildListScheduleReply(blocks, parsed) {
  const ref = parsed.dateReference || parsed.deadlineDate || 'today';
  const isIso = /^\d{4}-\d{2}-\d{2}$/.test(ref);
  const label =
    ref === 'this week'
      ? 'this week'
      : ref === 'next week'
        ? 'next week'
        : ref === 'tomorrow'
          ? 'tomorrow'
          : isIso
            ? ref
            : ref === 'today'
              ? 'today'
              : ref;

  if (!blocks || blocks.length === 0) {
    return `Your schedule for ${label} is clear. No blocks planned yet. Want me to add something?`;
  }

  const lines = blocks.slice(0, 8).map((b) => {
    const datePart = ref === 'this week' || ref === 'next week' ? `${b.date} ` : '';
    return `• ${datePart}${formatScheduleTimeLabel(b) ? `${formatScheduleTimeLabel(b)}: ` : ''}${b.title}`;
  });

  const forPhrase =
    ref === 'this week' || ref === 'next week'
      ? label
      : `for ${label}`;

  let reply = `Here's what you have ${forPhrase}:\n${lines.join('\n')}`;
  if (blocks.length > 8) {
    reply += `\n…and ${blocks.length - 8} more block(s).`;
  }
  return reply;
}

function buildSuggestTimesReply(parsed, suggestedSlots) {
  const title = parsed.title || 'your task';

  if (!parsed.estimatedMinutes) {
    return `To suggest times for "${title}", tell me how long it takes (e.g. "1 hour" or "90 minutes").`;
  }

  if (!suggestedSlots || suggestedSlots.length === 0) {
    return `I couldn't find open ${formatDurationLabel(parsed.estimatedMinutes)} slots for "${title}" in that window. Try widening the range or adjusting your availability in Settings.`;
  }

  const lines = suggestedSlots.map(
    (slot, index) =>
      `${index + 1}. ${slot.date}${formatScheduleTimeLabel(slot) ? ` ${formatScheduleTimeLabel(slot)}` : ''}`
  );

  return `Here are ${suggestedSlots.length} open slot(s) for "${title}" (${formatDurationLabel(parsed.estimatedMinutes)} each):\n${lines.join('\n')}\n\nTap Confirm on a slot below, or reply "Schedule option 1."`;
}

function buildConfirmScheduleReply(task, scheduleBlocks, pending) {
  if (pending.kind === 'slot') {
    const slot = pending.slots?.[pending.selectedSlotIndex ?? 0];
    if (slot) {
      return `Booked! "${task.title}" is on your calendar for ${slot.date}${formatScheduleTimeLabel(slot) ? ` at ${formatScheduleTimeLabel(slot)}` : ''}.`;
    }
  }

  if (scheduleBlocks.length === 1) {
    const block = scheduleBlocks[0];
    return `Confirmed! "${task.title}" is scheduled for ${block.date}${formatScheduleTimeLabel(block) ? ` at ${formatScheduleTimeLabel(block)}` : ''}.`;
  }

  return `Confirmed! ${scheduleBlocks.length} schedule block(s) added for "${task.title}".`;
}

function buildRejectScheduleReply(pending, meta = {}) {
  const title = pending.title || 'that task';
  if (meta.deleteTask) {
    return `Got it. I removed "${title}" and didn't add any schedule blocks.`;
  }
  if (pending.kind === 'slot') {
    return `No problem. I didn't book a time slot. You can ask again whenever you're ready.`;
  }
  return `No problem. The task is still saved, but I didn't add the proposed schedule blocks.`;
}

async function collectTaskIdsForMessage(sourceMessage, extraTaskIds = []) {
  const ids = new Set(
    (extraTaskIds || []).filter(Boolean).map((id) => String(id))
  );
  if (sourceMessage.taskId) {
    ids.add(String(sourceMessage.taskId));
  }
  if (sourceMessage.pendingSchedule?.taskId) {
    ids.add(String(sourceMessage.pendingSchedule.taskId));
  }
  return [...ids];
}

async function confirmTaskProposal(userId, conversationId, sourceMessageId, options = {}) {
  const { action, taskIds: extraTaskIds = [] } = options;

  await getConversation(userId, conversationId);

  const sourceMessage = await ChatMessage.findOne({
    _id: sourceMessageId,
    userId,
    conversationId,
    role: 'assistant',
  });

  if (!sourceMessage) {
    const error = new Error('Message not found');
    error.statusCode = 404;
    throw error;
  }

  const taskIds = await collectTaskIdsForMessage(sourceMessage, extraTaskIds);
  const hasPendingSchedule = sourceMessage.pendingSchedule?.status === 'pending';
  const canRespond =
    sourceMessage.needsConfirmation || taskIds.length > 0 || hasPendingSchedule;

  if (!canRespond) {
    const error = new Error('No task suggestion to confirm');
    error.statusCode = 404;
    throw error;
  }

  if (action === 'reject') {
    let removedTitle = sourceMessage.pendingSchedule?.title || null;

    if (taskIds.length > 0) {
      const tasks = await Task.find({ _id: { $in: taskIds }, userId });
      if (!removedTitle && tasks[0]) {
        removedTitle = tasks[0].title;
      }
      await ScheduleBlock.deleteMany({ taskId: { $in: taskIds }, userId });
      await Task.deleteMany({ _id: { $in: taskIds }, userId });
    }

    if (hasPendingSchedule) {
      sourceMessage.pendingSchedule = {
        ...sourceMessage.pendingSchedule,
        status: 'rejected',
        taskId: null,
      };
      sourceMessage.markModified('pendingSchedule');
    }

    sourceMessage.needsConfirmation = false;
    sourceMessage.taskId = null;
    await sourceMessage.save();

    const assistantMessage = await ChatMessage.create({
      userId,
      conversationId,
      role: 'assistant',
      content: removedTitle
        ? `Got it. I didn't create "${removedTitle}" and removed it from your task list.`
        : `Got it. I won't add that task.`,
      actionTaken: ACTIONS.REJECT_TASK,
    });

    return {
      assistantMessage,
      task: null,
      tasks: [],
      confirmed: false,
      sourceMessage,
      taskDeleted: taskIds.length > 0,
    };
  }

  sourceMessage.needsConfirmation = false;
  await sourceMessage.save();

  const task = sourceMessage.taskId
    ? await Task.findOne({ _id: sourceMessage.taskId, userId })
    : null;

  const assistantMessage = await ChatMessage.create({
    userId,
    conversationId,
    role: 'assistant',
    content: task
      ? `Sounds good. "${task.title}" is saved in your task list.`
      : `Sounds good. I'll keep that as planned.`,
    actionTaken: ACTIONS.CONFIRM_TASK,
    taskId: task?._id || null,
  });

  return {
    assistantMessage,
    task,
    tasks: task ? [task] : [],
    confirmed: true,
    sourceMessage,
    taskDeleted: false,
  };
}

function buildUnknownReply() {
  return `I didn't quite catch that.\n\n${buildTaskFormatHint()}\n\nYou can also ask:\n• "What's on my schedule today?"\n• "When can I fit gym for 1 hour this week?"`;
}

function buildGreetingReply() {
  return "Hey! I'm your schedule companion. I can create tasks, show your calendar, suggest free times, and move deadlines.\n\nTry:\n• 'Block 2 hours tomorrow for gym'\n• 'What's on my schedule today?'\n• 'When can I fit studying for 1 hour this week?'";
}

function buildThanksReply() {
  return "You're welcome! Let me know if you want to add, move, or check anything on your schedule.";
}

function buildGoodbyeReply() {
  return "Take care! Come back anytime you need to plan your day.";
}

function buildSmallTalkReply() {
  const replies = [
    "I'm doing well and ready to help you stay on top of your schedule. What would you like to plan?",
    "All good here! Want to add something to your calendar or check what's coming up?",
    "Glad you're here. Tell me what you'd like to schedule and I'll take care of it.",
  ];
  return replies[Math.floor(Math.random() * replies.length)];
}

function formatDurationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) return `${hours} hour(s) and ${mins} minute(s)`;
  if (hours > 0) return `${hours} hour(s)`;
  return `${mins} minute(s)`;
}

function formatClockLabel(timeStr) {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return timeStr;
  const [hStr, mStr] = timeStr.split(':');
  let hours = parseInt(hStr, 10);
  const minutes = parseInt(mStr, 10);
  const period = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return minutes === 0 ? `${hours}${period}` : `${hours}:${String(minutes).padStart(2, '0')}${period}`;
}

function formatDeadlineLabel(dateStr) {
  try {
    const date = parseISO(dateStr);
    return format(date, 'EEEE, MMM d');
  } catch {
    return dateStr;
  }
}

async function getHistory(userId, conversationId, limit = 50) {
  if (conversationId) {
    await getConversation(userId, conversationId);
    return ChatMessage.find({ userId, conversationId })
      .sort({ createdAt: 1 })
      .limit(limit);
  }

  await migrateOrphanMessages(userId);
  return ChatMessage.find({ userId })
    .sort({ createdAt: 1 })
    .limit(limit);
}

module.exports = {
  processMessage,
  confirmScheduleProposal,
  confirmTaskProposal,
  getHistory,
  listConversations,
  createConversation,
  deleteConversation,
  getConversation,
  buildAssistantReply,
  buildClarifyReply,
  handleSuggestTimes,
  shouldAskConfirmation,
  buildConfirmScheduleReply,
  buildRejectScheduleReply,
};
