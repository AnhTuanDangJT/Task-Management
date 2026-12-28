/**
 * Smoke test for NLU failure logging.
 * Run: node scripts/test-nlu-failure-log.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpLog = path.join(os.tmpdir(), `nlu-failures-${Date.now()}.jsonl`);
process.env.NLU_FAILURE_LOG_PATH = tmpLog;

const { logNluFailure } = require('../logic/services/nlu-failure-log.service');
const { INTENTS } = require('../logic/nlu/schema');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed += 1;
    console.error(`FAIL: ${message}`);
    return;
  }
  passed += 1;
}

assert(
  logNluFailure({
    text: 'blurble the wuzzle',
    parsed: { intent: INTENTS.UNKNOWN, confidence: 0.1, slots: {} },
  }),
  'should log unknown'
);

assert(
  logNluFailure({
    text: 'I have to call mom',
    parsed: {
      intent: INTENTS.CLARIFY,
      confidence: 0.7,
      missingSlots: ['estimatedMinutes', 'deadlineDate'],
      slots: { title: 'call mom' },
    },
  }),
  'should log clarify'
);

assert(
  !logNluFailure({
    text: 'how do I create a task',
    parsed: { intent: INTENTS.HOW_TO, confidence: 0.9, slots: {} },
  }),
  'should not log genuine how_to'
);

assert(
  !logNluFailure({
    text: 'Block 2 hours tomorrow for gym',
    parsed: { intent: INTENTS.CREATE_TASK, confidence: 0.9, slots: {} },
  }),
  'should not log successful create_task'
);

const { isAcceptableRescueIntent } = require('../logic/services/nlu-rescue.service');
assert(
  isAcceptableRescueIntent(INTENTS.HOW_TO, 'how do I create a task'),
  'real how-to is an acceptable conversation rescue'
);
assert(
  !isAcceptableRescueIntent(INTENTS.HOW_TO, 'asdfghjkl qwerty'),
  'gibberish must not be rescued as how_to'
);
assert(
  !isAcceptableRescueIntent(INTENTS.HOW_TO, 'I have a test Friday'),
  'test/exam phrasing must not be rescued as how_to'
);

const lines = fs.readFileSync(tmpLog, 'utf8').trim().split('\n');
assert(lines.length === 2, `expected 2 log lines, got ${lines.length}`);

const first = JSON.parse(lines[0]);
assert(first.text === 'blurble the wuzzle', 'first entry text');
assert(first.intent === INTENTS.UNKNOWN, 'first entry intent');

try {
  fs.unlinkSync(tmpLog);
} catch {
  // ignore
}

console.log(`${'─'.repeat(40)}`);
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
console.log('NLU failure log tests passed.');
