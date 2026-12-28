/**
 * Phase 5 chat behavior tests — run with: node scripts/test-chat-phase5.js
 */
const {
  buildAssistantReply,
  shouldAskConfirmation,
} = require('../logic/services/chat.service');
const {
  applyConversationContext,
  isRescheduleFollowUp,
} = require('../logic/services/conversation-context.service');
const { resolveSuggestDateRange } = require('../logic/services/scheduler.service');
const { INTENTS, ACTIONS } = require('../logic/nlu/schema');

const REFERENCE_DATE = new Date('2026-06-30T12:00:00.000Z');
const preferences = { timezone: 'America/Montreal' };

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed++;
    console.error(`  FAIL: ${message}`);
    return false;
  }
  passed++;
  return true;
}

function baseParsed(overrides = {}) {
  return {
    intent: INTENTS.SUGGEST_TIMES,
    confidence: 0.9,
    slots: {
      title: 'gym',
      estimatedMinutes: 60,
      deadlineDate: null,
      deadlineTime: null,
      priority: 'medium',
      preferredTime: null,
      dateReference: 'this week',
    },
    title: 'gym',
    estimatedMinutes: 60,
    dateReference: 'this week',
    missingSlots: [],
    ...overrides,
  };
}

console.log('Phase 5 chat tests\n');

assert(
  isRescheduleFollowUp('Move it to Thursday'),
  'should detect reschedule follow-up'
);

const rescheduleParsed = applyConversationContext(
  {
    intent: INTENTS.UNKNOWN,
    confidence: 0.5,
    slots: {
      title: null,
      estimatedMinutes: null,
      deadlineDate: null,
      deadlineTime: null,
      priority: 'medium',
      preferredTime: null,
      dateReference: null,
    },
    missingSlots: [],
  },
  'Move it to Thursday',
  {
    lastTask: {
      _id: 'task123',
      title: 'essay',
      estimatedMinutes: 180,
      deadlineDate: '2026-07-04',
      deadlineTime: null,
    },
  },
  { referenceDate: REFERENCE_DATE }
);

assert(
  rescheduleParsed.action === ACTIONS.RESCHEDULE_TASK,
  `expected reschedule action, got ${rescheduleParsed.action}`
);
assert(rescheduleParsed.slots.title === 'essay', 'should inherit last task title');
assert(rescheduleParsed.slots.deadlineDate, 'should extract new deadline date');

const suggestReply = buildAssistantReply(
  baseParsed(),
  null,
  [],
  null,
  {
    suggestedSlots: [
      {
        title: 'gym',
        date: '2026-07-01',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
      },
      {
        title: 'gym',
        date: '2026-07-02',
        startTime: '14:00',
        endTime: '15:00',
        durationMinutes: 60,
      },
    ],
    actionTaken: ACTIONS.SUGGEST_TIMES,
  }
);

assert(suggestReply.includes('open slot'), 'suggest reply should list slots');
assert(suggestReply.includes('Tap Confirm'), 'suggest reply should mention confirm buttons');

const lowConfidenceReply = buildAssistantReply(
  baseParsed({ intent: INTENTS.CREATE_TASK, confidence: 0.55 }),
  { title: 'gym', estimatedMinutes: 60, deadlineDate: '2026-07-03' },
  [],
  null,
  { needsConfirmation: true, actionTaken: ACTIONS.CREATE_TASK }
);

assert(
  lowConfidenceReply.startsWith('Did you mean'),
  'low confidence should prepend confirmation prompt'
);

assert(
  shouldAskConfirmation(baseParsed({ confidence: 0.55 }), ACTIONS.CREATE_TASK),
  'should flag low confidence for confirmation'
);
assert(
  !shouldAskConfirmation(baseParsed({ confidence: 0.9 }), ACTIONS.CREATE_TASK),
  'should not flag high confidence'
);

const range = resolveSuggestDateRange(
  { dateReference: 'this week' },
  preferences
);
assert(range.startDate && range.endDate, 'should resolve suggest date range');

const greetingReply = buildAssistantReply(
  { intent: INTENTS.GREETING, confidence: 0.95, slots: {} },
  null,
  [],
  null,
  { actionTaken: ACTIONS.GREETING }
);
assert(greetingReply.includes('schedule companion'), 'greeting reply should introduce the app');

const unknownReply = buildAssistantReply(
  { intent: INTENTS.UNKNOWN, confidence: 0.1, slots: {}, title: null },
  null,
  [],
  null,
  { actionTaken: ACTIONS.UNKNOWN }
);
assert(unknownReply.includes('Put the task in quotes'), 'unknown reply should show quoted task format');

const clarifyReply = buildAssistantReply(
  {
    intent: INTENTS.CLARIFY,
    confidence: 0.7,
    slots: { title: null },
    title: null,
    missingSlots: [],
  },
  null,
  [],
  null,
  { actionTaken: ACTIONS.CLARIFY }
);
assert(clarifyReply.includes('finish the report'), 'clarify reply should show format example');

const softDefaultReply = buildAssistantReply(
  {
    intent: INTENTS.CREATE_TASK,
    confidence: 0.72,
    slots: { title: 'call mom', estimatedMinutes: 60, deadlineDate: '2026-07-01' },
    title: 'call mom',
    estimatedMinutes: 60,
    deadlineDate: '2026-07-01',
    usedDefaultDuration: true,
    missingSlots: [],
  },
  { title: 'call mom', estimatedMinutes: 60, deadlineDate: '2026-07-01' },
  [],
  null,
  { actionTaken: ACTIONS.CREATE_TASK }
);
assert(
  softDefaultReply.includes('assumed'),
  'soft default duration should be mentioned in reply'
);

console.log(`\n${'─'.repeat(40)}`);
console.log(`Passed: ${passed}  Failed: ${failed}`);

if (failed > 0) {
  process.exit(1);
}

console.log('\nAll Phase 5 chat tests passed.');
