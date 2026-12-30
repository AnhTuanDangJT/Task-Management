const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const Task = require('../../storage/models/Task');
const UserPreference = require('../../storage/models/UserPreference');
const {
  isDeadlineDayEvent,
} = require('./parser.service');
const {
  parseTimeString,
  formatTimeFromMinutes,
  getTodayInTimezone,
  enumerateDates,
  getDayOfWeek,
  getWeekRange,
  addDaysSafe,
} = require('../utils/date.utils');

const TARGET_SESSION_MINUTES = parseInt(
  process.env.SCHEDULER_TARGET_SESSION_MINUTES || '60',
  10
);

/**
 * Spread study sessions across the deadline window instead of one tiny block per day.
 */
function pickSessionDayIndices(dayCount, numSessions) {
  if (dayCount <= 0) return [];
  if (numSessions <= 1) return [0];
  if (numSessions >= dayCount) {
    return Array.from({ length: dayCount }, (_, i) => i);
  }

  const indices = [];
  for (let s = 0; s < numSessions; s++) {
    indices.push(Math.round((s * (dayCount - 1)) / (numSessions - 1)));
  }
  return indices;
}

function computeDayAllocations(totalMinutes, dayCount, maxMinutesPerDay) {
  if (dayCount <= 0 || totalMinutes <= 0) return [];

  let numSessions = Math.max(1, Math.ceil(totalMinutes / TARGET_SESSION_MINUTES));
  numSessions = Math.min(dayCount, numSessions);

  const minSessionsForCap = Math.ceil(totalMinutes / maxMinutesPerDay);
  numSessions = Math.max(numSessions, minSessionsForCap);
  numSessions = Math.min(dayCount, numSessions);

  const sessionIndices = pickSessionDayIndices(dayCount, numSessions);
  const allocations = new Array(dayCount).fill(0);

  const basePerSession = Math.floor(totalMinutes / numSessions);
  let remainder = totalMinutes - basePerSession * numSessions;

  for (let i = 0; i < sessionIndices.length; i++) {
    let alloc = basePerSession + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    allocations[sessionIndices[i]] = Math.min(alloc, maxMinutesPerDay);
  }

  let leftover = totalMinutes - allocations.reduce((sum, value) => sum + value, 0);
  let pass = 0;
  while (leftover > 0 && pass < sessionIndices.length) {
    const dayIdx = sessionIndices[pass % sessionIndices.length];
    const room = maxMinutesPerDay - allocations[dayIdx];
    if (room > 0) {
      const add = Math.min(room, leftover);
      allocations[dayIdx] += add;
      leftover -= add;
    }
    pass += 1;
  }

  return allocations;
}

async function generateSchedule({ task, preferences, userId }) {
  const { blocks, warning } = buildSchedulePlan({ task, preferences, userId });
  if (blocks.length === 0) {
    return { blocks: [], warning };
  }

  const savedBlocks = await ScheduleBlock.insertMany(blocks);
  return { blocks: savedBlocks, warning };
}

function buildSchedulePlan({ task, preferences, userId }) {
  const prefs = preferences;
  const timezone = prefs.timezone || 'UTC';
  const today = getTodayInTimezone(timezone);

  if (!task.deadlineDate) {
    return { blocks: [], warning: 'Task needs a deadline date to schedule' };
  }

  const isEventDay = isDeadlineDayEvent(task.title);
  if (!task.estimatedMinutes && !isEventDay && !task.deadlineTime) {
    return { blocks: [], warning: 'Task needs estimated duration and deadline to schedule' };
  }

  if (task.deadlineDate < today) {
    return { blocks: [], warning: 'Deadline is in the past' };
  }

  // Exams/tests → one calendar note on the event day (start optional, no end time)
  if (isDeadlineDayEvent(task.title)) {
    return buildDeadlineDayEventBlock({ task, userId });
  }

  // Other timed events with a duration (meeting at 10am for 1 hour)
  if (task.deadlineTime) {
    return buildFixedTimeBlock({ task, userId });
  }

  const days = enumerateDates(today, task.deadlineDate);
  const maxMinutesPerDay = prefs.maxTaskHoursPerDay * 60;
  const breakMinutes = prefs.breakDurationMinutes || 0;

  const dayAllocations = computeDayAllocations(
    task.estimatedMinutes,
    days.length,
    maxMinutesPerDay
  );

  const blocks = [];
  let totalPlaced = 0;

  for (let i = 0; i < days.length; i++) {
    const minutesForDay = dayAllocations[i];
    if (minutesForDay <= 0) continue;

    const date = days[i];
    const windows = getAvailableWindows(date, prefs);
    let dayRemaining = minutesForDay;

    for (const window of windows) {
      if (dayRemaining <= 0) break;

      const windowSize = window.end - window.start;
      const blockDuration = Math.min(dayRemaining, windowSize);

      if (blockDuration <= 0) continue;

      const startTime = formatTimeFromMinutes(window.start);
      const endTime = formatTimeFromMinutes(window.start + blockDuration);

      blocks.push({
        userId,
        taskId: task._id,
        title: task.title,
        date,
        startTime,
        endTime,
        durationMinutes: blockDuration,
        status: 'scheduled',
      });

      dayRemaining -= blockDuration;
      totalPlaced += blockDuration;

      if (breakMinutes > 0 && dayRemaining > 0) {
        window.start += blockDuration + breakMinutes;
      } else {
        window.start += blockDuration;
      }
    }
  }

  let warning = null;
  if (totalPlaced < task.estimatedMinutes) {
    warning = 'Not enough available time before deadline';
  }

  return { blocks, warning };
}

/**
 * Single calendar block on the event date — start time only when given, never an end time.
 */
function buildDeadlineDayEventBlock({ task, userId }) {
  return {
    blocks: [
      {
        userId,
        taskId: task._id,
        title: task.title,
        date: task.deadlineDate,
        startTime: task.deadlineTime || null,
        endTime: null,
        durationMinutes: null,
        status: 'scheduled',
      },
    ],
    warning: null,
  };
}

/**
 * Place a single calendar block at the stated start time (exams, meetings, appointments).
 */
function buildFixedTimeBlock({ task, userId }) {
  const startMinutes = parseTimeString(task.deadlineTime);
  if (!Number.isFinite(startMinutes)) {
    return { blocks: [], warning: 'Could not read the start time for this event' };
  }

  const duration = task.estimatedMinutes;
  const endMinutes = Math.min(startMinutes + duration, 24 * 60);
  const actualDuration = endMinutes - startMinutes;

  if (actualDuration <= 0) {
    return { blocks: [], warning: 'Event start time leaves no room before midnight' };
  }

  const blocks = [
    {
      userId,
      taskId: task._id,
      title: task.title,
      date: task.deadlineDate,
      startTime: formatTimeFromMinutes(startMinutes),
      endTime: formatTimeFromMinutes(endMinutes),
      durationMinutes: actualDuration,
      status: 'scheduled',
    },
  ];

  let warning = null;
  if (actualDuration < duration) {
    warning = 'Event was shortened so it fits before midnight';
  }

  return { blocks, warning };
}

async function proposeSchedule(params) {
  return buildSchedulePlan(params);
}

async function regenerateSchedule(taskId, userId) {
  const task = await Task.findOne({ _id: taskId, userId });
  if (!task) {
    throw new Error('Task not found');
  }

  await ScheduleBlock.deleteMany({ taskId, userId });

  const preferences = await UserPreference.getOrCreate(userId);
  return generateSchedule({ task, preferences, userId });
}

function getAvailableWindows(date, prefs) {
  const workStart = parseTimeString(prefs.preferredWorkStart);
  const workEnd = parseTimeString(prefs.preferredWorkEnd);

  let windows = [{ start: workStart, end: workEnd }];

  const busyForDay = (prefs.busyBlocks || []).filter((block) => {
    if (block.type === 'recurring') {
      return block.dayOfWeek === getDayOfWeek(date);
    }
    if (block.type === 'dated') {
      return block.date === date;
    }
    return false;
  });

  for (const busy of busyForDay) {
    const busyStart = parseTimeString(busy.startTime);
    const busyEnd = parseTimeString(busy.endTime);
    windows = subtractWindow(windows, busyStart, busyEnd);
  }

  return windows.filter((w) => w.end > w.start);
}

function subtractWindow(windows, blockStart, blockEnd) {
  const result = [];

  for (const window of windows) {
    if (blockEnd <= window.start || blockStart >= window.end) {
      result.push({ ...window });
      continue;
    }

    if (blockStart > window.start) {
      result.push({ start: window.start, end: blockStart });
    }
    if (blockEnd < window.end) {
      result.push({ start: blockEnd, end: window.end });
    }
  }

  return result;
}

async function findFreeSlots({
  userId,
  preferences,
  durationMinutes,
  startDate,
  endDate,
  maxSlots = 3,
  title = 'Available slot',
  preferredTime = null,
}) {
  if (!durationMinutes || durationMinutes < 1) {
    return [];
  }

  const dates = enumerateDates(startDate, endDate);
  const candidates = [];

  for (const date of dates) {
    let windows = getAvailableWindows(date, preferences);
    const existing = await ScheduleBlock.find({
      userId,
      date,
      status: { $in: ['scheduled', 'completed'] },
    });

    for (const block of existing) {
      // A task with a day but no time takes no particular hours.
      if (!block.startTime) continue;
      const blockStart = parseTimeString(block.startTime);
      const blockEnd = block.endTime
        ? parseTimeString(block.endTime)
        : blockStart != null
          ? blockStart + 1
          : null;
      if (blockStart == null || blockEnd == null) continue;

      windows = subtractWindow(windows, blockStart, blockEnd);
    }

    windows = applyPreferredTimeFilter(windows, preferredTime);

    for (const window of windows) {
      const windowSize = window.end - window.start;
      if (windowSize < durationMinutes) continue;

      candidates.push({
        title,
        date,
        startTime: formatTimeFromMinutes(window.start),
        endTime: formatTimeFromMinutes(window.start + durationMinutes),
        durationMinutes,
      });

      if (candidates.length >= maxSlots) {
        return candidates;
      }
    }
  }

  return candidates;
}

function applyPreferredTimeFilter(windows, preferredTime) {
  if (!preferredTime) return windows;

  const ranges = {
    morning: [parseTimeString('06:00'), parseTimeString('12:00')],
    afternoon: [parseTimeString('12:00'), parseTimeString('17:00')],
    evening: [parseTimeString('17:00'), parseTimeString('23:00')],
  };

  const range = ranges[preferredTime];
  if (!range) return windows;

  const filtered = [];
  for (const window of windows) {
    const start = Math.max(window.start, range[0]);
    const end = Math.min(window.end, range[1]);
    if (end > start) {
      filtered.push({ start, end });
    }
  }
  return filtered.length > 0 ? filtered : windows;
}

function resolveSuggestDateRange(parsed, preferences) {
  const timezone = preferences.timezone || 'UTC';
  const today = getTodayInTimezone(timezone);
  const ref = parsed.dateReference || 'this week';

  if (ref === 'today' || ref === 'tonight') {
    return { startDate: today, endDate: today };
  }
  if (ref === 'tomorrow') {
    const tomorrow = addDaysSafe(today, 1);
    return { startDate: tomorrow, endDate: tomorrow };
  }
  if (ref === 'next week') {
    const nextStart = addDaysSafe(getWeekRange(timezone).end, 1);
    const nextEnd = addDaysSafe(nextStart, 6);
    return { startDate: nextStart, endDate: nextEnd };
  }

  const { start, end } = getWeekRange(timezone);
  if (parsed.deadlineDate) {
    return {
      startDate: today,
      endDate: parsed.deadlineDate >= today ? parsed.deadlineDate : end,
    };
  }
  return { startDate: start, endDate: end };
}

function shouldAutoScheduleTask(task) {
  if (!task?.deadlineDate) return false;
  if (isDeadlineDayEvent(task.title)) return true;
  return Boolean(task.estimatedMinutes);
}

module.exports = {
  generateSchedule,
  proposeSchedule,
  buildSchedulePlan,
  regenerateSchedule,
  findFreeSlots,
  resolveSuggestDateRange,
  getAvailableWindows,
  computeDayAllocations,
  pickSessionDayIndices,
  buildDeadlineDayEventBlock,
  shouldAutoScheduleTask,
};
