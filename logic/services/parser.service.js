const { parse, format } = require('date-fns');
const chrono = require('chrono-node');
const {
  getToday,
  getTomorrow,
  getNextWeekday,
  formatDateISO,
} = require('../utils/date.utils');

const WEEKDAY_NAMES =
  'monday|tuesday|wednesday|thursday|friday|saturday|sunday';

const MONTH_NAMES =
  'january|february|march|april|may|june|july|august|september|october|november|december';

const TASK_TRIGGERS = [
  /i need to\s+(.+)/i,
  /remind me to\s+(.+)/i,
  /i have to\s+(.+)/i,
  /i must\s+(.+)/i,
  /i got (?:an?\s+)?(.+)/i,
  /i have (?:an?\s+)?(.+)/i,
  /(?:please\s+)?(?:can you\s+)?schedule\s+(.+)/i,
  /(?:please\s+)?(?:can you\s+)?(?:block|set aside)\s+(?:time\s+)?(?:for\s+)?(.+)/i,
  /(?:please\s+)?(?:can you\s+)?plan\s+(?:my\s+)?(.+)/i,
  /add\s+(?:a\s+)?task\s+(?:to\s+)?(.+)/i,
  /(?:i\s+)?(?:want|need)\s+to\s+(.+)/i,
  /(?:gotta|got to|need to)\s+(.+)/i,
  /((?:work on|finish|complete)\s+.+)/i,
];

const IMPLICIT_TITLE_PATTERNS = [
  /(?:block|schedule|fit in)\s+(?:\d+\s*(?:hours?|hrs?|hr|h|minutes?|mins?|m)\s+)?(?:.+?\s+)?for\s+(.+)/i,
  /(?:block|schedule)\s+time\s+for\s+(.+)/i,
  /(?:fit in|squeeze in)\s+(.+)/i,
  /(?:find time|suggest time)\s+(?:for|to)\s+(.+)/i,
];

/** Patterns removed when deriving the task title from free-form text. */
const STRIP_PATTERNS = [
  // Duration phrases (keep in sync with extractDuration)
  /\b(?:for|about|around|like)?\s*(?:an?\s+)?(?:hour and a half|half(?:\s+an)?\s+hour)\b/gi,
  /\b(?:for|about|around|like)?\s*(?:an|one)\s+hour\b/gi,
  /\b(?:for|about|around|like)?\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr)\b/gi,
  /\b(?:for|about|around|like)?\s*\d+\s*(?:minutes?|mins?)\b/gi,
  /\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr)\b/gi,
  /\b\d+\s*(?:minutes?|mins?)\b/gi,
  /\b\d+(?:\.\d+)?h\b/gi,
  /\b\d+m\b/gi,
  // Dates / deadlines
  /\b(?:by|before|on|at|due(?:\s+on)?|until)\s+(?:today|tomorrow|tonight|tommorow|tommorrow|tomorow)\b/gi,
  new RegExp(
    `\\b(?:by|before|on|at|due(?:\\s+on)?|until)\\s+next\\s+(?:week|${WEEKDAY_NAMES})\\b`,
    'gi'
  ),
  new RegExp(
    `\\b(?:by|before|on|at|due(?:\\s+on)?|until)\\s+(?:${MONTH_NAMES})\\s+\\d{1,2}(?:\\s*,?\\s*\\d{4})?\\b`,
    'gi'
  ),
  /\b(?:by|before|on|at|due(?:\s+on)?|until)\s+\d{4}-\d{2}-\d{2}\b/gi,
  /\b(?:by|before|on|at|due(?:\s+on)?|until)\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/gi,
  /\b(?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi,
  /\b(?:at|by)\s+\d{1,2}[:h.]\d{2}\s*(?:am|pm)?\b/gi,
  /\b(?:at|by)\s+\d{1,2}:\d{2}\b/gi,
  /\b\d{1,2}[:h.]\d{2}\s*(?:am|pm)\b/gi,
  new RegExp(
    `\\b(?:by|before|on|due(?:\\s+on)?|until)?\\s*(?:next\\s+)?(?:${WEEKDAY_NAMES})\\b`,
    'gi'
  ),
  /\b(?:today|tomorrow|tonight|tommorow|tommorrow|tomorow)\b/gi,
  /\b(?:this|next)\s+week\b/gi,
  /\b(?:in the\s+)?(?:morning|afternoon|evening)\b/gi,
  new RegExp(`\\b(?:${MONTH_NAMES})\\s+\\d{1,2}(?:\\s*,?\\s*\\d{4})?\\b`, 'gi'),
  /\b\d{4}-\d{2}-\d{2}\b/gi,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/gi,
  // Priority
  /\b(?:urgent|asap|important|emergency|critical|high priority|top[- ]priority|highest priority|low priority)\b/gi,
  // Common scheduling fillers
  /\b(?:please|can you|could you|would you|i need to|i have to|i must|i want to|remind me to|gotta|got to|need to)\b/gi,
  /\b(?:schedule|block|set aside|plan|fit in|squeeze in|add(?:\s+a)?\s+task)\b/gi,
  /\b(?:time\s+for|for me|for myself)\b/gi,
];

const LIST_SCHEDULE_PATTERNS = [
  /what(?:'s| is)\s+on\s+my\s+(?:schedule|calendar)/i,
  /what\s+am\s+i\s+doing\b/i,
  /show\s+(?:me\s+)?my\s+(?:schedule|calendar)/i,
  /what(?:'s| is)\s+(?:scheduled|on)\s+(?:for\s+)?(?:today|tomorrow|this week)/i,
  /(?:my\s+)?(?:schedule|calendar)\s+(?:for\s+)?(?:today|tomorrow|this week)/i,
  // "What is my plan of 20 september" / "show my agenda for Monday"
  /what(?:'s| is)\s+my\s+(?:plan|plans|agenda|schedule|calendar)\b/i,
  /what(?:'s| is)\s+(?:the\s+)?(?:plan|agenda)\s+(?:for|of|on)\b/i,
  /show\s+(?:me\s+)?(?:my\s+)?(?:plan|plans|agenda)\b/i,
  /(?:my\s+)?(?:plan|plans|agenda)\s+(?:for|of|on)\b/i,
  /what\s+do\s+i\s+have\s+(?:on|for|planned)\b/i,
  /any(?:thing)?\s+(?:planned|scheduled)\s+(?:for|on)\b/i,
  /what(?:'s| is)\s+(?:planned|on)\s+(?:for|on)\b/i,
];

const SUGGEST_TIMES_PATTERNS = [
  /when\s+can\s+i\s+(?:fit|schedule|do)/i,
  /find\s+(?:me\s+)?time\s+(?:for|to)/i,
  /any\s+(?:free\s+)?(?:time|openings?|slots?)/i,
  /suggest\s+(?:a\s+)?time/i,
  /where\s+can\s+i\s+fit/i,
];

const BOT_CAPABILITIES_PATTERNS = [
  /^help$/i,
  /what can you do/i,
  /what do you do/i,
  /how can you help/i,
  /what are you for/i,
  /explain what you do/i,
  /show me what you can do/i,
  /can you explain yourself/i,
  /^who are you/i,
  /what is this app/i,
  /what can i ask/i,
  /what kind of messages work/i,
  /what commands work/i,
  /any tips for using/i,
  /^can you help me/i,
  /what features/i,
  /what do you support/i,
  /what are your capabilities/i,
  /tell me what you support/i,
];

const HOW_TO_PATTERNS = [
  /how does this (?:app )?work/i,
  /how do i use (?:this|it)/i,
  /help me understand/i,
  /what should i (?:say|type|ask)/i,
  /give me examples/i,
  /i need help using/i,
  /how do i schedule/i,
  /how to schedule/i,
  /how do i create/i,
  /how to create/i,
  /how do i add/i,
  /how to add a task/i,
  /i(?:'m| am) new here/i,
  /first time using/i,
  /not sure what to type/i,
  /how should i talk to you/i,
  /^guide me/i,
  /instructions please/i,
  /i don(?:'t| not) know how to start/i,
  /step by step/i,
  /walk me through/i,
  /show me how/i,
  /teach me how/i,
  /how do i find free time/i,
  /how do i view my schedule/i,
  /how do i reschedule/i,
  /how do i change my timezone/i,
  /tutorial/i,
  /getting started/i,
];

const GREETING_PATTERNS = [
  /^hi\b/i,
  /^hello\b/i,
  /^hey\b/i,
  /^hiya\b/i,
  /^yo\b/i,
  /^sup\b/i,
  /^greetings\b/i,
  /good (?:morning|afternoon|evening|day)\b/i,
  /^what's up\b/i,
];

const THANKS_PATTERNS = [
  /^thanks?\b/i,
  /^thank you\b/i,
  /^thx\b/i,
  /^ty\b/i,
  /^tysm\b/i,
  /^tyvm\b/i,
  /appreciate it/i,
  /^cheers\b/i,
  /^much appreciated\b/i,
];

const GOODBYE_PATTERNS = [
  /^bye\b/i,
  /^goodbye\b/i,
  /^see you\b/i,
  /^see ya\b/i,
  /^good night\b/i,
  /^talk later\b/i,
  /^later\b/i,
  /^cya\b/i,
  /^take care\b/i,
  /signing off/i,
  /gotta go\b/i,
];

const SMALL_TALK_PATTERNS = [
  /^how are you\b/i,
  /^how(?:'s| is) it going/i,
  /^how you doing/i,
  /^i(?:'m| am) (?:good|okay|fine|tired|bored|stressed)\b/i,
  /^nice app\b/i,
  /^this is cool\b/i,
  /^you(?:'re| are) helpful\b/i,
  /^(?:lol|haha|ok cool|sounds good|got it|makes sense)\b/i,
  /^are you there/i,
  /^you there\??$/i,
];

function hasSchedulingSignal(text) {
  const trimmed = text.trim();
  if (/^(how|what|who|can you|show me|guide me|help|instructions|walk me through|step by step)/i.test(trimmed)) {
    return false;
  }
  return /\b(?:schedule|block|remind|deadline|calendar|fit in|set aside|exam|quiz|test|midterm|final|assignment|hours?|hrs?|hr\b|minutes?|mins?|\d+\s*h\b|\d+\s*m\b|half(?:\s+an)?\s+hour|by\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|due|task|study|homework|essay)\b/i.test(
    text
  );
}

function matchConversationIntent(text) {
  if (hasSchedulingSignal(text)) return null;

  const checks = [
    ['how_to', HOW_TO_PATTERNS],
    ['bot_capabilities', BOT_CAPABILITIES_PATTERNS],
    ['thanks', THANKS_PATTERNS],
    ['goodbye', GOODBYE_PATTERNS],
    ['greeting', GREETING_PATTERNS],
    ['small_talk', SMALL_TALK_PATTERNS],
  ];

  for (const [intent, patterns] of checks) {
    for (const pattern of patterns) {
      if (pattern.test(text)) {
        return intent;
      }
    }
  }

  return null;
}

function buildConversationParse(intent) {
  return {
    intent,
    title: null,
    estimatedMinutes: null,
    deadlineDate: null,
    deadlineTime: null,
    priority: 'medium',
    preferredTime: null,
    dateReference: null,
  };
}

/**
 * Normalize casual spelling / time formats before slot extraction.
 * e.g. "tommorow" → "tomorrow", "6h30 pm" → "6:30 pm"
 */
function normalizeSchedulingText(text) {
  return text
    .replace(/\bto+m+or+o+w\b/gi, 'tomorrow')
    .replace(/\b(\d{1,2})h(\d{2})\s*(am|pm)\b/gi, '$1:$2 $3')
    .replace(/\b(\d{1,2})\.(\d{2})\s*(am|pm)\b/gi, '$1:$2 $3')
    .replace(/\b(\d{1,2})h(\d{2})\b/gi, '$1:$2');
}

const SKIP_DURATION_PATTERN =
  /^(?:skip(?:\s+(?:the\s+)?duration)?|no duration|without(?:\s+a)?\s+duration|don'?t need(?:\s+a)?\s+duration|use default(?:\s+duration)?)$/i;

function isSkipDuration(text) {
  return SKIP_DURATION_PATTERN.test(String(text || '').trim());
}

/**
 * Rule-based parser (fallback for NLU pipeline and Phase 1 default).
 */
async function parseMessage(content, context = {}) {
  const referenceDate = context.referenceDate || new Date();
  const text = normalizeSchedulingText(content.trim());

  // UI command — never treat as a task title
  if (isSkipDuration(text)) {
    return {
      intent: 'unknown',
      title: null,
      estimatedMinutes: null,
      deadlineDate: null,
      deadlineTime: null,
      priority: 'medium',
      preferredTime: null,
      dateReference: null,
      skipDurationCommand: true,
    };
  }

  for (const pattern of LIST_SCHEDULE_PATTERNS) {
    if (pattern.test(text)) {
      return {
        intent: 'list_schedule',
        title: null,
        estimatedMinutes: null,
        deadlineDate: extractDateReference(text, referenceDate),
        deadlineTime: null,
        priority: extractPriority(text),
        preferredTime: extractPreferredTime(text),
        dateReference: extractDateReferenceLabel(text),
      };
    }
  }

  for (const pattern of SUGGEST_TIMES_PATTERNS) {
    if (pattern.test(text)) {
      const title = extractTitle(text) || extractTitleImplicit(text);
      return {
        intent: 'suggest_times',
        title,
        estimatedMinutes: extractDuration(text),
        deadlineDate: extractDeadlineDate(text, referenceDate),
        deadlineTime: extractDeadlineTime(text),
        priority: extractPriority(text),
        preferredTime: extractPreferredTime(text),
        dateReference: extractDateReferenceLabel(text),
      };
    }
  }

  const conversationIntent = matchConversationIntent(text);
  if (conversationIntent) {
    return buildConversationParse(conversationIntent);
  }

  const titleFromTrigger = extractTitle(text);
  let title = titleFromTrigger;
  if (!title) title = extractTitleImplicit(text);

  const estimatedMinutes = extractDuration(text);
  const deadlineDate = extractDeadlineDate(text, referenceDate);
  const deadlineTime = extractDeadlineTime(text);
  const priority = extractPriority(text);
  const preferredTime = extractPreferredTime(text);

  // Quoted titles count as an explicit task signal.
  const hasExplicitTrigger =
    !!extractQuotedTitle(text) ||
    TASK_TRIGGERS.some((pattern) => pattern.test(text)) ||
    IMPLICIT_TITLE_PATTERNS.some((pattern) => pattern.test(text));

  const hasSchedulingCue =
    estimatedMinutes ||
    deadlineDate ||
    deadlineTime ||
    hasExplicitTrigger ||
    /\b(?:task|study|homework|essay|assignment|exam|quiz|test|midterm|final|project|report)\b/i.test(text);

  if (title && !hasSchedulingCue) {
    title = null;
  }

  // Prefer a cleaned remainder title when trigger capture still includes junk.
  // Never override an explicit quoted title.
  if (title && estimatedMinutes && !extractQuotedTitle(text)) {
    const remainderTitle = extractTitleFromRemainder(text);
    if (
      remainderTitle &&
      remainderTitle.length >= 2 &&
      remainderTitle.length < title.length
    ) {
      title = remainderTitle;
    }
  }

  const intent = title ? 'create_task' : 'unknown';

  return {
    intent,
    title,
    estimatedMinutes,
    deadlineDate,
    deadlineTime,
    priority,
    preferredTime,
    dateReference: extractDateReferenceLabel(text),
  };
}

function extractQuotedTitle(text) {
  const doubleQuoted = text.match(/"([^"]+)"/);
  if (doubleQuoted?.[1]?.trim()) return doubleQuoted[1].trim();

  const singleQuoted = text.match(/'([^']+)'/);
  if (singleQuoted?.[1]?.trim()) return singleQuoted[1].trim();

  return null;
}

/**
 * Structure-first title extraction:
 * 1) quoted title
 * 2) "for <task>" after schedule/block
 * 3) task after known triggers
 * 4) leftover text after stripping duration/date/fillers
 */
function extractTitle(text) {
  const quoted = extractQuotedTitle(text);
  if (quoted) return cleanTitle(quoted);

  const fromFor = extractTitleFromForClause(text);
  if (fromFor) return fromFor;

  for (const pattern of TASK_TRIGGERS) {
    const match = text.match(pattern);
    if (match) {
      const cleaned = cleanTitle(match[1]);
      if (cleaned) return cleaned;
    }
  }

  return extractTitleFromRemainder(text);
}

function extractTitleFromForClause(text) {
  if (!/\b(?:block|schedule|fit in|set aside)\b/i.test(text)) return null;
  const match = text.match(/\bfor\s+([^.,!?]+)$/i);
  if (!match) return null;
  return cleanTitle(match[1]);
}

function extractTitleImplicit(text) {
  for (const pattern of IMPLICIT_TITLE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const cleaned = cleanTitle(match[1]);
      if (cleaned) return cleaned;
    }
  }

  return extractTitleFromRemainder(text);
}

function extractTitleFromRemainder(text) {
  let remainder = text;
  for (const strip of STRIP_PATTERNS) {
    remainder = remainder.replace(strip, ' ');
  }

  remainder = remainder
    .replace(/\b(?:to|for|of|the|a|an|my|me|please)\b/gi, ' ')
    .replace(/^(?:please\s+)?(?:can you\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,.\-–—:;!?\s]+|[,.\-–—:;!?\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (remainder.length >= 2 && remainder.length <= 120) {
    return remainder;
  }
  return null;
}

function cleanTitle(raw) {
  if (!raw) return null;
  let title = String(raw).trim();

  for (const strip of STRIP_PATTERNS) {
    title = title.replace(strip, ' ');
  }

  title = title
    .replace(/^\s*(?:for|to|of|the|a|an)\s+/i, '')
    .replace(/\s+(?:for|to|of)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\-–—:;!?\s]+|[,.\-–—:;!?\s]+$/g, '')
    .trim();

  if (title.length > 0 && title.length <= 120) return title;
  return null;
}

function extractDuration(text) {
  const lower = text.toLowerCase();

  if (/\b(?:an?\s+)?hour and a half\b/.test(lower)) return 90;
  if (/\bhalf(?:\s+an)?\s+hour\b/.test(lower)) return 30;
  if (/\b(?:an|one)\s+hour\b/.test(lower)) return 60;

  const hourMatch = text.match(
    /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr)\b/i
  );
  if (hourMatch) return Math.round(parseFloat(hourMatch[1], 10) * 60);

  const compactHour = text.match(/\b(\d+(?:\.\d+)?)h\b/i);
  if (compactHour) return Math.round(parseFloat(compactHour[1], 10) * 60);

  const minuteMatch = text.match(/\b(\d+)\s*(?:minutes?|mins?)\b/i);
  if (minuteMatch) return parseInt(minuteMatch[1], 10);

  const compactMinute = text.match(/\b(\d+)m\b/i);
  if (compactMinute) return parseInt(compactMinute[1], 10);

  return null;
}

/**
 * Exams, tests, and similar — one calendar note on the event day (not prep spread).
 */
function isDeadlineDayEvent(title) {
  const t = String(title || '').toLowerCase();
  if (!t) return false;

  return /\b(?:final|midterm|exam|quiz|test|interview|appointment|ceremony|graduation)\b/.test(
    t
  );
}

/**
 * Guess prep/work duration when the user omits one (not for exam-day events).
 */
function inferDurationFromTitle(title) {
  const t = String(title || '').toLowerCase();
  if (!t || isDeadlineDayEvent(title)) return null;

  if (/\b(?:stud(?:y|ying)|review for|cram)\b/.test(t)) {
    return 180;
  }
  if (/\b(?:essay|paper|thesis|dissertation|project|presentation)\b/.test(t)) {
    return 120;
  }
  if (/\b(?:homework|assignment|problem set|pset|lab report|reading)\b/.test(t)) {
    return 90;
  }

  return null;
}

function extractDeadlineDate(text, referenceDate) {
  const regexDate = extractDeadlineDateRegex(text, referenceDate);
  if (regexDate) return regexDate;

  return extractDeadlineDateChrono(text, referenceDate);
}

function extractDeadlineDateRegex(text, referenceDate) {
  const lower = text.toLowerCase();

  if (/\btoday\b/.test(lower) || /\btonight\b/.test(lower)) {
    return getToday(referenceDate);
  }

  if (/\btomorrow\b/.test(lower) || /\btommorow\b/.test(lower) || /\btommorrow\b/.test(lower) || /\btomorow\b/.test(lower)) {
    return getTomorrow(referenceDate);
  }

  const nextDayMatch = lower.match(
    new RegExp(`\\b(?:next\\s+)?(${WEEKDAY_NAMES})\\b`, 'i')
  );
  if (nextDayMatch) {
    return getNextWeekday(nextDayMatch[1], referenceDate);
  }

  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (slashMatch) {
    const year =
      slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
    return `${year}-${slashMatch[1].padStart(2, '0')}-${slashMatch[2].padStart(2, '0')}`;
  }

  const monthMatch = text.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:\s*,?\s*(\d{4}))?\b/i
  );
  if (monthMatch) {
    const year = monthMatch[3] || String(referenceDate.getFullYear());
    const dateStr = `${monthMatch[1]} ${monthMatch[2]}, ${year}`;
    try {
      const parsed = parse(dateStr, 'MMMM d, yyyy', referenceDate);
      return formatDateISO(parsed);
    } catch {
      return null;
    }
  }

  // "20 september" / "20 September 2026"
  const dayMonthMatch = text.match(
    /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s*,?\s*(\d{4}))?\b/i
  );
  if (dayMonthMatch) {
    const year = dayMonthMatch[3] || String(referenceDate.getFullYear());
    const dateStr = `${dayMonthMatch[2]} ${dayMonthMatch[1]}, ${year}`;
    try {
      const parsed = parse(dateStr, 'MMMM d, yyyy', referenceDate);
      return formatDateISO(parsed);
    } catch {
      return null;
    }
  }

  return null;
}

function extractDeadlineDateChrono(text, referenceDate) {
  const results = chrono.parse(text, referenceDate, { forwardDate: true });
  if (results.length === 0) return null;

  const date = results[0].start.date();
  return formatDateISO(date);
}

function formatClockTime(hours, minutes) {
  if (!Number.isFinite(hours) || hours < 0 || hours > 23) return null;
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function applyAmPm(hours, period) {
  let h = hours;
  const p = period.toLowerCase();
  if (p === 'pm' && h !== 12) h += 12;
  if (p === 'am' && h === 12) h = 0;
  return h;
}

function extractDeadlineTime(text) {
  const normalized = normalizeSchedulingText(text);

  const ampmMatch = normalized.match(
    /\b(?:at|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i
  );
  if (ampmMatch) {
    const hours = applyAmPm(parseInt(ampmMatch[1], 10), ampmMatch[3]);
    const minutes = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    return formatClockTime(hours, minutes);
  }

  // "6:30 pm" / "6h30pm" without at/by (common for exams & appointments)
  const bareAmPm = normalized.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)\b/i);
  if (bareAmPm) {
    const hours = applyAmPm(parseInt(bareAmPm[1], 10), bareAmPm[3]);
    const minutes = parseInt(bareAmPm[2], 10);
    return formatClockTime(hours, minutes);
  }

  const twentyFourMatch = normalized.match(/\b(?:at|by)\s+(\d{1,2}):(\d{2})\b/i);
  if (twentyFourMatch) {
    const hours = parseInt(twentyFourMatch[1], 10);
    const minutes = parseInt(twentyFourMatch[2], 10);
    return formatClockTime(hours, minutes);
  }

  const chronoResults = chrono.parse(normalized, new Date(), { forwardDate: true });
  for (const result of chronoResults) {
    if (result.start.isCertain('hour')) {
      const d = result.start.date();
      return formatClockTime(d.getHours(), d.getMinutes());
    }
  }

  return null;
}

function extractPriority(text) {
  const lower = text.toLowerCase();
  if (/\b(urgent|asap|emergency|critical)\b/.test(lower)) return 'high';
  if (/\b(important|high priority|top[- ]priority|highest priority)\b/.test(lower)) {
    return 'high';
  }
  if (/\blow priority\b/.test(lower)) return 'low';
  return 'medium';
}

function extractPreferredTime(text) {
  const lower = text.toLowerCase();
  if (/\b(?:in the\s+)?morning\b/.test(lower)) return 'morning';
  if (/\bafternoon\b/.test(lower)) return 'afternoon';
  if (/\b(?:in the\s+)?evening\b/.test(lower) || /\btonight\b/.test(lower)) {
    return 'evening';
  }
  return null;
}

function extractDateReferenceLabel(text) {
  const lower = text.toLowerCase();
  if (/\btoday\b/.test(lower) || /\btonight\b/.test(lower)) return 'today';
  if (/\btomorrow\b/.test(lower) || /\btommorow\b/.test(lower) || /\btommorrow\b/.test(lower) || /\btomorow\b/.test(lower)) {
    return 'tomorrow';
  }
  if (/\bthis week\b/.test(lower)) return 'this week';
  if (/\bnext week\b/.test(lower)) return 'next week';
  const dayMatch = lower.match(
    new RegExp(`\\b(${WEEKDAY_NAMES})\\b`, 'i')
  );
  if (dayMatch) return dayMatch[1];

  // Absolute calendar dates → ISO so list_schedule can query that day
  const absolute = extractDeadlineDate(text, new Date());
  if (absolute) return absolute;

  return null;
}

function extractDateReference(text, referenceDate) {
  const label = extractDateReferenceLabel(text);
  if (label === 'today' || label === 'tonight') return getToday(referenceDate);
  if (label === 'tomorrow') return getTomorrow(referenceDate);
  if (label && WEEKDAY_NAMES.split('|').includes(label)) {
    return getNextWeekday(label, referenceDate);
  }
  return extractDeadlineDate(text, referenceDate);
}

/**
 * Extract scheduling slots without intent detection (used by ML hybrid path).
 */
function extractSlotsFromText(text, context = {}) {
  if (isSkipDuration(text)) {
    return {
      title: null,
      estimatedMinutes: null,
      deadlineDate: null,
      deadlineTime: null,
      priority: 'medium',
      preferredTime: null,
      dateReference: null,
    };
  }

  const referenceDate = context.referenceDate || new Date();
  const normalized = normalizeSchedulingText(text);
  const quoted = extractQuotedTitle(normalized);
  let title = extractTitle(normalized) || extractTitleImplicit(normalized);
  const estimatedMinutes = extractDuration(normalized);

  if (title && estimatedMinutes && !quoted) {
    const remainderTitle = extractTitleFromRemainder(normalized);
    if (
      remainderTitle &&
      remainderTitle.length >= 2 &&
      remainderTitle.length < title.length
    ) {
      title = remainderTitle;
    }
  }

  return {
    title: title || null,
    estimatedMinutes,
    deadlineDate: extractDeadlineDate(normalized, referenceDate),
    deadlineTime: extractDeadlineTime(normalized),
    priority: extractPriority(normalized),
    preferredTime: extractPreferredTime(normalized),
    dateReference: extractDateReferenceLabel(normalized),
  };
}

module.exports = {
  parseMessage,
  extractSlotsFromText,
  extractTitle,
  extractQuotedTitle,
  extractDuration,
  inferDurationFromTitle,
  isDeadlineDayEvent,
  extractDeadlineDate,
  extractDeadlineTime,
  extractPriority,
  extractPreferredTime,
  isSkipDuration,
  matchConversationIntent,
};
