const { INTENTS, buildEmptySlots, isConversationIntent } = require('../nlu/schema');
const { formatDateISO } = require('../utils/date.utils');

const LLM_ENABLED = process.env.NLU_LLM_ENABLED === '1' || process.env.NLU_LLM_ENABLED === 'true';
const LLM_API_KEY = process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '';
const LLM_BASE_URL = (process.env.OPENAI_BASE_URL || process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(
  /\/$/,
  ''
);
const LLM_MODEL = process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini';
const LLM_TIMEOUT_MS = parseInt(process.env.LLM_TIMEOUT_MS || '30000', 10);
const LLM_LOCAL = process.env.LLM_LOCAL === '1' || process.env.LLM_LOCAL === 'true';
const LLM_HISTORY_LIMIT = parseInt(process.env.LLM_HISTORY_LIMIT || '10', 10);

const VALID_INTENTS = new Set([
  INTENTS.CREATE_TASK,
  INTENTS.CREATE_TASKS,
  INTENTS.LIST_SCHEDULE,
  INTENTS.SUGGEST_TIMES,
  INTENTS.GREETING,
  INTENTS.THANKS,
  INTENTS.GOODBYE,
  INTENTS.BOT_CAPABILITIES,
  INTENTS.HOW_TO,
  INTENTS.SMALL_TALK,
  INTENTS.UNKNOWN,
]);

const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);

const FOLLOW_UP_PATTERNS = [
  /\b(?:it|that|this|same|those|them)\b/i,
  /^(?:yes|no|yeah|yep|nope|ok|okay|sure|confirm|cancel)\b/i,
  /\b(?:make it|change it|move it|push it|reschedule|instead)\b/i,
  /^\d+\s*(?:hours?|hrs?|minutes?|mins?)\b/i,
  /\b(?:tomorrow|tonight|next week|this weekend)\b/i,
];

function isLocalLlmEndpoint() {
  const url = LLM_BASE_URL.toLowerCase();
  return url.includes('localhost') || url.includes('127.0.0.1') || url.includes('0.0.0.0');
}

function isLlmAvailable() {
  if (!LLM_ENABLED) return false;
  if (LLM_API_KEY) return true;
  if (LLM_LOCAL || isLocalLlmEndpoint()) return true;
  return false;
}

function getLlmAuthToken() {
  return LLM_API_KEY || 'ollama';
}

function wasClarifyTurn(lastAssistantMessage) {
  if (!lastAssistantMessage) return false;
  const parsed = lastAssistantMessage.parsedIntent;
  return parsed?.intent === INTENTS.CLARIFY;
}

/**
 * Prefer local LLM when the message likely depends on prior chat context.
 */
function shouldPreferLlm(text, context = {}) {
  if (!isLlmAvailable()) return false;

  const trimmed = String(text || '').trim();
  if (!trimmed) return false;

  const { lastAssistantMessage, lastTask, recentMessages = [] } = context;
  const hasHistory = recentMessages.length > 0 || lastTask || lastAssistantMessage;

  if (!hasHistory) return false;
  if (wasClarifyTurn(lastAssistantMessage)) return true;
  if (lastTask && FOLLOW_UP_PATTERNS.some((pattern) => pattern.test(trimmed))) return true;

  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount <= 10 && recentMessages.length >= 2) {
    return FOLLOW_UP_PATTERNS.some((pattern) => pattern.test(trimmed));
  }

  return false;
}

function buildSystemPrompt() {
  return `You classify user messages for a schedule/task assistant.
Use the conversation history and last task context to resolve pronouns (it, that, this) and short follow-ups.
Return ONLY valid JSON with this shape:
{
  "intent": "create_task|create_tasks|list_schedule|suggest_times|greeting|thanks|goodbye|bot_capabilities|how_to|small_talk|unknown",
  "confidence": 0.0-1.0,
  "slots": {
    "title": string|null,
    "estimatedMinutes": number|null,
    "deadlineDate": "YYYY-MM-DD"|null,
    "deadlineTime": "HH:MM"|null,
    "priority": "low|medium|high"|null,
    "preferredTime": "morning|afternoon|evening"|null,
    "dateReference": string|null
  },
  "tasks": [
    {
      "title": string,
      "estimatedMinutes": number|null,
      "deadlineDate": "YYYY-MM-DD"|null,
      "deadlineTime": "HH:MM"|null,
      "priority": "low|medium|high"|null
    }
  ]
}
Use create_task when the user wants to add, update, or schedule ONE piece of work (including follow-ups like "make it 2 hours").
Use create_tasks when the user lists TWO OR MORE distinct activities with their own times or dates.
Examples that MUST be create_tasks:
- "golf at 6pm and basketball at 8pm" → two tasks (Golf 18:00, Basketball 20:00)
- "meeting at 2pm, gym at 5pm" → two tasks
Do NOT merge multiple timed activities into one title.
Keep create_task for shared lists without separate times/dates (e.g. "buy milk and eggs tomorrow").
For exams, tests, finals, and quizzes: treat each listed item as its own task when dates differ or are listed separately; a single exam mention is one event on the deadline date (not multi-day prep).
Omit "tasks" unless intent is create_tasks. When create_tasks, put each activity in "tasks" and leave slots empty/null.
Use list_schedule for viewing plans. Use suggest_times for finding open slots.
Use unknown only when none apply.`;
}

function normalizeTaskItem(raw, referenceDate) {
  if (!raw || typeof raw !== 'object') return null;

  const title = String(raw.title || '').trim();
  if (!title) return null;

  let estimatedMinutes = raw.estimatedMinutes != null ? Number(raw.estimatedMinutes) : null;
  if (!Number.isFinite(estimatedMinutes) || estimatedMinutes <= 0) {
    estimatedMinutes = null;
  }

  let deadlineDate = raw.deadlineDate ? String(raw.deadlineDate).trim() : null;
  if (deadlineDate && !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) {
    deadlineDate = null;
  }

  let deadlineTime = raw.deadlineTime ? String(raw.deadlineTime).trim() : null;
  if (deadlineTime && !/^\d{2}:\d{2}$/.test(deadlineTime)) {
    deadlineTime = null;
  }

  // Timed activities without a date default to the reference day
  if (!deadlineDate && deadlineTime && referenceDate) {
    const d = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    if (!Number.isNaN(d.getTime())) {
      deadlineDate = formatDateISO(d);
    }
  }

  if (!estimatedMinutes && deadlineTime) {
    estimatedMinutes = 60;
  }

  let priority = String(raw.priority || 'medium').toLowerCase();
  if (!VALID_PRIORITIES.has(priority)) priority = 'medium';

  return {
    title: title.length <= 120 ? title : title.slice(0, 120),
    estimatedMinutes,
    deadlineDate,
    deadlineTime,
    priority,
    preferredTime: null,
    dateReference: null,
  };
}

function parseLlmJson(content) {
  const trimmed = String(content || '').trim();
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    return JSON.parse(jsonMatch[0]);
  } catch {
    return null;
  }
}

function normalizeLlmResult(raw, context = {}) {
  if (!raw || typeof raw !== 'object') return null;

  let intent = String(raw.intent || INTENTS.UNKNOWN).trim();
  if (!VALID_INTENTS.has(intent)) {
    intent = INTENTS.UNKNOWN;
  }

  const confidence = Math.max(0, Math.min(1, Number(raw.confidence) || 0.5));
  const slots = { ...buildEmptySlots(), ...(raw.slots || {}) };

  if (slots.estimatedMinutes != null) {
    slots.estimatedMinutes = Number(slots.estimatedMinutes) || null;
  }

  if (isConversationIntent(intent)) {
    return { intent, confidence, slots: buildEmptySlots() };
  }

  const referenceDate = context.referenceDate || new Date();
  const rawTasks = Array.isArray(raw.tasks) ? raw.tasks : [];
  const tasks = rawTasks
    .map((item) => normalizeTaskItem(item, referenceDate))
    .filter(Boolean);

  // Promote multi-item payloads even if the model said create_task
  if (tasks.length >= 2) {
    return {
      intent: INTENTS.CREATE_TASKS,
      confidence: Math.max(confidence, 0.8),
      slots: buildEmptySlots(),
      tasks,
    };
  }

  if (intent === INTENTS.CREATE_TASKS) {
    if (tasks.length >= 2) {
      return { intent: INTENTS.CREATE_TASKS, confidence, slots: buildEmptySlots(), tasks };
    }
    // Model asked for multi but only produced one — fall back to single task
    if (tasks.length === 1) {
      return {
        intent: INTENTS.CREATE_TASK,
        confidence,
        slots: { ...buildEmptySlots(), ...tasks[0] },
      };
    }
    intent = INTENTS.UNKNOWN;
  }

  return { intent, confidence, slots };
}

function formatReferenceDate(referenceDate) {
  if (!referenceDate) return new Date().toISOString();
  if (referenceDate instanceof Date) return referenceDate.toISOString();
  return String(referenceDate);
}

function buildContextBlock(context = {}) {
  const lines = [
    `Timezone: ${context.timezone || 'UTC'}`,
    `Reference date: ${formatReferenceDate(context.referenceDate)}`,
  ];

  if (context.lastTask) {
    const task = context.lastTask;
    lines.push(
      `Last task: "${task.title}"` +
        (task.deadlineDate ? ` due ${task.deadlineDate}` : '') +
        (task.estimatedMinutes ? ` (${task.estimatedMinutes} min)` : '')
    );
  }

  if (context.lastAssistantMessage?.content) {
    const preview = String(context.lastAssistantMessage.content).slice(0, 240);
    lines.push(`Last assistant message: ${preview}`);
  }

  return lines.join('\n');
}

function buildLlmMessages(text, context = {}) {
  const messages = [{ role: 'system', content: buildSystemPrompt() }];

  const history = (context.recentMessages || []).slice(-LLM_HISTORY_LIMIT);
  for (const turn of history) {
    if (!turn?.content) continue;
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn.content).slice(0, 500),
    });
  }

  messages.push({
    role: 'user',
    content: `${buildContextBlock(context)}\nCurrent message: ${text}`,
  });

  return messages;
}

async function callLlm(messages) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  const body = {
    model: LLM_MODEL,
    temperature: 0.1,
    messages,
  };

  // Ollama and OpenAI both accept this; omit if a provider rejects it.
  if (process.env.LLM_JSON_MODE !== '0') {
    body.response_format = { type: 'json_object' };
  }

  try {
    const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getLlmAuthToken()}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`LLM HTTP ${response.status}: ${errorBody.slice(0, 200)}`);
    }

    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    return parseLlmJson(content);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * LLM parse with conversation history and task context.
 */
async function parseWithLlm(text, context = {}) {
  if (!isLlmAvailable()) return null;

  try {
    const raw = await callLlm(buildLlmMessages(text, context));
    const normalized = normalizeLlmResult(raw, context);
    if (!normalized || normalized.intent === INTENTS.UNKNOWN) {
      return null;
    }
    if (normalized.confidence < 0.55) {
      return null;
    }
    return normalized;
  } catch (error) {
    console.error('[llm-nlu] parse failed:', error.message);
    return null;
  }
}

/**
 * Phase C: Suggest intent + slots for admin labeling (does not require high confidence).
 */
async function suggestLabelForText(text) {
  if (!isLlmAvailable()) {
    return null;
  }

  try {
    const raw = await callLlm([
      { role: 'system', content: buildSystemPrompt() },
      { role: 'user', content: `Label this failed parse for training:\n${text}` },
    ]);
    return normalizeLlmResult(raw);
  } catch (error) {
    console.error('[llm-nlu] suggest failed:', error.message);
    return null;
  }
}

module.exports = {
  parseWithLlm,
  suggestLabelForText,
  isLlmAvailable,
  shouldPreferLlm,
  normalizeLlmResult,
  normalizeTaskItem,
};
