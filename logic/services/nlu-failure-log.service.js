const fs = require('fs');
const path = require('path');
const { INTENTS } = require('../nlu/schema');

const LOG_PATH =
  process.env.NLU_FAILURE_LOG_PATH ||
  path.join(__dirname, '../ml/data/failed-parses.jsonl');

const FAILURE_INTENTS = new Set([INTENTS.UNKNOWN, INTENTS.CLARIFY]);

const TRAINING_INTENTS = [
  'create_task',
  'list_schedule',
  'suggest_times',
  'greeting',
  'thanks',
  'goodbye',
  'bot_capabilities',
  'how_to',
  'small_talk',
];

const LABELING_CSV_HEADERS = [
  'text',
  'intent',
  'title',
  'estimated_minutes',
  'deadline_date',
  'deadline_time',
  'priority',
  'preferred_time',
  'date_reference',
  'task_span',
  'duration_span',
  'deadline_span',
  'notes',
];

function ensureLogDir() {
  const dir = path.dirname(LOG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function buildFailureEntry({ text, parsed, userId = null, conversationId = null }) {
  return {
    ts: new Date().toISOString(),
    text: String(text).trim().slice(0, 500),
    intent: parsed.intent,
    confidence: parsed.confidence ?? null,
    missingSlots: parsed.missingSlots || [],
    clarifyReason: parsed.clarifyReason || null,
    source: parsed.source || null,
    slots: {
      title: parsed.slots?.title || parsed.title || null,
      estimatedMinutes:
        parsed.slots?.estimatedMinutes ?? parsed.estimatedMinutes ?? null,
      deadlineDate: parsed.slots?.deadlineDate || parsed.deadlineDate || null,
      priority: parsed.slots?.priority || parsed.priority || null,
    },
    userId: userId ? String(userId) : null,
    conversationId: conversationId ? String(conversationId) : null,
  };
}

function appendJsonl(entry) {
  ensureLogDir();
  fs.appendFileSync(LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8');
}

/**
 * Persist to Mongo for admin review. Never throws to callers.
 */
function persistToDb(entry) {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) return;

    const NluFailure = require('../../storage/models/NluFailure');
    const doc = {
      text: entry.text,
      intent: entry.intent,
      confidence: entry.confidence,
      missingSlots: entry.missingSlots,
      clarifyReason: entry.clarifyReason,
      source: entry.source,
      slots: entry.slots,
      suggestedIntent: entry.suggestedIntent || null,
      status: 'pending',
    };
    if (entry.userId) doc.userId = entry.userId;
    if (entry.conversationId) doc.conversationId = entry.conversationId;

    Promise.resolve(NluFailure.create(doc)).catch((error) => {
      console.error('[nlu-failure-log] db', error.message);
    });
  } catch (error) {
    console.error('[nlu-failure-log] db', error.message);
  }
}

/**
 * Append a failed/partial parse for later labeling and rule improvement.
 * Dual-writes JSONL (CLI tooling) + Mongo (admin UI). Never throws.
 */
function logNluFailure({
  text,
  parsed,
  userId = null,
  conversationId = null,
} = {}) {
  try {
    if (!text || !parsed) return false;
    if (!FAILURE_INTENTS.has(parsed.intent)) return false;

    const entry = buildFailureEntry({ text, parsed, userId, conversationId });
    entry.suggestedIntent = suggestTrainingIntent(entry);
    appendJsonl(entry);
    persistToDb(entry);
    setImmediate(() => {
      try {
        const { scheduleAutoTrainCheck } = require('./nlu-auto-train.service');
        scheduleAutoTrainCheck();
      } catch (error) {
        console.error('[nlu-failure-log] auto-train:', error.message);
      }
    });
    return true;
  } catch (error) {
    console.error('[nlu-failure-log]', error.message);
    return false;
  }
}

function getFailureLogPath() {
  return LOG_PATH;
}

function escapeCsv(value) {
  const str = value == null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const DURATION_RE =
  /\b(?:an?\s+hour and a half|half(?:\s+an)?\s+hour|(?:an|one)\s+hour|\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)|\d+\s*(?:minutes?|mins?)|\d+m)\b/i;

const DEADLINE_RE =
  /\b(?:today|tomorrow|tonight|this week|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:\s*,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/i;

/**
 * Map a failure log row into a training-ready intent for labeling-template.csv.
 */
function suggestTrainingIntent(doc) {
  const text = String(doc.text || '').trim().toLowerCase();
  if (!text) return 'unknown';

  if (/^(hi|hello|hey|hiya|yo|sup|greetings)\b/.test(text) || /good (?:morning|afternoon|evening|day)\b/.test(text)) {
    return 'greeting';
  }
  if (/^(thanks?|thank you|thx|ty|cheers)\b/.test(text)) return 'thanks';
  if (/^(bye|goodbye|see you|see ya|later|cya)\b/.test(text)) return 'goodbye';
  if (/what can you do|your capabilities|help me with/.test(text)) return 'bot_capabilities';
  if (/how (?:do i|to)|walk me through|instructions/.test(text)) return 'how_to';
  if (/what's on my|what am i doing|show (?:my )?schedule|list (?:my )?/.test(text)) {
    return 'list_schedule';
  }
  if (
    /what(?:'s| is) my (?:plan|plans|agenda|schedule|calendar)\b/.test(text) ||
    /what(?:'s| is) (?:the )?(?:plan|agenda) (?:for|of|on)\b/.test(text) ||
    /(?:my )?(?:plan|plans|agenda) (?:for|of|on)\b/.test(text) ||
    /what do i have (?:on|for|planned)\b/.test(text) ||
    /any(?:thing)? (?:planned|scheduled) (?:for|on)\b/.test(text)
  ) {
    return 'list_schedule';
  }
  if (/when can i fit|suggest|free time|available/.test(text)) return 'suggest_times';

  // Clarify / scheduling-ish unknowns → create_task for immediate training use
  // But never force create_task when the wording is clearly a schedule lookup.
  if (doc.intent === 'clarify') {
    if (/\b(?:plan|plans|agenda|schedule|calendar)\b/.test(text) && /\b(?:what|show|list|any)\b/.test(text)) {
      return 'list_schedule';
    }
    return 'create_task';
  }
  if (
    /\b(?:schedule|block|remind|deadline|calendar|exam|quiz|test|midterm|final|assignment|study|homework|workout|plan|hours?|hrs?|minutes?|mins?|due|task)\b/.test(
      text
    )
  ) {
    return 'create_task';
  }

  return 'unknown';
}

function findFirstMatch(text, regex) {
  const m = String(text || '').match(regex);
  return m ? m[0] : '';
}

function resolveTrainingIntent(doc) {
  if (doc.labeledIntent && TRAINING_INTENTS.includes(doc.labeledIntent)) {
    return doc.labeledIntent;
  }
  if (doc.llmSuggestion?.intent && TRAINING_INTENTS.includes(doc.llmSuggestion.intent)) {
    return doc.llmSuggestion.intent;
  }
  return suggestTrainingIntent(doc);
}

/**
 * Rows safe for auto-training: confirmed label or heuristic suggestion ≠ unknown.
 */
async function countSafeForAutoTrain() {
  const NluFailure = require('../../storage/models/NluFailure');
  const pending = await NluFailure.find({ status: 'pending' }).lean();
  let safe = 0;
  for (const doc of pending) {
    const intent = resolveTrainingIntent(doc);
    if (intent && intent !== 'unknown') {
      safe += 1;
    }
  }
  return safe;
}

/**
 * Build labeling-template-compatible CSV ready for ml:prepare / training.
 * Uses admin-confirmed labeledIntent when available.
 */
function buildTrainingRowFromDoc(doc) {
  const text = doc.text || '';
  const slots = doc.labeledSlots || doc.slots || {};
  const trainingIntent = resolveTrainingIntent(doc);
  const title = slots.title || '';
  const minutes = slots.estimatedMinutes;
  const deadlineDate = slots.deadlineDate || '';
  const durationSpan = findFirstMatch(text, DURATION_RE);
  const deadlineSpan = findFirstMatch(text, DEADLINE_RE) || deadlineDate;
  const dateReference = findFirstMatch(
    text,
    /\b(?:today|tomorrow|tonight|this week|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i
  );

  return {
    text,
    intent: trainingIntent,
    title,
    estimated_minutes: minutes != null ? String(minutes) : '',
    deadline_date: deadlineDate,
    deadline_time: '',
    priority: slots.priority || (trainingIntent === 'create_task' ? 'medium' : ''),
    preferred_time: '',
    date_reference: dateReference,
    task_span: title || '',
    duration_span: durationSpan,
    deadline_span: deadlineSpan,
    notes: doc.labeledIntent
      ? `admin labeled as ${doc.labeledIntent}`
      : `auto from failed-parses (logged as ${doc.intent}; suggested ${trainingIntent})`,
  };
}

function buildLabelingCsv(docs) {
  const latest = new Map();
  for (const doc of docs) {
    const text = (doc.text || '').trim();
    if (!text) continue;
    latest.set(text.toLowerCase(), doc);
  }

  const lines = [LABELING_CSV_HEADERS.join(',')];
  for (const doc of latest.values()) {
    const rowObj = buildTrainingRowFromDoc(doc);
    const row = LABELING_CSV_HEADERS.map((h) => escapeCsv(rowObj[h] ?? '')).join(',');
    lines.push(row);
  }
  return lines.join('\n') + '\n';
}

async function backfillFromJsonlIfNeeded() {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) return;

    const NluFailure = require('../../storage/models/NluFailure');
    const existing = await NluFailure.countDocuments();
    if (existing > 0) return;
    if (!fs.existsSync(LOG_PATH)) return;

    const lines = fs.readFileSync(LOG_PATH, 'utf8').split('\n').filter(Boolean);
    if (lines.length === 0) return;

    const docs = [];
    const seen = new Set();
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        const text = (entry.text || '').trim();
        if (!text) continue;
        const key = text.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (!FAILURE_INTENTS.has(entry.intent)) continue;

        const doc = {
          text: text.slice(0, 500),
          intent: entry.intent,
          confidence: entry.confidence ?? null,
          missingSlots: entry.missingSlots || [],
          clarifyReason: entry.clarifyReason || null,
          source: entry.source || null,
          slots: entry.slots || {},
          status: 'pending',
        };
        if (entry.userId) doc.userId = entry.userId;
        if (entry.conversationId) doc.conversationId = entry.conversationId;
        if (entry.ts) doc.createdAt = new Date(entry.ts);
        docs.push(doc);
      } catch {
        // skip bad lines
      }
    }

    if (docs.length > 0) {
      await NluFailure.insertMany(docs, { ordered: false });
    }
  } catch (error) {
    console.error('[nlu-failure-log] backfill', error.message);
  }
}

async function listNluFailures({
  status = 'pending',
  intent = null,
  search = '',
  page = 1,
  limit = 50,
} = {}) {
  await backfillFromJsonlIfNeeded();

  const NluFailure = require('../../storage/models/NluFailure');
  const filter = {};

  if (status && status !== 'all') {
    filter.status = status;
  }
  if (intent && intent !== 'all') {
    filter.intent = intent;
  }
  if (search && search.trim()) {
    filter.text = { $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 50));
  const skip = (pageNum - 1) * pageSize;

  const [items, total, pendingCount, clarifyCount, unknownCount] = await Promise.all([
    NluFailure.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .populate('userId', 'name email')
      .lean(),
    NluFailure.countDocuments(filter),
    NluFailure.countDocuments({ status: 'pending' }),
    NluFailure.countDocuments({ status: 'pending', intent: 'clarify' }),
    NluFailure.countDocuments({ status: 'pending', intent: 'unknown' }),
  ]);

  return {
    items,
    pagination: {
      page: pageNum,
      limit: pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    counts: {
      pending: pendingCount,
      pendingClarify: clarifyCount,
      pendingUnknown: unknownCount,
    },
  };
}

async function updateNluFailureStatus(id, status) {
  const NluFailure = require('../../storage/models/NluFailure');
  if (!['pending', 'labeled', 'ignored'].includes(status)) {
    const err = new Error('Invalid status');
    err.status = 400;
    throw err;
  }

  const doc = await NluFailure.findByIdAndUpdate(
    id,
    { status },
    { new: true }
  ).populate('userId', 'name email');

  if (!doc) {
    const err = new Error('Failure not found');
    err.status = 404;
    throw err;
  }
  return doc;
}

async function updateNluFailureLabel(id, { labeledIntent, labeledSlots, status } = {}) {
  const NluFailure = require('../../storage/models/NluFailure');

  if (labeledIntent && !TRAINING_INTENTS.includes(labeledIntent)) {
    const err = new Error('Invalid labeledIntent');
    err.status = 400;
    throw err;
  }

  const updates = {};
  if (labeledIntent !== undefined) updates.labeledIntent = labeledIntent || null;
  if (labeledSlots !== undefined) updates.labeledSlots = labeledSlots || null;
  if (status) {
    if (!['pending', 'labeled', 'ignored'].includes(status)) {
      const err = new Error('Invalid status');
      err.status = 400;
      throw err;
    }
    updates.status = status;
  } else if (labeledIntent) {
    updates.status = 'labeled';
  }

  const doc = await NluFailure.findByIdAndUpdate(id, updates, { new: true }).populate(
    'userId',
    'name email'
  );

  if (!doc) {
    const err = new Error('Failure not found');
    err.status = 404;
    throw err;
  }
  return doc;
}

async function prelabelNluFailures({ limit = 25 } = {}) {
  const { suggestLabelForText, isLlmAvailable } = require('./llm-nlu.service');
  const NluFailure = require('../../storage/models/NluFailure');

  if (!isLlmAvailable()) {
    const err = new Error('LLM is not configured. Set NLU_LLM_ENABLED=1 and OPENAI_API_KEY.');
    err.status = 400;
    throw err;
  }

  const pending = await NluFailure.find({
    status: 'pending',
    labeledIntent: null,
    llmSuggestion: null,
  })
    .sort({ createdAt: -1 })
    .limit(Math.min(100, Math.max(1, Number(limit) || 25)))
    .lean();

  let updated = 0;
  for (const doc of pending) {
    const suggestion = await suggestLabelForText(doc.text);
    if (!suggestion) continue;

    await NluFailure.findByIdAndUpdate(doc._id, {
      llmSuggestion: suggestion,
      suggestedIntent: doc.suggestedIntent || suggestion.intent,
    });
    updated += 1;
  }

  return { processed: pending.length, updated };
}

async function exportNluFailuresCsv({ status = 'pending' } = {}) {
  const NluFailure = require('../../storage/models/NluFailure');
  const filter = status && status !== 'all' ? { status } : {};
  const docs = await NluFailure.find(filter).sort({ createdAt: -1 }).lean();
  return buildLabelingCsv(docs);
}

module.exports = {
  logNluFailure,
  getFailureLogPath,
  FAILURE_INTENTS,
  TRAINING_INTENTS,
  listNluFailures,
  updateNluFailureStatus,
  updateNluFailureLabel,
  prelabelNluFailures,
  countSafeForAutoTrain,
  resolveTrainingIntent,
  exportNluFailuresCsv,
  LABELING_CSV_HEADERS,
  suggestTrainingIntent,
  buildTrainingRowFromDoc,
  escapeCsv,
};
