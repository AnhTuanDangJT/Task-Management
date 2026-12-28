/**
 * NLU unit tests — run with: npm run test:nlu
 */
const { parseUserMessage } = require('../logic/services/nlu.service');
const { isModelAvailable, shutdownWorker } = require('../logic/services/ml-parser.service');
const { INTENTS, SLOTS } = require('../logic/nlu/schema');

const REFERENCE_DATE = new Date('2026-06-30T12:00:00.000Z');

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

async function testCase(name, input, expectations, context = {}) {
  console.log(`\n• ${name}`);
  const result = await parseUserMessage(input, {
    referenceDate: REFERENCE_DATE,
    ...context,
  });

  if (expectations.intent) {
    assert(
      result.intent === expectations.intent,
      `expected intent ${expectations.intent}, got ${result.intent}`
    );
  }

  if (expectations.source) {
    assert(
      result.source === expectations.source,
      `expected source ${expectations.source}, got ${result.source}`
    );
  }

  if (expectations.title !== undefined) {
    assert(
      result.slots.title === expectations.title,
      `expected title "${expectations.title}", got "${result.slots.title}"`
    );
  }

  if (expectations.estimatedMinutes !== undefined) {
    assert(
      result.slots.estimatedMinutes === expectations.estimatedMinutes,
      `expected ${expectations.estimatedMinutes} min, got ${result.slots.estimatedMinutes}`
    );
  }

  if (expectations.usedDefaultDuration !== undefined) {
    assert(
      Boolean(result.usedDefaultDuration) === expectations.usedDefaultDuration,
      `expected usedDefaultDuration=${expectations.usedDefaultDuration}, got ${result.usedDefaultDuration}`
    );
  }

  if (expectations.deadlineDate !== undefined) {
    assert(
      result.slots.deadlineDate === expectations.deadlineDate,
      `expected deadline ${expectations.deadlineDate}, got ${result.slots.deadlineDate}`
    );
  }

  if (expectations.missingSlots) {
    const missing = result.missingSlots.sort().join(',');
    const expected = expectations.missingSlots.sort().join(',');
    assert(missing === expected, `expected missing [${expected}], got [${missing}]`);
  }

  if (expectations.minConfidence !== undefined) {
    assert(
      result.confidence >= expectations.minConfidence,
      `expected confidence >= ${expectations.minConfidence}, got ${result.confidence}`
    );
  }

  if (expectations.priority !== undefined) {
    assert(
      result.slots.priority === expectations.priority,
      `expected priority ${expectations.priority}, got ${result.slots.priority}`
    );
  }
}

async function runRuleTests() {
  process.env.NLU_MODE = 'rules';
  process.env.NLU_LLM_ENABLED = 'false';
  console.log('NLU rule tests (Phase 1)\n');

  await testCase('Classic create_task phrase', 'I need to study COMP 348 for 10 hours before next Friday', {
    intent: INTENTS.CREATE_TASK,
    title: 'study COMP 348',
    estimatedMinutes: 600,
    minConfidence: 0.8,
    source: 'rules',
  });

  await testCase('Block time for pattern', 'Block 2 hours tomorrow for gym', {
    intent: INTENTS.CREATE_TASK,
    title: 'gym',
    estimatedMinutes: 120,
    minConfidence: 0.8,
  });

  await testCase('Clarify when duration and deadline missing', 'I have to call mom', {
    intent: INTENTS.CLARIFY,
    title: 'call mom',
    missingSlots: [SLOTS.ESTIMATED_MINUTES, SLOTS.DEADLINE_DATE],
  });

  await testCase('List schedule today', "What's on my schedule today?", {
    intent: INTENTS.LIST_SCHEDULE,
    minConfidence: 0.9,
  });

  await testCase('List schedule tomorrow', 'What am I doing tomorrow?', {
    intent: INTENTS.LIST_SCHEDULE,
  });

  await testCase('Suggest times needs clarify', 'When can I fit gym this week?', {
    intent: INTENTS.CLARIFY,
  });

  await testCase('Schedule with deadline', 'Schedule 3 hours for essay by Thursday', {
    intent: INTENTS.CREATE_TASK,
    title: 'essay',
    estimatedMinutes: 180,
    minConfidence: 0.8,
  });

  await testCase('Unknown gibberish', 'asdfghjkl qwerty', {
    intent: INTENTS.UNKNOWN,
  });

  await testCase('Exam-day test is a task, not how-to', 'I have a test Friday', {
    intent: INTENTS.CREATE_TASK,
    title: 'test',
  });

  await testCase('Greeting', 'hello', {
    intent: INTENTS.GREETING,
    minConfidence: 0.85,
  });

  await testCase('Thanks', 'thank you', {
    intent: INTENTS.THANKS,
    minConfidence: 0.85,
  });

  await testCase('Bot capabilities', 'what can you do', {
    intent: INTENTS.BOT_CAPABILITIES,
    minConfidence: 0.85,
  });

  await testCase('How-to instructions', 'how do I create a task', {
    intent: INTENTS.HOW_TO,
    minConfidence: 0.85,
  });

  await testCase('Fit in reading tonight', 'Fit in 90 minutes of reading tonight', {
    intent: INTENTS.CREATE_TASK,
    estimatedMinutes: 90,
    minConfidence: 0.6,
  });

  await testCase('Multi-task list with dd/mm dates', 'I got quiz 2 on 13/7, check the knowledge assignment on 13/7, quiz 3 on 17/7', {
    intent: INTENTS.CREATE_TASKS,
    minConfidence: 0.9,
  });

  await testCase('Quoted task title with duration and deadline', '"finish the report" 2 hours by Friday', {
    intent: INTENTS.CREATE_TASK,
    title: 'finish the report',
    estimatedMinutes: 120,
    minConfidence: 0.8,
  });

  await testCase('Quoted task title with date only', '"call mom" tomorrow', {
    intent: INTENTS.CLARIFY,
    title: 'call mom',
    missingSlots: [SLOTS.ESTIMATED_MINUTES],
  });

  await testCase('Free-form title + hours + weekday', 'finish the report for 2 hours by Friday', {
    intent: INTENTS.CREATE_TASK,
    title: 'finish report',
    estimatedMinutes: 120,
    minConfidence: 0.8,
  });

  await testCase('Compact duration 2h', 'study math 2h tomorrow', {
    intent: INTENTS.CREATE_TASK,
    title: 'study math',
    estimatedMinutes: 120,
    minConfidence: 0.8,
  });

  await testCase('Half an hour duration', 'review notes half an hour today', {
    intent: INTENTS.CREATE_TASK,
    title: 'review notes',
    estimatedMinutes: 30,
    minConfidence: 0.8,
  });

  await testCase('Emergency free-form sentence', 'emergency fix payment bug 1 hour by today', {
    intent: INTENTS.CREATE_TASK,
    title: 'fix payment bug',
    estimatedMinutes: 60,
    priority: 'high',
    minConfidence: 0.8,
  });

  await testCase('Gotta casual phrasing', 'gotta finish essay for 3 hours before Thursday', {
    intent: INTENTS.CREATE_TASK,
    title: 'finish essay',
    estimatedMinutes: 180,
    minConfidence: 0.8,
  });

  await testCase('An hour phrasing', 'call mom for an hour tomorrow', {
    intent: INTENTS.CREATE_TASK,
    title: 'call mom',
    estimatedMinutes: 60,
    minConfidence: 0.8,
  });
}

async function runHybridTests() {
  if (!isModelAvailable()) {
    console.log('\nSkipping hybrid model tests (no trained model at logic/ml/models/schedule-nlu/)');
    return;
  }

  process.env.NLU_MODE = 'hybrid';
  console.log('\nNLU hybrid tests (Phase 4)\n');

  await testCase('Hybrid uses model intent for list_schedule', "What's on my schedule today?", {
    intent: INTENTS.LIST_SCHEDULE,
    source: 'hybrid',
    minConfidence: 0.65,
  });

  await testCase('Hybrid model + rule slots for create_task', 'Block 2 hours tomorrow for gym', {
    intent: INTENTS.CREATE_TASK,
    source: 'hybrid',
    title: 'gym',
    estimatedMinutes: 120,
    minConfidence: 0.65,
  });

  await testCase('Hybrid clarify via model create_task', 'I have to call mom', {
    intent: INTENTS.CLARIFY,
    source: 'hybrid',
    title: 'call mom',
    missingSlots: [SLOTS.ESTIMATED_MINUTES, SLOTS.DEADLINE_DATE],
  });
}

async function run() {
  try {
    await runRuleTests();
    await runHybridTests();
  } finally {
    shutdownWorker();
  }

  console.log(`\n${'─'.repeat(40)}`);
  console.log(`Passed: ${passed}  Failed: ${failed}`);

  if (failed > 0) {
    process.exit(1);
  }
  console.log('\nAll NLU tests passed.');
}

run().catch((err) => {
  console.error(err);
  shutdownWorker();
  process.exit(1);
});
