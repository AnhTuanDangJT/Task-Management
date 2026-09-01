const { parseMultipleTasks } = require('./multi-task-parser.service');
const { parseWithModel } = require('./ml-parser.service');
const {
  INTENTS,
  SLOTS,
  REQUIRED_SCHEDULING_SLOTS,
  NLU_MODES,
  buildEmptySlots,
  isConversationIntent,
} = require('../nlu/schema');
const {
  parseMessage,
  isSkipDuration,
  inferDurationFromTitle,
  isDeadlineDayEvent,
  matchConversationIntent,
} = require('./parser.service');
const { applyUnknownRescue, buildRescueFromLlm } = require('./nlu-rescue.service');
const { parseWithLlm, shouldPreferLlm } = require('./llm-nlu.service');

const DEFAULT_DURATION_MINUTES = parseInt(
  process.env.NLU_DEFAULT_DURATION_MINUTES || '60',
  10
);

function getNluMode() {
  return process.env.NLU_MODE || NLU_MODES.RULES;
}

/**
 * Main NLU entry point. Rules by default; trained model when NLU_MODE=model|hybrid.
 */
async function parseUserMessage(content, context = {}) {
  const text = content.trim();
  if (!text) {
    return buildResult(INTENTS.UNKNOWN, buildEmptySlots(), 0, [], NLU_MODES.RULES);
  }

  // UI command — resolved later via conversation context; never a task title
  if (isSkipDuration(text)) {
    return buildResult(
      INTENTS.UNKNOWN,
      buildEmptySlots(),
      1,
      [],
      NLU_MODES.RULES,
      null,
      { skipDurationCommand: true }
    );
  }

  const multiTasks = parseMultipleTasks(text, context);
  if (multiTasks) {
    return buildMultiTaskResult(multiTasks, NLU_MODES.RULES);
  }

  if (shouldPreferLlm(text, context)) {
    const llmEarly = await parseWithLlm(text, context);
    if (llmEarly?.intent === INTENTS.CREATE_TASKS && llmEarly.tasks?.length >= 2) {
      return buildMultiTaskResult(llmEarly.tasks, 'llm');
    }
    const rescued = buildRescueFromLlm(llmEarly, text, context, 'llm');
    if (rescued) {
      if (rescued.intent === INTENTS.CREATE_TASKS && rescued.tasks?.length >= 2) {
        return buildMultiTaskResult(rescued.tasks, 'llm');
      }
      const finalized = rejectUnsupportedConversationIntent(
        text,
        finalizeResult(
          {
            ...rescued,
            usedDefaultDuration: false,
          },
          'llm'
        )
      );
      if (finalized.intent !== INTENTS.UNKNOWN) {
        return finalized;
      }
    }
  }

  const mode = getNluMode();
  let result;

  if (mode === NLU_MODES.MODEL || mode === NLU_MODES.HYBRID) {
    const modelResult = await tryModelParse(text, context, mode);
    if (modelResult) {
      const source = mode === NLU_MODES.HYBRID ? NLU_MODES.HYBRID : NLU_MODES.MODEL;
      result = finalizeResult(modelResult, source);
    } else if (mode === NLU_MODES.MODEL) {
      result = buildResult(INTENTS.UNKNOWN, buildEmptySlots(), 0.2, [], NLU_MODES.MODEL);
    } else {
      result = finalizeResult(await parseWithRules(text, context), NLU_MODES.RULES);
    }
  } else {
    result = finalizeResult(await parseWithRules(text, context), NLU_MODES.RULES);
  }

  result = rejectUnsupportedConversationIntent(text, result);

  if (result.intent === INTENTS.UNKNOWN) {
    const rescued = await applyUnknownRescue(text, context, result);
    if (rescued) {
      if (rescued.intent === INTENTS.CREATE_TASKS && rescued.tasks?.length >= 2) {
        return buildMultiTaskResult(rescued.tasks, rescued.rescueSource || rescued.source || 'llm');
      }
      result = rescued;
    }
  }

  return rejectUnsupportedConversationIntent(text, result);
}

/**
 * Model/LLM often dump unrecognized text into how_to. Keep real tutorials,
 * otherwise revert to unknown so chat logs the Unrecognized Chat Queue.
 */
function rejectUnsupportedConversationIntent(text, result) {
  if (!result || !isConversationIntent(result.intent)) return result;
  if (matchConversationIntent(text) === result.intent) return result;

  return buildResult(
    INTENTS.UNKNOWN,
    buildEmptySlots(),
    Math.min(Number(result.confidence) || 0.2, 0.35),
    [],
    result.source || NLU_MODES.RULES,
    null,
    {
      rejectedConversationIntent: result.intent,
      rescueSource: result.rescueSource || null,
    }
  );
}

async function tryModelParse(text, context, mode) {
  const modelParsed = await parseWithModel(text, context);
  if (!modelParsed) {
    return null;
  }

  return applyClarifyLogic(
    modelParsed.intent,
    modelParsed.slots,
    modelParsed.confidence
  );
}

async function parseWithRules(text, context) {
  const ruleParsed = await parseMessage(text, context);
  if (ruleParsed.intent === INTENTS.CREATE_TASKS && ruleParsed.tasks?.length) {
    return buildMultiTaskResult(ruleParsed.tasks, NLU_MODES.RULES);
  }

  const slots = ruleToSlots(ruleParsed);
  const confidence = estimateConfidence(ruleParsed, slots);

  return applyClarifyLogic(ruleParsed.intent, slots, confidence);
}

function applyClarifyLogic(intent, slots, confidence) {
  const soft = applySoftDefaults(intent, slots, confidence);
  slots = soft.slots;
  confidence = soft.confidence;

  const missingSlots = findMissingSlots(intent, slots);
  let finalIntent = intent;
  let clarifyReason = null;

  if (intent === INTENTS.CREATE_TASK && missingSlots.length > 0) {
    finalIntent = INTENTS.CLARIFY;
  }

  if (intent === INTENTS.SUGGEST_TIMES) {
    const suggestMissing = [];
    if (!slots[SLOTS.TITLE]) suggestMissing.push(SLOTS.TITLE);
    if (!slots[SLOTS.ESTIMATED_MINUTES]) suggestMissing.push(SLOTS.ESTIMATED_MINUTES);
    if (suggestMissing.length > 0) {
      return {
        intent: INTENTS.CLARIFY,
        slots,
        confidence,
        missingSlots: suggestMissing,
        clarifyReason: 'suggest_times',
        usedDefaultDuration: soft.usedDefaultDuration,
      };
    }
  }

  return {
    intent: finalIntent,
    slots,
    confidence,
    missingSlots,
    clarifyReason,
    usedDefaultDuration: soft.usedDefaultDuration,
  };
}

/**
 * Soft-default duration only for timed events (exam at 6:30pm).
 * Other tasks ask for duration, with a Skip duration button in chat.
 */
function applySoftDefaults(intent, slots, confidence) {
  let usedDefaultDuration = false;
  const nextSlots = { ...slots };

  if (
    intent === INTENTS.CREATE_TASK &&
    nextSlots[SLOTS.TITLE] &&
    nextSlots[SLOTS.DEADLINE_DATE] &&
    nextSlots[SLOTS.DEADLINE_TIME] &&
    !nextSlots[SLOTS.ESTIMATED_MINUTES] &&
    Number.isFinite(DEFAULT_DURATION_MINUTES) &&
    DEFAULT_DURATION_MINUTES > 0
  ) {
    nextSlots[SLOTS.ESTIMATED_MINUTES] = DEFAULT_DURATION_MINUTES;
    usedDefaultDuration = true;
    confidence = Math.min(confidence, 0.72);
  }

  if (
    intent === INTENTS.CREATE_TASK &&
    nextSlots[SLOTS.TITLE] &&
    nextSlots[SLOTS.DEADLINE_DATE] &&
    !nextSlots[SLOTS.ESTIMATED_MINUTES] &&
    !isDeadlineDayEvent(nextSlots[SLOTS.TITLE])
  ) {
    const inferred = inferDurationFromTitle(nextSlots[SLOTS.TITLE]);
    if (inferred) {
      nextSlots[SLOTS.ESTIMATED_MINUTES] = inferred;
      usedDefaultDuration = true;
      confidence = Math.min(confidence, 0.7);
    }
  }

  return { slots: nextSlots, confidence, usedDefaultDuration };
}

function ruleToSlots(ruleParsed) {
  return {
    title: ruleParsed.title || null,
    estimatedMinutes: ruleParsed.estimatedMinutes ?? null,
    deadlineDate: ruleParsed.deadlineDate || null,
    deadlineTime: ruleParsed.deadlineTime || null,
    priority: ruleParsed.priority || 'medium',
    preferredTime: ruleParsed.preferredTime || null,
    dateReference: ruleParsed.dateReference || null,
  };
}

function findMissingSlots(intent, slots) {
  if (intent !== INTENTS.CREATE_TASK) return [];

  const missing = [];
  for (const slot of REQUIRED_SCHEDULING_SLOTS) {
    // Timed events and exam-day markers do not need a work-duration estimate upfront
    if (
      slot === SLOTS.ESTIMATED_MINUTES &&
      (slots[SLOTS.DEADLINE_TIME] || isDeadlineDayEvent(slots[SLOTS.TITLE]))
    ) {
      continue;
    }
    if (!slots[slot]) missing.push(slot);
  }
  return missing;
}

function estimateConfidence(ruleParsed, slots) {
  if (ruleParsed.intent === INTENTS.CREATE_TASKS) return 0.95;
  if (ruleParsed.intent === INTENTS.LIST_SCHEDULE) return 0.92;
  if (ruleParsed.intent === INTENTS.SUGGEST_TIMES) return 0.85;
  if (isConversationIntent(ruleParsed.intent)) return 0.9;
  if (ruleParsed.intent === INTENTS.UNKNOWN) return 0.15;

  let score = 0.5;
  if (slots[SLOTS.TITLE]) score += 0.25;
  if (slots[SLOTS.ESTIMATED_MINUTES]) score += 0.15;
  if (slots[SLOTS.DEADLINE_DATE]) score += 0.15;
  return Math.min(score, 0.98);
}

function finalizeResult(partial, source) {
  return buildResult(
    partial.intent,
    partial.slots,
    partial.confidence,
    partial.missingSlots || [],
    source,
    partial.clarifyReason || null,
    { usedDefaultDuration: Boolean(partial.usedDefaultDuration) }
  );
}

function buildMultiTaskResult(tasks, source) {
  return {
    intent: INTENTS.CREATE_TASKS,
    tasks,
    slots: buildEmptySlots(),
    confidence: 0.95,
    missingSlots: [],
    clarifyReason: null,
    source,
    title: null,
    estimatedMinutes: null,
    deadlineDate: null,
    deadlineTime: null,
    priority: 'medium',
    preferredTime: null,
    dateReference: null,
  };
}

function buildResult(intent, slots, confidence, missingSlots, source, clarifyReason = null, extra = {}) {
  return {
    intent,
    slots,
    confidence,
    missingSlots,
    clarifyReason,
    source,
    usedDefaultDuration: Boolean(extra.usedDefaultDuration),
    title: slots.title,
    estimatedMinutes: slots.estimatedMinutes,
    deadlineDate: slots.deadlineDate,
    deadlineTime: slots.deadlineTime,
    priority: slots.priority,
    preferredTime: slots.preferredTime,
    dateReference: slots.dateReference,
    ...extra,
  };
}

module.exports = {
  parseUserMessage,
  findMissingSlots,
  estimateConfidence,
  getNluMode,
  DEFAULT_DURATION_MINUTES,
};
