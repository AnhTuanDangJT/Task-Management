const fs = require('fs');
const path = require('path');
const { INTENTS } = require('../nlu/schema');

const TRAIN_JSON = path.join(__dirname, '../../ml/data/train.json');
const MIN_SIMILARITY = parseFloat(process.env.NLU_SIMILARITY_THRESHOLD || '0.72', 10);
const MAX_CORPUS = parseInt(process.env.NLU_SIMILARITY_MAX_CORPUS || '2000', 10);

let corpus = null;
let idfMap = null;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'at', 'my', 'me', 'i', 'is', 'it',
  'and', 'or', 'do', 'can', 'you', 'what', 'when', 'how', 'please', 'need', 'want',
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s']/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function buildTf(tokens) {
  const tf = new Map();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) || 0) + 1);
  }
  const max = Math.max(...tf.values(), 1);
  for (const [token, count] of tf) {
    tf.set(token, count / max);
  }
  return tf;
}

function vectorNorm(vec) {
  let sum = 0;
  for (const value of vec.values()) {
    sum += value * value;
  }
  return Math.sqrt(sum) || 1;
}

function cosineSimilarity(tfA, tfB, idf) {
  let dot = 0;
  const smaller = tfA.size <= tfB.size ? tfA : tfB;
  const larger = tfA.size <= tfB.size ? tfB : tfA;

  for (const [token, weightA] of smaller) {
    const weightB = larger.get(token);
    if (weightB) {
      const idfWeight = idf.get(token) || 1;
      dot += weightA * weightB * idfWeight * idfWeight;
    }
  }

  const normA = vectorNorm(
    new Map([...tfA].map(([k, v]) => [k, v * (idf.get(k) || 1)]))
  );
  const normB = vectorNorm(
    new Map([...tfB].map(([k, v]) => [k, v * (idf.get(k) || 1)]))
  );

  return dot / (normA * normB);
}

function loadCorpus() {
  if (corpus) return corpus;

  if (!fs.existsSync(TRAIN_JSON)) {
    corpus = [];
    idfMap = new Map();
    return corpus;
  }

  const raw = JSON.parse(fs.readFileSync(TRAIN_JSON, 'utf8'));
  const entries = raw
    .filter((row) => row.text && row.intent && row.intent !== INTENTS.UNKNOWN)
    .slice(0, MAX_CORPUS)
    .map((row) => ({
      text: row.text,
      intent: row.intent,
      slots: row.slots || {},
      tokens: tokenize(row.text),
    }));

  const docCount = entries.length || 1;
  const df = new Map();
  for (const entry of entries) {
    const unique = new Set(entry.tokens);
    for (const token of unique) {
      df.set(token, (df.get(token) || 0) + 1);
    }
  }

  idfMap = new Map();
  for (const [token, count] of df) {
    idfMap.set(token, Math.log((docCount + 1) / (count + 1)) + 1);
  }

  corpus = entries.map((entry) => ({
    ...entry,
    tf: buildTf(entry.tokens),
  }));

  return corpus;
}

/**
 * Find the closest labeled training example. Returns null if below threshold.
 */
function findSimilarExample(text) {
  const items = loadCorpus();
  if (!items.length) return null;

  const queryTf = buildTf(tokenize(text));
  let best = null;

  for (const item of items) {
    const similarity = cosineSimilarity(queryTf, item.tf, idfMap);
    if (!best || similarity > best.similarity) {
      best = { ...item, similarity };
    }
  }

  if (!best || best.similarity < MIN_SIMILARITY) {
    return null;
  }

  return {
    text: best.text,
    intent: best.intent,
    slots: best.slots,
    similarity: Math.min(0.88, best.similarity),
  };
}

function reloadCorpus() {
  corpus = null;
  idfMap = null;
  return loadCorpus();
}

module.exports = {
  findSimilarExample,
  reloadCorpus,
  tokenize,
};
