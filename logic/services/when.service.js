/**
 * Turns the words the model tagged ("this friday", "5pm", "2 hours") into real values.
 * Every function returns null when unsure, so the assistant asks instead of guessing.
 * Dates are 'yyyy-MM-dd' strings, times are 'HH:mm'.
 */
const chrono = require('chrono-node');
const { addDays, format, parse } = require('date-fns');

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT_DAYS = {
  sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6,
};
const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const MONTH_NAMED = /\b(january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b|\bmay \d|\d(st|nd|rd|th)?( of)? may\b/;
const MONTH_THEN_DAY = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.? (\d{1,2})(?:st|nd|rd|th)?\b/;
// The number must stand where a date does, so "the 2nd draft" is not read as one.
const DAY_OF_MONTH = /(?:^|\b(?:the|on|by|before|until|sun|sunday|mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday) )(\d{1,2})(?:st|nd|rd|th)(?=$|[,;]| (?:at|by|before|from|of next month|next month|morning|afternoon|evening|night|lunchtime)\b)/;

const toDate =(iso) => parse(`${iso} 12:00`, 'yyyy-MM-dd HH:mm', new Date());
const toISO = (date) => format(date, 'yyyy-MM-dd');
const addISO = (iso, days) => toISO(addDays(toDate(iso), days));
const mondayOf = (iso) => addISO(iso, -((toDate(iso).getDay() + 6) % 7));

function weekdayIndex(word) {
  const full = WEEKDAYS.indexOf(word);
  if (full >= 0) return full;
  return SHORT_DAYS[word] ?? -1;
}

function parseDate(phrase, today) {
  if (!phrase) return null;
  const text = String(phrase).toLowerCase().replace(/[.,!?]+$/g, '').trim();

  if (/\bday after (tomorrow|tmr|tmrw)\b/.test(text)) return addISO(today, 2);
  if (/\b(tomorrow|tomorow|tommorow|tommorrow|tmr|tmrw|tml)\b/.test(text)) return addISO(today, 1);
  if (/\b(today|tonight|tdy|this (morning|afternoon|evening))\b/.test(text)) return today;
  if (/\byesterday\b/.test(text)) return addISO(today, -1);

  const inMatch = text.match(/\bin (\d+|a|an|one|two|three|four|five|six|seven) (day|week)s?\b/);
  if (inMatch) {
    const count = NUMBER_WORDS[inMatch[1]] ?? Number(inMatch[1]);
    return addISO(today, inMatch[2] === 'week' ? count * 7 : count);
  }

  const words = text.split(/[^a-z]+/).filter(Boolean);
  const dayWord = words.find((w) => weekdayIndex(w) >= 0);
  // "sat"/"sun" alone are days; a number next to them ("sun 5 may") is a calendar date.
  if (dayWord && !/\d/.test(text)) {
    const coming = addISO(today, (weekdayIndex(dayWord) - toDate(today).getDay() + 7) % 7);
    // "wednesday week" and "a week on wednesday" are a week after the coming one.
    if (new RegExp(`\\b${dayWord} week\\b|\\bweek (?:on )?${dayWord}\\b`).test(text)) return addISO(coming, 7);
    // "next friday" means the Friday of next week, not the one a few days away.
    if (/\bnext\b/.test(text) && coming < addISO(mondayOf(today), 7)) return addISO(coming, 7);
    return coming;
  }

  // A day of the month with no month named: "the 31st", "fri the 15th", "before the 21st".
  const ordinal = MONTH_NAMED.test(text) ? null : text.match(DAY_OF_MONTH);
  if (ordinal) {
    const number = Number(ordinal[1]);
    const base = toDate(today);
    for (let month = /\bnext month\b/.test(text) ? 1 : 0; month < 3; month += 1) {
      const candidate = new Date(base.getFullYear(), base.getMonth() + month, number, 12);
      if (candidate.getDate() !== number || toISO(candidate) < today) continue;
      // "tue the 15th" when the 15th is a Friday: one of the two is wrong, so ask.
      if (dayWord && candidate.getDay() !== weekdayIndex(dayWord)) return null;
      return toISO(candidate);
    }
    return null;
  }

  // Calendar dates. Day comes before month (5/1 is 5 January).
  // "jan 20" would be read as January 2020, so the day is put first.
  const dayFirst = text.replace(MONTH_THEN_DAY, '$2 $1');
  const [result] = chrono.en.GB.parse(dayFirst, toDate(today), { forwardDate: true });
  if (result && (result.start.isCertain('day') || result.start.isCertain('weekday'))) {
    return toISO(result.start.date());
  }
  return null;
}

const MONTHS = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const ORDINAL = '\\d{1,2}(?:st|nd|rd|th)';
// A date with a number or a plain "tomorrow": safe as either end of a range.
const FIXED_DAY = `(?:(?:the\\s+|(?:this\\s+)?[a-z]+day\\s+(?:the\\s+)?)?${ORDINAL}(?:\\s+(?:of\\s+)?${MONTHS}\\b)?|\\d{1,2}\\s+${MONTHS}\\b|${MONTHS}\\s+\\d{1,2}(?:st|nd|rd|th)?|today|tomorrow|tmrw|tmr)`;
const MONTH_END = `(?:the\\s+)?end\\s+of\\s+(?:the\\s+)?(?:month|${MONTHS})\\b`;
const BETWEEN = new RegExp(`\\b(${FIXED_DAY})\\s*(?:until|till|til|to|through(?:\\s+to)?|-)\\s*(${FIXED_DAY}|${MONTH_END})`, 'i');
const UNTIL = new RegExp(`\\b(?:until|till|til|through(?:\\s+to)?)\\s+(${MONTH_END}|${FIXED_DAY})`, 'i');
const STARTING = new RegExp(`\\bstarting\\s+(?:from\\s+|on\\s+)?(${FIXED_DAY})`, 'i');

const lastOfMonth = (iso) => {
  const date = toDate(iso);
  return toISO(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12));
};

/** The 1st of a named month: this month counts, and one already over means next year. */
function monthStart(name, fromDay) {
  const index = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(name.slice(0, 3));
  const base = toDate(fromDay);
  return toISO(new Date(base.getFullYear() + (index < base.getMonth() ? 1 : 0), index, 1, 12));
}

/** The first and last day of "from the 6th until the 27th", "til the end of jan" or "all month". */
function parseDateSpan(message, today) {
  const text = String(message || '').toLowerCase();
  const between = text.match(BETWEEN);
  const startsAt = between?.[1] || text.match(STARTING)?.[1];
  const endsAt = between?.[2] || text.match(UNTIL)?.[1];
  const from = startsAt ? parseDate(startsAt, today) : null;
  let to = null;
  if (endsAt && /end\s+of/.test(endsAt)) {
    const named = endsAt.match(new RegExp(`${MONTHS}$`))?.[0];
    to = lastOfMonth(named ? monthStart(named, from || today) : from || today);
  } else if (endsAt) {
    to = parseDate(endsAt, from || today);
  } else if (/\ball (?:of )?(?:the )?month\b/.test(text)) {
    to = lastOfMonth(from || today);
  }
  return { from, to: to && to >= (from || today) ? to : null };
}

/** A span of days for questions such as "what's on next week". */
function parseRange(phrase, today) {
  const text = String(phrase || '').toLowerCase();
  const monday = mondayOf(today);
  if (/\bnext week\b/.test(text)) return { start: addISO(monday, 7), end: addISO(monday, 13), label: 'next week' };
  if (/\bweekend\b/.test(text)) {
    const saturday = addISO(monday, /\bnext\b/.test(text) ? 12 : 5);
    return { start: saturday, end: addISO(saturday, 1), label: 'the weekend' };
  }
  if (/\b(this week|the week|week)\b/.test(text)) return { start: today, end: addISO(monday, 6), label: 'this week' };
  const day = parseDate(text, today);
  return day ? { start: day, end: day, label: null } : null;
}

const clock = (hours, minutes) =>
  `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

/**
 * @param {string} phrase  the tagged words, e.g. "5pm", "17:30", "7"
 * @param {string} [message]  the whole message, used to tell morning from evening
 */
function parseTime(phrase, message = '') {
  if (!phrase) return null;
  const text = String(phrase).toLowerCase().replace(/\./g, '').trim();
  if (/\bnoon\b|\bmidday\b/.test(text)) return '12:00';
  if (/\bmidnight\b/.test(text)) return '00:00';

  const digits = text
    .replace(/\bhalf(?:[\s-]+past)?[\s-]+(\d{1,2})\b(?!:)/, '$1:30')
    .replace(/\bquarter[\s-]+past[\s-]+(\d{1,2})\b(?!:)/, '$1:15')
    .replace(/\bquarter[\s-]+to[\s-]+(\d{1,2})\b(?!:)/, (all, hour) => `${((Number(hour) + 10) % 12) + 1}:45`);

  // The first clock time in the phrase; "5-6pm" takes its am/pm from the end.
  const match = digits.match(/(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\s*(am|pm|a|p)?(?![\d])/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  const period = match[3]?.[0] || text.match(/(am|pm)\b/)?.[1]?.[0];
  if (hours > 23 || minutes > 59) return null;

  if (period) {
    if (hours > 12) return null;
    if (period === 'p' && hours !== 12) hours += 12;
    if (period === 'a' && hours === 12) hours = 0;
  } else if (hours >= 1 && hours <= 11) {
    const around = `${text} ${message}`.toLowerCase();
    if (/\b(morning|breakfast)\b/.test(around)) {
      // stays as written
    } else if (/\b(afternoon|evening|tonight|night|dinner)\b/.test(around)) {
      hours += 12;
    } else if (hours <= 7) {
      hours += 12; // "at 5" is far more often 5pm than 5am
    }
  }
  return clock(hours, minutes);
}

// Not part of a longer number, so "2027-01-04" and "14/01" are not ranges.
const RANGE = /(?<![\d/:-])(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|\bto\b|\btill?\b|\buntil\b)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?![\d/:-])/i;

/** "9 to 11", "2:00pm-5:00pm", "4 til 8pm" -> the start time and the length in minutes. */
function parseSpan(phrase, message = '') {
  const match = String(phrase || '').toLowerCase().match(RANGE);
  if (!match) return null;
  const [, from, to] = match;
  const period = (text) => text.match(/am|pm/)?.[0];
  const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

  let end = parseTime(to, message);
  // "4 til 8pm": the start takes the end's am or pm, unless that puts it after the end ("11-1pm").
  let start = parseTime(period(from) || !period(to) ? from : from + period(to), message);
  if (start && end && !period(from) && period(to) && start >= end) {
    start = parseTime(from + (period(to) === 'pm' ? 'am' : 'pm'), message);
  }
  if (!start || !end) return null;
  let minutes = toMinutes(end) - toMinutes(start);
  if (minutes <= 0 && !period(to)) minutes += 12 * 60; // "7 to 9" in the evening
  return minutes > 0 && minutes <= 12 * 60 ? { time: start, minutes } : null;
}

/** Minutes. Accepts "2 hours", "1h30", "an hour and a half", "45 mins". */
function parseDuration(phrase) {
  if (!phrase) return null;
  const text = String(phrase).toLowerCase();
  if (/hour and a half/.test(text)) return 90;
  if (/half (an )?hour|half-hour/.test(text)) return 30;

  let total = 0;
  const units = /(\d+(?:\.\d+)?|an?|one|two|three|four|five|six)\s*(weeks?|days?|hours?|hrs?|h|minutes?|mins?|m)(?![a-z])/g;
  for (const [, amount, unit] of text.matchAll(units)) {
    const count = NUMBER_WORDS[amount] ?? Number(amount);
    const size = unit.startsWith('w') ? 10080 : unit.startsWith('d') ? 1440 : unit.startsWith('h') ? 60 : 1;
    total += count * size;
  }
  const trailing = text.match(/\d\s*h\s*(\d{1,2})$/);
  if (trailing) total += Number(trailing[1]);
  return total > 0 ? Math.round(total) : null;
}

/** "push it back 2 hours" -> 120, "bring it forward a day" -> -1440 */
function parseShift(phrase, message = '') {
  const minutes = parseDuration(phrase);
  if (!minutes) return null;
  const earlier = /\b(earlier|forward|sooner|advance|up)\b/.test(`${phrase} ${message}`.toLowerCase());
  return earlier ? -minutes : minutes;
}

function addMinutes(date, time, minutes) {
  const moved = new Date(parse(`${date} ${time}`, 'yyyy-MM-dd HH:mm', new Date()).getTime() + minutes * 60000);
  return { date: toISO(moved), time: format(moved, 'HH:mm') };
}

module.exports = { monthStart, parseDateSpan, parseDate, parseRange, parseTime, parseSpan, weekdayIndex, parseDuration, parseShift, addMinutes, addISO };
