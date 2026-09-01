const { parse, isValid } = require('date-fns');
const {
  extractDuration,
  extractDeadlineTime,
  extractDeadlineDate,
  extractPriority,
  extractTitle,
} = require('./parser.service');
const { formatDateISO } = require('../utils/date.utils');

const SEGMENT_PREFIX_PATTERN =
  /^(?:i\s+got\s+|i\s+have\s+|i've\s+got\s+|need to\s+|please\s+|check(?:\s+the)?\s+|i\s+want\s+to\s+|i\s+need\s+to\s+|remind me to\s+)/i;

const DEFAULT_TIMED_DURATION_MINUTES = parseInt(
  process.env.NLU_DEFAULT_DURATION_MINUTES || '60',
  10
);

/** Clock times that usually mark a distinct scheduled activity. */
function timeExpressionRegex() {
  return /\b(?:(?:at|by)\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:at|by)\s+\d{1,2}:\d{2}\b/gi;
}

/**
 * Parse day/month (dd/mm) slash dates common in user messages (e.g. 13/7).
 */function parseDayMonthDate(dayStr, monthStr, yearStr, referenceDate = new Date()) {
  const day = parseInt(dayStr, 10);
  const month = parseInt(monthStr, 10);
  if (!day || !month || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  let year = referenceDate.getFullYear();
  if (yearStr) {
    year =
      yearStr.length === 2
        ? 2000 + parseInt(yearStr, 10)
        : parseInt(yearStr, 10);
  }

  let candidate = parse(`${year}-${month}-${day}`, 'yyyy-M-d', referenceDate);
  if (!isValid(candidate)) return null;

  if (!yearStr) {
    const refDay = new Date(referenceDate);
    refDay.setHours(0, 0, 0, 0);
    candidate.setHours(0, 0, 0, 0);
    if (candidate < refDay) {
      candidate = parse(`${year + 1}-${month}-${day}`, 'yyyy-M-d', referenceDate);
      if (!isValid(candidate)) return null;
    }
  }

  return formatDateISO(candidate);
}

function countTimeExpressions(text) {
  const matches = String(text || '').match(timeExpressionRegex());
  return matches ? matches.length : 0;
}

function splitIntoDeadlineListSegments(text) {
  const trimmed = text.trim();
  const commaParts = trimmed.split(/\s*,\s*/).filter(Boolean);
  if (commaParts.length >= 2) {
    return commaParts;
  }

  const inlineMatches = [
    ...trimmed.matchAll(
      /(.+?)\s+(?:on|by|due)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/gi
    ),
  ];

  if (inlineMatches.length >= 2) {
    return inlineMatches.map((match) => match[0].trim());
  }

  return null;
}

/**
 * Split multi-activity lines like:
 * "golf at 6pm and basketball at 8pm"
 * "meeting at 2pm, gym at 5pm; dinner at 7"
 * Only keeps segments that each carry their own clock time.
 */
function splitIntoTimedActivitySegments(text) {
  if (countTimeExpressions(text) < 2) return null;

  const trimmed = text.trim();
  const parts = trimmed
    .split(/\s*(?:,|;|\band\b|\bthen\b|\balso\b)\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);

  const timedParts = parts.filter((part) => countTimeExpressions(part) >= 1);
  if (timedParts.length >= 2) {
    return timedParts;
  }

  // Fallback: cut before each time after the first (handles missing "and")
  const matches = [...trimmed.matchAll(timeExpressionRegex())];
  if (matches.length < 2) return null;

  const segments = [];
  for (let i = 0; i < matches.length; i++) {
    const start = i === 0 ? 0 : matches[i].index;
    const end = i + 1 < matches.length ? matches[i + 1].index : trimmed.length;
    const chunk = trimmed.slice(start, end).replace(/^(?:and|then|also|,|;)\s+/i, '').trim();
    if (chunk && countTimeExpressions(chunk) >= 1) {
      segments.push(chunk);
    }
  }

  return segments.length >= 2 ? segments : null;
}

function cleanSegmentTitle(raw) {
  let title = raw.trim().replace(SEGMENT_PREFIX_PATTERN, '').trim();
  title = title.replace(/\s+/g, ' ').replace(/[.,;:!?]+$/, '').trim();
  if (!title) return null;
  return title.length <= 120 ? title : title.slice(0, 120);
}

function parseDeadlineListSegment(segment, referenceDate) {
  const match = segment.match(
    /^(.+?)\s+(?:on|by|due)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*$/i
  );
  if (!match) return null;

  const title = cleanSegmentTitle(match[1]);
  const deadlineDate = parseDayMonthDate(
    match[2],
    match[3],
    match[4],
    referenceDate
  );

  if (!title || !deadlineDate) return null;

  return {
    title,
    estimatedMinutes: extractDuration(segment),
    deadlineDate,
    deadlineTime: extractDeadlineTime(segment),
    priority: extractPriority(segment),
    preferredTime: null,
    dateReference: null,
  };
}

function parseTimedActivitySegment(segment, referenceDate) {
  const deadlineTime = extractDeadlineTime(segment);
  if (!deadlineTime) return null;

  let title =
    extractTitle(segment) ||
    cleanSegmentTitle(
      segment
        .replace(timeExpressionRegex(), ' ')
        .replace(/\b(?:today|tomorrow|tonight)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    );

  if (!title) return null;

  // Drop leftover connectors left on later segments ("and basketball")
  title = title.replace(/^(?:and|then|also)\s+/i, '').trim();
  if (!title) return null;

  const deadlineDate =
    extractDeadlineDate(segment, referenceDate) || formatDateISO(referenceDate);

  const estimatedMinutes =
    extractDuration(segment) ||
    (Number.isFinite(DEFAULT_TIMED_DURATION_MINUTES) && DEFAULT_TIMED_DURATION_MINUTES > 0
      ? DEFAULT_TIMED_DURATION_MINUTES
      : 60);

  return {
    title,
    estimatedMinutes,
    deadlineDate,
    deadlineTime,
    priority: extractPriority(segment),
    preferredTime: null,
    dateReference: null,
  };
}

function collectUniqueTasks(segments, parseSegment, referenceDate) {
  const tasks = [];
  const seen = new Set();

  for (const segment of segments) {
    const parsed = parseSegment(segment, referenceDate);
    if (!parsed) continue;

    const key = `${parsed.title.toLowerCase()}|${parsed.deadlineDate}|${parsed.deadlineTime || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tasks.push(parsed);
  }

  return tasks.length >= 2 ? tasks : null;
}

/**
 * Detect and parse multiple tasks from one message.
 * Returns null if fewer than 2 valid tasks found.
 */
function parseMultipleTasks(text, context = {}) {
  const referenceDate = context.referenceDate || new Date();

  const deadlineSegments = splitIntoDeadlineListSegments(text);
  if (deadlineSegments) {
    const deadlineTasks = collectUniqueTasks(
      deadlineSegments,
      parseDeadlineListSegment,
      referenceDate
    );
    if (deadlineTasks) return deadlineTasks;
  }

  const timedSegments = splitIntoTimedActivitySegments(text);
  if (timedSegments) {
    const timedTasks = collectUniqueTasks(
      timedSegments,
      parseTimedActivitySegment,
      referenceDate
    );
    if (timedTasks) return timedTasks;
  }

  return null;
}

function looksLikeMultiTaskList(text) {
  const dateHits = text.match(/\bon\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/gi);
  if ((dateHits && dateHits.length >= 2) || (text.includes(',') && dateHits?.length >= 1)) {
    return true;
  }
  return countTimeExpressions(text) >= 2;
}

module.exports = {
  parseMultipleTasks,
  parseDayMonthDate,
  looksLikeMultiTaskList,
  countTimeExpressions,
  splitIntoTimedActivitySegments,
};
