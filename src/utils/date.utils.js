const {
  addDays,
  format,
  parse,
  startOfWeek,
  endOfWeek,
  nextDay,
  isBefore,
  isAfter,
  differenceInCalendarDays,
} = require('date-fns');
const { toZonedTime, fromZonedTime } = require('date-fns-tz');

const WEEKDAYS = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function parseTimeString(timeStr) {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
}

function formatTimeFromMinutes(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatScheduleTimeLabel(block) {
  if (!block) return '';
  const { startTime, endTime } = block;
  if (startTime && endTime) return `${startTime}–${endTime}`;
  if (startTime) return startTime;
  return '';
}

function blockEndMinutes(block) {
  if (!block?.startTime) return null;
  if (block.endTime) return parseTimeString(block.endTime);
  return parseTimeString(block.startTime) + 1;
}

function formatDateISO(date) {
  return format(date, 'yyyy-MM-dd');
}

function getTodayInTimezone(timezone = 'UTC') {
  const now = new Date();
  const zoned = toZonedTime(now, timezone);
  return format(zoned, 'yyyy-MM-dd');
}

function getDateInTimezone(date, timezone = 'UTC') {
  const zoned = toZonedTime(date, timezone);
  return format(zoned, 'yyyy-MM-dd');
}

function parseISODate(dateStr) {
  return parse(dateStr, 'yyyy-MM-dd', new Date());
}

function getNextWeekday(dayName, fromDate = new Date()) {
  const target = WEEKDAYS[dayName.toLowerCase()];
  if (target === undefined) return null;

  let date = fromDate;
  const currentDay = date.getDay();

  if (currentDay === target) {
    date = addDays(date, 7);
  } else {
    date = nextDay(date, target);
    if (differenceInCalendarDays(date, fromDate) < 7) {
      date = addDays(date, 7);
    }
  }

  return formatDateISO(date);
}

function getTomorrow(fromDate = new Date()) {
  return formatDateISO(addDays(fromDate, 1));
}

function getToday(fromDate = new Date()) {
  return formatDateISO(fromDate);
}

function getWeekRange(timezone = 'UTC') {
  const now = toZonedTime(new Date(), timezone);
  const start = startOfWeek(now, { weekStartsOn: 1 });
  const end = endOfWeek(now, { weekStartsOn: 1 });
  return {
    start: format(start, 'yyyy-MM-dd'),
    end: format(end, 'yyyy-MM-dd'),
  };
}

function isBeforeDeadline(dateStr, deadlineStr) {
  const date = parseISODate(dateStr);
  const deadline = parseISODate(deadlineStr);
  return isBefore(date, deadline) || formatDateISO(date) === deadlineStr;
}

function addDaysSafe(dateStr, days) {
  const date = parseISODate(dateStr);
  return formatDateISO(addDays(date, days));
}

function getDayOfWeek(dateStr) {
  return parseISODate(dateStr).getDay();
}

function enumerateDates(fromStr, toStr) {
  const dates = [];
  let current = parseISODate(fromStr);
  const end = parseISODate(toStr);

  while (!isAfter(current, end)) {
    dates.push(formatDateISO(current));
    current = addDays(current, 1);
  }

  return dates;
}

module.exports = {
  WEEKDAYS,
  parseTimeString,
  formatTimeFromMinutes,
  formatScheduleTimeLabel,
  blockEndMinutes,
  formatDateISO,
  getTodayInTimezone,
  getDateInTimezone,
  parseISODate,
  getNextWeekday,
  getTomorrow,
  getToday,
  getWeekRange,
  isBeforeDeadline,
  addDaysSafe,
  getDayOfWeek,
  enumerateDates,
};
