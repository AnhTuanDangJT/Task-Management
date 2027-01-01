/**
 * Chat handling for the XLM-RoBERTa model (NLU_MODE=xlmr).
 * The model says what the user wants and which words matter; this file acts on it.
 * Nothing is changed, completed or deleted until the user says yes.
 */
const { format, parseISO } = require('date-fns');
const { toZonedTime } = require('date-fns-tz');
const Task = require('../../storage/models/Task');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const NluLog = require('../../storage/models/NluLog');
const { understand } = require('./xlmr.service');
const { findFreeSlots } = require('./scheduler.service');
const { getTodayInTimezone } = require('../utils/date.utils');
const when = require('./when.service');
const { findTwoRequests } = require('./split.service');

const MIN_CONFIDENCE = 0.5; // below this, say "I didn't catch that"
const SURE_ENOUGH = 0.75; // below this, ask before adding a task
const WORTH_ASKING = 0.3; // between this and MIN_CONFIDENCE, ask "did you mean" if a task was named
const DEFAULT_MINUTES = 60;
const REPEAT_WEEKS = 4; // how far ahead a weekly plan is booked

const YES_NO = [
  { id: 'yes', label: 'Yes', message: 'Yes' },
  { id: 'no', label: 'No', message: 'No' },
];
const numbered = (count) =>
  Array.from({ length: count }, (_, i) => ({ id: `pick-${i + 1}`, label: String(i + 1), message: String(i + 1) }));

const day = (iso) => format(parseISO(iso), 'EEE, d MMM');
const clock = (time) => format(parseISO(`2000-01-01T${time}`), time.endsWith(':00') ? 'haaa' : 'h:mmaaa');
const whenLabel = (date, time) =>
  [date && day(date), time && `at ${clock(time)}`].filter(Boolean).join(' ') || 'no date';
const lengthLabel = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
};
const endTimeOf = (date, time, minutes) => {
  const end = when.addMinutes(date, time, minutes);
  return end.date === date ? end.time : '23:59';
};

const reply = (content, extra = {}) => ({ content, ...extra });
const ask = (content, pending, quickActions = []) => reply(content, { pending, quickActions });

// A reply that opens like this is never a yes, however sure the model is.
const NEGATIVE = /^(?:(?:oh|ugh|um+|hm+|wait|actually)[\s,]+)*(?:no+(?!\s+(?:problem|prob|worries)\b)|nope|nah+|nuh[\s-]?uh|uh[\s-]uh|don['’]?t|do not|stop|never ?mind|not (?:happening|now)|absolutely not|hard pass|negative|cancel)\b/i;
// The whole reply is a refusal, so the model is not needed to read it.
const BARE_NO = /^(?:no+|nope|nah+|nuh[\s-]?uh|uh[\s-]uh|never ?mind|not happening|absolutely not|hard pass|cancel(?: that| it)?)(?: thanks| thank you)?$/i;

const PLACES = [['1', '1st', 'one', 'first'], ['2', '2nd', 'two', 'second'], ['3', '3rd', 'three', 'third'],
  ['4', '4th', 'four', 'fourth'], ['5', '5th', 'five', 'fifth']];

/** Which item of a numbered list the reply picks ("third one pls"), counting from 0, or null. */
function pickedIndex(plain, count) {
  const word = plain.match(
    /^(?:(?:ok|okay|yeah|yes|um+)[\s,]+)?(?:(?:go with|take|book|pick|choose|i['’]?ll take|let['’]?s do)\s+)?(?:the\s+)?(?:(?:number|option)\s+)?([a-z0-9]+)(?:\s+one)?(?:\s+(?:please|pls|plz|thanks))?$/
  )?.[1];
  if (!word) return null;
  const index = word === 'last' ? count - 1 : PLACES.findIndex((names) => names.includes(word));
  return index >= 0 && index < count ? index : null;
}

// "every monday", "on fridays", "weekly". Other rhythms are not booked ahead.
const DAY_WORD = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun)';
const WEEKLY = new RegExp(`\\b(?:(?:every|each)(?:\\s+single)?\\s+(?:week|${DAY_WORD}s?)|weekly|${DAY_WORD}s)\\b`, 'i');
const OTHER_RHYTHM = /\b(?:every other|every (?:two|three|\d+) weeks|fortnight(?:ly)?|monthly|every month|daily|every ?day|each day|weekdays|every weekend)\b/i;

// ---------- finding the task the user means ----------

const IGNORED = new Set(['the', 'a', 'an', 'my', 'our', 'your', 'this', 'that', 'it', 'to', 'for', 'of', 'on', 'at', 'in', 'with', 'and', 'thing', 'task']);
const wordsOf = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !IGNORED.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));

function titleScore(wanted, title) {
  const have = new Set(wordsOf(title));
  return wanted.filter((w) => have.has(w)).length / wanted.length;
}

async function findTasks(userId, { title, date, time }, { openOnly, lastTaskId, text }) {
  const filter = { userId, ...(openOnly && { status: { $ne: 'completed' } }) };
  const tasks = await Task.find(filter).sort({ deadlineDate: 1, createdAt: -1 });
  const wanted = wordsOf(title);

  if (!wanted.length && !date && !time) {
    const refersBack = /\b(it|that|this)\b/i.test(text);
    return refersBack ? tasks.filter((t) => String(t._id) === String(lastTaskId)) : [];
  }

  let found = tasks;
  if (wanted.length) {
    const scored = tasks.map((task) => ({ task, score: titleScore(wanted, task.title) }));
    const best = Math.max(0, ...scored.map((s) => s.score));
    found = best >= 0.5 ? scored.filter((s) => s.score === best).map((s) => s.task) : [];
  }
  // A date or time narrows the list, but never empties a match found by name.
  const onDate = date ? found.filter((t) => t.deadlineDate === date) : found;
  if (onDate.length) found = onDate;
  else if (!wanted.length) found = [];
  const atTime = time ? found.filter((t) => t.deadlineTime === time) : found;
  return atTime.length ? atTime : found;
}

const describe = (task) => `'${task.title}' (${whenLabel(task.deadlineDate, task.deadlineTime)})`;

// ---------- reading the change the user wants ----------

function readChanges(tags, text, today, { plainValuesAreNew = false } = {}) {
  const changes = {};
  const datePhrase = tags.new_date || (plainValuesAreNew && tags.date);
  const timePhrase = tags.new_time || (plainValuesAreNew && tags.time);
  if (datePhrase) changes.date = when.parseDate(datePhrase, today);
  const span = timePhrase ? when.parseSpan(timePhrase, text) : null;
  if (timePhrase) changes.time = span?.time || when.parseTime(timePhrase, text);
  if (tags.shift) changes.shift = when.parseShift(tags.shift, text);
  if (tags.duration) changes.minutes = when.parseDuration(tags.duration);
  else if (span) changes.minutes = span.minutes;
  if (tags.new_task) changes.title = tags.new_task;
  if (tags.priority) changes.priority = priorityOf(tags.priority);
  return Object.fromEntries(Object.entries(changes).filter(([, value]) => value));
}

const priorityOf = (phrase) => (/\b(low|not urgent|whenever)\b/i.test(phrase) ? 'low' : 'high');

/** Returns the new values, or a question when they cannot be worked out. */
function applyChanges(task, changes) {
  const next = {
    title: changes.title || task.title,
    deadlineDate: changes.date || task.deadlineDate,
    deadlineTime: changes.time || task.deadlineTime,
    estimatedMinutes: changes.minutes || task.estimatedMinutes,
    priority: changes.priority || task.priority,
  };
  if (changes.shift) {
    const wholeDays = changes.shift % 1440 === 0;
    if (wholeDays && next.deadlineDate) {
      next.deadlineDate = when.addISO(next.deadlineDate, changes.shift / 1440);
    } else if (next.deadlineDate && next.deadlineTime) {
      const moved = when.addMinutes(next.deadlineDate, next.deadlineTime, changes.shift);
      next.deadlineDate = moved.date;
      next.deadlineTime = moved.time;
    } else {
      return { question: `${describe(task)} has no time to move from. What should the new date and time be?` };
    }
  }
  return { next };
}

function proposeChange(task, changes) {
  const { next, question } = applyChanges(task, changes);
  if (question) return ask(question, { type: 'need_change', taskId: String(task._id) });

  const parts = [];
  if (next.title !== task.title) parts.push(`rename it to '${next.title}'`);
  if (next.deadlineDate !== task.deadlineDate || next.deadlineTime !== task.deadlineTime) {
    parts.push(`move it to ${whenLabel(next.deadlineDate, next.deadlineTime)}`);
  }
  if (next.estimatedMinutes !== task.estimatedMinutes) parts.push(`make it ${lengthLabel(next.estimatedMinutes)}`);
  if (next.priority !== task.priority) parts.push(`set priority to ${next.priority}`);
  if (!parts.length) {
    return ask(`${describe(task)} is already like that. What should change?`, {
      type: 'need_change',
      taskId: String(task._id),
    });
  }
  return ask(
    `Change ${describe(task)}: ${parts.join(' and ')}?`,
    { type: 'confirm', op: 'change', taskId: String(task._id), next },
    YES_NO
  );
}

function propose(op, task, changes) {
  if (op === 'change') {
    if (!Object.keys(changes).length) {
      return ask(`What should change about ${describe(task)}?`, { type: 'need_change', taskId: String(task._id) });
    }
    return proposeChange(task, changes);
  }
  const question = op === 'delete' ? `Delete ${describe(task)}?` : `Mark ${describe(task)} as done?`;
  return ask(question, { type: 'confirm', op, taskId: String(task._id) }, YES_NO);
}

// ---------- doing it ----------

async function writeBlock(userId, task, date, time, minutes) {
  await ScheduleBlock.deleteMany({ userId, taskId: task._id });
  if (!date) return [];
  return ScheduleBlock.insertMany([
    {
      userId,
      taskId: task._id,
      title: task.title,
      date,
      startTime: time || null,
      endTime: time ? endTimeOf(date, time, minutes || DEFAULT_MINUTES) : null,
      durationMinutes: time ? minutes || DEFAULT_MINUTES : null,
      status: 'scheduled',
    },
  ]);
}

async function addTask(userId, draft) {
  const task = await Task.create({
    userId,
    title: draft.title,
    deadlineDate: draft.date || null,
    deadlineTime: draft.time || null,
    estimatedMinutes: draft.minutes || (draft.time ? DEFAULT_MINUTES : null),
    priority: draft.priority || 'medium',
    source: 'chat',
  });
  const blocks = await writeBlock(userId, task, draft.date, draft.time, task.estimatedMinutes);

  let content = `Added '${task.title}'`;
  if (draft.date) content += `: ${whenLabel(draft.date, draft.time)}`;
  if (draft.time) content += ` (${lengthLabel(task.estimatedMinutes)})`;
  content += '.';
  if (!draft.date) content += ' It has no date yet.';
  else if (!draft.time) content += ' No time set.';
  if (draft.repeat) content += " I can't repeat it that way, so I added this one only.";
  return reply(content, { task, blocks, taskId: task._id, action: 'create_task' });
}

async function carryOut(userId, pending) {
  const task = await Task.findOne({ _id: pending.taskId, userId });
  if (!task) return reply("That task isn't there any more.");

  if (pending.op === 'delete') {
    await ScheduleBlock.deleteMany({ userId, taskId: task._id });
    await Task.deleteOne({ _id: task._id, userId });
    return reply(`Deleted '${task.title}'.`, { action: 'delete_task' });
  }
  if (pending.op === 'complete') {
    task.status = 'completed';
    await task.save();
    await ScheduleBlock.updateMany({ userId, taskId: task._id }, { status: 'completed' });
    return reply(`Nice work. '${task.title}' is marked done.`, { task, taskId: task._id, action: 'complete_task' });
  }

  const { next } = pending;
  const moved = next.deadlineDate !== task.deadlineDate
    || next.deadlineTime !== task.deadlineTime
    || next.estimatedMinutes !== task.estimatedMinutes;
  Object.assign(task, next);
  await task.save();
  let blocks = [];
  if (moved) blocks = await writeBlock(userId, task, task.deadlineDate, task.deadlineTime, task.estimatedMinutes);
  else await ScheduleBlock.updateMany({ userId, taskId: task._id }, { title: task.title });
  return reply(`Done. ${describe(task)} is updated.`, { task, blocks, taskId: task._id, action: 'reschedule_task' });
}

async function deleteMany(userId, taskIds) {
  await ScheduleBlock.deleteMany({ userId, taskId: { $in: taskIds } });
  const { deletedCount } = await Task.deleteMany({ userId, _id: { $in: taskIds } });
  return reply(`Deleted ${deletedCount} bookings.`, { action: 'delete_task' });
}

/** "cancel all gym": the upcoming bookings that share one name, or null if that is not clear. */
async function proposeDeleteAll({ userId, tags, today, lastTaskId, text }) {
  const named = await findTasks(userId, { title: tags.task }, { openOnly: true, lastTaskId, text });
  const coming = named.filter((t) => t.deadlineDate >= today);
  const titles = new Set(coming.map((t) => t.title.toLowerCase()));
  if (coming.length < 2 || titles.size !== 1) return null;
  return ask(
    `Delete all ${coming.length} upcoming '${coming[0].title}' bookings, from ${day(coming[0].deadlineDate)} `
      + `to ${day(coming[coming.length - 1].deadlineDate)}?`,
    { type: 'confirm', op: 'delete_many', taskIds: coming.map((t) => String(t._id)) },
    YES_NO
  );
}

// ---------- one handler per intent ----------

function draftFrom(tags, text, today, now) {
  // "9 to 11": the model may tag only part of a range, so it is read from the message.
  const span = tags.time ? when.parseSpan(text, text) : null;
  const draft = {
    title: tags.task || tags.new_task,
    date: when.parseDate(tags.date, today),
    time: span?.time || when.parseTime(tags.time, text),
    minutes: when.parseDuration(tags.duration) || span?.minutes,
    priority: tags.priority ? priorityOf(tags.priority) : undefined,
    repeat: tags.repeat,
  };
  if (draft.title) draft.title = draft.title.charAt(0).toUpperCase() + draft.title.slice(1);
  // "at 5pm" with no day means the next 5pm.
  if (draft.time && !tags.date) {
    draft.date = draft.time > now ? today : when.addISO(today, 1);
  }
  return draft;
}

/** Every date of a weekly plan: each day named in the message, for the next few weeks. */
function weeklyDates(draft, { tags, text, today, now }) {
  const words = text.toLowerCase().split(/[^a-z]+/);
  const days = [...new Set(words
    .map((w) => when.weekdayIndex(w.length > 3 ? w.replace(/s$/, '') : w))
    .filter((index) => index >= 0))];
  // "starting the 7th" says where to begin; a bare weekday does not.
  let from = draft.date && /\d/.test(tags.date || '') ? draft.date : today;
  if (/\bnext week\b/i.test(text)) from = when.parseRange('next week', today).start;

  const weekdayOf = (iso) => parseISO(iso).getDay();
  const firsts = days.length
    ? days.map((index) => when.addISO(from, (index - weekdayOf(from) + 7) % 7))
    : [draft.date || today];
  return firsts
    .map((first) => (first === today && draft.time && draft.time <= now ? when.addISO(first, 7) : first))
    .flatMap((first) => Array.from({ length: REPEAT_WEEKS }, (_, week) => when.addISO(first, week * 7)))
    .sort();
}

/** Asked about first, with how long it lasts, so nothing is booked by surprise. */
function proposeWeekly(draft, ctx) {
  const dates = weeklyDates(draft, ctx);
  const names = [...new Set(dates.map((date) => format(parseISO(date), 'EEE')))].join(', ');
  const plan = `'${draft.title}' every ${names}${draft.time ? ` at ${clock(draft.time)}` : ''}`;
  const span = `on your schedule for ${REPEAT_WEEKS} weeks (about a month), from ${day(dates[0])} to ${day(dates[dates.length - 1])}`;
  const drafts = dates.map((date) => ({ ...draft, date, repeat: undefined }));
  return ask(
    `Should I book ${plan} ${span}? That's ${dates.length} bookings, and it stops after that.`,
    { type: 'confirm', op: 'create_repeat', drafts, plan, span },
    YES_NO
  );
}

async function addRepeat(userId, { drafts, plan, span }) {
  const all = await addMany(userId, drafts);
  return { ...all, content: `Added ${plan} ${span} (${drafts.length} bookings). It stops after that, so ask me again for more.` };
}

async function handleCreate(ctx) {
  const { userId, tags, text, today, now, confidence } = ctx;
  const draft = draftFrom(tags, text, today, now);
  if (!draft.title) {
    return ask('What should I call it?', { type: 'need_title', draft });
  }
  if (WEEKLY.test(text) && !OTHER_RHYTHM.test(text)) return proposeWeekly(draft, ctx);
  if (tags.date && !draft.date) {
    return ask(`I couldn't work out the date from '${tags.date}'. Which day do you mean?`, { type: 'need_date', draft });
  }
  if (confidence < SURE_ENOUGH) {
    return ask(
      `Did you mean to add '${draft.title}' (${whenLabel(draft.date, draft.time)})?`,
      { type: 'confirm', op: 'create', draft },
      YES_NO
    );
  }
  return addTask(userId, draft);
}

/** Two new tasks in one message: always asked about first, so a wrong split does no harm. */
function proposeTwo([first, second], { today, now }) {
  // "tomorrow gym at 6 and dinner at 8": the second is on the same day.
  const secondTags = second.tags.date || !first.tags.date
    ? second.tags
    : { ...second.tags, date: first.tags.date };
  const parts = [[first.tags, first.text], [secondTags, second.text]];
  const drafts = parts.map(([tags, text]) => draftFrom(tags, text, today, now));
  if (parts.some(([tags], i) => tags.date && !drafts[i].date)) {
    return reply("I couldn't work out one of the dates. Please send the two tasks one at a time.");
  }
  const list = drafts.map((d) => `'${d.title}' (${whenLabel(d.date, d.time)})`).join(' and ');
  return ask(`Should I add ${list}?`, { type: 'confirm', op: 'create_many', drafts }, YES_NO);
}

async function addMany(userId, drafts) {
  const added = [];
  for (const draft of drafts) added.push(await addTask(userId, draft));
  return reply(added.map((r) => r.content).join('\n'), {
    tasks: added.map((r) => r.task),
    blocks: added.flatMap((r) => r.blocks || []),
    taskId: added[added.length - 1].taskId,
    action: 'create_task',
  });
}

async function handleTarget(op, { userId, tags, text, today, lastTaskId }) {
  const wanted = {
    title: tags.task,
    date: when.parseDate(tags.date, today),
    time: when.parseTime(tags.time, text),
  };
  const changes = op === 'change' ? readChanges(tags, text, today) : {};
  if (op === 'delete' && tags.task && /\b(all|every)\b/i.test(text)) {
    const all = await proposeDeleteAll({ userId, tags, today, lastTaskId, text });
    if (all) return all;
  }
  const found = await findTasks(userId, wanted, { openOnly: op !== 'delete', lastTaskId, text });

  if (!found.length) {
    const name = tags.task ? `'${tags.task}'` : 'that';
    return reply(`I couldn't find ${name} in your tasks. Ask "what do I have this week" to see the names.`);
  }
  if (found.length === 1) return propose(op, found[0], changes);

  const options = found.slice(0, 5);
  return ask(
    `Which one?\n${options.map((t, i) => `${i + 1}. ${describe(t)}`).join('\n')}`,
    { type: 'pick', op, changes, taskIds: options.map((t) => String(t._id)) },
    numbered(options.length)
  );
}

async function handleView({ userId, tags, text, today }) {
  const phrase = tags.date || text;
  const range = when.parseRange(phrase, today);
  if (tags.date && !range) return reply(`I couldn't work out which day '${tags.date}' is. Try "today" or "Friday".`);
  const { start, end, label } = range || { start: today, end: today };
  const name = label || (start === today ? 'today' : day(start));

  const [tasks, blocks] = await Promise.all([
    Task.find({ userId, deadlineDate: { $gte: start, $lte: end }, status: { $ne: 'completed' } }),
    ScheduleBlock.find({ userId, date: { $gte: start, $lte: end }, status: 'scheduled' }),
  ]);
  const withBlocks = new Set(blocks.map((b) => String(b.taskId)));
  const items = [
    ...blocks.map((b) => ({ date: b.date, time: b.startTime, title: b.title })),
    ...tasks.filter((t) => !withBlocks.has(String(t._id)))
      .map((t) => ({ date: t.deadlineDate, time: t.deadlineTime, title: t.title })),
  ].sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`));

  if (!items.length) return reply(`Nothing planned for ${name}.`, { action: 'list_schedule' });
  const lines = items.slice(0, 15).map(
    (i) => `• ${start === end ? '' : `${day(i.date)} `}${i.time ? `${clock(i.time)} ` : ''}${i.title}`
  );
  if (items.length > 15) lines.push(`…and ${items.length - 15} more.`);
  return reply(`Here's ${name}:\n${lines.join('\n')}`, { blocks, action: 'list_schedule' });
}

async function handleFreeTime({ userId, tags, text, today, now, preferences }) {
  const range = when.parseRange(tags.date || text, today)
    || (tags.date ? null : { start: today, end: when.addISO(today, 6), label: 'the next 7 days' });
  if (!range) return reply(`I couldn't work out which day '${tags.date}' is. Try "today" or "Friday".`);
  const minutes = when.parseDuration(tags.duration) || DEFAULT_MINUTES;
  const found = await findFreeSlots({
    userId,
    preferences,
    durationMinutes: minutes,
    startDate: range.start,
    endDate: range.end,
    maxSlots: 12,
  });
  // Times that have already passed today are no use.
  const slots = found.filter((s) => s.date !== today || s.startTime > now).slice(0, 3);
  const name = range.label ? `in ${range.label}` : `on ${day(range.start)}`;
  if (!slots.length) return reply(`I found no free ${lengthLabel(minutes)} ${name}, within your working hours.`);

  const list = slots.map((s, i) => `${i + 1}. ${whenLabel(s.date, s.startTime)}–${clock(s.endTime)}`).join('\n');
  const intro = `Free for ${lengthLabel(minutes)} ${name}:\n${list}`;
  if (!tags.task) return reply(intro, { action: 'suggest_times' });
  const title = tags.task.charAt(0).toUpperCase() + tags.task.slice(1);
  return ask(
    `${intro}\nReply with a number to book '${title}'.`,
    { type: 'pick_slot', title, minutes, slots: slots.map((s) => ({ date: s.date, time: s.startTime })) },
    numbered(slots.length)
  );
}

const HELP = [
  'I can look after your plans. For example:',
  '• "gym Friday 5pm for 1 hour"',
  '• "move gym to Sunday 4pm"',
  '• "cancel gym on Monday"',
  '• "I finished the lab report"',
  '• "what do I have today"',
  '• "when am I free for 2 hours this week"',
  'I only understand English for now.',
].join('\n');

const NOT_SURE = `I didn't catch that. ${HELP}`;

const HANDLERS = {
  create: handleCreate,
  change: (ctx) => handleTarget('change', ctx),
  delete: (ctx) => handleTarget('delete', ctx),
  complete: (ctx) => handleTarget('complete', ctx),
  view: handleView,
  free_time: handleFreeTime,
  help: async () => reply(HELP),
  chat: async ({ text }) =>
    reply(/\bthank|\bthx\b/i.test(text) ? "You're welcome." : "I'm here. Tell me what to plan, or ask what's coming up."),
  confirm: async () => reply('There is nothing waiting for a yes right now.'),
  reject: async () => reply('Okay.'),
  unknown: async () => reply(NOT_SURE),
};

// ---------- answering a question the assistant asked ----------

/** Returns a reply when the message answers the open question, otherwise null. */
async function answerPending(pending, ctx) {
  const { userId, text, tags, intent, confidence, today } = ctx;
  const plain = text.trim().toLowerCase().replace(/[.!]+$/, '');
  const saysNo = BARE_NO.test(plain)
    || (intent === 'reject' && confidence >= MIN_CONFIDENCE)
    || (intent === 'confirm' && NEGATIVE.test(plain));

  if (pending.type === 'confirm') {
    if (saysNo) return reply("Okay, I didn't change anything.");
    if (plain === 'yes' || (intent === 'confirm' && confidence >= SURE_ENOUGH)) {
      if (pending.op === 'create_many') return addMany(userId, pending.drafts);
      if (pending.op === 'create_repeat') return addRepeat(userId, pending);
      if (pending.op === 'delete_many') return deleteMany(userId, pending.taskIds);
      return pending.op === 'create' ? addTask(userId, pending.draft) : carryOut(userId, pending);
    }
    return null;
  }

  if (saysNo) return reply("Okay, I'll leave it.");

  if (pending.type === 'pick' || pending.type === 'pick_slot') {
    const list = pending.type === 'pick' ? pending.taskIds : pending.slots;
    const choice = list[pickedIndex(plain, list.length)];
    if (!choice) return null;
    if (pending.type === 'pick_slot') {
      return addTask(userId, { title: pending.title, minutes: pending.minutes, ...choice });
    }
    const task = await Task.findOne({ _id: choice, userId });
    return task ? propose(pending.op, task, pending.changes) : reply("That task isn't there any more.");
  }

  if (pending.type === 'need_change') {
    const changes = readChanges(tags, text, today, { plainValuesAreNew: true });
    // A bare answer such as "sunday 4pm" may carry no tags at all.
    changes.date ||= when.parseDate(text, today) || undefined;
    if (!Object.values(changes).some(Boolean)) return null;
    const task = await Task.findOne({ _id: pending.taskId, userId });
    return task ? proposeChange(task, changes) : reply("That task isn't there any more.");
  }

  if (pending.type === 'need_date') {
    const date = when.parseDate(tags.date || text, today);
    if (!date) return null;
    return addTask(userId, { ...pending.draft, date, time: pending.draft.time || when.parseTime(tags.time, text) });
  }

  if (pending.type === 'need_title') {
    if (!['unknown', 'create', 'chat'].includes(intent)) return null;
    const title = (tags.task || text).trim();
    return addTask(userId, { ...pending.draft, title: title.charAt(0).toUpperCase() + title.slice(1) });
  }
  return null;
}

/**
 * @returns {Promise<{content, quickActions?, pending?, task?, blocks?, taskId?, action?, understood}>}
 */
async function respond({ userId, text, conversationId, lastAssistantMessage, preferences, isAdmin }) {
  const pending = lastAssistantMessage?.pendingAction || null;
  const waitingForYesNo = pending?.type === 'confirm';
  const understood = await understand(text, waitingForYesNo);
  const { intent, confidence, tags } = understood;

  const ctx = {
    userId,
    text,
    tags,
    intent,
    confidence,
    preferences,
    today: getTodayInTimezone(preferences.timezone || 'UTC'),
    now: format(toZonedTime(new Date(), preferences.timezone || 'UTC'), 'HH:mm'),
    lastTaskId: lastAssistantMessage?.taskId,
  };

  let result = pending ? await answerPending(pending, ctx) : null;
  if (!result) {
    const two = await findTwoRequests(text, understand, MIN_CONFIDENCE);
    if (two?.kind === 'two') result = proposeTwo(two.parts, ctx);
    else if (two?.kind === 'mixed') result = reply('One thing at a time, please. Which should I do first?');
    else if (two?.kind === 'too_many') result = reply('I can add two tasks at a time. Please send the rest separately.');
  }
  if (!result) {
    // These all ask before touching a task, so a less certain reading can be offered as a question.
    const askable = ['create', 'change', 'delete', 'complete'].includes(intent) && tags.task;
    const sure = confidence >= (askable ? WORTH_ASKING : MIN_CONFIDENCE);
    result = await (sure ? HANDLERS[intent] : HANDLERS.unknown)(ctx);
  }

  // Kept for the admin only: the owner of the app is testing it and sorts these later.
  let logId = null;
  if (isAdmin) {
    const log = await NluLog.create({
      userId,
      conversationId,
      text,
      pending: waitingForYesNo,
      intent,
      confidence,
      tags,
      reply: result.content,
    });
    logId = String(log._id);
  }

  return { ...result, understood: { engine: 'xlmr', intent, confidence, tags, logId } };
}

module.exports = { respond, MIN_CONFIDENCE };
