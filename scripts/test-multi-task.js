/**
 * Multi-task list parsing — run with: node scripts/test-multi-task.js
 */
const { parseMultipleTasks } = require('../logic/services/multi-task-parser.service');
const { parseUserMessage } = require('../logic/services/nlu.service');
const { normalizeLlmResult } = require('../logic/services/llm-nlu.service');
const { INTENTS } = require('../logic/nlu/schema');

const REFERENCE_DATE = new Date('2026-07-01T12:00:00.000Z');
const TODAY_REF = new Date('2026-08-21T12:00:00.000');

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

async function testDeadlineList() {
  const message =
    'I got quiz 2 on 13/7, check the knowledge assignment on 13/7, quiz 3 on 17/7, quiz 4 on 24/7, Test 2 on 31/7';

  console.log('Deadline-list multi-task\n');
  console.log(`Input: "${message}"\n`);

  const tasks = parseMultipleTasks(message, { referenceDate: REFERENCE_DATE });
  assert(tasks !== null, 'expected tasks array');
  assert(tasks.length === 5, `expected 5 tasks, got ${tasks?.length}`);

  if (tasks) {
    assert(tasks[0].title === 'quiz 2', `task 1 title: ${tasks[0].title}`);
    assert(tasks[0].deadlineDate === '2026-07-13', `task 1 date: ${tasks[0].deadlineDate}`);
    assert(tasks[1].title === 'knowledge assignment', `task 2 title: ${tasks[1].title}`);
    assert(tasks[1].deadlineDate === '2026-07-13', `task 2 date: ${tasks[1].deadlineDate}`);
    assert(tasks[2].title === 'quiz 3', `task 3 title: ${tasks[2].title}`);
    assert(tasks[2].deadlineDate === '2026-07-17', `task 3 date: ${tasks[2].deadlineDate}`);
    assert(tasks[4].title === 'Test 2', `task 5 title: ${tasks[4].title}`);
    assert(tasks[4].deadlineDate === '2026-07-31', `task 5 date: ${tasks[4].deadlineDate}`);
  }

  process.env.NLU_MODE = 'rules';
  const nlu = await parseUserMessage(message, { referenceDate: REFERENCE_DATE });
  assert(nlu.intent === INTENTS.CREATE_TASKS, `expected create_tasks intent, got ${nlu.intent}`);
  assert(nlu.tasks?.length === 5, `NLU expected 5 tasks, got ${nlu.tasks?.length}`);
}

async function testTimedActivities() {
  console.log('\nTimed-activity multi-task\n');

  const golfMessage = 'i want to go golf at 6pm and basketball at 8pm';
  console.log(`Input: "${golfMessage}"`);
  const golfTasks = parseMultipleTasks(golfMessage, { referenceDate: TODAY_REF });
  assert(golfTasks?.length === 2, `golf expected 2 tasks, got ${golfTasks?.length}`);
  assert(golfTasks?.[0].title === 'go golf', `golf title: ${golfTasks?.[0]?.title}`);
  assert(golfTasks?.[0].deadlineTime === '18:00', `golf time: ${golfTasks?.[0]?.deadlineTime}`);
  assert(golfTasks?.[1].title === 'basketball', `basketball title: ${golfTasks?.[1]?.title}`);
  assert(golfTasks?.[1].deadlineTime === '20:00', `basketball time: ${golfTasks?.[1]?.deadlineTime}`);
  assert(golfTasks?.[0].deadlineDate === '2026-08-21', `golf date: ${golfTasks?.[0]?.deadlineDate}`);

  const nluGolf = await parseUserMessage(golfMessage, { referenceDate: TODAY_REF });
  assert(nluGolf.intent === INTENTS.CREATE_TASKS, `NLU golf intent: ${nluGolf.intent}`);
  assert(nluGolf.tasks?.length === 2, `NLU golf tasks: ${nluGolf.tasks?.length}`);
  assert(nluGolf.tasks?.[0].deadlineTime === '18:00', `NLU golf time: ${nluGolf.tasks?.[0]?.deadlineTime}`);
  assert(nluGolf.tasks?.[1].deadlineTime === '20:00', `NLU basketball time: ${nluGolf.tasks?.[1]?.deadlineTime}`);

  const meetingMessage = 'meeting at 2pm, gym at 5pm';
  console.log(`Input: "${meetingMessage}"`);
  const meetingTasks = parseMultipleTasks(meetingMessage, { referenceDate: TODAY_REF });
  assert(meetingTasks?.length === 2, `meeting expected 2, got ${meetingTasks?.length}`);
  assert(meetingTasks?.[0].deadlineTime === '14:00', `meeting time: ${meetingTasks?.[0]?.deadlineTime}`);
  assert(meetingTasks?.[1].deadlineTime === '17:00', `gym time: ${meetingTasks?.[1]?.deadlineTime}`);

  const groceryMessage = 'buy milk and eggs tomorrow';
  console.log(`Input: "${groceryMessage}"`);
  const groceryTasks = parseMultipleTasks(groceryMessage, { referenceDate: TODAY_REF });
  assert(groceryTasks === null, 'grocery should stay a single task (no multi split)');
}

function testLlmNormalize() {
  console.log('\nLLM create_tasks normalize\n');

  const normalized = normalizeLlmResult(
    {
      intent: 'create_tasks',
      confidence: 0.9,
      tasks: [
        { title: 'Golf', deadlineTime: '18:00' },
        { title: 'Basketball', deadlineTime: '20:00' },
      ],
    },
    { referenceDate: TODAY_REF }
  );

  assert(normalized?.intent === INTENTS.CREATE_TASKS, `llm intent: ${normalized?.intent}`);
  assert(normalized?.tasks?.length === 2, `llm tasks: ${normalized?.tasks?.length}`);
  assert(normalized.tasks[0].deadlineDate === '2026-08-21', `llm date default: ${normalized.tasks[0].deadlineDate}`);
  assert(normalized.tasks[0].estimatedMinutes === 60, `llm duration default: ${normalized.tasks[0].estimatedMinutes}`);

  const promoted = normalizeLlmResult(
    {
      intent: 'create_task',
      confidence: 0.85,
      slots: { title: 'Golf and Basketball', deadlineTime: '18:00' },
      tasks: [
        { title: 'Golf', deadlineTime: '18:00' },
        { title: 'Basketball', deadlineTime: '20:00' },
      ],
    },
    { referenceDate: TODAY_REF }
  );
  assert(promoted?.intent === INTENTS.CREATE_TASKS, 'multi tasks[] should promote to create_tasks');
}

async function run() {
  console.log('Multi-task parser tests\n');
  await testDeadlineList();
  await testTimedActivities();
  testLlmNormalize();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
