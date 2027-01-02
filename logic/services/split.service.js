/**
 * Finds two requests in one message, such as "gym friday 6pm and haircut saturday at noon".
 * The model reads one request at a time, so each half is read on its own.
 */
const CONNECTOR = /\s*;\s*|,?\s+(?:and\s+also|and\s+then|and|also|then)\s+/gi;
const ACTIONS = new Set(['create', 'change', 'delete', 'complete']);

/** Every way of cutting the text in two at a joining word. */
function cuts(text) {
  return [...String(text).matchAll(CONNECTOR)]
    .map((m) => [text.slice(0, m.index).trim(), text.slice(m.index + m[0].length).trim()])
    .filter(([left, right]) => left && right);
}

/** A new task counts only with its own name and its own day or time, so "Tom and Anna" stays whole. */
function isRequest({ intent, confidence, tags }, minConfidence) {
  if (!ACTIONS.has(intent) || confidence < minConfidence) return false;
  const name = tags.task || tags.new_task;
  if (!name) return false;
  return intent !== 'create' || Boolean(tags.date || tags.time);
}

/**
 * @param {(part: string) => Promise<{intent: string, confidence: number, tags: object}>} understand
 * @returns {Promise<null | {kind: 'two', parts: object[]} | {kind: 'mixed'} | {kind: 'too_many'}>}
 *   null means: treat the message as one request.
 */
async function findTwoRequests(text, understand, minConfidence) {
  const read = async (part) => ({ ...(await understand(part)), text: part });
  const isPair = async (half) => {
    for (const [a, b] of cuts(half)) {
      if (isRequest(await read(a), minConfidence) && isRequest(await read(b), minConfidence)) return true;
    }
    return false;
  };

  for (const [left, right] of cuts(text)) {
    const first = await read(left);
    if (!isRequest(first, minConfidence)) continue;
    const second = await read(right);
    if (!isRequest(second, minConfidence)) continue;
    if ((await isPair(left)) || (await isPair(right))) return { kind: 'too_many' };
    if (first.intent !== 'create' || second.intent !== 'create') return { kind: 'mixed', parts: [first, second] };
    return { kind: 'two', parts: [first, second] };
  }
  return null;
}

module.exports = { findTwoRequests, cuts };
