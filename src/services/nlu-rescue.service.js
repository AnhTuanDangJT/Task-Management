const { extractSlotsFromText, matchConversationIntent } = require('./parser.service');
const {
  INTENTS,
  SLOTS,
  buildEmptySlots,
  REQUIRED_SCHEDULING_SLOTS,
  isConversationIntent,
} = require('../nlu/schema');
const { findSimilarExample } = require('./similarity-rescue.service');
const { parseWithLlm } = require('./llm-nlu.service');

const SCHEDULING_KEYWORDS =
  /\b(?:schedule|block|remind|deadline|calendar|exam|quiz|test|midterm|final|assignment|study|homework|workout|plan|hours?|hrs?|minutes?|mins?|due|task|meeting|class|lecture|project|essay|paper|read|finish|complete|prepare|review)\b/i;

const LIST_SCHEDULE_PATTERNS = [
  /what(?:'s| is) (?:on )?my (?:plan|plans|agenda|schedule|calendar)\b/i,
  /what do i have (?:on|for|planned)\b/i,
  /show (?:me )?(?:my )?(?:plan|plans|agenda|schedule|calendar)\b/i,
  /any(?:thing)? (?:planned|scheduled) (?:for|on)\b/i,
];

const SUGGEST_TIMES_PATTERNS = [
  /\bwhen can i fit\b/i,
  /\bsuggest(?:ion)?s?\b/i,
  /\bfree time\b/i,
  /\bavailable (?:time|slot)/i,
];

function findMissingSlots(intent, slots) {
  if (intent !== INTENTS.CREATE_TASK) return [];

  const missing = [];
  for (const slot of REQUIRED_SCHEDULING_SLOTS) {
    if (slot === SLOTS.ESTIMATED_MINUTES && slots[SLOTS.DEADLINE_TIME]) {
      continue;
    }
    if (!slots[slot]) missing.push(slot);
  }
  return missing;
}

function isSchedulingLike(text) {
  return SCHEDULING_KEYWORDS.test(String(text || ''));
}

function isAcceptableRescueIntent(intent, text) {
  if (!intent || intent === INTENTS.UNKNOWN) return false;
  if (!isConversationIntent(intent)) return true;
  return matchConversationIntent(text) === intent;
}

function matchesAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

/**
 * Phase A: Turn scheduling-ish unknowns into clarify (or list/suggest) with partial slots.
 */
function rescueSchedulingUnknown(text, context = {}) {
  const lowered = String(text || '').trim().toLowerCase();
  if (!lowered) return null;

  if (matchesAny(lowered, LIST_SCHEDULE_PATTERNS)) {
    const slots = extractSlotsFromText(text, context);
    return {
      intent: INTENTS.LIST_SCHEDULE,
      slots,
      confidence: 0.58,
      missingSlots: [],
      clarifyReason: null,
      rescueSource: 'scheduling_list',
    };
  }

  if (matchesAny(lowered, SUGGEST_TIMES_PATTERNS)) {
    const slots = extractSlotsFromText(text, context);
    const missing = [];
    if (!slots.title) missing.push(SLOTS.TITLE);
    if (!slots.estimatedMinutes) missing.push(SLOTS.ESTIMATED_MINUTES);
    if (missing.length > 0) {
      return {
        intent: INTENTS.CLARIFY,
        slots,
        confidence: 0.55,
        missingSlots: missing,
        clarifyReason: 'suggest_times',
        rescueSource: 'scheduling_suggest',
      };
    }
    return {
      intent: INTENTS.SUGGEST_TIMES,
      slots,
      confidence: 0.6,
      missingSlots: [],
      clarifyReason: null,
      rescueSource: 'scheduling_suggest',
    };
  }

  if (!isSchedulingLike(text)) {
    return null;
  }

  const slots = extractSlotsFromText(text, context);
  const missingSlots = findMissingSlots(INTENTS.CREATE_TASK, slots);

  if (slots.title || slots.deadlineDate || slots.estimatedMinutes) {
    return {
      intent: INTENTS.CLARIFY,
      slots,
      confidence: 0.52,
      missingSlots: slots.title ? missingSlots : [SLOTS.TITLE, ...missingSlots.filter((s) => s !== SLOTS.TITLE)],
      clarifyReason: null,
      rescueSource: 'scheduling_partial',
    };
  }

  return {
    intent: INTENTS.CLARIFY,
    slots: buildEmptySlots(),
    confidence: 0.45,
    missingSlots: [SLOTS.TITLE],
    clarifyReason: null,
    rescueSource: 'scheduling_vague',
  };
}

function mergeRescueResult(base, rescued) {
  return {
    ...base,
    intent: rescued.intent,
    slots: rescued.slots,
    confidence: rescued.confidence,
    missingSlots: rescued.missingSlots || [],
    clarifyReason: rescued.clarifyReason || null,
    source: rescued.rescueSource || base.source,
    title: rescued.slots?.title ?? null,
    estimatedMinutes: rescued.slots?.estimatedMinutes ?? null,
    deadlineDate: rescued.slots?.deadlineDate ?? null,
    deadlineTime: rescued.slots?.deadlineTime ?? null,
    priority: rescued.slots?.priority ?? 'medium',
    preferredTime: rescued.slots?.preferredTime ?? null,
    dateReference: rescued.slots?.dateReference ?? null,
    tasks: rescued.tasks || base.tasks || undefined,
    rescued: true,
    rescueSource: rescued.rescueSource,
  };
}

function pickDefinedSlots(slots) {
  const out = {};
  if (!slots) return out;
  for (const [key, value] of Object.entries(slots)) {
    if (value != null && value !== '') {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Turn raw LLM intent/slots into a rescue result (clarify logic included).
 */
function buildRescueFromLlm(llm, text, context, rescueSource = 'llm') {
  if (!llm || !isAcceptableRescueIntent(llm.intent, text)) {
    return null;
  }

  if (llm.intent === INTENTS.CREATE_TASKS && Array.isArray(llm.tasks) && llm.tasks.length >= 2) {
    return {
      intent: INTENTS.CREATE_TASKS,
      tasks: llm.tasks,
      slots: buildEmptySlots(),
      confidence: llm.confidence,
      missingSlots: [],
      clarifyReason: null,
      rescueSource,
    };
  }

  const slots = {
    ...buildEmptySlots(),
    ...llm.slots,
    ...pickDefinedSlots(extractSlotsFromText(text, context)),
  };
  let intent = llm.intent;
  let missingSlots = [];
  let clarifyReason = null;

  if (intent === INTENTS.CREATE_TASK) {
    missingSlots = findMissingSlots(intent, slots);
    if (missingSlots.length > 0) {
      intent = INTENTS.CLARIFY;
    }
  } else if (intent === INTENTS.SUGGEST_TIMES) {
    if (!slots.title) missingSlots.push(SLOTS.TITLE);
    if (!slots.estimatedMinutes) missingSlots.push(SLOTS.ESTIMATED_MINUTES);
    if (missingSlots.length > 0) {
      intent = INTENTS.CLARIFY;
      clarifyReason = 'suggest_times';
    }
  } else if (intent === INTENTS.CREATE_TASKS) {
    // Incomplete multi-task payload — treat as unknown so other rescues can try
    return null;
  }

  return {
    intent,
    slots,
    confidence: llm.confidence,
    missingSlots,
    clarifyReason,
    rescueSource,
  };
}

/**
 * Try similarity → scheduling heuristics → LLM to rescue unknown parses.
 */
async function applyUnknownRescue(text, context, currentResult) {
  if (!text || currentResult?.intent !== INTENTS.UNKNOWN) {
    return null;
  }

  const similar = findSimilarExample(text);
  if (similar && isAcceptableRescueIntent(similar.intent, text)) {
    const slots = extractSlotsFromText(text, context);
    const mergedSlots = { ...similar.slots, ...pickDefinedSlots(slots) };
    let intent = similar.intent;
    let missingSlots = [];
    let clarifyReason = null;

    if (intent === INTENTS.CREATE_TASK) {
      missingSlots = findMissingSlots(intent, mergedSlots);
      if (missingSlots.length > 0) {
        intent = INTENTS.CLARIFY;
      }
    }

    return mergeRescueResult(currentResult, {
      intent,
      slots: mergedSlots,
      confidence: similar.similarity,
      missingSlots,
      clarifyReason,
      rescueSource: 'similarity',
    });
  }

  const scheduling = rescueSchedulingUnknown(text, context);
  if (scheduling) {
    return mergeRescueResult(currentResult, scheduling);
  }

  const llm = await parseWithLlm(text, context);
  const rescued = buildRescueFromLlm(llm, text, context, 'llm');
  if (rescued) {
    return mergeRescueResult(currentResult, rescued);
  }

  return null;
}

module.exports = {
  applyUnknownRescue,
  rescueSchedulingUnknown,
  isSchedulingLike,
  buildRescueFromLlm,
  isAcceptableRescueIntent,
};
