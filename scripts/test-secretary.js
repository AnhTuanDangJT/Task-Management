/**
 * The new chat handling, with the real model and a throwaway in-memory database.
 * Needs logic/ml/venv and logic/ml/models/xlmr-v5.
 */
process.env.NLU_MODE = 'xlmr';

const assert = require('assert');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const { format, parseISO } = require('date-fns');
const when = require('../logic/services/when.service');
const Task = require('../storage/models/Task');
const ScheduleBlock = require('../storage/models/ScheduleBlock');
const NluLog = require('../storage/models/NluLog');
const chat = require('../logic/services/chat.service');
const xlmr = require('../logic/services/xlmr.service');

function testDates() {
  const today = '2026-12-29'; // a Tuesday
  const dates = {
    today: '2026-12-29', tonight: '2026-12-29', tmr: '2026-12-30', friday: '2027-01-01',
    'this friday': '2027-01-01', 'next friday': '2027-01-08', monday: '2027-01-04',
    'next monday': '2027-01-04', tuesday: '2026-12-29', 'in 3 days': '2027-01-01',
    '5/1': '2027-01-05', 'the 31st': '2026-12-31', 'march 5': '2027-03-05', soon: null,
    'fri the 15th': '2027-01-15', 'wed the 20th': '2027-01-20', 'monday 18th': '2027-01-18',
    'before the 21st': '2027-01-21', 'on the 3rd of next month': '2027-01-03',
    'tue the 15th': null, 'friday 15th january': '2027-01-15',
    'jan 20': '2027-01-20', 'january 3rd': '2027-01-03', 'next wednesday week': '2027-01-06',
    'friday week': '2027-01-08', 'a week on monday': '2027-01-11',
  };
  for (const [phrase, expected] of Object.entries(dates)) {
    assert.strictEqual(when.parseDate(phrase, today), expected, `date: ${phrase}`);
  }
  const times = [
    ['5pm', '', '17:00'], ['5', '', '17:00'], ['9', '', '09:00'], ['7', 'in the morning', '07:00'],
    ['17:30', '', '17:30'], ['noon', '', '12:00'], ['12am', '', '00:00'], ['5-6pm', '', '17:00'],
    ['later', '', null], ['half 9', '', '09:30'], ['half past 4', '', '16:30'],
    ['quarter past 5', '', '17:15'], ['quarter to 9', '', '08:45'],
  ];
  for (const [phrase, message, expected] of times) {
    assert.strictEqual(when.parseTime(phrase, message), expected, `time: ${phrase} ${message}`);
  }
  const lengths = [['2 hours', 120], ['1h30', 90], ['45 mins', 45], ['an hour and a half', 90], ['a while', null]];
  for (const [phrase, expected] of lengths) {
    assert.strictEqual(when.parseDuration(phrase), expected, `length: ${phrase}`);
  }
  assert.strictEqual(when.parseShift('2 hours', 'push it back 2 hours'), 120);
  assert.strictEqual(when.parseShift('a day', 'bring it forward a day'), -1440);
  const spans = [
    ['9 to 11', '09:00', 120], ['2:00pm-5:00pm', '14:00', 180], ['4 til 8pm', '16:00', 240],
    ['11-1pm', '11:00', 120], ['2pm till 4pm', '14:00', 120], ['8 to 4:30', '08:00', 510], ['7 to 9', '19:00', 120],
  ];
  for (const [phrase, time, minutes] of spans) {
    assert.deepStrictEqual(when.parseSpan(phrase), { time, minutes }, `range: ${phrase}`);
  }
  for (const phrase of ['quarter to 9', '2027-01-04', '2 till late', '5pm']) {
    assert.strictEqual(when.parseSpan(phrase), null, `not a range: ${phrase}`);
  }
  const ranges = [
    ['from the 6th until the 27th', '2027-01-06', '2027-01-27'],
    ['11th through to the 25th', '2027-01-11', '2027-01-25'],
    ['starting tmrw til the end of jan', '2027-01-02', '2027-01-31'],
    ['weekly all month', null, '2027-01-31'],
    ['gym 9 to 11', null, null],
  ];
  for (const [phrase, from, to] of ranges) {
    assert.deepStrictEqual(when.parseDateSpan(phrase, '2027-01-01'), { from, to }, `date range: ${phrase}`);
  }
  console.log('PASS dates, times and lengths');
}

async function testChat() {
  const userId = new mongoose.Types.ObjectId();
  const conversation = await chat.createConversation(userId);
  const say = async (text, isAdmin = true) => {
    const result = await chat.processMessage(userId, text, conversation._id, { isAdmin });
    const { understood } = { understood: result.parsedIntent };
    console.log(`\n> ${text}   [${understood?.intent} ${understood?.confidence} ${JSON.stringify(understood?.tags)}]`);
    console.log(result.assistantMessage.content);
    return result;
  };
  const gym = () => Task.findOne({ userId, title: /gym/i });

  await say('gym this friday at 5pm for 1 hour');
  let task = await gym();
  assert(task && task.deadlineTime === '17:00' && task.deadlineDate, 'gym was added with date and time');
  assert.strictEqual(await ScheduleBlock.countDocuments({ userId }), 1);

  await say('what do i have this week');

  await say('move gym to sunday at 4pm');
  assert.strictEqual((await gym()).deadlineTime, '17:00', 'nothing changes before yes');
  await say('yes');
  task = await gym();
  assert.strictEqual(task.deadlineTime, '16:00', 'changed after yes');
  assert.strictEqual(new Date(`${task.deadlineDate}T12:00`).getDay(), 0, 'moved to a Sunday');
  assert.strictEqual(await ScheduleBlock.countDocuments({ userId }), 1, 'calendar block moved, not doubled');

  await say('cancel the gym');
  assert(await gym(), 'still there before yes');
  await say('no');
  assert(await gym(), 'still there after no');
  await say('cancel the gym');
  await say('yes');
  assert(!(await gym()), 'deleted after yes');
  assert.strictEqual(await ScheduleBlock.countDocuments({ userId }), 0);

  await say('i have a meeting tomorrow at 9am');
  await say('i finished the meeting');
  await say('yes');
  assert.strictEqual((await Task.findOne({ userId, title: /meeting/i })).status, 'completed');

  await say('when am i free for 2 hours tomorrow');
  await say('delete the dentist');
  // Two matches: the assistant must ask which one.
  await say('gym on friday at 6pm');
  await say('gym on saturday at 10am');
  const which = await say('delete gym');
  assert.strictEqual(which.quickActions.length, 2, 'offers both');
  await say('2');
  await say('yes');
  assert.strictEqual(await Task.countDocuments({ userId, title: /gym/i }), 1);

  // Refusals never count as a yes, and a list can be answered in words.
  for (const no of ['nuh uh', 'nope', 'cancel']) {
    await say('delete gym');
    await say(no);
    assert(await gym(), `still there after "${no}"`);
  }
  await say('gym on friday at 6pm');
  await say('delete gym');
  const second = await say('the second one pls');
  assert.match(second.assistantMessage.content, /^Delete /);
  await say('no');

  await say('chemistry lecture tuesday 9 to 11');
  const lecture = await Task.findOne({ userId, title: /chemistry/i });
  assert.strictEqual(lecture.deadlineTime, '09:00');
  assert.strictEqual(lecture.estimatedMinutes, 120, 'the end of the range is kept');
  await Task.deleteMany({ userId, _id: lecture._id });
  await ScheduleBlock.deleteMany({ userId, taskId: lecture._id });
  await Task.deleteOne({ userId, title: /gym/i, deadlineTime: '18:00' });

  // A weekly plan: asked about with its length, booked after yes, and cancelled together.
  const yoga = () => Task.find({ userId, title: /yoga/i }).sort({ deadlineDate: 1 });
  const weekly = await say('yoga every monday and wednesday at 7am');
  assert.match(weekly.assistantMessage.content, /for 4 weeks.*8 bookings/);
  assert.strictEqual((await yoga()).length, 0, 'nothing booked before yes');
  await say('yes');
  const booked = await yoga();
  assert.strictEqual(booked.length, 8);
  const weekdays = new Set(booked.map((t) => new Date(`${t.deadlineDate}T12:00`).getDay()));
  assert.deepStrictEqual([...weekdays].sort(), [1, 3]);
  assert.strictEqual(await ScheduleBlock.countDocuments({ userId, title: /yoga/i }), 8);
  const all = await say('cancel all yoga');
  assert.match(all.assistantMessage.content, /^Delete all 8 /);
  await say('yes');
  assert.strictEqual((await yoga()).length, 0);
  assert.strictEqual(await ScheduleBlock.countDocuments({ userId, title: /yoga/i }), 0);

  // A change with no new value: the assistant asks, then confirms.
  await say('change the gym');
  await say('sunday 3pm');
  await say('yes');
  assert.strictEqual((await gym()).deadlineTime, '15:00');

  // Two tasks in one message: asked about first, then both added.
  const count = () => Task.countDocuments({ userId });
  let had = await count();
  const two = await say('pop in a call with grandma friday 6pm and also a haircut saturday at noon');
  assert.match(two.assistantMessage.content, /^Should I add .* and /);
  assert.strictEqual(await count(), had, 'nothing added before yes');
  await say('yes');
  assert.strictEqual(await count(), had + 2, 'both added after yes');

  had = await count();
  const mixed = await say('scrap the haircut and jot down water the plants tmrw at 8pm');
  assert.match(mixed.assistantMessage.content, /One thing at a time/);
  assert.strictEqual(await count(), had, 'a mix changes nothing');

  for (const whole of ['lunch with Tom and Anna friday at 1pm', 'gym every monday and wednesday at 7am']) {
    const one = await say(whole);
    assert.doesNotMatch(one.assistantMessage.content, / and '|One thing at a time|two tasks at a time/, whole);
  }

  // A booking with a day but no time must not break the search for free time.
  await say('submit the report next tuesday');
  const gap = await say('find me a 90 min gap next week for studying');
  assert.match(gap.assistantMessage.content, /^Free for /);

  // One Tuesday written "tues" is not a weekly plan.
  const once = await say('dentist tues the 12th at half 9');
  assert.doesNotMatch(once.assistantMessage.content, /every/);

  // A morning booking moved to a bare "7" stays in the morning.
  await say('jog every sunday at 8am');
  await say('yes');
  const early = await say('move the jog to 7');
  if (/^Which one/.test(early.assistantMessage.content)) await say('1');
  await say('yes');
  assert.strictEqual(await Task.countDocuments({ userId, title: /jog/i, deadlineTime: '07:00' }), 1);

  // A delete with a limit only offers the bookings inside it.
  await say('swimming every wednesday at 4pm');
  await say('yes');
  const swims = () => Task.find({ userId, title: /swim/i }).sort({ deadlineDate: 1 });
  const [, second_, third] = await swims();
  const limit = format(parseISO(second_.deadlineDate), 'MMM d').toLowerCase();
  const some = await say(`delete all the swimming ones after ${limit}`);
  assert.match(some.assistantMessage.content, /^Delete all 2 /);
  await say('yes');
  const left = await swims();
  assert.strictEqual(left.length, 2);
  assert(left.every((t) => t.deadlineDate < third.deadlineDate), 'the earlier bookings are kept');

  // The same without relying on the model to tag the name.
  const rest = await say('cancel all swimming');
  assert.match(rest.assistantMessage.content, /^Delete all 2 /);
  await say('yes');
  assert.strictEqual((await swims()).length, 0);

  // A proposal can be corrected instead of thrown away.
  await say('long run every sunday at 8am');
  const renamed = await say('nah call them morning jog');
  assert.match(renamed.assistantMessage.content, /'Morning jog' every Sun/);
  const single = await say('no, its a one off');
  assert.match(single.assistantMessage.content, /just one 'Morning jog'/);
  // A message that asks for nothing keeps the question open.
  const aside = await say('purple elephant sideways');
  assert.match(aside.assistantMessage.content, /Still waiting/);
  await say('yes');
  assert.strictEqual(await Task.countDocuments({ userId, title: /morning jog/i }), 1);

  // "Which should I do first?" remembers both requests.
  const both = await say('scrap the haircut and jot down water the plants tmrw at 8pm');
  assert.match(both.assistantMessage.content, /Which should I do first/);
  const chosen = await say('the water one');
  assert.match(chosen.assistantMessage.content, /Then send me the other one/);

  // A whole series moves together, and stays in the morning.
  await say('stretching every sunday at 8am');
  await say('yes');
  const series = await say('move all my stretching to 7');
  assert.match(series.assistantMessage.content, /^Change all 4 .*7am\?$/);
  await say('yes');
  assert.strictEqual(await Task.countDocuments({ userId, title: /stretching/i, deadlineTime: '07:00' }), 4);

  // A range books only the days inside it.
  const ranged = await say('violin every wednesday at 4pm from the 6th until the 20th');
  assert.match(ranged.assistantMessage.content, /3 bookings/);
  await say('yes');
  const violin = () => Task.find({ userId, title: /violin/i }).sort({ deadlineDate: 1 });
  const lessons = await violin();
  assert.strictEqual(lessons.length, 3);

  // "that" is the date just said: the booking on it is kept.
  const last = format(parseISO(lessons[1].deadlineDate), 'do');
  const after = await say(`violin finishes on the ${last}, cancel any violin after that`);
  assert.match(after.assistantMessage.content, new RegExp(`^Delete 'Violin' .*${format(parseISO(lessons[2].deadlineDate), 'd MMM')}`));
  await say('no');

  // Done, then not done again.
  await say('book the van service friday at 8am');
  await say('i finished the van service');
  await say('yes');
  const van = () => Task.findOne({ userId, title: /van service/i });
  assert.strictEqual((await van()).status, 'completed');
  const back = await say('mark van service as not done');
  assert.match(back.assistantMessage.content, /as not done\?$/);
  await say('yes');
  assert.strictEqual((await van()).status, 'pending');

  await say('how can you help me');
  await say('thank you bro');

  const before = await NluLog.countDocuments();
  assert(before >= 14, 'admin messages are saved');
  const other = await say('hello', false);
  assert.strictEqual(await NluLog.countDocuments(), before, 'other users are not saved');
  assert.strictEqual(other.parsedIntent.logId, null);
  console.log('\nPASS chat flow');
}

async function main() {
  testDates();
  const server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  try {
    await testChat();
  } finally {
    xlmr.stop();
    await mongoose.disconnect();
    await server.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
