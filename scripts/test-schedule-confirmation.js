/**
 * Schedule confirmation tests — run with: node scripts/test-schedule-confirmation.js
 */
const { parseScheduleConfirmation } = require('../logic/services/schedule-confirmation.service');
const {
  buildAssistantReply,
  buildConfirmScheduleReply,
  buildRejectScheduleReply,
} = require('../logic/services/chat.service');
const { INTENTS, ACTIONS } = require('../logic/nlu/schema');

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

const pendingMessage = {
  _id: 'msg123',
  pendingSchedule: {
    kind: 'slot',
    status: 'pending',
    slots: [
      {
        title: 'gym',
        date: '2026-07-01',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
      },
    ],
  },
};

console.log('Schedule confirmation tests\n');

assert(
  parseScheduleConfirmation('Schedule option 1', { lastAssistantMessage: pendingMessage })?.action === 'confirm',
  'should detect schedule option 1'
);

assert(
  parseScheduleConfirmation('yes confirm', { lastAssistantMessage: pendingMessage })?.action === 'confirm',
  'should detect yes confirm for single slot'
);

assert(
  parseScheduleConfirmation('not now', { lastAssistantMessage: pendingMessage })?.action === 'reject',
  'should detect rejection'
);

const blocksPending = {
  _id: 'msg456',
  pendingSchedule: {
    kind: 'blocks',
    status: 'pending',
    blocks: [{ title: 'essay', date: '2026-07-02', startTime: '10:00', endTime: '12:00', durationMinutes: 120 }],
  },
};

assert(
  parseScheduleConfirmation('confirm', { lastAssistantMessage: blocksPending })?.action === 'confirm',
  'should confirm proposed blocks'
);

const suggestReply = buildAssistantReply(
  {
    intent: INTENTS.SUGGEST_TIMES,
    confidence: 0.9,
    title: 'gym',
    estimatedMinutes: 60,
    slots: {},
  },
  null,
  [],
  null,
  {
    suggestedSlots: pendingMessage.pendingSchedule.slots,
    actionTaken: ACTIONS.SUGGEST_TIMES,
    pendingSchedule: pendingMessage.pendingSchedule,
  }
);

assert(suggestReply.includes('Tap Confirm'), 'suggest reply should mention tap confirm');

const createReply = buildAssistantReply(
  {
    intent: INTENTS.CREATE_TASK,
    confidence: 0.9,
    title: 'essay',
  },
  { title: 'essay', estimatedMinutes: 120, deadlineDate: '2026-07-04' },
  [{ title: 'essay', date: '2026-07-02', startTime: '10:00', endTime: '12:00', durationMinutes: 120 }],
  null,
  {
    actionTaken: ACTIONS.CREATE_TASK,
    pendingSchedule: { status: 'pending', kind: 'blocks' },
  }
);

assert(createReply.includes('confirm below'), 'create reply should ask for confirmation');

assert(
  buildConfirmScheduleReply(
    { title: 'gym' },
    [{ date: '2026-07-01', startTime: '09:00', endTime: '10:00' }],
    { kind: 'blocks' }
  ).includes('Confirmed'),
  'confirm reply should acknowledge booking'
);

assert(
  buildRejectScheduleReply({ kind: 'slot' }).includes("didn't book"),
  'reject reply should mention no booking'
);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
