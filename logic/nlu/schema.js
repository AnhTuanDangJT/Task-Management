/**
 * NLU intent and slot schema for Schedule Companion.
 * Used by nlu.service.js and future ML training (logic/ml/data/intents.json).
 */

const INTENTS = Object.freeze({
  CREATE_TASK: 'create_task',
  CREATE_TASKS: 'create_tasks',
  CLARIFY: 'clarify',
  LIST_SCHEDULE: 'list_schedule',
  SUGGEST_TIMES: 'suggest_times',
  GREETING: 'greeting',
  THANKS: 'thanks',
  GOODBYE: 'goodbye',
  BOT_CAPABILITIES: 'bot_capabilities',
  HOW_TO: 'how_to',
  SMALL_TALK: 'small_talk',
  UNKNOWN: 'unknown',
});

const CONVERSATION_INTENTS = Object.freeze([
  INTENTS.GREETING,
  INTENTS.THANKS,
  INTENTS.GOODBYE,
  INTENTS.BOT_CAPABILITIES,
  INTENTS.HOW_TO,
  INTENTS.SMALL_TALK,
]);

function isConversationIntent(intent) {
  return CONVERSATION_INTENTS.includes(intent);
}

const SLOTS = Object.freeze({
  TITLE: 'title',
  ESTIMATED_MINUTES: 'estimatedMinutes',
  DEADLINE_DATE: 'deadlineDate',
  DEADLINE_TIME: 'deadlineTime',
  PRIORITY: 'priority',
  PREFERRED_TIME: 'preferredTime',
  DATE_REFERENCE: 'dateReference',
});

/** Slots required before auto-scheduling a new task.
 * Duration can be skipped via UI (soft-default) or omitted for timed events. */
const REQUIRED_SCHEDULING_SLOTS = [
  SLOTS.TITLE,
  SLOTS.ESTIMATED_MINUTES,
  SLOTS.DEADLINE_DATE,
];

const NLU_MODES = Object.freeze({
  RULES: 'rules',
  MODEL: 'model',
  HYBRID: 'hybrid',
});

/** Actions recorded on assistant messages (Phase 5). */
const ACTIONS = Object.freeze({
  CREATE_TASK: 'create_task',
  CREATE_TASKS: 'create_tasks',
  RESCHEDULE_TASK: 'reschedule_task',
  LIST_SCHEDULE: 'list_schedule',
  SUGGEST_TIMES: 'suggest_times',
  GREETING: 'greeting',
  THANKS: 'thanks',
  GOODBYE: 'goodbye',
  BOT_CAPABILITIES: 'bot_capabilities',
  HOW_TO: 'how_to',
  SMALL_TALK: 'small_talk',
  CONFIRM_SCHEDULE: 'confirm_schedule',
  REJECT_SCHEDULE: 'reject_schedule',
  CONFIRM_TASK: 'confirm_task',
  REJECT_TASK: 'reject_task',
  CLARIFY: 'clarify',
  UNKNOWN: 'unknown',
});

const CONFIDENCE_CONFIRM_THRESHOLD = parseFloat(
  process.env.NLU_CONFIRM_THRESHOLD || '0.75',
  10
);

function buildEmptySlots() {
  return {
    title: null,
    estimatedMinutes: null,
    deadlineDate: null,
    deadlineTime: null,
    priority: 'medium',
    preferredTime: null,
    dateReference: null,
  };
}

module.exports = {
  INTENTS,
  SLOTS,
  REQUIRED_SCHEDULING_SLOTS,
  NLU_MODES,
  ACTIONS,
  CONVERSATION_INTENTS,
  CONFIDENCE_CONFIRM_THRESHOLD,
  isConversationIntent,
  buildEmptySlots,
};
