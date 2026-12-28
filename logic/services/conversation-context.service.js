const ChatMessage = require('../../storage/models/ChatMessage');
const Task = require('../../storage/models/Task');
const { extractSlotsFromText, isSkipDuration, inferDurationFromTitle, isDeadlineDayEvent } = require('./parser.service');
const { INTENTS, ACTIONS, SLOTS, buildEmptySlots } = require('../nlu/schema');
const { DEFAULT_DURATION_MINUTES, findMissingSlots } = require('./nlu.service');

const RESCHEDULE_PATTERNS = [
  /\b(?:move|push|shift|reschedule)\s+(?:it|that|this|the task)\b/i,
  /\bchange\s+(?:the\s+)?deadline\b/i,
  /\bmove\s+(?:it|that)\s+to\b/i,
  /\bpush\s+(?:it|that)\s+to\b/i,
];

const DURATION_FOLLOWUP_PATTERNS = [
  /\b(?:add|need)\s+(?:another\s+)?\d+/i,
  /\b(?:make\s+it|change\s+(?:it\s+)?to)\s+\d+\s*(?:hours?|hrs?|minutes?|mins?)\b/i,
];

function isRescheduleFollowUp(text) {
  return RESCHEDULE_PATTERNS.some((pattern) => pattern.test(text));
}

function isDurationFollowUp(text) {
  return DURATION_FOLLOWUP_PATTERNS.some((pattern) => pattern.test(text));
}

function slotsFromParsed(parsed) {
  if (!parsed) return null;
  if (parsed.slots && typeof parsed.slots === 'object') {
    return { ...parsed.slots };
  }
  return {
    title: parsed.title || null,
    estimatedMinutes: parsed.estimatedMinutes ?? null,
    deadlineDate: parsed.deadlineDate || null,
    deadlineTime: parsed.deadlineTime || null,
    priority: parsed.priority || 'medium',
    preferredTime: parsed.preferredTime || null,
    dateReference: parsed.dateReference || null,
  };
}

function mergeSlotValues(base, incoming) {
  const merged = { ...base };
  for (const key of Object.keys(incoming || {})) {
    if (incoming[key] != null && incoming[key] !== '') {
      merged[key] = incoming[key];
    }
  }
  return merged;
}

function wasClarifyMessage(message) {
  if (!message) return false;
  if (message.actionTaken === ACTIONS.CLARIFY) return true;
  const parsed = message.parsedIntent;
  return parsed?.intent === INTENTS.CLARIFY || parsed?.action === ACTIONS.CLARIFY;
}

function isJunkSkipTitle(title) {
  if (!title) return false;
  return isSkipDuration(title) || /^skip(?:\s+duration)?$/i.test(String(title).trim());
}

/**
 * Find the most recent clarify turn that still needs duration (or any slots).
 */
function findPendingClarifyMessage(lastAssistantMessage) {
  if (wasClarifyMessage(lastAssistantMessage)) {
    return lastAssistantMessage;
  }
  return null;
}

async function loadConversationContext(userId, conversationId) {
  if (!conversationId) {
    return { lastTask: null, lastAssistantMessage: null, recentMessages: [] };
  }

  const recentMessages = await ChatMessage.find({ userId, conversationId })
    .sort({ createdAt: -1 })
    .limit(12);

  let lastTask = null;
  let lastAssistantMessage = null;

  for (const message of recentMessages) {
    if (!lastAssistantMessage && message.role === 'assistant') {
      lastAssistantMessage = message;
    }

    if (!lastTask && message.role === 'assistant' && message.taskId) {
      lastTask = await Task.findOne({ _id: message.taskId, userId });
    }

    if (lastTask && lastAssistantMessage) break;
  }

  if (!lastTask) {
    const recentTask = await Task.findOne({ userId, source: 'chat' }).sort({
      createdAt: -1,
    });
    lastTask = recentTask;
  }

  const historyForLlm = [...recentMessages]
    .reverse()
    .map((message) => ({
      role: message.role,
      content:
        typeof message.content === 'string'
          ? message.content
          : String(message.content || ''),
    }))
    .filter((message) => message.content.trim().length > 0);

  return { lastTask, lastAssistantMessage, recentMessages: historyForLlm };
}

function finalizeSlots(slots, intent, action, clarifyReason, usedDefaultDuration, contextApplied, lastTask, parsed) {
  return {
    ...parsed,
    intent,
    action,
    slots,
    missingSlots:
      intent === INTENTS.CLARIFY
        ? findMissingSlots(INTENTS.CREATE_TASK, slots)
        : intent === INTENTS.CREATE_TASK
          ? findMissingSlots(INTENTS.CREATE_TASK, slots)
          : [],
    clarifyReason,
    usedDefaultDuration,
    title: slots.title,
    estimatedMinutes: slots.estimatedMinutes,
    deadlineDate: slots.deadlineDate,
    deadlineTime: slots.deadlineTime,
    priority: slots.priority,
    preferredTime: slots.preferredTime,
    dateReference: slots.dateReference,
    contextApplied,
    lastTaskId: lastTask?._id || null,
  };
}

function applySkipDuration(prevSlots, lastAssistantMessage, parsed, lastTask) {
  const slots = { ...(prevSlots || buildEmptySlots()) };

  // Never keep "Skip duration" as a title
  if (isJunkSkipTitle(slots.title)) {
    slots.title = null;
  }

  if (!isDeadlineDayEvent(slots[SLOTS.TITLE])) {
    slots[SLOTS.ESTIMATED_MINUTES] =
      inferDurationFromTitle(slots[SLOTS.TITLE]) || DEFAULT_DURATION_MINUTES;
  }

  if (
    slots[SLOTS.TITLE] &&
    slots[SLOTS.DEADLINE_DATE] &&
    slots[SLOTS.DEADLINE_TIME] &&
    !slots[SLOTS.ESTIMATED_MINUTES]
  ) {
    slots[SLOTS.ESTIMATED_MINUTES] = DEFAULT_DURATION_MINUTES;
  }

  let missingSlots = findMissingSlots(INTENTS.CREATE_TASK, slots);
  let intent = INTENTS.CLARIFY;
  let action = ACTIONS.CLARIFY;
  let clarifyReason = lastAssistantMessage?.parsedIntent?.clarifyReason || null;

  if (slots[SLOTS.TITLE] && missingSlots.length === 0) {
    intent = INTENTS.CREATE_TASK;
    action = ACTIONS.CREATE_TASK;
    clarifyReason = null;
    missingSlots = [];
  } else if (clarifyReason === 'suggest_times') {
    const suggestMissing = [];
    if (!slots[SLOTS.TITLE]) suggestMissing.push(SLOTS.TITLE);
    if (!slots[SLOTS.ESTIMATED_MINUTES]) suggestMissing.push(SLOTS.ESTIMATED_MINUTES);
    missingSlots = suggestMissing;
    if (suggestMissing.length === 0) {
      intent = INTENTS.SUGGEST_TIMES;
      action = ACTIONS.SUGGEST_TIMES;
      clarifyReason = null;
    }
  }

  return finalizeSlots(
    slots,
    intent,
    action,
    clarifyReason,
    true,
    true,
    lastTask,
    {
      ...parsed,
      missingSlots,
      clarifyReason,
    }
  );
}

function applyConversationContext(parsed, content, conversationContext, nluContext = {}) {
  if (parsed.intent === INTENTS.CREATE_TASKS) {
    return {
      ...parsed,
      action: ACTIONS.CREATE_TASKS,
    };
  }

  const { lastTask, lastAssistantMessage } = conversationContext;

  // "Skip duration" is a command, never a task name
  if (isSkipDuration(content)) {
    const clarifyMsg = findPendingClarifyMessage(lastAssistantMessage);
    if (clarifyMsg) {
      const prevSlots = slotsFromParsed(clarifyMsg.parsedIntent);
      return applySkipDuration(prevSlots, clarifyMsg, parsed, lastTask);
    }

    return {
      ...parsed,
      intent: INTENTS.UNKNOWN,
      action: ACTIONS.UNKNOWN,
      slots: buildEmptySlots(),
      missingSlots: [],
      clarifyReason: null,
      usedDefaultDuration: false,
      title: null,
      estimatedMinutes: null,
      deadlineDate: null,
      deadlineTime: null,
      priority: 'medium',
      preferredTime: null,
      dateReference: null,
      contextApplied: false,
      skipDurationNoContext: true,
      lastTaskId: lastTask?._id || null,
    };
  }

  let slots = { ...(parsed.slots || {}) };
  let intent = parsed.intent;
  let action = mapIntentToAction(intent);
  let contextApplied = false;
  let usedDefaultDuration = Boolean(parsed.usedDefaultDuration);
  let missingSlots = parsed.missingSlots || [];
  let clarifyReason = parsed.clarifyReason || null;

  // Resume a clarify turn: merge previous slots with the follow-up answer
  if (wasClarifyMessage(lastAssistantMessage)) {
    const prevSlots = slotsFromParsed(lastAssistantMessage.parsedIntent);
    if (prevSlots) {
      // Incoming title from short follow-ups should not wipe the pending task name
      // unless it looks like a real new title (longer / quoted).
      const incoming = { ...slots };
      if (
        incoming.title &&
        prevSlots.title &&
        (isJunkSkipTitle(incoming.title) ||
          incoming.title.length < 3 ||
          incoming.title.toLowerCase() === prevSlots.title.toLowerCase())
      ) {
        delete incoming.title;
      }
      slots = mergeSlotValues(prevSlots, incoming);
      contextApplied = true;
    }

    if (isJunkSkipTitle(slots.title) && prevSlots?.title) {
      slots.title = prevSlots.title;
    }

    // Timed events still get a default block length if duration was absent
    if (
      slots[SLOTS.TITLE] &&
      slots[SLOTS.DEADLINE_DATE] &&
      slots[SLOTS.DEADLINE_TIME] &&
      !slots[SLOTS.ESTIMATED_MINUTES]
    ) {
      slots[SLOTS.ESTIMATED_MINUTES] = DEFAULT_DURATION_MINUTES;
      usedDefaultDuration = true;
    }

    missingSlots = findMissingSlots(INTENTS.CREATE_TASK, slots);

    if (slots[SLOTS.TITLE] && missingSlots.length === 0) {
      intent = INTENTS.CREATE_TASK;
      action = ACTIONS.CREATE_TASK;
      clarifyReason = null;
    } else if (slots[SLOTS.TITLE]) {
      intent = INTENTS.CLARIFY;
      action = ACTIONS.CLARIFY;
      if (lastAssistantMessage.parsedIntent?.clarifyReason === 'suggest_times') {
        clarifyReason = 'suggest_times';
        const suggestMissing = [];
        if (!slots[SLOTS.TITLE]) suggestMissing.push(SLOTS.TITLE);
        if (!slots[SLOTS.ESTIMATED_MINUTES]) suggestMissing.push(SLOTS.ESTIMATED_MINUTES);
        missingSlots = suggestMissing;
        if (suggestMissing.length === 0) {
          intent = INTENTS.SUGGEST_TIMES;
          action = ACTIONS.SUGGEST_TIMES;
          clarifyReason = null;
        }
      }
    }
  }

  if (lastTask) {
    if (!slots.title && (isRescheduleFollowUp(content) || isDurationFollowUp(content))) {
      slots.title = lastTask.title;
      contextApplied = true;
    }

    if (!slots.estimatedMinutes && isDurationFollowUp(content)) {
      const extracted = extractSlotsFromText(content, nluContext);
      if (extracted.estimatedMinutes) {
        slots.estimatedMinutes = extracted.estimatedMinutes;
        contextApplied = true;
      } else if (lastTask.estimatedMinutes) {
        slots.estimatedMinutes = lastTask.estimatedMinutes;
      }
    }
  }

  if (lastTask && isRescheduleFollowUp(content)) {
    const extracted = extractSlotsFromText(content, nluContext);
    const newDeadline = extracted.deadlineDate;

    if (newDeadline || extracted.deadlineTime) {
      intent = INTENTS.CREATE_TASK;
      action = ACTIONS.RESCHEDULE_TASK;
      slots.title = slots.title || lastTask.title;
      slots.deadlineDate = newDeadline || slots.deadlineDate || lastTask.deadlineDate;
      slots.deadlineTime = extracted.deadlineTime || slots.deadlineTime || lastTask.deadlineTime;
      slots.estimatedMinutes =
        slots.estimatedMinutes || extracted.estimatedMinutes || lastTask.estimatedMinutes;
      contextApplied = true;
    }
  }

  // Safety: never create a task literally named "Skip duration"
  if (isJunkSkipTitle(slots.title)) {
    slots.title = null;
    if (intent === INTENTS.CREATE_TASK) {
      intent = INTENTS.UNKNOWN;
      action = ACTIONS.UNKNOWN;
    }
  }

  return {
    ...parsed,
    intent,
    action,
    slots,
    missingSlots,
    clarifyReason,
    usedDefaultDuration,
    title: slots.title,
    estimatedMinutes: slots.estimatedMinutes,
    deadlineDate: slots.deadlineDate,
    deadlineTime: slots.deadlineTime,
    priority: slots.priority,
    preferredTime: slots.preferredTime,
    dateReference: slots.dateReference,
    contextApplied,
    lastTaskId: lastTask?._id || null,
  };
}

function mapIntentToAction(intent) {
  switch (intent) {
    case INTENTS.CREATE_TASK:
      return ACTIONS.CREATE_TASK;
    case INTENTS.CREATE_TASKS:
      return ACTIONS.CREATE_TASKS;
    case INTENTS.LIST_SCHEDULE:
      return ACTIONS.LIST_SCHEDULE;
    case INTENTS.SUGGEST_TIMES:
      return ACTIONS.SUGGEST_TIMES;
    case INTENTS.GREETING:
      return ACTIONS.GREETING;
    case INTENTS.THANKS:
      return ACTIONS.THANKS;
    case INTENTS.GOODBYE:
      return ACTIONS.GOODBYE;
    case INTENTS.BOT_CAPABILITIES:
      return ACTIONS.BOT_CAPABILITIES;
    case INTENTS.HOW_TO:
      return ACTIONS.HOW_TO;
    case INTENTS.SMALL_TALK:
      return ACTIONS.SMALL_TALK;
    case INTENTS.CLARIFY:
      return ACTIONS.CLARIFY;
    default:
      return ACTIONS.UNKNOWN;
  }
}

module.exports = {
  loadConversationContext,
  applyConversationContext,
  mapIntentToAction,
  isRescheduleFollowUp,
  isSkipDuration,
};
