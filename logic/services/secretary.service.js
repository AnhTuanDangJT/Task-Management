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
const MAX_WEEKS = 26; // the most booked when an end date is given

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
    /^(?:(?:ok|okay|yeah|yes|um+)[\s,]+)?(?:(?:go with|take|book|pick|choose|i['’]?ll take|let['’]?s do)\s+)?(?:(?:the|that)\s+)?(?:(?:number|option|slot)\s+)?([a-z0-9]+)(?:\s+(?:one|slot|option))?(?:\s+(?:please|pls|plz|thanks))?$/
  )?.[1];
  if (!word) return null;
  const index = word === 'last' ? count - 1 : PLACES.findIndex((names) => names.includes(word));
  return index >= 0 && index < count ? index : null;
}

// "every monday", "on fridays", "weekly". Other rhythms are not booked ahead.
const DAY_WORD = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun)';
// Only full names count as plurals: "tues", "thurs" and "weds" each mean one day.
const DAYS_PLURAL = '(?:mon|tues|wednes|thurs|fri|satur|sun)days';
const WEEKLY = new RegExp(`\\b(?:(?:every|each)(?:\\s+single)?\\s+(?:week|${DAY_WORD}s?)|weekly|${DAYS_PLURAL})\\b`, 'i');
const OTHER_RHYTHM = /\b(?:every other|every (?:two|three|\d+) weeks|fortnight(?:ly)?|monthly|every month|daily|every ?day|each day|weekdays|every weekend)\b/i;

// ---------- finding the task the user means ----------

const IGNORED = new Set(['the', 'a', 'an', 'my', 'our', 'your', 'this', 'that', 'it', 'to', 'for', 'of', 'on', 'at', 'in', 'with', 'and', 'thing', 'task']);
const wordsOf = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !IGNORED.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));

function titleScore(wanted, title) {
  const have = new Set(wordsOf(title));
  return wanted.filter((w) => have.has(w)).length / wanted.length;
}

/** The tasks whose whole title is said in the message. */
function titledIn(tasks, text) {
  const said = new Set(wordsOf(text));
  return tasks.filter((t) => wordsOf(t.title).length && wordsOf(t.title).every((w) => said.has(w)));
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
    // The model sometimes tags the wrong words: a full title in the message still counts.
    if (!found.length) found = titledIn(tasks, text);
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
  // "switches to thursdays" names the day in the plural.
  if (datePhrase) changes.date = when.parseDate(datePhrase.replace(/days\b/i, 'day'), today);
  const span = timePhrase ? when.parseSpan(timePhrase, text) : null;
  if (timePhrase) changes.time = span?.time || when.parseTime(timePhrase, text);
  // A bare "7" says nothing about morning or evening; the task being moved may.
  if (changes.time && !SAYS_HALF_OF_DAY.test(`${timePhrase} ${text}`) && parseInt(timePhrase, 10) <= 7) {
    changes.bareHour = true;
  }
  if (tags.shift) changes.shift = when.parseShift(tags.shift, text);
  if (tags.duration) changes.minutes = when.parseDuration(tags.duration);
  else if (span) changes.minutes = span.minutes;
  if (tags.new_task) changes.title = tags.new_task;
  if (tags.priority) changes.priority = priorityOf(tags.priority);
  return Object.fromEntries(Object.entries(changes).filter(([, value]) => value));
}

const SAYS_HALF_OF_DAY = /\d\s*(?:am|pm)\b|\b(?:am|pm|morning|breakfast|afternoon|evening|tonight|night|dinner)\b/i;

/** 8am moved to "7" means 7am; 9am moved to "5" still means 5pm. */
function timeFor(task, { time, bareHour }) {
  if (!bareHour || !task.deadlineTime || task.deadlineTime >= '12:00') return time;
  const hour = Number(time.slice(0, 2)) - 12;
  return Math.abs(hour - Number(task.deadlineTime.slice(0, 2))) <= 2
    ? `${String(hour).padStart(2, '0')}${time.slice(2)}`
    : time;
}

const priorityOf = (phrase) => (/\b(low|not urgent|whenever)\b/i.test(phrase) ? 'low' : 'high');

/** Returns the new values, or a question when they cannot be worked out. */
function applyChanges(task, changes) {
  const next = {
    title: changes.title || task.title,
    deadlineDate: changes.date || task.deadlineDate,
    deadlineTime: changes.time ? timeFor(task, changes) : task.deadlineTime,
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
  if (pending.op === 'reopen') {
    task.status = 'pending';
    await task.save();
    await ScheduleBlock.updateMany({ userId, taskId: task._id }, { status: 'scheduled' });
    return reply(`'${task.title}' is back on your list, not done.`, { task, taskId: task._id, action: 'reschedule_task' });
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

const MONTH_WORD = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const DATE_WORDS = `(?:(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)(?:\\s+(?:of\\s+)?${MONTH_WORD})?|\\d{1,2}\\s+${MONTH_WORD}|${MONTH_WORD}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|the\\s+\\d{1,2}|next\\s+week|(?:next\\s+)?${DAY_WORD}|today|tonight|tomorrow)\\b`;
const LIMIT = new RegExp(`\\b(after|before|from|starting|since|until|till)\\s+(${DATE_WORDS})`, 'i');
const ONWARDS = new RegExp(`\\b(${DATE_WORDS})\\s+on(?:wards?)?\\b`, 'i');
const LIMITS = {
  after: (date, limit) => date > limit,
  before: (date, limit) => date < limit,
  until: (date, limit) => date <= limit,
  till: (date, limit) => date <= limit,
  from: (date, limit) => date >= limit,
};

/** The dates a change or delete is limited to ("after jan 13", "next week"), or null when none are named. */
function dateLimit(text, today) {
  // "finishes on the 16th, cancel any after that": "that" is the date just said.
  const back = text.match(/\b(after|from) (?:that|then)\b/i);
  if (back) {
    const said = [...text.slice(0, back.index).matchAll(new RegExp(DATE_WORDS, 'gi'))].pop()?.[0];
    const date = said && when.parseDate(said, today);
    if (date) return { word: back[1].toLowerCase(), phrase: said, keeps: (value) => LIMITS[back[1].toLowerCase()](value, date) };
  }
  const month = text.match(new RegExp(`\\b(after|from|before) (${MONTH_WORD})\\b(?!\\.?\\s*\\d)`, 'i'));
  if (month) {
    const word = month[1].toLowerCase();
    const first = when.monthStart(month[2].toLowerCase(), today);
    const date = first && (word === 'after' ? when.parseDateSpan(`until the end of ${month[2]}`, today).to : first);
    if (date) return { word, phrase: month[2], keeps: (value) => LIMITS[word](value, date) };
  }
  const after = text.match(LIMIT);
  const onwards = !after && text.match(ONWARDS);
  const phrase = after?.[2] || onwards?.[1];
  if (phrase) {
    const word = after ? after[1].toLowerCase() : 'from';
    const date = /next\s+week/i.test(phrase) ? when.parseRange(phrase, today).start : when.parseDate(phrase, today);
    const test = LIMITS[word] || LIMITS.from;
    return { word, phrase, keeps: date && ((value) => test(value, date)) };
  }
  const week = text.match(/\b(?:this|next) week\b/i)?.[0];
  if (!week) return null;
  const { start, end } = when.parseRange(week, today);
  return { word: 'in', phrase: week, keeps: (value) => value >= start && value <= end };
}

/** "cancel all gym": the upcoming bookings that share one name, or null if that is not clear. */
async function proposeDeleteAll({ userId, tags, today, lastTaskId, text }) {
  const limit = dateLimit(text, today);
  // The model sometimes misses the name, so a booking's own title in the message also counts.
  const named = tags.task
    ? await findTasks(userId, { title: tags.task }, { openOnly: true, lastTaskId, text })
    : titledIn(await Task.find({ userId, status: { $ne: 'completed' } }).sort({ deadlineDate: 1 }), text);
  // Never offer more than was asked for: if the limit cannot be read, ask.
  if (limit && !limit.keeps) return reply(`I couldn't work out the date from '${limit.phrase}'. Which dates should go?`);
  const upcoming = named.filter((t) => t.deadlineDate >= today);
  const coming = limit ? upcoming.filter((t) => limit.keeps(t.deadlineDate)) : upcoming;
  const titles = new Set(coming.map((t) => t.title.toLowerCase()));
  if (limit && upcoming.length) {
    const asked = `${limit.word} ${limit.phrase}`;
    if (!coming.length) return reply(`I found no '${upcoming[0].title}' bookings ${asked}.`);
    if (coming.length === 1) return propose('delete', coming[0], {});
  }
  if (coming.length < 2 || titles.size !== 1) return null;
  return ask(
    `Delete all ${coming.length} upcoming '${coming[0].title}' bookings, from ${day(coming[0].deadlineDate)} `
      + `to ${day(coming[coming.length - 1].deadlineDate)}?`,
    { type: 'confirm', op: 'delete_many', taskIds: coming.map((t) => String(t._id)) },
    YES_NO
  );
}

/** The weekday of `wanted`, in the same week as `date`. */
function sameWeek(date, wanted) {
  const fromMonday = (iso) => (parseISO(iso).getDay() + 6) % 7;
  return when.addISO(date, fromMonday(wanted) - fromMonday(date));
}

// Words that mean more than one booking.
const SERIES = /\b(all|every|each|onwards?|those|later ones|rest of)\b|\bfrom now on\b/i;
const meansSeries = (text, today) => SERIES.test(text) || ['after', 'from', 'before'].includes(dateLimit(text, today)?.word);

/** "move all my jogs to 7": every upcoming booking of one name, or null if that is not clear. */
async function proposeChangeAll({ userId, tags, today, lastTaskId, text }, changes) {
  if (!Object.keys(changes).length) return null;
  let limit = dateLimit(text, today);
  if (limit && !limit.keeps) return null;
  const open = await Task.find({ userId, status: { $ne: 'completed' } }).sort({ deadlineDate: 1 });
  const last = open.find((t) => String(t._id) === String(lastTaskId));
  let named = tags.task
    ? await findTasks(userId, { title: tags.task }, { openOnly: true, lastTaskId, text })
    : titledIn(open, text);
  // "that one and all the later ones": the booking just talked about, and those after it.
  if (!named.length && last) named = open.filter((t) => t.title === last.title);
  if (!limit && last && /\blater ones\b|\brest of\b/i.test(text)) {
    limit = { keeps: (value) => value >= last.deadlineDate };
  }
  const coming = named.filter((t) => t.deadlineDate >= today && (!limit || limit.keeps(t.deadlineDate)));
  if (coming.length < 2 || new Set(coming.map((t) => t.title.toLowerCase())).size !== 1) return null;

  const items = [];
  for (const task of coming) {
    // A new day means that day in each booking's own week, not one date for all of them.
    const own = changes.date ? { ...changes, date: sameWeek(task.deadlineDate, changes.date) } : changes;
    const { next, question } = applyChanges(task, own);
    if (question) return reply(question);
    items.push({ taskId: String(task._id), next });
  }
  const first = items[0].next;
  const parts = [];
  if (changes.title) parts.push(`rename them to '${first.title}'`);
  if (changes.date) parts.push(`move them to ${format(parseISO(first.deadlineDate), 'EEEE')}s`);
  if (changes.time) parts.push(`start them at ${clock(first.deadlineTime)}`);
  if (changes.shift) parts.push(`move each one by the same amount, the first to ${whenLabel(first.deadlineDate, first.deadlineTime)}`);
  if (changes.minutes) parts.push(`make them ${lengthLabel(first.estimatedMinutes)}`);
  if (changes.priority) parts.push(`set their priority to ${first.priority}`);
  return ask(
    `Change all ${coming.length} upcoming '${coming[0].title}' bookings, from ${day(coming[0].deadlineDate)} `
      + `to ${day(coming[coming.length - 1].deadlineDate)}: ${parts.join(' and ')}?`,
    { type: 'confirm', op: 'change_many', items },
    YES_NO
  );
}

async function changeMany(userId, items) {
  let done = 0;
  for (const { taskId, next } of items) {
    const result = await carryOut(userId, { op: 'change', taskId, next });
    if (result.task) done += 1;
  }
  return reply(`Done. ${done} bookings are updated.`, { action: 'reschedule_task' });
}

// ---------- correcting a proposal ----------

// Words that show the reply is fixing the proposal rather than asking for something new.
const CORRECTING = /^(?:no+|nope|nah+|actually|not quite|wait)\b|^(?:make|call|name) (?:it|them|that)\b|\bone[\s-]?off\b|\bjust (?:once|the \d)|\bonly once\b|\binstead\b/i;
const ONCE_ONLY = /\bone[\s-]?off\b|\bjust (?:the )?once\b|\bonly once\b|\bjust (?:on )?the \d|\bnot (?:every week|weekly)\b/i;
const NEW_NAME = /\b(?:call|name) (?:it|them|that|this)\s+(.+?)(?:\s*,?\s+(?:not|instead)\b.*)?[.!]*$/i;

const capitalised = (title) => title.charAt(0).toUpperCase() + title.slice(1);

/** "no, just once" or "nah call it long run": the proposal again with that fixed, or null. */
async function amendProposal(pending, ctx) {
  const { userId, tags, text, today } = ctx;
  if (!['create', 'create_repeat', 'change'].includes(pending.op) || !CORRECTING.test(text.trim())) return null;

  const title = text.trim().match(NEW_NAME)?.[1] || tags.new_task;
  const changes = readChanges(tags, text, today, { plainValuesAreNew: true });
  delete changes.title;

  if (pending.op === 'change') {
    const task = await Task.findOne({ _id: pending.taskId, userId });
    if (!task || (!title && !Object.keys(changes).length)) return null;
    const { next } = pending;
    return proposeChange(task, {
      title: title || next.title,
      date: next.deadlineDate,
      time: next.deadlineTime,
      minutes: next.estimatedMinutes,
      priority: next.priority,
      ...changes,
    });
  }

  const repeating = pending.op === 'create_repeat';
  const current = repeating ? pending.drafts[0] : pending.draft;
  // A different name in the reply means a new request, not a correction.
  if (!title && tags.task && !titleScore(wordsOf(tags.task), current.title)) return null;
  const once = repeating && ONCE_ONLY.test(text);
  const fixed = {
    ...(title && { title: capitalised(title) }),
    ...(changes.time && { time: changes.time }),
    ...(changes.minutes && { minutes: changes.minutes }),
    ...(changes.priority && { priority: changes.priority }),
  };
  const date = changes.date || (once && when.parseDate(text.match(/the \d{1,2}(?:st|nd|rd|th)/i)?.[0], today));
  if (!once && !date && !Object.keys(fixed).length) return null;

  if (repeating && !once) {
    const drafts = pending.drafts.map((d) => ({ ...d, ...fixed, ...(date && { date: sameWeek(d.date, date) }) }));
    const first = drafts[0];
    const names = [...new Set(drafts.map((d) => format(parseISO(d.date), 'EEE')))].join(', ');
    const plan = `'${first.title}' every ${names}${first.time ? ` at ${clock(first.time)}` : ''}`;
    const span = `on your schedule for ${REPEAT_WEEKS} weeks (about a month), from ${day(first.date)} to ${day(drafts[drafts.length - 1].date)}`;
    return ask(`Should I book ${plan} ${span}?`, { type: 'confirm', op: 'create_repeat', drafts, plan, span }, YES_NO);
  }
  const draft = { ...current, ...fixed, ...(date && { date }) };
  return ask(
    `Should I add ${once ? 'just one ' : ''}'${draft.title}' (${whenLabel(draft.date, draft.time)})?`,
    { type: 'confirm', op: 'create', draft },
    YES_NO
  );
}

/** "the drop off one": which of two requests is meant, or null. */
function chosenPart(plain, parts) {
  const index = pickedIndex(plain, parts.length);
  if (index !== null) return index;
  const wanted = wordsOf(plain).filter((w) => w.length > 2 && w !== 'one');
  const scores = parts.map(({ text }) => {
    const have = wordsOf(text);
    return wanted.filter((w) => have.some((h) => h.startsWith(w))).length;
  });
  if (scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}

// Said about a finished task. The model has no such intent, so the words are read here.
const NOT_DONE = /\b(?:not (?:actually |yet )?(?:done|finished|complete)|(?:isn['’]?t|wasn['’]?t) (?:actually )?(?:done|finished|complete)|unfinished|reopen|re-open|un-?tick|undo (?:the |that )?tick|not ticked)\b/i;

/** "mark the van service as not done", or null when no finished task is meant. */
async function proposeReopen({ userId, tags, text, lastTaskId }) {
  if (!NOT_DONE.test(text)) return null;
  const done = await Task.find({ userId, status: 'completed' }).sort({ updatedAt: -1 });
  const wanted = wordsOf(tags.task);
  let found = wanted.length ? done.filter((t) => titleScore(wanted, t.title) >= 0.5) : [];
  if (!found.length) found = titledIn(done, text);
  if (!found.length) found = done.filter((t) => String(t._id) === String(lastTaskId));
  // "untick it" with nothing named: the one finished most recently.
  if (!found.length && !wanted.length && /\b(it|that|this|tick)\b/i.test(text)) found = done.slice(0, 1);
  if (!found.length) return null;
  return ask(`Mark ${describe(found[0])} as not done?`, { type: 'confirm', op: 'reopen', taskId: String(found[0]._id) }, YES_NO);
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
  const span = when.parseDateSpan(text, today);
  let from = span.from || (draft.date && /\d/.test(tags.date || '') && !span.to ? draft.date : today);
  if (/\bnext week\b/i.test(text)) from = when.parseRange('next week', today).start;

  const weekdayOf = (iso) => parseISO(iso).getDay();
  const firsts = days.length
    ? days.map((index) => when.addISO(from, (index - weekdayOf(from) + 7) % 7))
    : [draft.date || today];
  return firsts
    .map((first) => (first === today && draft.time && draft.time <= now ? when.addISO(first, 7) : first))
    .flatMap((first) => Array.from({ length: span.to ? MAX_WEEKS : REPEAT_WEEKS }, (_, week) => when.addISO(first, week * 7)))
    .filter((date) => !span.to || date <= span.to)
    .sort();
}

/** Asked about first, with how long it lasts, so nothing is booked by surprise. */
function proposeWeekly(draft, ctx) {
  const dates = weeklyDates(draft, ctx);
  const names = [...new Set(dates.map((date) => format(parseISO(date), 'EEE')))].join(', ');
  const plan = `'${draft.title}' every ${names}${draft.time ? ` at ${clock(draft.time)}` : ''}`;
  if (!dates.length) return reply("That range has none of those days in it. Which dates should it cover?");
  const length = when.parseDateSpan(ctx.text, ctx.today).to ? '' : ` for ${REPEAT_WEEKS} weeks (about a month),`;
  const span = `on your schedule${length} from ${day(dates[0])} to ${day(dates[dates.length - 1])}`;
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
  if (op === 'delete' && meansSeries(text, today)) {
    const all = await proposeDeleteAll({ userId, tags, today, lastTaskId, text });
    if (all) return all;
    // Without a name, the limit's own date must not be read as the day to delete from.
    if (!tags.task && dateLimit(text, today)) return reply('Which bookings should go? Tell me their name.');
  }
  if (op === 'change' && meansSeries(text, today)) {
    const all = await proposeChangeAll({ userId, tags, today, lastTaskId, text }, changes);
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

  if (pending.type === 'which') {
    const index = chosenPart(plain, pending.parts);
    if (index === null) return null;
    const part = pending.parts[index];
    const result = await HANDLERS[part.intent]({ ...ctx, ...part });
    const other = pending.parts[1 - index].text;
    return { ...result, content: `${result.content}\n\nThen send me the other one: "${other}"` };
  }

  if (pending.type === 'confirm') {
    if (plain !== 'yes') {
      const amended = await amendProposal(pending, ctx);
      if (amended) return amended;
    }
    if (saysNo) return reply("Okay, I didn't change anything.");
    if (plain === 'yes' || (intent === 'confirm' && confidence >= SURE_ENOUGH)) {
      if (pending.op === 'create_many') return addMany(userId, pending.drafts);
      if (pending.op === 'create_repeat') return addRepeat(userId, pending);
      if (pending.op === 'delete_many') return deleteMany(userId, pending.taskIds);
      if (pending.op === 'change_many') return changeMany(userId, pending.items);
      return pending.op === 'create' ? addTask(userId, pending.draft) : carryOut(userId, pending);
    }
    return null;
  }

  if (saysNo) return reply("Okay, I'll leave it.");

  if (pending.type === 'pick' || pending.type === 'pick_slot') {
    const list = pending.type === 'pick' ? pending.taskIds : pending.slots;
    // "all of them" to "Which one?": the whole series.
    if (pending.type === 'pick' && /^(?:all|every|each|both)\b/.test(plain)) {
      const first = await Task.findOne({ _id: list[0], userId });
      const series = { ...ctx, tags: { task: first?.title }, text: `all ${first?.title}` };
      if (first && pending.op === 'delete') return proposeDeleteAll(series);
      if (first && pending.op === 'change') return proposeChangeAll(series, pending.changes);
    }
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

  ctx.lastTaskId ||= pending?.taskId;
  let result = await proposeReopen(ctx);
  if (!result && pending) result = await answerPending(pending, ctx);
  if (!result) {
    const two = await findTwoRequests(text, understand, MIN_CONFIDENCE);
    if (two?.kind === 'two') result = proposeTwo(two.parts, ctx);
    else if (two?.kind === 'mixed') {
      const parts = two.parts.map((p) => ({ text: p.text, intent: p.intent, confidence: p.confidence, tags: p.tags }));
      result = ask('One thing at a time, please. Which should I do first?', { type: 'which', parts });
    }
    else if (two?.kind === 'too_many') result = reply('I can add two tasks at a time. Please send the rest separately.');
  }
  if (!result) {
    // These all ask before touching a task, so a less certain reading can be offered as a question.
    const askable = ['create', 'change', 'delete', 'complete'].includes(intent) && tags.task;
    const sure = confidence >= (askable ? WORTH_ASKING : MIN_CONFIDENCE);
    // "every lesson goes to thursday" is a move, even when the model reads a new task.
    const moving = intent === 'create' && (tags.new_date || tags.new_time) && meansSeries(text, ctx.today)
      && /\b(?:goes|go|moves?|moved|switch(?:es)?|shifts?|changes?) to\b/i.test(text);
    result = await (moving ? HANDLERS.change : sure ? HANDLERS[intent] : HANDLERS.unknown)(ctx);
    // A message that asks for nothing must not make an open question disappear.
    const aside = !sure || ['unknown', 'chat', 'help', 'confirm'].includes(intent);
    if (aside && pending?.question && !pending.carried && !result.pending) {
      result = {
        ...result,
        content: `${result.content}\n\nStill waiting for your answer: ${pending.question}`,
        pending: { ...pending, carried: true },
        quickActions: pending.quickActions,
      };
    }
  }
  if (result.pending && !result.pending.question) {
    result.pending = { ...result.pending, question: result.content, quickActions: result.quickActions || [] };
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
